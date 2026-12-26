/**
 * Input Universal como ferramenta do agente da Vertal AI — lado do servidor (UNIVERSAL_INPUT_AGENT).
 *
 * Usado pelo Vertal Chat (creative-router) e pelo Vibe Code (vibe-code-agent): lê a flag, os ajustes da área
 * administrativa (/admin/conectores → tabela vertal_universal_settings, só leitura) e as skills que as outras peças
 * já escolheram para o pedido, e devolve a mensagem de DADOS do Input Universal (ou null). Nunca lança: qualquer erro
 * vira null e o agente segue exatamente como antes.
 *
 * Flags (Supabase → Edge Functions → Secrets; nenhuma é obrigatória):
 * - VERTAL_UNIVERSAL_INPUT_AGENT: ligado por padrão; off/false/0 desliga sem deploy.
 * - VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS: vazio ou "*" = todos; lista separada por vírgula = só esses usuários.
 */
import {
  catalogSkillIdsFrom,
  notebookTitlesFrom,
  NO_ADMIN_STATE,
  universalAgentMessage,
  universalAgentPlan,
  type UniversalAdminState,
  type UniversalSurface,
} from './agentTool.ts';

type Env = Record<string, string | undefined>;
/** Cliente admin do Supabase (service role); os tipos variam entre Deno e Vite. */
// deno-lint-ignore no-explicit-any
export type UniversalAdmin = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface UniversalAgentConfig {
  enabled: boolean;
  /** null = todos os usuários. */
  userIds: Set<string> | null;
}

export function loadUniversalAgentConfig(env: Env): UniversalAgentConfig {
  const flag = String(env.VERTAL_UNIVERSAL_INPUT_AGENT ?? '').trim().toLowerCase();
  const enabled = !(flag === 'off' || flag === 'false' || flag === '0');
  const raw = String(env.VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS ?? '').trim();
  const userIds = !raw || raw === '*' ? null : new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
  return { enabled, userIds };
}

export function universalAgentAllowed(cfg: UniversalAgentConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  return cfg.userIds === null || (!!userId && cfg.userIds.has(userId));
}

const CACHE_MS = 60_000;
let cache: { at: number; state: UniversalAdminState } | null = null;

/** Conectores e agentes desligados na área administrativa (cache de 1 minuto; sem tabela/erro = nada desligado). */
export async function loadUniversalAdminState(admin: UniversalAdmin, now: () => number = Date.now): Promise<UniversalAdminState> {
  if (cache && now() - cache.at < CACHE_MS) return cache.state;
  let state = NO_ADMIN_STATE;
  try {
    const { data, error } = await admin.from('vertal_universal_settings').select('kind,key,enabled').eq('enabled', false).limit(200);
    if (!error && Array.isArray(data)) {
      const rows = data as Array<{ kind?: string; key?: string }>;
      state = {
        disabledConnectors: new Set(rows.filter((r) => r.kind === 'connector' && r.key).map((r) => String(r.key))),
        disabledAgents: new Set(rows.filter((r) => r.kind === 'agent' && r.key).map((r) => String(r.key))),
      };
    }
  } catch {
    state = NO_ADMIN_STATE;
  }
  cache = { at: now(), state };
  return state;
}

/** Só para testes. */
export function resetUniversalAdminCache(): void {
  cache = null;
}

export interface UniversalAgentInput {
  surface: UniversalSurface;
  /** Conteúdo da mensagem do catálogo de skills (VERTAL_SKILLS_CATALOG), se houver. */
  catalogContent?: string | null;
  /** Conteúdo da mensagem de skills do Vertal Notebook (NOTEBOOK_SKILLS), se houver. */
  notebookContent?: string | null;
  /** Janela do modelo: a mensagem de skills do Vertal Notebook é achada nela pelo cabeçalho (quando notebookContent não vem). */
  window?: ReadonlyArray<{ content?: unknown }>;
  /** id do método aprendido escolhido pelo Motor Vertal de Skills (VERTAL_SKILLS_MOTOR), se houver. */
  learnedId?: string | null;
  log?: (m: string) => void;
}

/** Cabeçalho da mensagem de DADOS das skills do Vertal Notebook (notebookSkills/core.ts → SKILLS_DATA_OPEN). */
export const NOTEBOOK_SKILLS_BLOCK_OPEN = '[DADOS — skills do Vertal Notebook]';

export function notebookBlockFrom(window: ReadonlyArray<{ content?: unknown }> | undefined): string | null {
  const m = (window ?? []).find((x) => typeof x?.content === 'string' && (x.content as string).startsWith(NOTEBOOK_SKILLS_BLOCK_OPEN));
  return m ? (m.content as string) : null;
}

/** Mensagem de DADOS do Input Universal para o agente (null = nada muda). */
export async function universalInputAgentMessage(
  admin: UniversalAdmin,
  env: Env,
  userId: string | null | undefined,
  lastUserText: string,
  input: UniversalAgentInput,
): Promise<{ role: 'user'; content: string } | null> {
  try {
    if (!universalAgentAllowed(loadUniversalAgentConfig(env), userId)) return null;
    const text = String(lastUserText ?? '').trim();
    if (!text) return null;
    const adminState = admin ? await loadUniversalAdminState(admin) : NO_ADMIN_STATE;
    const plan = universalAgentPlan(text, {
      surface: input.surface,
      admin: adminState,
      skills: {
        catalogIds: catalogSkillIdsFrom(input.catalogContent),
        notebookTitles: notebookTitlesFrom(input.notebookContent ?? notebookBlockFrom(input.window)),
        learnedId: input.learnedId ?? null,
      },
    });
    const msg = universalAgentMessage(plan, { admin: adminState });
    if (msg) input.log?.(`[universal-input-agent] ${input.surface}: ${plan.steps.map((s) => `${s.capability}:${s.status}`).join(', ')}`);
    return msg;
  } catch {
    return null;
  }
}

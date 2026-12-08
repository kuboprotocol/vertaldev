// Vibe Code · continuidade do trabalho + variáveis do app (VIBE_CONTINUITY, 2026-12-07).
//
// Caso real (Laércio, 07/12 21:39–21:44, uma conversa do Vertal Chat sobre o SunkAI): "o chat que está implantando
// mais demora e perde o que está implementando". O que aconteceu, medido no banco:
//   1. Pelo Vertal Chat o Vibe Code roda sempre em "preview": os arquivos ficam PARA REVISAR (passos "diff" da
//      mensagem), não vão para o cofre. No pedido seguinte o agente lia só o cofre — os arquivos preparados na volta
//      anterior sumiam e ele refazia tudo (3 arquivos preparados 2×, depois 16 arquivos do zero).
//   2. Na terceira volta o chat abriu uma conversa NOVA do Vibe Code (op "start" sem projectId): sem projeto, o agente
//      "montou o SunkAI" do zero e o "Aplicar" gravou no projeto ativo velho do navegador.
//   3. No Vibe Code, "Aplicar" só pegava os arquivos da ÚLTIMA mensagem: os 16 da volta anterior ficaram para trás.
//
// Correções (todas com kill switch, LIGADAS por padrão por serem correção de bug):
//   - VERTAL_VIBE_STAGED_CARRY: arquivos preparados e ainda não aplicados nesta conversa entram como ponto de partida
//     do próximo pedido (o agente lê/edita a versão preparada) e voltam na entrega — nada some até o Dev aplicar ou
//     pedir para descartar. Como a última mensagem passa a trazer tudo, o "Aplicar" grava o conjunto inteiro.
//   - VERTAL_CHAT_HANDOFF_REUSE: pedido do Vertal Chat sem conversa, vindo da MESMA conversa do chat que já delegou
//     para um projeto, continua naquela conversa do Vibe Code (mesmo projeto), salvo pedido de app novo.
//   - VERTAL_VIBE_ENV_WIRING: quando o código entregue lê variáveis públicas (VITE_/NEXT_PUBLIC_/…) não declaradas,
//     o agente também entrega `.env.example` com elas (sem valor) e diz o que falta; regra no prompt (mensagem
//     separada) pede código que não quebra sem elas. O Preview usa Cofre/.env e substitutos só no Preview.
//   "false"/"off"/"0"/"no"/"não" no secret avulso ou dentro de VERTAL_GPU_CONFIG desliga cada um.
//
// Módulo PURO (sem Deno, sem rede). Teste: src/test/vibe-continuity.test.ts.

type Env = Record<string, string | undefined>;
const OFF = /^(0|false|off|no|n[ãa]o|disabled?)$/i;

export type ContinuityFlag = "VERTAL_VIBE_STAGED_CARRY" | "VERTAL_CHAT_HANDOFF_REUSE" | "VERTAL_VIBE_ENV_WIRING";

/** Kill switch ligado por padrão. O secret avulso vence a chave do VERTAL_GPU_CONFIG. */
export function vibeContinuityEnabled(env: Env | null | undefined, flag: ContinuityFlag): boolean {
  try {
    const e = env ?? {};
    const direct = String(e[flag] ?? "").trim();
    if (direct) return !OFF.test(direct);
    const raw = String(e.VERTAL_GPU_CONFIG ?? "").trim();
    if (!raw) return true;
    const cfg = JSON.parse(raw) as Record<string, unknown>;
    const v = cfg && typeof cfg === "object" ? cfg[flag] : undefined;
    if (v === false) return false;
    if (typeof v === "string" && OFF.test(v.trim())) return false;
    return true;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Arquivos preparados (PARA REVISAR) que ainda não foram aplicados
// ---------------------------------------------------------------------------

export interface StoredStep {
  kind?: string;
  status?: string;
  path?: string;
  proposedContent?: unknown;
  detail?: unknown;
}
export interface StoredTurn {
  role: string;
  content?: string | null;
  steps?: StoredStep[] | null;
}
export interface CarriedFile {
  content: string;
  reason?: string;
}

/** Igual ao MAX_STEP_CONTENT do vibe-code-agent: conteúdo guardado com esse tamanho pode ter sido cortado. */
export const STEP_CONTENT_CAP = 60000;
export const CARRY_MAX_FILES = 40;
export const CARRY_MAX_BYTES = 600_000;

/** "descarta", "joga fora", "recomeça do zero", "discard", "start over" → o Dev não quer o que estava preparado. */
export function wantsDiscardStaged(prompt: string | null | undefined): boolean {
  return /(descart\w*|jog\w+ fora|desfa[zç]\w*|ignor\w+ (?:as|os|o|a) (?:mudan[çc]as|altera[çc][õo]es|arquivos)|(?:re)?come[çc]\w* do zero|apag\w+ (?:as|os) (?:mudan[çc]as|altera[çc][õo]es)|\bdiscard\b|throw (?:it|them) away|start over|from scratch|desechar|empez\w+ de cero)/i.test(String(prompt ?? ""));
}

/**
 * Arquivos preparados nesta conversa e ainda não aplicados, do mais antigo para o mais novo: cada "diff" de sucesso
 * prepara o arquivo; um "commit" do mesmo caminho (Aplicar) tira da lista; um pedido do Dev para descartar zera.
 * Conteúdo possivelmente cortado (no limite de STEP_CONTENT_CAP) fica de fora — nunca reaproveitar arquivo pela metade.
 */
export function stagedCarryFromTurns(turns: StoredTurn[], opts: { maxFiles?: number; maxBytes?: number } = {}): Map<string, CarriedFile> {
  const pending = new Map<string, CarriedFile>();
  for (const t of turns ?? []) {
    if (!t) continue;
    if (t.role === "user") {
      if (wantsDiscardStaged(t.content)) pending.clear();
      continue;
    }
    for (const s of t.steps ?? []) {
      if (!s || typeof s.path !== "string" || !s.path) continue;
      if (s.kind === "commit") {
        pending.delete(s.path);
        continue;
      }
      if (s.kind !== "diff" || s.status === "failed" || typeof s.proposedContent !== "string") continue;
      pending.delete(s.path); // reinsere no fim (o mais novo vence e fica por último)
      if (s.proposedContent.length >= STEP_CONTENT_CAP) continue;
      pending.set(s.path, { content: s.proposedContent, reason: typeof s.detail === "string" ? s.detail : undefined });
    }
  }
  const maxFiles = opts.maxFiles ?? CARRY_MAX_FILES;
  const maxBytes = opts.maxBytes ?? CARRY_MAX_BYTES;
  const newestFirst = [...pending.entries()].slice(-maxFiles).reverse();
  const keep: Array<[string, CarriedFile]> = [];
  let bytes = 0;
  for (const [p, f] of newestFirst) {
    if (bytes + f.content.length > maxBytes) continue;
    bytes += f.content.length;
    keep.push([p, f]);
  }
  return new Map(keep.reverse());
}

/** Bloco do pedido para o agente: os arquivos preparados contam como estado atual do projeto. */
export function stagedCarryPromptBlock(paths: string[]): string {
  if (!paths.length) return "";
  return `\n\nArquivos que você JÁ preparou nesta conversa e o Dev ainda não aplicou (contam como o estado atual; leia com read_file e continue deles, não recrie do zero):\n${paths.join("\n")}`;
}

// ---------------------------------------------------------------------------
// Chat → Vibe Code: continuar na conversa que o chat já abriu
// ---------------------------------------------------------------------------

export interface HandoffConversationRow {
  id: string;
  project_id: string | null;
  updated_at?: string | null;
  agent_state?: { handoff?: { chatConversationId?: string; origin?: string } } | null;
}

export const HANDOFF_REUSE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * Conversa do Vibe Code que esta conversa do chat já usou (mais recente, com projeto, nas últimas 12 h).
 * `isNewApp`/`refersTo` vêm de vibeFreshProject (pedido de app novo que não cita o projeto → não reaproveita).
 */
export function pickHandoffConversation(
  rows: HandoffConversationRow[],
  input: { chatConversationId: string; prompt: string; now?: number; isNewApp: (p: string) => boolean; refersTo: (p: string, title: string) => boolean; projectTitle?: (projectId: string) => string },
): HandoffConversationRow | null {
  const now = input.now ?? Date.now();
  const mine = (rows ?? [])
    .filter((r) => r && r.agent_state?.handoff?.chatConversationId === input.chatConversationId && r.agent_state?.handoff?.origin === "vertal_chat")
    .filter((r) => !r.updated_at || now - Date.parse(r.updated_at) <= HANDOFF_REUSE_MAX_AGE_MS)
    .sort((a, b) => Date.parse(b.updated_at ?? "0") - Date.parse(a.updated_at ?? "0"));
  const best = mine.find((r) => r.project_id) ?? null;
  if (!best) return null;
  if (input.isNewApp(input.prompt) && !input.refersTo(input.prompt, input.projectTitle?.(best.project_id!) ?? "")) return null;
  return best;
}

// ---------------------------------------------------------------------------
// Variáveis públicas e rotas de servidor no código entregue
// ---------------------------------------------------------------------------

export const PUBLIC_ENV_RE = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|EXPO_PUBLIC_|GATSBY_)[A-Z0-9_]+$/;
const SERVER_PATH_RE = /^(supabase\/functions|functions|netlify\/functions|api|server|backend|pages\/api|src\/pages\/api|app\/api|src\/app\/api|src\/server)\//;

export function isServerFile(path: string): boolean {
  const p = path.replace(/^\.?\/+/, "");
  return SERVER_PATH_RE.test(p) || /(^|\/)route\.(m?[jt]s)$/.test(p) || /^(server|app\.server|index\.server)\.(m?[jt]s)$/.test(p);
}

/** Variáveis públicas lidas pelo código do navegador. */
export function publicEnvNamesIn(files: Array<{ path: string; content: string }>): string[] {
  const names = new Set<string>();
  const res = [/import\.meta\.env\.([A-Z][A-Z0-9_]+)/g, /process\.env\.([A-Z][A-Z0-9_]+)/g, /import\.meta\.env\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/g];
  for (const f of files) {
    if (!/\.(m?[jt]sx?|vue|svelte|html?)$/i.test(f.path) || isServerFile(f.path)) continue;
    for (const re of res) for (const m of f.content.matchAll(re)) if (PUBLIC_ENV_RE.test(m[1])) names.add(m[1]);
  }
  return [...names].sort();
}

/** Nomes já declarados em qualquer .env* do projeto (inclui .env.example). */
export function declaredEnvNames(files: Array<{ path: string; content: string }>): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    if (!/(^|\/)\.env(\.[\w.-]+)?$/.test(f.path)) continue;
    for (const line of f.content.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line);
      if (m) out.add(m[1]);
    }
  }
  return out;
}

/**
 * `.env.example` com as variáveis públicas que o código lê e que o projeto ainda não declara (null = nada a fazer).
 * Sem valores: quem tem o valor é o Dev (Cofre de segredos / .env). Preserva o que já existe no arquivo.
 */
export function envExampleFor(files: Array<{ path: string; content: string }>, existingExample: string | null): { content: string; added: string[] } | null {
  const used = publicEnvNamesIn(files);
  if (!used.length) return null;
  const declared = declaredEnvNames([...files, { path: ".env.example", content: existingExample ?? "" }]);
  const missing = used.filter((n) => !declared.has(n));
  if (!missing.length) return null;
  const base = (existingExample ?? "").replace(/\s*$/, "");
  const header = base ? "" : "# Variáveis públicas do app (vão para o navegador). Preencha em .env ou no Cofre de segredos do Vertal Dev.\n# Nunca coloque aqui chave secreta de servidor (service role, chave de API privada).\n";
  return { content: `${base ? `${base}\n` : ""}${header}${missing.map((n) => `${n}=`).join("\n")}\n`, added: missing };
}

/** Regra curta para o agente (código que não quebra sem as variáveis, rotas de servidor honestas). */
export const ENV_WIRING_PROMPT = `Variáveis e servidor: se o código lê variáveis públicas (import.meta.env.VITE_*, process.env.NEXT_PUBLIC_*), declare cada uma em .env.example (sem valor) e escreva o código para não quebrar quando faltar (ex.: só crie o cliente Supabase/Firebase se a URL e a chave existirem; senão mostre um aviso na tela). Chave secreta de servidor nunca vai para variável pública. Rota de servidor (supabase/functions, api/) roda só no servidor: o front trata a falha da chamada com mensagem clara.`;

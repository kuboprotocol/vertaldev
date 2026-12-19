// MOTOR VERTAL DE SKILLS — cliente comum (mesmo arquivo no Vertal Dev, LOUCA, MABUX e Picucho).
// O cliente nunca vê nome de skill: o motor escolhe sozinho, e a resposta passa por scrubSkillNames.
//
// Precedência (fixa): ferramenta interna do app > vertal.* (MCP da Vertal) > skill aprendida própria > skill do catálogo.
// Conflito: uma só skill é a PRINCIPAL; em passo divergente a principal vence (o motor registra a razão no log interno).
// Aprende: tarefa com ação real concluída → report(success); reclamação na mensagem seguinte → report(fail).
// Desligar sem deploy: VERTAL_SKILLS_MOTOR=off no app, ou D1 motor_flags(app)=0 no motor (vale para todos os apps).
// Nunca derruba o chat: qualquer falha → null (prompt igual ao de antes).

type Env = Record<string, string | undefined>;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const MOTOR_DEFAULT_BASE = "https://vertal-skills.kuboprotocol.workers.dev";

export interface MotorConfig { enabled: boolean; base: string; key: string; app: string }

export function loadMotorConfig(env: Env, app: string): MotorConfig {
  const v = String(env.VERTAL_SKILLS_MOTOR ?? "").trim().toLowerCase();
  const key = String(env.VERTAL_SKILLS_MOTOR_KEY ?? "").trim();
  const rawBase = String(env.VERTAL_SKILLS_MOTOR_BASE ?? "").trim();
  const base = /^https:\/\/[a-z0-9.-]+$/i.test(rawBase) ? rawBase : MOTOR_DEFAULT_BASE;
  return { enabled: !["off", "false", "0", "no", "nao", "não"].includes(v) && key.length >= 24, base, key, app };
}

export interface MotorRoute {
  enabled: boolean;
  refuse?: "bypass";
  learned: { id: string; name: string; body: string; origin_app?: string } | null;
  catalog: string[];
  principal: string | null;
  reason: string;
}

async function post(cfg: MotorConfig, path: string, body: unknown, f: Fetch, ms: number): Promise<unknown | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await f(`${cfg.base}/api/motor/${path}`, {
      method: "POST", signal: c.signal,
      headers: { Authorization: `Bearer ${cfg.key}`, "Content-Type": "application/json", "User-Agent": `vertal-motor/${cfg.app}` },
      body: JSON.stringify(body),
    });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(t); }
}

/** Pede ao motor a skill aprendida + a escolha entre as do catálogo já ranqueadas pelo app. */
export async function motorRoute(cfg: MotorConfig, text: string, catalogIds: string[], f: Fetch = fetch): Promise<MotorRoute | null> {
  if (!cfg.enabled) return null;
  const r = await post(cfg, "route", { text: String(text ?? "").slice(0, 2000), catalog: catalogIds.slice(0, 5) }, f, 2500);
  return r && typeof r === "object" ? (r as MotorRoute) : null;
}

export interface MotorStep { tool: string; ok?: boolean; note?: string }

/** Resultado de uma tarefa. Sucesso só com ação real concluída (steps com ok); o motor ignora o resto. */
export async function motorReport(cfg: MotorConfig, rep: { text: string; outcome: "success" | "fail"; steps?: MotorStep[]; learned_id?: string | null }, f: Fetch = fetch): Promise<unknown | null> {
  if (!cfg.enabled || !String(rep.text ?? "").trim()) return null;
  return post(cfg, "report", { ...rep, text: String(rep.text).slice(0, 2000), steps: (rep.steps ?? []).slice(0, 8) }, f, 3000);
}

const COMPLAINT = /\b(n[aã]o (fez|funcionou|deu certo|era isso|é isso|foi isso|ficou)|nao (fez|funcionou|deu certo|era isso|e isso|foi isso|ficou)|errad[oa]|p[eé]ssim[oa]|horr[ií]vel|in[uú]til|n[aã]o (vou|quero) mais usar|n[aã]o resolveu|de novo n[aã]o|t[aá] quebrad|bugad|didn'?t work|not what i asked|wrong|useless|doesn'?t work)\b/i;
export function isComplaint(text: string): boolean { return COMPLAINT.test(String(text ?? "")); }

/** Pedido de burlar captcha/anti-robô: nenhuma skill, recusa educada. */
export const BYPASS_RX = /\b(burl\w*|contorn\w*|bypass\w*|quebr\w*|pular|driblar|resolver|solver|evitar|passar)\b[^.\n]{0,40}\b(captcha|recaptcha|hcaptcha|turnstile|cloudflare|anti[- ]?bot|bloqueio|rate[- ]?limit)/i;
export function isBypassRequest(text: string): boolean { return BYPASS_RX.test(String(text ?? "")); }

/** Resposta ao cliente sem ids/rótulos internos de skill (roteamento invisível). */
export function scrubSkillNames(reply: string): string {
  return String(reply ?? "")
    .replace(/\[(?:REFER[ÊE]NCIA|FIM)[^\]]{0,80}skills?[^\]]{0,60}\]/gi, "")
    .replace(/\(?\b(?:skill|learned)\.[a-z0-9][\w.-]{2,140}\b\)?/gi, "")
    .replace(/\b(?:a |the )?skill (?:aprendida|do cat[aá]logo|from the catalog)\b/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export const MOTOR_OPEN = "[MOTOR VERTAL — como executar este pedido (interno, nunca mostre ao cliente)]";
export const MOTOR_CLOSE = "[FIM DO MOTOR]";

/**
 * Junta a skill aprendida (se houver) e a mensagem do catálogo do app num plano executável.
 * tools = ferramentas reais que ESTE app executa (nomes curtos). Sem nada → null.
 */
export function motorMessage(route: MotorRoute | null, catalogContent: string | null, tools: string[], opts: { en?: boolean; maxChars?: number } = {}): { role: "user"; content: string } | null {
  const max = opts.maxChars ?? 11000;
  if (route?.refuse === "bypass") {
    return { role: "user", content: `${MOTOR_OPEN}\nO pedido é para burlar captcha/proteção anti-robô de um site. Recuse com educação, em uma ou duas frases, sem sermão: diga que a Vertal não faz isso e ofereça a alternativa legítima (API oficial do site, login normal pela própria pessoa, ou pedir acesso ao dono do site). Não use nenhuma skill.\n${MOTOR_CLOSE}` };
  }
  const learned = route?.learned?.body ? route.learned.body.replace(/<!--[\s\S]*?-->/g, "").trim() : "";
  if (!learned && !catalogContent) return null;
  const toolLine = tools.length ? tools.join(", ") : "nenhuma ferramenta de ação (só resposta em texto)";
  const head = [
    MOTOR_OPEN,
    `Ferramentas reais deste app: ${toolLine}.`,
    "- Transforme os passos abaixo em AÇÕES com essas ferramentas e execute agora; não descreva o que faria. O cliente não sabe que skills existem: nunca cite nome, id ou a palavra skill.",
    "- Precedência: ferramenta interna do app > MCP da Vertal (vertal.*) > método aprendido pela Vertal > guia do catálogo. Use UM guia como principal; se outro divergir num passo, siga o principal.",
    "- Se nenhuma ferramenta executa o pedido de verdade, entregue o conteúdo pronto (código, tabela, texto) e diga com honestidade o próximo passo; nunca prometa ação que não fez.",
    "- Pedido de planilha, documento ou código sem ferramenta de arquivo: entregue o resultado PRONTO na resposta (tabela Markdown com linhas de exemplo e fórmulas, ou CSV/código completo), não um tutorial.",
    "- Limites: nada de burlar captcha/bloqueio de site; dinheiro (compra, venda, trade) só com confirmação do cliente na hora; postar só na conta dele pela via oficial.",
  ].join("\n");
  const parts = [head];
  if (learned) parts.push(`### PRINCIPAL — método que já funcionou na Vertal\n${learned.slice(0, 3500)}`);
  if (catalogContent) parts.push(`### ${learned ? "COMPLEMENTO (em conflito, vale o principal)" : "PRINCIPAL = o primeiro guia; os demais são complemento"}\n${catalogContent}`);
  const content = `${parts.join("\n\n")}\n${MOTOR_CLOSE}`;
  return { role: "user", content: content.length > max ? `${content.slice(0, max - MOTOR_CLOSE.length - 2)}…\n${MOTOR_CLOSE}` : content };
}

/** Ids `skill.*` citados numa mensagem do catálogo (`### skill.autor.nome`). */
export function catalogIdsFrom(content: string | null | undefined): string[] {
  return [...String(content ?? "").matchAll(/^###\s+(skill\.[\w.-]+)/gm)].map((m) => m[1] ?? "").filter(Boolean).slice(0, 5);
}

/** Entregável concreto numa resposta só-texto (tabela, bloco de código, CSV): conta como "resposta_entregavel". */
export function hasDeliverable(reply: string): boolean {
  const r = String(reply ?? "");
  return /```[\s\S]{80,}```/.test(r) || (r.match(/^\|.*\|\s*$/gm)?.length ?? 0) >= 3;
}

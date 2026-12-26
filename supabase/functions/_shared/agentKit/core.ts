// Vertal Agent Kit · núcleo (lógica pura: sem Deno, sem rede; roda no Deno e no Vitest).
//
// Pedido do Laércio (09/12/2026): "Que o Vibe Code e o chat do Vertal Dev consigam criar agentes de IA como o Picucho
// com facilidade usando as nossas ferramentas." O kit transforma "crie um agente que…" em um app de agente pronto:
// cartões de escolha (o que faz, ferramentas, quando roda, aprovações) → app + agent.json → GitMoon → Vertal.app Pages
// → vigília no Agendador. Aditivo e DESLIGADO por padrão.
//
// Interruptores (dentro do VERTAL_GPU_CONFIG; o projeto está no limite de segredos; um segredo avulso com o mesmo nome vence):
//   VERTAL_AGENT_KIT_ENABLED     "true" liga a ação agent_kit (padrão: desligado → 404)
//   VERTAL_AGENT_KIT_USER_IDS    ids separados por vírgula. Vazio/ausente = NINGUÉM. "*" = todos (decisão do Laércio)
//   VERTAL_AGENT_KIT_PAGES_KEY   chave vt_ do Vertal.app Pages usada para publicar (sem ela, o agente é criado e guardado
//                                no GitMoon, e a publicação volta "pages_not_configured")
//   VERTAL_AGENT_KIT_PAGES_URL   base da API do Pages (padrão https://vertal.app)
//
// Nada aqui cobra créditos: preço por agente é decisão aberta dele.

export type AgentKitEnv = Record<string, string | undefined>;

const KIT_KEY = /^VERTAL_AGENT_KIT_[A-Z0-9_]+$/;
export const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Expande só as chaves VERTAL_AGENT_KIT_* de dentro do VERTAL_GPU_CONFIG (o resto do ambiente fica igual). */
export function expandAgentKitEnv(env: AgentKitEnv): AgentKitEnv {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return env;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: AgentKitEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!KIT_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Agent Kit liberado para este usuário? Exige ENABLED + id na lista (ou "*"). Falha fechada. */
export function isAgentKitEnabled(env: AgentKitEnv, userId: string | null | undefined): boolean {
  if (!truthy(env.VERTAL_AGENT_KIT_ENABLED) || !userId) return false;
  const ids = idList(env.VERTAL_AGENT_KIT_USER_IDS);
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}

// ---------------------------------------------------------------------------------------------------------------------
// Catálogo: só ferramentas Vertal.

export type AgentToolId = "web" | "navigator" | "fluxos" | "ai" | "voice" | "image" | "pay";

export interface AgentTool { id: AgentToolId; label: string; hint: string; runRule: string }

export const AGENT_TOOLS: AgentTool[] = [
  { id: "web", label: "Busca e leitura na web", hint: "Pesquisa e lê páginas públicas a cada rodada.", runRule: "Use a busca e a leitura de páginas da Vertal para ter dados reais e cite a fonte (link) de cada número." },
  { id: "navigator", label: "Navegador Vertal", hint: "Abre sites que pedem login, com o seu login seguro.", runRule: "Se precisar de um site com login, use o Navegador Vertal; nunca envie formulário sem aprovação." },
  { id: "fluxos", label: "Conectores do Vertal Fluxos", hint: "Lê dados dos apps que você conectou.", runRule: "Pode ler dados dos apps conectados no Vertal Fluxos; qualquer mudança nesses apps pede aprovação." },
  { id: "ai", label: "Vertal AI", hint: "O cérebro do agente: resume, compara e decide.", runRule: "Resuma em linguagem simples e diga o que mudou desde a última rodada." },
  { id: "voice", label: "Voz Vertal", hint: "Lê o resultado em voz alta no Vertal Chat.", runRule: "Escreva o resumo final em até 3 frases curtas, fáceis de ouvir." },
  { id: "image", label: "Vertal Imagem", hint: "Cria imagens quando o agente precisar.", runRule: "Se uma imagem ajudar, descreva-a em uma linha para o Vertal Imagem gerar." },
  { id: "pay", label: "Agent Pay (com aprovação)", hint: "Prepara uma compra e só paga depois do seu Aprovar.", runRule: "Nunca compre sozinho: prepare o pedido e peça aprovação no cartão do Agent Pay (limite do Agent Pay vale)." },
];
export const TOOL_IDS = AGENT_TOOLS.map((t) => t.id);

export interface ScheduleChoice { id: string; label: string; when: string | null }
export const SCHEDULE_CHOICES: ScheduleChoice[] = [
  { id: "daily8", label: "Todo dia às 8h", when: "todo dia às 8h" },
  { id: "every6h", label: "A cada 6 horas", when: "a cada 6 horas" },
  { id: "weekly", label: "Toda segunda às 8h", when: "toda segunda às 8h" },
  { id: "manual", label: "Só quando eu pedir", when: null },
];

export type ApprovalMode = "ask" | "report";
export const APPROVAL_CHOICES: Array<{ id: ApprovalMode; label: string; rule: string }> = [
  { id: "ask", label: "Perguntar antes de enviar, publicar ou comprar", rule: "Antes de enviar, publicar, comprar ou mudar qualquer coisa, pare e peça aprovação no Vertal Chat." },
  { id: "report", label: "Só pesquisar e relatar, nunca agir", rule: "Só pesquise e relate. Nunca envie, publique, compre ou mude nada." },
];

export type AgentTemplateId = "watcher" | "research" | "leads" | "news" | "picucho" | "custom";
export interface AgentTemplate { id: AgentTemplateId; label: string; tools: AgentToolId[]; schedule: string; inputs: AgentInput[]; goal: string; runPrompt: string }
export interface AgentInput { key: string; label: string; value: string; placeholder?: string }

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "watcher", label: "Vigia de preço", tools: ["web", "ai"], schedule: "daily8",
    inputs: [{ key: "produto", label: "Produto", value: "", placeholder: "ex.: iPhone 15 128 GB" }, { key: "preco_alvo", label: "Me avise abaixo de (R$)", value: "", placeholder: "ex.: 3500" }],
    goal: "Vigia o preço de um produto nas lojas e avisa quando cair.",
    runPrompt: "Verifique o preço atual de {produto} nas lojas brasileiras conhecidas. Diga o menor preço, a loja e o link, e se caiu desde a última verificação. Se estiver abaixo de R$ {preco_alvo}, comece a resposta com \"ALERTA:\".",
  },
  {
    id: "news", label: "Resumo de notícias", tools: ["web", "ai"], schedule: "daily8",
    inputs: [{ key: "tema", label: "Tema", value: "", placeholder: "ex.: inteligência artificial no Brasil" }],
    goal: "Resume as notícias mais importantes de um tema.",
    runPrompt: "Resuma as 5 notícias mais importantes das últimas 24 horas sobre {tema}, com a fonte de cada uma.",
  },
  {
    id: "leads", label: "Caçador de clientes", tools: ["web", "fluxos", "ai"], schedule: "weekly",
    inputs: [{ key: "nicho", label: "Nicho", value: "", placeholder: "ex.: padarias" }, { key: "cidade", label: "Cidade", value: "", placeholder: "ex.: São Paulo" }],
    goal: "Encontra empresas de um nicho que podem virar clientes.",
    runPrompt: "Encontre empresas de {nicho} em {cidade} sem site ou com site fraco. Liste nome, bairro e telefone público. Não envie mensagem a ninguém.",
  },
  {
    id: "research", label: "Pesquisador", tools: ["web", "ai"], schedule: "weekly",
    inputs: [{ key: "assunto", label: "Assunto", value: "", placeholder: "ex.: concorrentes do meu app" }],
    goal: "Pesquisa um assunto e entrega um resumo com fontes.",
    runPrompt: "Pesquise {assunto} e entregue um resumo curto com o que mudou, 3 pontos principais e as fontes.",
  },
  {
    id: "picucho", label: "Assistente pessoal (como o Picucho)", tools: ["web", "fluxos", "ai", "voice"], schedule: "daily8",
    inputs: [{ key: "foco", label: "O que ele acompanha para você", value: "", placeholder: "ex.: minha agenda, preços e notícias de tecnologia" }],
    goal: "Assistente pessoal que acompanha o que importa para você e avisa todo dia.",
    runPrompt: "Faça o resumo do dia sobre {foco}: o que mudou, o que precisa da minha atenção hoje e uma sugestão de próximo passo. Nunca envie nem compre nada sem aprovação.",
  },
  {
    id: "custom", label: "Agente sob medida", tools: ["web", "ai"], schedule: "daily8",
    inputs: [],
    goal: "",
    runPrompt: "",
  },
];

export const templateById = (id: string | null | undefined): AgentTemplate =>
  AGENT_TEMPLATES.find((t) => t.id === id) ?? AGENT_TEMPLATES[AGENT_TEMPLATES.length - 1];

// ---------------------------------------------------------------------------------------------------------------------
// Intenção: "crie um agente que…" (Vertal Chat e Vibe Code). Só o pedido explícito de CRIAR um agente.

const INTENT = /\b(cri[ae]r?|cria|fa[çc]a|fazer|mont[ae]r?|quero|preciso\s+de|gere|gerar|build|create|make)\b[^.?!\n]{0,40}?\b(um|uma|meu|o|an?|my)?\s*(agente|agent)\b(?!\s+(de\s+)?(pagamento|imobili[aá]rio|de\s+viagens?|comercial|de\s+seguros?|secreto))/i;

export function isAgentIntent(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t || t.length > 2000 || t.startsWith("/")) return false;
  return INTENT.test(t);
}

/** Template mais provável para o pedido (sem modelo). */
export function guessTemplate(text: string): AgentTemplateId {
  const t = (text ?? "").toLowerCase();
  if (/pre[çc]o|promo[çc][aã]o|desconto|price|barato|baixar|caiu/.test(t)) return "watcher";
  if (/not[ií]cia|news|manchete/.test(t)) return "news";
  if (/lead|client|prospec|empresas?/.test(t)) return "leads";
  if (/picucho|assistente pessoal|meu dia|resumo do dia/.test(t)) return "picucho";
  if (/pesquis|research|estud|concorr/.test(t)) return "research";
  return "custom";
}

// ---------------------------------------------------------------------------------------------------------------------
// Especificação do agente (o que vai no agent.json).

export interface AgentSpec {
  v: 1;
  id: string;
  name: string;
  slug: string;
  goal: string;
  template: AgentTemplateId;
  inputs: AgentInput[];
  tools: AgentToolId[];
  connectors: string[];
  schedule: string; // id de SCHEDULE_CHOICES
  approvals: ApprovalMode;
  runPrompt: string;
  lang: string;
  createdAt: string;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function slugify(s: string, max = 40): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/g, "");
}

/** Normaliza o que veio do cliente/modelo. Nunca confia em nada: listas fechadas, tamanhos máximos. */
export function normalizeSpec(raw: unknown, opts: { id: string; now: string; prompt?: string }): AgentSpec {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const tpl = templateById(str(r.template, 20) || guessTemplate(opts.prompt ?? ""));
  const tools = (Array.isArray(r.tools) ? r.tools : tpl.tools)
    .map((t) => str(t, 20)).filter((t): t is AgentToolId => (TOOL_IDS as string[]).includes(t));
  const uniqTools = [...new Set(tools.length ? tools : tpl.tools)];
  const inputsRaw = Array.isArray(r.inputs) ? r.inputs : tpl.inputs;
  const inputs = inputsRaw.slice(0, 6).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return { key: slugify(str(o.key, 30), 30).replace(/-/g, "_"), label: str(o.label, 60), value: str(o.value, 300), placeholder: str(o.placeholder, 80) || undefined };
  }).filter((x) => x.key && x.label);
  const schedule = SCHEDULE_CHOICES.some((c) => c.id === r.schedule) ? String(r.schedule) : tpl.schedule;
  const approvals: ApprovalMode = r.approvals === "report" ? "report" : "ask";
  const name = str(r.name, 60) || tpl.label;
  const goal = str(r.goal, 400) || tpl.goal || str(opts.prompt, 400);
  const runPrompt = (typeof r.runPrompt === "string" ? r.runPrompt.trim().slice(0, 1800) : "") || tpl.runPrompt || goal;
  const connectors = (Array.isArray(r.connectors) ? r.connectors : []).map((c) => slugify(str(c, 40))).filter(Boolean).slice(0, 8);
  const lang = /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(str(r.lang, 10)) ? str(r.lang, 10) : "pt-BR";
  return {
    v: 1, id: opts.id, name, slug: `${slugify(name, 32) || "agente"}-${opts.id.replace(/-/g, "").slice(0, 6)}`,
    goal, template: tpl.id, inputs, tools: uniqTools, connectors: [...new Set(connectors)], schedule, approvals, runPrompt, lang,
    createdAt: opts.now,
  };
}

/** Preenche {chave} do prompt com os valores dos campos. Campo vazio fica como "(não informado)". */
export function fillInputs(text: string, inputs: AgentInput[]): string {
  return (text ?? "").replace(/\{([a-z0-9_]{1,30})\}/g, (_, k) => {
    const v = inputs.find((i) => i.key === k)?.value?.trim();
    return v || "(não informado)";
  });
}

/** Campos obrigatórios ainda vazios (o kit pergunta antes de criar). */
export function missingInputs(spec: Pick<AgentSpec, "inputs" | "runPrompt">): AgentInput[] {
  return spec.inputs.filter((i) => !i.value.trim() && spec.runPrompt.includes(`{${i.key}}`));
}

/** Prompt de cada rodada da vigília: tarefa + ferramentas permitidas + regra de aprovação. Nunca envia nem compra sozinho. */
export function vigiliaPrompt(spec: AgentSpec): string {
  const rules = AGENT_TOOLS.filter((t) => spec.tools.includes(t.id)).map((t) => `- ${t.runRule}`);
  const approval = APPROVAL_CHOICES.find((a) => a.id === spec.approvals)!.rule;
  const con = spec.connectors.length ? `\nApps conectados que pode ler: ${spec.connectors.join(", ")}.` : "";
  return [
    `Você é o agente "${spec.name}". Objetivo: ${spec.goal}`,
    "",
    `Tarefa desta rodada: ${fillInputs(spec.runPrompt, spec.inputs)}`,
    "",
    "Ferramentas Vertal permitidas:",
    ...rules,
    con.trim() ? con.trim() : "",
    "",
    `Regra de aprovação: ${approval}`,
    "Responda no idioma do pedido, curto, com links das fontes.",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").slice(0, 1990);
}

export const VIGILIA_TITLE_PREFIX = "Agente · ";
export function scheduleWhen(spec: Pick<AgentSpec, "schedule">): string | null {
  return SCHEDULE_CHOICES.find((c) => c.id === spec.schedule)?.when ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Prompt do plano (o modelo só preenche o rascunho; quem escolhe é a pessoa, nos cartões).

export function planPrompt(opts: { lang: string | null; connectors: string[] }): string {
  return [
    "Você monta o rascunho de um agente de IA no Vertal Agent Kit. Responda SÓ com JSON, sem texto fora dele.",
    "Formato:",
    '{"name":"nome curto (2-4 palavras)","goal":"o que o agente faz, 1 frase","template":"watcher|news|leads|research|picucho|custom",',
    '"inputs":[{"key":"snake_case","label":"rótulo curto","value":"valor tirado do pedido ou vazio","placeholder":"exemplo"}],',
    '"tools":["web","navigator","fluxos","ai","voice","image","pay"],"connectors":["slug de app do Vertal Fluxos, se o pedido citar"],',
    '"schedule":"daily8|every6h|weekly|manual","runPrompt":"instrução de cada rodada usando {key} dos inputs"}',
    "Regras: use só ferramentas que o pedido precisa; \"pay\" só se o pedido falar em comprar/pagar; \"navigator\" só se precisar de site com login.",
    "No máximo 3 inputs. Preencha value com o que o pedido já disser (produto, cidade, valor). runPrompt nunca manda enviar, publicar ou comprar sem aprovação.",
    opts.connectors.length ? `Apps do Vertal Fluxos conhecidos (use os slugs): ${opts.connectors.slice(0, 40).join(", ")}.` : "",
    `Idioma dos textos: ${opts.lang ?? "pt-BR"}.`,
  ].filter(Boolean).join("\n");
}

// ---------------------------------------------------------------------------------------------------------------------
// App do agente (um arquivo; modelo "starter" no estilo Picucho, regra Hallmark: nada com cara de IA).

const esc = (s: string) => (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
/** JSON seguro dentro de <script type="application/json">. */
export const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

export interface AgentLinks { runUrl: string; vibeUrl: string; pageUrl: string | null }

export function agentRunUrl(origin: string, spec: Pick<AgentSpec, "id">) {
  return `${origin.replace(/\/$/, "")}/agentes?agent=${encodeURIComponent(spec.id)}`;
}

export function renderAgentApp(spec: AgentSpec, links: AgentLinks): string {
  const tools = AGENT_TOOLS.filter((t) => spec.tools.includes(t.id));
  const when = SCHEDULE_CHOICES.find((c) => c.id === spec.schedule)?.label ?? "";
  const approval = APPROVAL_CHOICES.find((a) => a.id === spec.approvals)!.label;
  const inputs = spec.inputs.filter((i) => i.value.trim());
  return `<!doctype html>
<html lang="${esc(spec.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(spec.name)} | Agente Vertal</title>
<meta name="description" content="${esc(spec.goal)}">
<meta name="generator" content="Vertal Agent Kit">
<style>
:root{--bg:#0e0f11;--fg:#ececea;--mut:#9a9b97;--line:#26282c;--card:#15171a;--acc:#d9f26b}
@media (prefers-color-scheme:light){:root{--bg:#f6f5f1;--fg:#16171a;--mut:#63645f;--line:#dedcd5;--card:#fff;--acc:#3b5bdb}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Inter,sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 20px 64px}
.k{display:flex;align-items:center;gap:10px;color:var(--mut);font-size:13px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--acc)}
h1{font-size:34px;line-height:1.15;margin:14px 0 8px;letter-spacing:-.01em}
p.goal{color:var(--mut);margin:0 0 28px;font-size:17px}
section{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:16px 18px;margin:0 0 12px}
h2{font-size:13px;font-weight:600;margin:0 0 10px;color:var(--mut)}
ul{margin:0;padding:0;list-style:none}li{padding:6px 0;border-top:1px solid var(--line)}li:first-child{border-top:0}
li b{font-weight:600}li span{color:var(--mut);display:block;font-size:13px}
.row{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
a.btn{display:inline-block;padding:10px 16px;border-radius:6px;border:1px solid var(--line);color:var(--fg);text-decoration:none;font-weight:500}
a.btn.p{background:var(--fg);color:var(--bg);border-color:var(--fg)}
footer{margin-top:36px;color:var(--mut);font-size:12px}
</style>
</head>
<body>
<main>
<div class="k"><span class="dot"></span>Agente Vertal · ${esc(when)}</div>
<h1>${esc(spec.name)}</h1>
<p class="goal">${esc(spec.goal)}</p>
${inputs.length ? `<section><h2>Configuração</h2><ul>${inputs.map((i) => `<li><b>${esc(i.label)}</b><span>${esc(i.value)}</span></li>`).join("")}</ul></section>` : ""}
<section><h2>Ferramentas</h2><ul>${tools.map((t) => `<li><b>${esc(t.label)}</b><span>${esc(t.hint)}</span></li>`).join("")}</ul></section>
<section><h2>Quando roda</h2><ul><li><b>${esc(when)}</b><span>Na nuvem, com o app fechado. O resultado chega no Vertal Chat.</span></li></ul></section>
<section><h2>Aprovações</h2><ul><li><b>${esc(approval)}</b><span>Nada é enviado, publicado ou comprado sem o seu Aprovar.</span></li></ul></section>
<div class="row">
<a class="btn p" href="${esc(links.runUrl)}" rel="noopener">Abrir no Vertal Dev</a>
<a class="btn" href="${esc(links.vibeUrl)}" rel="noopener">Editar no Vibe Code</a>
</div>
<footer>Feito com o Vertal Agent Kit. Entrar com a conta Vertal mostra os resultados e o botão Rodar agora.</footer>
</main>
<script type="application/json" id="vertal-agent">${jsonForScript(spec)}</script>
</body>
</html>
`;
}

export function agentReadme(spec: AgentSpec, links: AgentLinks): string {
  const tools = AGENT_TOOLS.filter((t) => spec.tools.includes(t.id)).map((t) => `- ${t.label}: ${t.hint}`).join("\n");
  return `# ${spec.name}

${spec.goal}

Agente criado com o Vertal Agent Kit (Vertal Dev).

- Quando roda: ${SCHEDULE_CHOICES.find((c) => c.id === spec.schedule)?.label ?? ""}
- Aprovações: ${APPROVAL_CHOICES.find((a) => a.id === spec.approvals)!.label}
${links.pageUrl ? `- Página: ${links.pageUrl}\n` : ""}- Abrir: ${links.runUrl}

## Ferramentas Vertal
${tools}

## Arquivos
- \`index.html\`: o app do agente (publicado no Vertal.app)
- \`agent.json\`: a configuração (o que o Agent Kit lê para rodar)
`;
}

/** Lê o agent.json embutido no app (registro sem tabela nova: o app guardado É o registro). */
export function readEmbeddedSpec(html: string | null | undefined): AgentSpec | null {
  const m = /<script type="application\/json" id="vertal-agent">([\s\S]*?)<\/script>/.exec(html ?? "");
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]) as AgentSpec;
    return v && v.v === 1 && typeof v.id === "string" && typeof v.slug === "string" ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Vertal.app Pages: UM site por conta ("agentes-<id8>"), uma pasta por agente. Cada publicação manda todos os agentes da
// conta (o Pages troca o site inteiro de forma atômica), então nenhum agente some e a conta não gasta um site por agente.

export const pagesSiteSlug = (userId: string) => `agentes-${userId.replace(/-/g, "").slice(0, 8).toLowerCase()}`;

export function pagesPublicUrl(base: string, siteSlug: string, agentSlug?: string) {
  return `${base.replace(/\/$/, "")}/_pages/${siteSlug}/${agentSlug ? `${agentSlug}/` : ""}`;
}

export function pagesIndexHtml(agents: AgentSpec[]): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agentes Vertal</title><style>body{margin:0;background:#0e0f11;color:#ececea;font:15px/1.55 ui-sans-serif,system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:48px 20px}a{color:inherit}li{padding:10px 0;border-top:1px solid #26282c;list-style:none}ul{padding:0}span{color:#9a9b97;display:block;font-size:13px}</style></head>
<body><main><h1>Agentes</h1><ul>${agents.map((a) => `<li><a href="./${esc(a.slug)}/">${esc(a.name)}</a><span>${esc(a.goal)}</span></li>`).join("")}</ul></main></body></html>
`;
}

export function toBase64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function pagesFiles(agents: Array<{ spec: AgentSpec; html: string }>): Array<{ path: string; contentBase64: string }> {
  const files = [{ path: "index.html", contentBase64: toBase64Utf8(pagesIndexHtml(agents.map((a) => a.spec))) }];
  for (const a of agents) {
    files.push({ path: `${a.spec.slug}/index.html`, contentBase64: toBase64Utf8(a.html) });
    files.push({ path: `${a.spec.slug}/agent.json`, contentBase64: toBase64Utf8(JSON.stringify(a.spec, null, 2)) });
  }
  return files;
}

export const PROJECT_TITLE_PREFIX = "Agente · ";

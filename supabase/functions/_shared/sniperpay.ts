// Conector nativo "Maria Pay" (Pix e boleto) para apps brasileiros feitos no Vertal Dev
// (Vertal Chat, Vibe Code e VERTAL Code AI) e para a Dona Maria Pix.
//
// A Maria Pay expõe em /v2 a MESMA API v2 do conector AbacatePay (mesmos caminhos, corpos,
// respostas e webhook: secret na URL e no header, assinatura HMAC-SHA256 base64). Por isso o
// conector reaproveita o código do AbacatePay e só troca a base URL e a chave.
//
// Regras (pedido do Laércio, 2026-11-29):
//  - Cada Dev usa a PRÓPRIA chave Maria Pay, guardada cifrada (Conectores → Maria Pay, campo
//    mascarado → api_credentials + espelho no Cofre kubo_secrets). Nunca no chat, nunca no código.
//  - Sem chave: o app fica com o conector "pendente" e o cartão explica como obter a chave.
//    Nunca gerar chave falsa, nunca usar a chave da plataforma em app de cliente.
//  - Teste x produção sai do prefixo da chave (sp_test_ / sp_live_): trocar de teste para produção
//    é só colar a chave nova no mesmo campo; nenhuma linha de código muda. A UI mostra "Modo teste".
//  - Preço para o Dev: Pix R$ 0,99 e boleto R$ 3,49, cobrados só quando o pagamento é pago.
//  - Sem comparar com concorrentes; nomes de outros fornecedores fora da UI (exceto o próprio conector).
//
// Módulo PURO: sem Deno, sem DOM, sem rede. Roda nas edge functions, no front e no Vitest.
// Desligado por padrão: VERTAL_SNIPERPAY_ENABLED (segredo avulso ou chave dentro do
// VERTAL_GPU_CONFIG) + VERTAL_SNIPERPAY_USER_IDS (vazia = só o Laércio; "*" = todos).

type Env = Record<string, string | undefined>;

export const SNIPERPAY_SLUG = "sniperpay";
/** Nome PÚBLICO (decisão do Laércio, 2026-11-29 17:31): "Maria Pay". API, rotas, base URL e variáveis seguem "sniperpay" por dentro. */
export const SNIPERPAY_LABEL = "Maria Pay";
export const SNIPERPAY_DEFAULT_BASE_URL = "https://sniperpay-api-production.up.railway.app";
export const SNIPERPAY_DOCS_URL = `${SNIPERPAY_DEFAULT_BASE_URL}/docs`;
/** Rotas compatíveis com a API v2 do conector AbacatePay. */
export const SNIPERPAY_API_PATH = "/v2";
/** Nomes que o código de servidor do app lê (entregues pelo Cofre do Vertal). */
export const SNIPERPAY_SECRET_API_KEY = "SNIPERPAY_API_KEY";
export const SNIPERPAY_SECRET_BASE_URL = "SNIPERPAY_BASE_URL";
export const SNIPERPAY_SECRET_WEBHOOK = "SNIPERPAY_WEBHOOK_SECRET";
export const SNIPERPAY_VAULT_GROUP = "sniperpay";
/** Arquivos determinísticos que o conector põe no app (o agente não pode sobrescrever). */
export const SNIPERPAY_PATHS = {
  client: "src/lib/sniperpay.ts",
  server: "supabase/functions/sniperpay/index.ts",
} as const;
/**
 * Chave pública de assinatura dos webhooks (a mesma para todas as contas; publicada na documentação).
 * Prova que o corpo está intacto; quem prova a origem é o secret.
 */
export const SNIPERPAY_WEBHOOK_PUBLIC_KEY =
  "5I3sRLuE2aSbSx3PtKzAiWgfK39zN2hp8B7Jhi2xn3QUmpT14ZIaWGNXsm6upvRFoiszscwi9CntL1k3reX0DM6PPam89xz0may1j6cccdmAsd59lsec334CMusPBNcQMGajPLSnMbJO8vm7ERYauGYRB1aJjZkQLwUsYoXl72uRhApzI1l10lYR2QbH33ldJEJfCZfBsYa9KacCigrqIKMh1pUk5oU7362svTjneZskovToAXpx4RuShiBlrEfn";

/** Conta do Laércio: a única liberada quando a lista estiver vazia (falha fechada). */
export const SNIPERPAY_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;

export const SNIPERPAY_DEFAULT_FEES = { pixCents: 99, boletoCents: 349 } as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

const CFG_KEY = /^VERTAL_SNIPERPAY_[A-Z_]+$/;

/** Traz VERTAL_SNIPERPAY_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function sniperpayEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!CFG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface SniperPayConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  /** Base URL (sem barra no fim, sem /v2). */
  baseUrl: string;
  pixFeeCents: number;
  boletoFeeCents: number;
}

function cents(raw: string | undefined, def: number): number {
  const n = Number((raw ?? "").trim());
  return raw !== undefined && raw.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : def;
}

export function loadSniperPayConfig(envIn: Env): SniperPayConfig {
  const env = sniperpayEnvFrom(envIn);
  const ids = (env.VERTAL_SNIPERPAY_USER_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const base = (env.VERTAL_SNIPERPAY_BASE_URL ?? "").trim().replace(/\/+$/, "").replace(/\/v2$/, "");
  return {
    enabled: truthy(env.VERTAL_SNIPERPAY_ENABLED),
    allUsers: ids.includes("*"),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    baseUrl: /^https:\/\//i.test(base) ? base : SNIPERPAY_DEFAULT_BASE_URL,
    pixFeeCents: cents(env.VERTAL_SNIPERPAY_PIX_FEE_CENTS, SNIPERPAY_DEFAULT_FEES.pixCents),
    boletoFeeCents: cents(env.VERTAL_SNIPERPAY_BOLETO_FEE_CENTS, SNIPERPAY_DEFAULT_FEES.boletoCents),
  };
}

/** Flag ligada para esta conta? Lista vazia = só o Laércio; "*" = todos. */
export function sniperpayAllowed(cfg: SniperPayConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  if (cfg.allUsers) return true;
  const list: readonly string[] = cfg.userIds.length ? cfg.userIds : SNIPERPAY_DEFAULT_USER_IDS;
  return list.includes(userId.toLowerCase());
}

/** URL completa de uma rota v2 (ex.: "/transparents/create"). */
export function sniperpayUrl(cfg: Pick<SniperPayConfig, "baseUrl">, route: string): string {
  return `${cfg.baseUrl.replace(/\/+$/, "")}${SNIPERPAY_API_PATH}${route.startsWith("/") ? route : `/${route}`}`;
}

// ---------------------------------------------------------------------------
// Chave do Dev
// ---------------------------------------------------------------------------

export type SniperPayKeyCheck = "ok" | "empty" | "publishable" | "wrong_provider" | "unknown_format";

/** Formato da chave antes de salvar (o teste real é no servidor). sp_test_ = teste, sp_live_ = produção. */
export function checkSniperPayKey(raw: string): SniperPayKeyCheck {
  const key = String(raw ?? "").trim();
  if (!key) return "empty";
  if (/^pk_/.test(key)) return "publishable";
  if (/^(abc_|sk_|rk_)/.test(key)) return "wrong_provider";
  return /^sp_(test|live)_[A-Za-z0-9_-]{8,}$/.test(key) ? "ok" : "unknown_format";
}

export function isSniperPayTestKey(key: string): boolean {
  return /^sp_test_/.test(String(key ?? "").trim());
}

/** Modo pela dica mascarada (4 primeiros caracteres): "sp_t" = teste, "sp_l" = produção. */
export function sniperpayModeFromHint(hint: string | null | undefined): "test" | "live" | null {
  const h = String(hint ?? "");
  return /^sp_t/.test(h) ? "test" : /^sp_l/.test(h) ? "live" : null;
}

/** Mensagem curta (pt-BR) para cada problema de formato. Nunca repete a chave. */
export function sniperpayKeyProblem(check: SniperPayKeyCheck): string | null {
  switch (check) {
    case "ok":
      return null;
    case "empty":
      return "Cole a chave Maria Pay.";
    case "publishable":
      return "Essa é uma chave pública. Use a chave secreta (começa com sp_test_ ou sp_live_).";
    case "wrong_provider":
      return "Essa chave não é da Maria Pay. A chave Maria Pay começa com sp_test_ ou sp_live_.";
    default:
      return "Formato não reconhecido. A chave Maria Pay começa com sp_test_ (teste) ou sp_live_ (produção).";
  }
}

export function formatCentsBRL(c: number): string {
  const v = (Math.round(c) / 100).toFixed(2).split(".");
  return `R$ ${v[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${v[1]}`;
}

/** "Pix R$ 0,99 e boleto R$ 3,49, cobrados só quando o pagamento é pago." */
export function sniperpayPriceLine(cfg: Pick<SniperPayConfig, "pixFeeCents" | "boletoFeeCents">): string {
  return `Pix ${formatCentsBRL(cfg.pixFeeCents)} e boleto ${formatCentsBRL(cfg.boletoFeeCents)}, cobrados só quando o pagamento é pago (nada por cobrança criada, cancelada ou vencida).`;
}

/** Como o Dev consegue a chave hoje (sem autoatendimento ainda). Sem prometer prazo. */
export const SNIPERPAY_HOW_TO_GET_KEY =
  "Cada Dev usa a própria chave Maria Pay. Por enquanto a chave é liberada pela equipe Vertal (o cadastro automático ainda não está pronto): peça pelo suporte do Vertal Dev. " +
  "Quando receber, abra Conectores → Maria Pay e cole no campo mascarado: ela fica cifrada no Cofre, nunca no chat nem no código. Comece com a chave de teste (sp_test_), que não movimenta dinheiro; para cobrar de verdade, cole depois a chave de produção (sp_live_) no mesmo campo.";

// ---------------------------------------------------------------------------
// Detecção: app para o mercado brasileiro que recebe pagamento?
// ---------------------------------------------------------------------------

const BR_CITIES = [
  "são paulo", "sao paulo", "rio de janeiro", "belo horizonte", "salvador", "fortaleza", "curitiba", "recife", "porto alegre",
  "manaus", "belém", "belem", "goiânia", "goiania", "brasília", "brasilia", "campinas", "florianópolis", "florianopolis",
  "vitória", "vitoria", "natal", "joão pessoa", "joao pessoa", "maceió", "maceio", "teresina", "são luís", "sao luis",
  "cuiabá", "cuiaba", "campo grande", "aracaju", "londrina", "uberlândia", "uberlandia", "ribeirão preto", "ribeirao preto",
  "santos", "sorocaba", "joinville", "niterói", "niteroi", "guarulhos", "osasco", "juiz de fora", "feira de santana",
];
const BR_CITY_RE = new RegExp(`(^|[^\\p{L}])(${BR_CITIES.map((c) => c.replace(/ /g, "\\s+")).join("|")})(?![\\p{L}])`, "iu");

const BR_STRONG: Array<[string, RegExp]> = [
  ["pix", /\bpix\b/i],
  ["boleto", /\bboletos?\b|\bcarn[êe]\b/i],
  ["cnpj", /\bcnpj\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/i],
  ["cpf", /\bcpf\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/i],
  ["real", /R\$\s?\d|\bBRL\b|\breais\b/i],
  ["pt-BR", /\bpt[-_]br\b|\bportugu[êe]s do brasil\b|\bbrazilian portuguese\b/i],
  ["brasil", /\bbrasil\b|\bbrazil\b|\bbrasileir[oa]s?\b|\bbrazilian\b/i],
  ["mei", /\bMEI\b|\bnota fiscal\b|\bNF-?e\b|\bNFS-?e\b|\bsimples nacional\b/],
  ["cep", /\bCEP\b|\b\d{5}-\d{3}\b/],
  ["cidade", BR_CITY_RE],
];

const PT_WORDS = /(^|[^\p{L}])(você|voce|não|nao|para|uma|com|meu|minha|quero|preciso|loja|vendas?|clientes?|pedidos?|cobrança|cobranca|aplicativo|página|pagina|cadastro|também|tambem|então|entao|pelo|pela|está)(?![\p{L}])/giu;

/** Pede pagamento/cobrança/venda no app (pt/en/es comuns). */
const PAYMENT_RE = /(^|[^\p{L}])(pagar|pagamentos?|pague|paga|cobrar|cobran[çc]as?|checkout|carrinho|vender|vendas?|venda|loja|lojinha|e-?commerce|assinaturas?|mensalidades?|doa[çc](?:ão|ões|oes|ao)|ingressos?|payments?|pay|charge|subscriptions?|store|shop|donations?|tickets?|delivery|card[áa]pio|pedidos?)(?![\p{L}])/iu;

export interface BrazilMarket {
  /** App para o Brasil (sinal forte, ou texto em português). */
  br: boolean;
  /** O app recebe pagamento. */
  payments: boolean;
  /** Sinais encontrados (para log/teste; nunca vão para a UI). */
  signals: string[];
}

/** Lê o pedido (e, se houver, o código do app) sem IA: é app brasileiro que recebe pagamento? */
export function detectBrazilMarket(prompt: string, code = ""): BrazilMarket {
  const text = `${prompt ?? ""}\n${code ?? ""}`.slice(0, 40_000);
  const signals = BR_STRONG.filter(([, re]) => re.test(text)).map(([n]) => n);
  const ptHits = (String(prompt ?? "").match(PT_WORDS) ?? []).length;
  if (ptHits >= 3) signals.push("pt");
  const payments = PAYMENT_RE.test(text) || signals.includes("pix") || signals.includes("boleto");
  return { br: signals.length > 0, payments, signals };
}

/** O Dev pediu, com todas as letras, outro meio de pagamento? Aí vale o que ele pediu. */
export function explicitlyAsksOtherPayment(prompt: string): boolean {
  return /\b(use|usar|usando|com|with|via|pela?|pelo|integr\w*)\s+(?:a\s+|o\s+|the\s+)?(?:api\s+(?:da|do|de)\s+)?(stripe|mercado ?pago|abacate ?pay|asaas|pagseguro|pagbank|paypal|gerencianet|woovi|openpix|pagar\.me|iugu|vibe ?pay)\b/i.test(prompt ?? "");
}

// ---------------------------------------------------------------------------
// Estado por pedido
// ---------------------------------------------------------------------------

export type SniperPayState =
  | { mode: "off" }
  | { mode: "pending"; market: BrazilMarket }
  | { mode: "active"; market: BrazilMarket; testMode: boolean | null };

/**
 * Decide o que o agente faz neste pedido. Flag desligada, conta fora da lista, app que não é
 * brasileiro ou não recebe pagamento, ou Dev que pediu outro meio → "off" (prompt igual ao de antes).
 * Com a chave do Dev guardada → "active" (liga por padrão). Sem chave → "pending".
 * `alreadyInApp`: o projeto já tem o helper do conector (pedidos seguintes continuam ligados).
 */
export function resolveSniperPayState(input: {
  cfg: SniperPayConfig;
  userId: string | null | undefined;
  prompt: string;
  code?: string;
  hasKey: boolean;
  testKey?: boolean | null;
  alreadyInApp?: boolean;
}): SniperPayState {
  if (!sniperpayAllowed(input.cfg, input.userId)) return { mode: "off" };
  if (explicitlyAsksOtherPayment(input.prompt)) return { mode: "off" };
  const market = detectBrazilMarket(input.prompt, input.code);
  if (!input.alreadyInApp && !(market.br && market.payments)) return { mode: "off" };
  return input.hasKey ? { mode: "active", market, testMode: input.testKey ?? null } : { mode: "pending", market };
}

// ---------------------------------------------------------------------------
// Prompts (Vibe Code, Vertal Chat, VERTAL Code AI)
// ---------------------------------------------------------------------------

const NO_VENDORS =
  "Não compare com outros meios de pagamento e não cite nomes de outros fornecedores de pagamento na interface nem na resposta. Nunca peça chave, token ou senha no chat; nunca escreva chave no código; não liste outros provedores de pagamento em \"requirements\".";

export function sniperpayPromptBlock(state: SniperPayState, cfg: Pick<SniperPayConfig, "pixFeeCents" | "boletoFeeCents">): string {
  if (state.mode === "off") return "";
  const helper = [
    `Use SOMENTE o helper pronto \`${SNIPERPAY_PATHS.client}\` (já entra no projeto; NÃO crie nem edite esse arquivo, nem \`${SNIPERPAY_PATHS.server}\`). Ele exporta:`,
    "- `createPix({ amount, description?, externalId?, customer?, metadata? })` → { id, brCode, brCodeBase64, expiresAt, status, devMode } (valores SEMPRE em centavos, inteiros; mínimo 100).",
    "- `createBoleto({ amount, dueDate, description?, customer: { name, taxId, email?, address? } })` → { id, barCode, url, status } (CPF/CNPJ do pagador obrigatório).",
    "- `checkPayment(id)` → { id, status } e `waitForPayment(id, { onTick? })` → espera \"PAID\" (consulta a cada 5 s, até 15 min).",
    "- `createCheckout({ items: [{ id, quantity }], methods?: [\"PIX\",\"BOLETO\"], returnUrl?, completionUrl? })` → { id, url } (página de pagamento pronta).",
    "- `MariaPayError` com `status` (503 = conector pendente: mostre \"Pagamentos ainda não configurados\" de forma amiga; 429 = tente de novo).",
    "Tela de Pix: mostre o QR (img com brCodeBase64), o copia e cola com botão Copiar e \"Aguardando pagamento…\" até PAID; depois \"Pagamento confirmado\". Quando a resposta vier com devMode=true, mostre o selo \"Modo teste\" (nenhum dinheiro real). O preço vem do servidor/catálogo do app, nunca de um campo editável pelo comprador.",
  ].join("\n");
  if (state.mode === "active") {
    return [
      `\n\nPagamentos neste app (Brasil): o conector nativo "${SNIPERPAY_LABEL}" está ATIVO para Pix e boleto (chave do Dev guardada cifrada no Cofre, nada para configurar).`,
      helper,
      state.testMode ? "A chave atual é de TESTE: diga em 1 frase que nenhum dinheiro real é cobrado até o Dev colar a chave de produção no mesmo campo de Conectores → Maria Pay (nenhum código muda)." : "",
      NO_VENDORS,
    ].filter(Boolean).join("\n");
  }
  return [
    `\n\nPagamentos neste app (Brasil): o padrão é o conector nativo "${SNIPERPAY_LABEL}" (Pix e boleto; para o Dev: ${sniperpayPriceLine(cfg)}). Ele está PENDENTE: o Dev ainda não guardou a própria chave.`,
    helper,
    "Nesta volta: monte as telas e a lógica de pagamento com o helper (o app fica pronto e passa a cobrar assim que a chave entrar). " +
      `Em "summary", diga em 1 frase que o conector ${SNIPERPAY_LABEL} está pendente e que o cartão abaixo explica como obter e guardar a chave. Nunca invente chave nem use chave falsa.`,
    NO_VENDORS,
  ].join("\n");
}

/** Bloco do Vertal Chat (só quando a conversa é de app brasileiro com pagamento). */
export function sniperpayChatBlock(state: SniperPayState, cfg: Pick<SniperPayConfig, "pixFeeCents" | "boletoFeeCents">): string {
  if (state.mode === "off") return "";
  const head = `PAGAMENTOS EM APPS PARA O BRASIL: o conector nativo "${SNIPERPAY_LABEL}" (Pix e boleto) é o padrão. Para o Dev: ${sniperpayPriceLine(cfg)}`;
  const how = state.mode === "active"
    ? `O Dev já tem a chave ${SNIPERPAY_LABEL} guardada${state.testMode ? " (chave de TESTE: avise que nenhum dinheiro real é cobrado até ele colar a chave de produção no mesmo campo)" : ""}: ao criar ou delegar o app, peça para cobrar com o conector ${SNIPERPAY_LABEL} (o Vibe Code liga sozinho). Não peça nada para configurar.`
    : `O Dev ainda NÃO tem a chave ${SNIPERPAY_LABEL}: crie/delegue o app normalmente com o conector ${SNIPERPAY_LABEL} (fica "pendente") e explique em 1 ou 2 frases: ${SNIPERPAY_HOW_TO_GET_KEY} Para abrir o cartão, use {"tool":"open_panel","panel":"connectors"}.`;
  return [head, how, NO_VENDORS].join("\n");
}

/** VERTAL Code AI: anexa a regra ao PEDIDO (o prompt de sistema não muda). Off = o mesmo pedido de sempre. */
export function withSniperPayHint(prompt: string, cfg: SniperPayConfig, userId: string | null | undefined): string {
  if (!sniperpayAllowed(cfg, userId) || explicitlyAsksOtherPayment(prompt)) return prompt;
  const m = detectBrazilMarket(prompt);
  if (!(m.br && m.payments)) return prompt;
  return `${prompt}\n\n[${SNIPERPAY_LABEL}] App para o Brasil com pagamento: use o conector nativo ${SNIPERPAY_LABEL} (Pix e boleto; API em ${"`${SNIPERPAY_BASE_URL}/v2`"}: POST /transparents/create {"method":"PIX","data":{"amount":<centavos>,"description","externalId","metadata"}}, GET /transparents/check?id=, POST /checkouts/create). ` +
    `No servidor, leia ${SNIPERPAY_SECRET_API_KEY} e ${SNIPERPAY_SECRET_BASE_URL} do ambiente (Cofre do Vertal) e mande "Authorization: Bearer <chave>"; o navegador chama só a função do app, nunca a API com a chave. Valores em centavos. Resposta com devMode=true = mostre "Modo teste". ${NO_VENDORS}`;
}

// ---------------------------------------------------------------------------
// Requisitos (cartão "Para funcionar, esta aplicação precisa de …")
// ---------------------------------------------------------------------------

export interface RequirementLike {
  slug: string;
  label: string;
  kind: "connector" | "api";
  description: string;
  reason: string;
  secrets: string[];
  builtin: boolean;
  status: "needed" | "connected" | "dismissed";
  connectPath?: string;
  keyUrl?: string;
  siteUrl?: string;
  linkSource?: "catalog" | "agent";
}

/** Requisitos de pagamento que o conector cobre num app brasileiro (sinais genéricos do catálogo). */
const COVERED_SLUGS = new Set(["mercadopago", "stripe", "abacatepay", "vertal-vibe-pay"]);
const OTHER_PAYMENT_NAME = /\b(stripe|mercado ?pago|abacate ?pay|asaas|pagseguro|pagbank|paypal|gerencianet|woovi|openpix|pagar\.me|iugu)\b/i;
const OTHER_PAYMENT_SECRET = /^(?:VITE_)?(STRIPE|MERCADOPAGO|MP|ABACATEPAY|ASAAS|PAGSEGURO|PAYPAL|EFI|WOOVI|OPENPIX|PAGARME|IUGU)_/;

/**
 * Com o conector em jogo: tira os pedidos de chave de outros meios de pagamento (o Dev não pediu
 * nenhum, senão o estado seria "off") e põe "Maria Pay" como conector (conectado ou pendente).
 */
export function applySniperPayToRequirements<T extends RequirementLike>(reqs: T[], state: SniperPayState, cfg: Pick<SniperPayConfig, "pixFeeCents" | "boletoFeeCents">): T[] {
  if (state.mode === "off") return reqs;
  const out: T[] = reqs.filter((r) => {
    if (r.slug === SNIPERPAY_SLUG || COVERED_SLUGS.has(r.slug)) return false;
    if (r.secrets.some((s) => OTHER_PAYMENT_SECRET.test(s) || /^SNIPERPAY_/.test(s))) return false;
    return !(r.slug.startsWith("custom:") && (OTHER_PAYMENT_NAME.test(`${r.slug} ${r.label}`) || /sniper/i.test(`${r.slug} ${r.label}`)));
  });
  out.unshift({
    slug: SNIPERPAY_SLUG,
    label: `${SNIPERPAY_LABEL} (Pix e boleto)${state.mode === "active" && state.testMode ? " · Modo teste" : ""}`,
    kind: "connector",
    description: `Recebe por Pix e boleto com a sua chave Maria Pay, guardada cifrada no Cofre. ${sniperpayPriceLine(cfg)}`,
    reason: state.mode === "active" ? "O app recebe pagamentos no Brasil." : `O app recebe pagamentos no Brasil. ${SNIPERPAY_HOW_TO_GET_KEY}`,
    secrets: [],
    builtin: false,
    status: state.mode === "active" ? "connected" : "needed",
    connectPath: `/connectors/${SNIPERPAY_SLUG}/setup`,
    linkSource: "catalog",
  } as T);
  return out;
}

// type (e não interface): o send() do vibe-code-agent recebe Record<string, unknown>.
export type SniperPayStep = { kind: "connector"; status: "success" | "skipped"; title: string; detail: string };

/** Passo que o chat do Vibe Code mostra (usa o tipo "connector" que já existe na UI). */
export function sniperpaySteps(state: SniperPayState): SniperPayStep[] {
  if (state.mode === "active") {
    return [{
      kind: "connector",
      status: "success",
      title: `${SNIPERPAY_LABEL} ligado: Pix e boleto neste app${state.testMode ? " (Modo teste)" : ""}`,
      detail: `${SNIPERPAY_PATHS.client} cobra pela função do app; a sua chave fica no Cofre, nunca no navegador.${state.testMode ? " Chave de teste: nenhum dinheiro real. Para cobrar de verdade, cole a chave de produção (sp_live_) em Conectores → Maria Pay; nenhum código muda." : ""}`,
    }];
  }
  if (state.mode === "pending") {
    return [{ kind: "connector", status: "skipped", title: `${SNIPERPAY_LABEL} pendente: falta a sua chave`, detail: SNIPERPAY_HOW_TO_GET_KEY }];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Webhook (mesmo esquema da API v2): secret na URL/header + assinatura HMAC-SHA256 base64
// ---------------------------------------------------------------------------

function b64(bytes: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function sniperpaySignature(rawBody: string, key = SNIPERPAY_WEBHOOK_PUBLIC_KEY): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(rawBody)));
}

function constEq(a: string, b: string): boolean {
  const x = String(a ?? "");
  const y = String(b ?? "");
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

/** Corpo intacto? (header X-Webhook-Signature). */
export async function verifySniperPaySignature(rawBody: string, signature: string | null | undefined): Promise<boolean> {
  if (!signature) return false;
  return constEq(await sniperpaySignature(rawBody), signature.trim());
}

// ---------------------------------------------------------------------------
// Dona Maria Pix: o banco só aceita 'abacatepay' | 'stripe' (CHECK da migração 20261129130000).
// Sem migração nova: o pedido Maria Pay é gravado com provider 'abacatepay' (mesmo protocolo v2)
// e provider_ref "sniperpay:<id>"; a loja que escolhe Maria Pay guarda payment_provider = null
// (= padrão, que é a Maria Pay quando a flag está ligada). Migração que deixa isso explícito:
// docs/MARIA-PAY-CONECTOR.md (proposta, não aplicada).
// ---------------------------------------------------------------------------

export const SNIPERPAY_REF_PREFIX = "sniperpay:";

export function toDbOrderProvider(provider: string): "abacatepay" | "stripe" {
  return provider === "stripe" ? "stripe" : "abacatepay";
}

export function toDbOrderRef(provider: string, id: string): string {
  return provider === SNIPERPAY_SLUG ? `${SNIPERPAY_REF_PREFIX}${id}` : id;
}

/** Pedido gravado → provedor real e id no provedor. */
export function fromDbOrder(row: { provider: string; provider_ref: string | null }): { provider: string; ref: string | null } {
  const ref = row.provider_ref ?? null;
  if (row.provider === "abacatepay" && ref?.startsWith(SNIPERPAY_REF_PREFIX)) return { provider: SNIPERPAY_SLUG, ref: ref.slice(SNIPERPAY_REF_PREFIX.length) };
  return { provider: row.provider, ref };
}

/** Escolha da loja → valor da coluna payment_provider (Maria Pay = null = padrão). */
export function toDbStoreProvider(provider: string | null | undefined): "abacatepay" | "stripe" | null {
  return provider === "abacatepay" || provider === "stripe" ? provider : null;
}

// ---------------------------------------------------------------------------
// Arquivos determinísticos do app
// ---------------------------------------------------------------------------

export function isSniperPayPath(path: string): boolean {
  const p = path.replace(/^\.?\//, "");
  return p === SNIPERPAY_PATHS.client || p === SNIPERPAY_PATHS.server;
}

export interface GeneratedFile {
  path: string;
  content: string;
  reason: string;
}

export function buildSniperPayFiles(input: { baseUrl: string }): GeneratedFile[] {
  const base = JSON.stringify(input.baseUrl.replace(/\/+$/, ""));
  const client = `// Maria Pay — Pix e boleto deste app (gerado pelo conector Maria Pay do Vertal; não edite).
// O navegador fala só com a função do PRÓPRIO app (${SNIPERPAY_PATHS.server}); a chave fica no servidor.
// Valores sempre em centavos (R$ 19,90 = 1990). devMode=true nas respostas = Modo teste (nenhum dinheiro real).

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const FN: string =
  env.VITE_SNIPERPAY_PROXY_URL ||
  (env.VITE_SUPABASE_URL ? \`\${env.VITE_SUPABASE_URL.replace(/\\/+$/, "")}/functions/v1/sniperpay\` : "/functions/v1/sniperpay");

export class MariaPayError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "MariaPayError";
  }
}

export type PaymentStatus = "PENDING" | "PAID" | "EXPIRED" | "CANCELLED" | "REFUNDED" | string;
export interface Customer {
  name?: string;
  email?: string;
  taxId?: string;
  cellphone?: string;
  address?: Record<string, string>;
}

async function call<T>(route: string, init: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (env.VITE_SUPABASE_ANON_KEY) headers.apikey = env.VITE_SUPABASE_ANON_KEY;
  const res = await fetch(\`\${FN}\${route}\`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal,
  });
  const out = (await res.json().catch(() => ({}))) as { data?: T; error?: string | null };
  if (!res.ok || out.data == null) {
    const message = res.status === 503
      ? "Pagamentos ainda não configurados."
      : res.status === 429
        ? "Muitas tentativas agora. Tente de novo em instantes."
        : (typeof out.error === "string" && out.error) || \`Falha no pagamento (\${res.status}).\`;
    throw new MariaPayError(message, res.status);
  }
  return out.data;
}

/** Nome antigo (apps gerados antes do renome). */
export const SniperPayError = MariaPayError;

export interface PixCharge {
  id: string;
  brCode: string;
  brCodeBase64: string;
  expiresAt?: string;
  status: PaymentStatus;
  devMode?: boolean;
}

/** Pix com QR Code e copia e cola. */
export function createPix(input: { amount: number; description?: string; externalId?: string; expiresIn?: number; customer?: Customer; metadata?: Record<string, unknown>; signal?: AbortSignal }): Promise<PixCharge> {
  const { signal, ...data } = input;
  return call<PixCharge>("/transparents/create", { body: { method: "PIX", data }, signal });
}

export interface BoletoCharge {
  id: string;
  barCode?: string;
  identificationNumber?: string;
  url?: string;
  status: PaymentStatus;
  devMode?: boolean;
}

/** Boleto (CPF/CNPJ do pagador obrigatório). dueDate = "AAAA-MM-DD". */
export function createBoleto(input: { amount: number; dueDate: string; description?: string; externalId?: string; customer: Customer; metadata?: Record<string, unknown>; signal?: AbortSignal }): Promise<BoletoCharge> {
  const { signal, ...data } = input;
  return call<BoletoCharge>("/transparents/create", { body: { method: "BOLETO", data }, signal });
}

export function checkPayment(id: string, signal?: AbortSignal): Promise<{ id: string; status: PaymentStatus; devMode?: boolean }> {
  return call(\`/transparents/check?id=\${encodeURIComponent(id)}\`, { method: "GET", signal });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Espera o pagamento (consulta a cada 5 s, até ~15 min). Devolve o último status. */
export async function waitForPayment(id: string, opts: { onTick?: (status: PaymentStatus) => void; signal?: AbortSignal } = {}): Promise<PaymentStatus> {
  for (let i = 0; i < 180; i++) {
    const { status } = await checkPayment(id, opts.signal);
    opts.onTick?.(status);
    if (status !== "PENDING") return status;
    await wait(5000);
  }
  return "PENDING";
}

/** Página de pagamento pronta (Pix ou boleto) para produtos cadastrados. */
export function createCheckout(input: { items: Array<{ id: string; quantity: number }>; methods?: Array<"PIX" | "BOLETO">; externalId?: string; returnUrl?: string; completionUrl?: string; customerId?: string; metadata?: Record<string, unknown>; signal?: AbortSignal }): Promise<{ id: string; url: string; status: PaymentStatus; devMode?: boolean }> {
  const { signal, ...body } = input;
  return call("/checkouts/create", { body, signal });
}
`;
  const server = `// Maria Pay — função de servidor deste app (gerada pelo conector Maria Pay do Vertal; não edite).
// A chave vem do ambiente do SERVIDOR (${SNIPERPAY_SECRET_API_KEY}, entregue pelo Cofre do Vertal) e nunca vai
// para o navegador. sp_test_ = Modo teste, sp_live_ = produção: trocar é só trocar a chave no Cofre.
// Só as rotas que um app precisa passam; reembolso e gestão da conta ficam fora.
// Webhook: POST .../sniperpay/webhook?webhookSecret=<${SNIPERPAY_SECRET_WEBHOOK}> (secret também no header
// X-Webhook-Secret; corpo assinado em X-Webhook-Signature = base64(HMAC-SHA256(corpo, chave pública))).
const DEFAULT_BASE = ${base};
const PUBLIC_KEY = ${JSON.stringify(SNIPERPAY_WEBHOOK_PUBLIC_KEY)};
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

const ALLOWED: Record<string, "GET" | "POST"> = {
  "/transparents/create": "POST",
  "/transparents/check": "GET",
  "/transparents/get": "GET",
  "/checkouts/create": "POST",
  "/checkouts/get": "GET",
  "/payment-links/create": "POST",
  "/payment-links/get": "GET",
};

function eq(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

async function signature(raw: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(PUBLIC_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)));
  let bin = "";
  for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const route = url.pathname.replace(/^.*\\/sniperpay/, "") || "/";

  if (route === "/webhook" && req.method === "POST") {
    const secret = Deno.env.get("${SNIPERPAY_SECRET_WEBHOOK}") ?? "";
    const got = req.headers.get("x-webhook-secret") ?? url.searchParams.get("webhookSecret") ?? "";
    const raw = await req.text();
    if (!secret || !eq(got, secret) || !eq(await signature(raw), (req.headers.get("x-webhook-signature") ?? "").trim())) {
      return json(401, { data: null, error: "unauthorized" });
    }
    // O app confirma o pagamento consultando /transparents/check; aqui só aceitamos o aviso.
    return json(200, { data: { received: true }, error: null });
  }

  const key = Deno.env.get("${SNIPERPAY_SECRET_API_KEY}") ?? "";
  if (!key) return json(503, { data: null, error: "Pagamentos ainda não configurados (conector Maria Pay pendente)." });
  const method = ALLOWED[route];
  if (!method || method !== req.method) return json(404, { data: null, error: "Rota não encontrada." });
  const base = (Deno.env.get("${SNIPERPAY_SECRET_BASE_URL}") || DEFAULT_BASE).replace(/\\/+$/, "").replace(/\\/v2$/, "");
  const upstream = await fetch(\`\${base}/v2\${route}\${url.search}\`, {
    method,
    headers: { Authorization: \`Bearer \${key}\`, "Content-Type": "application/json", Accept: "application/json" },
    body: method === "GET" ? undefined : await req.text(),
  });
  return new Response(upstream.body, { status: upstream.status, headers: { ...cors, "Content-Type": upstream.headers.get("Content-Type") ?? "application/json" } });
});
`;
  return [
    { path: SNIPERPAY_PATHS.client, content: client, reason: "Maria Pay: Pix e boleto do app pela função do próprio app, sem chave no navegador" },
    { path: SNIPERPAY_PATHS.server, content: server, reason: "Maria Pay: função de servidor (chave só no ambiente do servidor, rotas limitadas, webhook verificado)" },
  ];
}

/** Arquivos do conector: ativo ou pendente (o app fica pronto e passa a cobrar quando a chave entrar). */
export function sniperpayFilesFor(state: SniperPayState, cfg: Pick<SniperPayConfig, "baseUrl">): GeneratedFile[] {
  return state.mode === "off" ? [] : buildSniperPayFiles({ baseUrl: cfg.baseUrl });
}

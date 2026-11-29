// Dona Maria Pix (Painel Criativo → /creative/dona-maria-pix): lógica pura, sem imports,
// usada pelo creative-router (prompt do agente), pela função dona-maria-pix (cobrança) e
// pelos testes do Vitest. Tudo desligado por padrão: DONA_MARIA_PIX_ENABLED=true liga no
// servidor e DONA_MARIA_PIX_USER_IDS (opcional, vírgulas) limita a uma lista de contas.
//
// Regras de dinheiro: valores SEMPRE em centavos (inteiros). O preço vem do catálogo salvo
// no banco, nunca do navegador do comprador. Chaves de pagamento ficam cifradas em
// api_credentials (mesmo cofre dos conectores) e só são lidas no servidor.

export const DONA_MARIA_PAYMENT_PROVIDERS = ["abacatepay", "stripe"] as const;
export type DonaMariaPaymentProvider = (typeof DONA_MARIA_PAYMENT_PROVIDERS)[number];

/** Onde publicar a loja: só caminhos que o Vertal já tem (Railway não tem conector no Vertal Dev). */
export const DONA_MARIA_PUBLISH_TARGETS = ["vertal-app", "cloudflare"] as const;
export type DonaMariaPublishTarget = (typeof DONA_MARIA_PUBLISH_TARGETS)[number];

export const DONA_MARIA_PERSONA = "dona_maria_pix" as const;

export const DONA_MARIA_LIMITS = {
  maxProducts: 50,
  maxLines: 30,
  maxQty: 99,
  /** AbacatePay: mínimo R$ 1,00 por cobrança Pix. */
  minAmountCents: 100,
  maxPriceCents: 10_000_000,
  pixExpiresInSeconds: 3600,
} as const;

function on(v: string | undefined | null): boolean {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "on";
}

/** Flag do servidor + lista opcional de contas. Sem flag: nada muda. */
export function donaMariaPixAllowed(env: Record<string, string | undefined>, userId?: string | null): boolean {
  if (!on(env.DONA_MARIA_PIX_ENABLED)) return false;
  const list = String(env.DONA_MARIA_PIX_USER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return true;
  return !!userId && list.includes(userId);
}

export function isPaymentProvider(v: unknown): v is DonaMariaPaymentProvider {
  return typeof v === "string" && (DONA_MARIA_PAYMENT_PROVIDERS as readonly string[]).includes(v);
}

export type KeyCheck = "ok" | "empty" | "publishable" | "wrong_provider" | "unknown_format";

/**
 * Confere o formato da chave antes de salvar (o teste real é no servidor, contra a API).
 * AbacatePay: chave de API começa com abc_ (abc_dev_ no Modo Teste); pk_ é a chave pública.
 * Stripe: sk_ ou rk_ (restrita, recomendada); pk_ é a publicável.
 */
export function checkPaymentKey(provider: DonaMariaPaymentProvider, raw: string): KeyCheck {
  const key = String(raw ?? "").trim();
  if (!key) return "empty";
  if (/^pk_/.test(key)) return "publishable";
  if (provider === "abacatepay") {
    if (/^(sk|rk)_(test|live)_/.test(key)) return "wrong_provider";
    return /^abc_[A-Za-z0-9_]{8,}$/.test(key) ? "ok" : "unknown_format";
  }
  if (/^abc_/.test(key)) return "wrong_provider";
  return /^(sk|rk)_(test|live)_[A-Za-z0-9]{8,}$/.test(key) ? "ok" : "unknown_format";
}

/** Chave de teste (sandbox): o app mostra o selo "Modo Teste". */
export function isTestKey(provider: DonaMariaPaymentProvider, key: string): boolean {
  const k = String(key ?? "").trim();
  return provider === "abacatepay" ? /^abc_dev_/.test(k) : /^(sk|rk)_test_/.test(k);
}

/**
 * Qual conector usar: o que a pessoa escolheu, se estiver conectado; senão o único conectado;
 * com os dois conectados e nenhuma escolha, AbacatePay (Pix nativo no Brasil). Nenhum = null.
 */
export function choosePaymentProvider(
  connected: readonly string[],
  preferred?: string | null,
): DonaMariaPaymentProvider | null {
  const have = DONA_MARIA_PAYMENT_PROVIDERS.filter((p) => connected.includes(p));
  if (preferred && isPaymentProvider(preferred) && have.includes(preferred)) return preferred;
  return have[0] ?? null;
}

// ─── Catálogo e pedido ────────────────────────────────────────────────────

export interface DonaMariaProduct {
  id: string;
  name: string;
  price_cents: number;
  description?: string;
  image_url?: string;
}

const PRODUCT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Texto aceito pela AbacatePay em "description": sem emoji/símbolos fora do básico. */
export function safeChargeDescription(v: unknown, max = 140): string {
  return cleanText(v, 400)
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} .,:;()\-/#&+'"!?]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Valida o catálogo salvo pela pessoa. Itens inválidos saem; ids repetidos ficam só uma vez. */
export function normalizeCatalog(raw: unknown): DonaMariaProduct[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DonaMariaProduct[] = [];
  for (const item of raw) {
    if (out.length >= DONA_MARIA_LIMITS.maxProducts) break;
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const id = String(p.id ?? "").trim().toLowerCase();
    const name = cleanText(p.name, 80);
    const price = Number(p.price_cents);
    if (!PRODUCT_ID.test(id) || seen.has(id) || !name) continue;
    if (!Number.isInteger(price) || price < DONA_MARIA_LIMITS.minAmountCents || price > DONA_MARIA_LIMITS.maxPriceCents) continue;
    const description = cleanText(p.description, 300);
    const image = String(p.image_url ?? "").trim();
    seen.add(id);
    out.push({
      id,
      name,
      price_cents: price,
      ...(description ? { description } : {}),
      ...(/^https:\/\/[^\s"'<>]{4,500}$/i.test(image) ? { image_url: image } : {}),
    });
  }
  return out;
}

export interface OrderLine {
  id: string;
  name: string;
  qty: number;
  unit_cents: number;
  total_cents: number;
}

export type OrderResult =
  | { ok: true; lines: OrderLine[]; amount_cents: number }
  | { ok: false; error: "empty_cart" | "unknown_product" | "bad_quantity" | "too_many_lines" | "below_minimum" | "above_maximum" };

/** Monta o pedido com os preços do catálogo (o comprador só manda ids e quantidades). */
export function computeOrder(catalog: readonly DonaMariaProduct[], rawItems: unknown): OrderResult {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { ok: false, error: "empty_cart" };
  if (rawItems.length > DONA_MARIA_LIMITS.maxLines) return { ok: false, error: "too_many_lines" };
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const qtyById = new Map<string, number>();
  for (const raw of rawItems) {
    const it = (raw ?? {}) as Record<string, unknown>;
    const id = String(it.id ?? "").trim().toLowerCase();
    const qty = Number(it.qty ?? 1);
    if (!byId.has(id)) return { ok: false, error: "unknown_product" };
    if (!Number.isInteger(qty) || qty < 1 || qty > DONA_MARIA_LIMITS.maxQty) return { ok: false, error: "bad_quantity" };
    const sum = (qtyById.get(id) ?? 0) + qty;
    if (sum > DONA_MARIA_LIMITS.maxQty) return { ok: false, error: "bad_quantity" };
    qtyById.set(id, sum);
  }
  const lines: OrderLine[] = [...qtyById.entries()].map(([id, qty]) => {
    const p = byId.get(id)!;
    return { id, name: p.name, qty, unit_cents: p.price_cents, total_cents: p.price_cents * qty };
  });
  const amount = lines.reduce((s, l) => s + l.total_cents, 0);
  if (amount < DONA_MARIA_LIMITS.minAmountCents) return { ok: false, error: "below_minimum" };
  if (amount > DONA_MARIA_LIMITS.maxPriceCents * 10) return { ok: false, error: "above_maximum" };
  return { ok: true, lines, amount_cents: amount };
}

export function formatBRL(cents: number): string {
  const v = (Math.round(cents) / 100).toFixed(2).split(".");
  const int = v[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${int},${v[1]}`;
}

// ─── Pedidos para os provedores ───────────────────────────────────────────

/** Corpo de POST https://api.abacatepay.com/v2/transparents/create (Pix, API v2). */
export function abacatePixRequest(input: { orderId: string; storeId: string; storeName: string; amount_cents: number }) {
  return {
    method: "PIX" as const,
    data: {
      amount: input.amount_cents,
      description: safeChargeDescription(`Pedido ${input.storeName}`) || "Pedido",
      expiresIn: DONA_MARIA_LIMITS.pixExpiresInSeconds,
      externalId: input.orderId,
      metadata: { store_id: input.storeId, order_id: input.orderId, origem: "vertal-dona-maria-pix" },
    },
  };
}

/**
 * Formulário de POST https://api.stripe.com/v1/checkout/sessions. Sem payment_method_types:
 * a Stripe usa os métodos ativos no painel da pessoa (cartão; Pix quando a conta BR tiver).
 */
export function stripeCheckoutForm(input: {
  orderId: string;
  storeId: string;
  lines: readonly OrderLine[];
  successUrl: string;
  cancelUrl: string;
}): Array<[string, string]> {
  const form: Array<[string, string]> = [
    ["mode", "payment"],
    ["success_url", input.successUrl],
    ["cancel_url", input.cancelUrl],
    ["client_reference_id", input.orderId],
    ["metadata[store_id]", input.storeId],
    ["metadata[order_id]", input.orderId],
    ["metadata[origem]", "vertal-dona-maria-pix"],
  ];
  input.lines.forEach((l, i) => {
    form.push(
      [`line_items[${i}][quantity]`, String(l.qty)],
      [`line_items[${i}][price_data][currency]`, "brl"],
      [`line_items[${i}][price_data][unit_amount]`, String(l.unit_cents)],
      [`line_items[${i}][price_data][product_data][name]`, l.name],
    );
  });
  return form;
}

export type OrderStatus = "PENDING" | "PAID" | "EXPIRED" | "CANCELLED" | "REFUNDED";

export function mapAbacateStatus(s: unknown): OrderStatus {
  switch (String(s ?? "").toUpperCase()) {
    case "PAID":
    case "APPROVED":
    case "REDEEMED":
      return "PAID";
    case "EXPIRED":
      return "EXPIRED";
    case "CANCELLED":
    case "FAILED":
      return "CANCELLED";
    case "REFUNDED":
      return "REFUNDED";
    default:
      return "PENDING";
  }
}

export function mapStripeSession(session: { status?: unknown; payment_status?: unknown } | null | undefined): OrderStatus {
  if (!session) return "PENDING";
  if (session.payment_status === "paid" || session.payment_status === "no_payment_required") return "PAID";
  if (session.status === "expired") return "EXPIRED";
  return "PENDING";
}

/** Webhook da AbacatePay (transparent.*): devolve o pedido e o novo status, ou null se não for nosso. */
export function parseAbacateWebhook(body: unknown): { chargeId: string; orderId: string | null; status: OrderStatus; devMode: boolean } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, any>;
  const event = String(b.event ?? "");
  if (!/^transparent\.(completed|refunded|disputed|lost)$/.test(event)) return null;
  const t = b.data?.transparent;
  if (!t || typeof t.id !== "string") return null;
  const orderId = typeof t.metadata?.order_id === "string" ? t.metadata.order_id : typeof t.externalId === "string" ? t.externalId : null;
  return { chargeId: t.id, orderId, status: mapAbacateStatus(t.status), devMode: b.devMode === true || t.devMode === true };
}

/** Comparação em tempo constante (segredo do webhook). */
export function safeEqual(a: string, b: string): boolean {
  const x = String(a ?? "");
  const y = String(b ?? "");
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Catálogo vindo do prompt do app ─────────────────────────────────────

export const CATALOG_MARKER = "CATALOGO_JSON:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Acha a linha CATALOGO_JSON no prompt do app e devolve nome da loja + produtos válidos. */
export function extractCatalogFromAppPrompt(prompt: unknown): { storeName: string; products: DonaMariaProduct[] } | null {
  const text = String(prompt ?? "");
  const at = text.lastIndexOf(CATALOG_MARKER);
  if (at < 0) return null;
  const rest = text.slice(at + CATALOG_MARKER.length).trim();
  const start = rest.indexOf("{");
  if (start < 0) return null;
  // Fecha o objeto contando chaves (o JSON pode ter texto depois).
  let depth = 0;
  let inStr = false;
  let end = -1;
  for (let i = start; i < rest.length; i++) {
    const c = rest[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rest.slice(start, end + 1));
  } catch {
    return null;
  }
  const raw = Array.isArray(parsed.produtos) ? parsed.produtos : Array.isArray(parsed.products) ? parsed.products : [];
  const products = normalizeCatalog(
    raw.map((p: any) => ({
      id: p?.id,
      name: p?.nome ?? p?.name,
      price_cents: p?.preco_centavos ?? p?.price_cents,
      description: p?.descricao ?? p?.description,
      image_url: p?.imagem ?? p?.image_url,
    })),
  );
  const storeName = cleanText(parsed.loja ?? parsed.store ?? "", 80);
  if (!products.length) return null;
  return { storeName, products };
}

// ─── Prompt do agente (Vertal Chat com a persona Dona Maria Pix) ──────────

const PROVIDER_LABEL: Record<DonaMariaPaymentProvider, string> = { abacatepay: "AbacatePay (Pix)", stripe: "Stripe" };
const PUBLISH_LABEL: Record<DonaMariaPublishTarget, string> = { "vertal-app": "Vertal.app", cloudflare: "Cloudflare" };

/**
 * Bloco extra do prompt quando a conversa vem da subpágina Dona Maria Pix.
 * Recebe só NOMES de conectores (nunca chaves) e a escolha da pessoa.
 */
export function donaMariaPixBlock(input: {
  connected: readonly string[];
  preferred?: string | null;
  checkoutUrl?: string | null;
  /** Loja da pessoa (criada pela subpágina). Sem ela, o app usa "STORE_ID" e a página troca ao salvar. */
  storeId?: string | null;
}): string {
  const storeId = input.storeId && UUID.test(input.storeId) ? input.storeId : "STORE_ID";
  const provider = choosePaymentProvider(input.connected, input.preferred);
  const payments = DONA_MARIA_PAYMENT_PROVIDERS.map((p) => `${PROVIDER_LABEL[p]}: ${input.connected.includes(p) ? "conectado" : "não conectado"}`).join("; ");
  const publish = DONA_MARIA_PUBLISH_TARGETS.map((p) => `${PUBLISH_LABEL[p]}: ${input.connected.includes(p) ? "conectado" : "não conectado"}`).join("; ");
  const checkout = input.checkoutUrl ? input.checkoutUrl.replace(/[\s"'<>]/g, "") : "";
  return [
    "MODO DONA MARIA PIX (subpágina do Painel Criativo): você é a Dona Maria Pix, a ajudante do Vertal que monta a loja de quem não entende de tecnologia.",
    "Tom: acolhedor, simples, frases curtas, sem palavras técnicas (nada de API, deploy, webhook, chave, JSON). Uma pergunta por vez. Elogie o negócio da pessoa.",
    "Caminho (siga em ordem, sem pular):",
    "1) Pergunte o que a pessoa vende e o nome da loja.",
    "2) Peça os produtos com preço (até 10 para começar). Repita a lista em reais e confirme.",
    "3) Cobrança: use o conector escolhido. Nunca peça chave, senha ou código no chat. Se nenhum estiver conectado, explique em 1 frase e mande tocar em \"Receber pagamentos\" no topo da tela (ou abra {\"tool\":\"open_panel\",\"panel\":\"connectors\"}).",
    "4) Crie a loja com UMA ação {\"tool\":\"app\",\"prompt\":\"...\"} — prompt completo: página única, celular primeiro, catálogo com foto/nome/preço, carrinho, botão \"Pagar com Pix\", tela do QR Code com copia e cola e aviso \"pagamento confirmado\".",
    checkout
      ? `   O app NUNCA guarda chave: o botão de pagar faz POST ${checkout}/checkout com {"store_id":"<id da loja>","items":[{"id":"<id do produto>","qty":1}]} e mostra o brCode/QR (AbacatePay) ou abre a url (Stripe). Depois consulta POST ${checkout}/status com {"store_id","order_id"} a cada 5 s até "PAID".`
      : "   O app NUNCA guarda chave: a cobrança é feita no servidor do Vertal (função dona-maria-pix), que lê a chave cifrada da pessoa.",
    `   store_id desta pessoa: ${storeId}. No FIM do prompt do app, inclua UMA linha exatamente assim (a página salva o catálogo com ela; o preço cobrado vem dela): ${CATALOG_MARKER} {"loja":"Nome da loja","produtos":[{"id":"bolo-de-cenoura","nome":"Bolo de cenoura","preco_centavos":2500}]}`,
    "   Valores sempre em centavos no código. Ids de produto em minúsculas com hífen (ex.: bolo-de-cenoura).",
    "5) Publique pelo caminho que o Vertal já tem (botão Publicar do Dev Code: Cloudflare ou Vertal.app) e entregue o link em 1 frase.",
    `Conectores da pessoa (só nomes): ${payments}. Publicação: ${publish}.`,
    provider ? `Use ${PROVIDER_LABEL[provider]} para cobrar.` : "Ainda não há conector de pagamento: monte a loja e deixe o botão de pagar avisando \"pagamentos em breve\" até a pessoa conectar.",
    "Se a pessoa estiver em Modo Teste, diga que é um teste e que nenhum dinheiro real é cobrado.",
  ].join("\n");
}

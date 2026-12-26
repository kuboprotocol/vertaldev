// Vibe Code só pede integração quando o app precisa dela (2026-12-07, bug: "landing page de padaria"
// pedia Maria Pay e Twilio sem motivo).
//
// Causas:
//   - Twilio: o catálogo trata qualquer "WhatsApp"/"SMS" (no pedido OU no código) como sinal. Landing de
//     padaria tem "Peça pelo WhatsApp" / link wa.me, que não usa API nenhuma.
//   - Maria Pay (SniperPay): detectBrazilMarket conta "pedidos", "cardápio", "delivery", "loja", "vendas" como
//     "recebe pagamento"; texto em português + "cardápio" → pendente, pede a chave.
//
// Com a flag ligada para a conta:
//   - Twilio só fica se o pedido/código pede ENVIO de mensagem pelo app (API Twilio, enviar SMS, código por SMS,
//     notificação por WhatsApp, bot) — botão/link de WhatsApp não conta;
//   - Maria Pay só fica se o pedido fala em cobrar/pagar DENTRO do app (pagamento, checkout, carrinho, Pix, boleto,
//     assinatura, loja virtual...), ou se o app já tem o helper; "cardápio", "pedidos", "delivery" sozinhos não contam;
//   - o mesmo vale para outros conectores de pagamento (stripe, mercadopago) achados só por palavras genéricas.
//
// Flags (secret avulso ou chave dentro de VERTAL_GPU_CONFIG; o secret avulso vence):
//   VERTAL_VIBE_STRICT_INTEGRATIONS           sem valor = só a conta do Laércio; "false" = desligada; "true" = lista
//   VERTAL_VIBE_STRICT_INTEGRATIONS_USER_IDS  uuids; vazia = só a conta do Laércio; "*" = todos (decisão dele)
// Módulo PURO (sem Deno, sem rede).

type Env = Record<string, string | undefined>;

export const STRICT_INTEGRATIONS_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

function flagEnv(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  try {
    const cfg = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, v] of Object.entries(cfg ?? {})) {
      if (!/^VERTAL_VIBE_STRICT_INTEGRATIONS(_[A-Z_]+)?$/.test(k) || (out[k] ?? "").trim()) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
      else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
    }
  } catch {
    /* config inválida: só os secrets avulsos */
  }
  return out;
}

export function strictIntegrationsAllowed(envIn: Env | null | undefined, userId: string | null | undefined): boolean {
  try {
    if (!userId) return false;
    const env = flagEnv(envIn ?? {});
    const flag = (env.VERTAL_VIBE_STRICT_INTEGRATIONS ?? "").trim();
    if (!flag) return STRICT_INTEGRATIONS_OWNER_IDS.includes(String(userId).toLowerCase());
    if (!truthy(flag)) return false;
    const raw = (env.VERTAL_VIBE_STRICT_INTEGRATIONS_USER_IDS ?? "").trim();
    const ids = (raw || STRICT_INTEGRATIONS_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (ids.includes("*")) return true;
    return ids.filter((s) => UUID_RE.test(s)).includes(String(userId).toLowerCase());
  } catch {
    return false;
  }
}

/** O app ENVIA SMS/WhatsApp por API (não é só um botão/link de WhatsApp). */
export function needsMessagingApi(prompt: string, code = ""): boolean {
  // "botão" vira "button" antes: \bbot\b (sem /u) casaria com "bot" de "botão".
  const p = String(prompt ?? "").replace(/bot(ão|ões|ao|oes)/gi, "button");
  const c = String(code ?? "");
  if (/\btwilio\b/i.test(p) || /api\.twilio\.com|\btwilio\b|TWILIO_[A-Z_]+/i.test(c)) return true;
  const SEND = /(enviar|envie|envia|mandar|mande|disparar|dispare|disparo|automatizar|automatize|automático|automatico|notificar|notifique|send|sends|sending|notify|automate|enviar)/i;
  const CHANNEL = /\b(sms|whats ?app)\b/i;
  // "enviar SMS", "notificar por WhatsApp", "mensagens automáticas no WhatsApp"
  const near = new RegExp(`${SEND.source}[^.\\n]{0,40}\\b(sms|whats ?app)\\b|\\b(sms|whats ?app)\\b[^.\\n]{0,40}${SEND.source}`, "i");
  const automation = /\b(api|autom\w*|bot|chatbot|notifica\w*|notif\w*|lembretes?|reminders?|otp|2fa|disparo|em massa|bulk)\b/i.test(p);
  // "botão/link para enviar mensagem no WhatsApp" (wa.me) não usa API.
  const linkOnly = /\b(bot[ãa]o|link|wa\.me|clique|click|button|flutuante|floating|[íi]cone|icon)\b[^.\n]{0,50}\b(sms|whats ?app)\b|\b(sms|whats ?app)\b[^.\n]{0,30}\b(bot[ãa]o|link|button)\b/i.test(p);
  if (linkOnly && !automation) return false;
  if (near.test(p)) return true;
  if (CHANNEL.test(p) && /\b(otp|2fa|c[óo]digo (de verifica[çc][ãa]o|por sms)|verification code|bot|chatbot|api|lembretes?|reminders?|confirma[çc][ãa]o (por|via) (sms|whats ?app))\b/i.test(p)) return true;
  return false;
}

/** O app cobra/recebe pagamento DENTRO dele (não basta "cardápio", "pedidos", "delivery", "loja"). */
export function needsInAppPayment(prompt: string): boolean {
  const p = String(prompt ?? "");
  // Negação explícita ("sem pagamento", "não precisa de pagamento", "no payments")
  if (/(sem|n[ãa]o (precisa|quero|tem)( de)?|without|no)\s+(pagamentos?|checkout|cobran[çc]as?|payments?)/i.test(p)) return false;
  return /(^|[^\p{L}])(pagar|pagamentos?|pague|cobrar|cobran[çc]as?|checkout|carrinho|pix|boletos?|assinaturas?|mensalidades?|doa[çc](?:ão|ões|oes|ao)|ingressos?|e-?commerce|loja (virtual|online)|vender online|venda online|comprar online|compra online|payments?|pay|charge|subscriptions?|cart|donations?|tickets?|online store|sell online)(?![\p{L}])/iu.test(p);
}

type Req = { slug: string; reason?: string; secrets?: string[] };

const PAYMENT_SLUGS = new Set(["stripe", "mercadopago", "mercado-pago", "vibe-pay", "vibepay"]);

/**
 * Tira dos requisitos o que o app não precisa: Twilio sem envio de mensagem por API, conectores de pagamento sem
 * cobrança no app. Requisito que o próprio código usa de verdade (chave lida, API chamada) continua.
 */
export function dropUnneededRequirements<T extends Req>(reqs: T[], prompt: string, files: Record<string, string> = {}): T[] {
  const code = Object.values(files ?? {}).join("\n");
  const pay = needsInAppPayment(prompt) || /api\.stripe\.com|STRIPE_[A-Z_]+|api\.mercadopago\.com|MERCADOPAGO_[A-Z_]+|SNIPERPAY_[A-Z_]+/.test(code);
  const msg = needsMessagingApi(prompt, code);
  return reqs.filter((r) => {
    if (r.slug === "twilio") return msg;
    if (PAYMENT_SLUGS.has(r.slug)) return pay;
    return true;
  });
}

/** Maria Pay (SniperPay) só fica ligado/pendente se o app cobra, ou se já tem o helper. */
export function keepSniperPay(prompt: string, alreadyInApp: boolean): boolean {
  return alreadyInApp || needsInAppPayment(prompt);
}

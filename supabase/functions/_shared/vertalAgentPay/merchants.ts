/**
 * Lojas do Vertal Agent Pay. O preço SEMPRE vem daqui (servidor), nunca do texto do cliente nem do modelo.
 *
 * Fase 1 (pagamentos):
 *  - vertal_test     "Loja de teste Vertal": um item de teste + taxa de serviço. SKUs especiais simulam os casos difíceis
 *                    (teste-cvc = código de segurança recusado na 1ª tentativa; teste-incerto = resposta perdida no meio).
 *  - vertal_credits  Créditos do Vertal Dev (pacotes por VERTAL_AGENT_PAY_CREDIT_PACKS). A entrega dos créditos é fase 2:
 *                    por isso `liveReady=false` e, hoje, só roda em modo teste (nada é cobrado nem creditado).
 *
 * Fase 2 (fora deste PR): entrega de verdade (créditos, domínio, recarga de carteira de parceiro) e lojas externas.
 */
import type { AgentPayConfig, PayLang, RequestedItem } from "./core.ts";

export interface QuoteLine {
  label: string;
  qty: number;
  usdCents: number;
}

export interface MerchantQuote {
  lines: QuoteLine[];
  fees: QuoteLine[];
}

export type TestScenario = "ok" | "cvc_first" | "uncertain_first";

export interface Merchant {
  id: string;
  name: Record<PayLang, string>;
  /** false = não entrega de verdade ainda: nunca entra numa cobrança real. */
  liveReady: boolean;
  quote(items: RequestedItem[], lang: PayLang): MerchantQuote | null;
  /** Só no modo simulado: cenário do gateway para estes itens. */
  testScenario?(items: RequestedItem[]): TestScenario;
}

const SERVICE_FEE: Record<PayLang, string> = { pt: "Taxa de serviço", en: "Service fee", es: "Tasa de servicio" };

const TEST_ITEM: Record<string, Record<PayLang, string>> = {
  teste: { pt: "Item de teste", en: "Test item", es: "Artículo de prueba" },
  "teste-cvc": { pt: "Item de teste (CVC)", en: "Test item (CVC)", es: "Artículo de prueba (CVC)" },
  "teste-incerto": { pt: "Item de teste (resposta incerta)", en: "Test item (uncertain result)", es: "Artículo de prueba (resultado incierto)" },
};

export const vertalTestMerchant: Merchant = {
  id: "vertal_test",
  name: { pt: "Loja de teste Vertal", en: "Vertal test store", es: "Tienda de prueba Vertal" },
  liveReady: false,
  quote(items, lang) {
    if (!items.length || items.some((i) => !TEST_ITEM[i.sku])) return null;
    const lines = items.map((i) => ({ label: TEST_ITEM[i.sku][lang], qty: i.qty, usdCents: 100 * i.qty }));
    return { lines, fees: [{ label: SERVICE_FEE[lang], qty: 1, usdCents: 30 }] };
  },
  testScenario(items) {
    if (items.some((i) => i.sku === "teste-cvc")) return "cvc_first";
    if (items.some((i) => i.sku === "teste-incerto")) return "uncertain_first";
    return "ok";
  },
};

const CREDITS_LABEL: Record<PayLang, (n: string) => string> = {
  pt: (n) => `${n} créditos Vertal Dev`,
  en: (n) => `${n} Vertal Dev credits`,
  es: (n) => `${n} créditos Vertal Dev`,
};

export function creditsMerchant(cfg: Pick<AgentPayConfig, "creditPacks">): Merchant {
  return {
    id: "vertal_credits",
    name: { pt: "Créditos Vertal Dev", en: "Vertal Dev credits", es: "Créditos Vertal Dev" },
    liveReady: false,
    quote(items, lang) {
      if (items.length !== 1) return null;
      const m = /^pack-(\d{1,7})$/.exec(items[0].sku);
      const pack = m ? cfg.creditPacks.find((p) => p.credits === Number(m[1])) : null;
      if (!pack) return null;
      const n = new Intl.NumberFormat(lang === "en" ? "en-US" : lang === "es" ? "es-ES" : "pt-BR").format(pack.credits);
      return { lines: [{ label: CREDITS_LABEL[lang](n), qty: items[0].qty, usdCents: pack.usdCents * items[0].qty }], fees: [] };
    },
  };
}

/** Loja ligada pelo id (só as de VERTAL_AGENT_PAY_MERCHANTS). */
export function merchantFor(cfg: AgentPayConfig, id: string): Merchant | null {
  if (!cfg.merchants.includes(id)) return null;
  if (id === "vertal_test") return vertalTestMerchant;
  if (id === "vertal_credits" && cfg.creditPacks.length) return creditsMerchant(cfg);
  return null;
}

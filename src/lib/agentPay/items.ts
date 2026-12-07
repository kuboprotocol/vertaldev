// Vertal Agent Pay: validação dos itens e do idioma que chegam numa ação/passo do servidor. Módulo puro (testável em node).
// O preço nunca vem daqui: o servidor cota de novo a cada pedido.
export type PayLang = 'pt' | 'en' | 'es';

export interface PayRequestItem {
  sku: string;
  qty: number;
}

const LANGS: PayLang[] = ['pt', 'en', 'es'];
export function payLangOf(v: unknown): PayLang {
  return (LANGS.includes(v as PayLang) ? v : 'pt') as PayLang;
}

export function payItemsOf(v: unknown): PayRequestItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (x && typeof x === 'object' ? x as Record<string, unknown> : {}))
    .map((x) => ({ sku: String(x.sku ?? ''), qty: Math.floor(Number(x.qty ?? 1)) }))
    .filter((x) => /^[a-z0-9_.:-]{1,60}$/.test(x.sku) && x.qty >= 1 && x.qty <= 20)
    .slice(0, 10);
}

/**
 * Moeda do cliente na compra de domínio (regra do Laércio, 05/12/2026 14:36): o preço do cartão do pedido e a cobrança
 * saem na moeda do PAÍS do cliente (R$ no Brasil, € em Portugal, ¥ no Japão, MX$ no México…). O idioma NÃO decide a moeda.
 *
 * País, nesta ordem: país do cartão salvo (Stripe PaymentMethod card.country) → país do cliente no Stripe / perfil /
 * cobrança → país do pedido (cabeçalho cf-ipcountry) → sem país = US$.
 * Moeda que a conta Stripe da Vertal Company (BR) não aceita, sem cotação ou abaixo do mínimo do Stripe → US$, e o
 * cartão do pedido diz isso. PURO (sem rede, sem Deno): roda igual nas edge functions, no navegador e no vitest.
 */

/** País (ISO 3166-1 alfa-2) → moeda oficial (ISO 4217). Países sem moeda própria usam a moeda que circula lá. */
export const COUNTRY_CURRENCY: Readonly<Record<string, string>> = {
  AD: "EUR", AE: "AED", AF: "AFN", AG: "XCD", AI: "XCD", AL: "ALL", AM: "AMD", AO: "AOA", AR: "ARS", AS: "USD", AT: "EUR",
  AU: "AUD", AW: "AWG", AX: "EUR", AZ: "AZN", BA: "BAM", BB: "BBD", BD: "BDT", BE: "EUR", BF: "XOF", BG: "EUR", BH: "BHD",
  BI: "BIF", BJ: "XOF", BL: "EUR", BM: "BMD", BN: "BND", BO: "BOB", BQ: "USD", BR: "BRL", BS: "BSD", BT: "BTN", BW: "BWP",
  BY: "BYN", BZ: "BZD", CA: "CAD", CC: "AUD", CD: "CDF", CF: "XAF", CG: "XAF", CH: "CHF", CI: "XOF", CK: "NZD", CL: "CLP",
  CM: "XAF", CN: "CNY", CO: "COP", CR: "CRC", CU: "CUP", CV: "CVE", CW: "XCG", CX: "AUD", CY: "EUR", CZ: "CZK", DE: "EUR",
  DJ: "DJF", DK: "DKK", DM: "XCD", DO: "DOP", DZ: "DZD", EC: "USD", EE: "EUR", EG: "EGP", EH: "MAD", ER: "ERN", ES: "EUR",
  ET: "ETB", FI: "EUR", FJ: "FJD", FK: "FKP", FM: "USD", FO: "DKK", FR: "EUR", GA: "XAF", GB: "GBP", GD: "XCD", GE: "GEL",
  GF: "EUR", GG: "GBP", GH: "GHS", GI: "GIP", GL: "DKK", GM: "GMD", GN: "GNF", GP: "EUR", GQ: "XAF", GR: "EUR", GT: "GTQ",
  GU: "USD", GW: "XOF", GY: "GYD", HK: "HKD", HN: "HNL", HR: "EUR", HT: "HTG", HU: "HUF", ID: "IDR", IE: "EUR", IL: "ILS",
  IM: "GBP", IN: "INR", IO: "USD", IQ: "IQD", IR: "IRR", IS: "ISK", IT: "EUR", JE: "GBP", JM: "JMD", JO: "JOD", JP: "JPY",
  KE: "KES", KG: "KGS", KH: "KHR", KI: "AUD", KM: "KMF", KN: "XCD", KP: "KPW", KR: "KRW", KW: "KWD", KY: "KYD", KZ: "KZT",
  LA: "LAK", LB: "LBP", LC: "XCD", LI: "CHF", LK: "LKR", LR: "LRD", LS: "LSL", LT: "EUR", LU: "EUR", LV: "EUR", LY: "LYD",
  MA: "MAD", MC: "EUR", MD: "MDL", ME: "EUR", MF: "EUR", MG: "MGA", MH: "USD", MK: "MKD", ML: "XOF", MM: "MMK", MN: "MNT",
  MO: "MOP", MP: "USD", MQ: "EUR", MR: "MRU", MS: "XCD", MT: "EUR", MU: "MUR", MV: "MVR", MW: "MWK", MX: "MXN", MY: "MYR",
  MZ: "MZN", NA: "NAD", NC: "XPF", NE: "XOF", NF: "AUD", NG: "NGN", NI: "NIO", NL: "EUR", NO: "NOK", NP: "NPR", NR: "AUD",
  NU: "NZD", NZ: "NZD", OM: "OMR", PA: "PAB", PE: "PEN", PF: "XPF", PG: "PGK", PH: "PHP", PK: "PKR", PL: "PLN", PM: "EUR",
  PN: "NZD", PR: "USD", PS: "ILS", PT: "EUR", PW: "USD", PY: "PYG", QA: "QAR", RE: "EUR", RO: "RON", RS: "RSD", RU: "RUB",
  RW: "RWF", SA: "SAR", SB: "SBD", SC: "SCR", SD: "SDG", SE: "SEK", SG: "SGD", SH: "SHP", SI: "EUR", SJ: "NOK", SK: "EUR",
  SL: "SLE", SM: "EUR", SN: "XOF", SO: "SOS", SR: "SRD", SS: "SSP", ST: "STN", SV: "USD", SX: "XCG", SY: "SYP", SZ: "SZL",
  TC: "USD", TD: "XAF", TF: "EUR", TG: "XOF", TH: "THB", TJ: "TJS", TK: "NZD", TL: "USD", TM: "TMT", TN: "TND", TO: "TOP",
  TR: "TRY", TT: "TTD", TV: "AUD", TW: "TWD", TZ: "TZS", UA: "UAH", UG: "UGX", UM: "USD", US: "USD", UY: "UYU", UZ: "UZS",
  VA: "EUR", VC: "XCD", VE: "VES", VG: "USD", VI: "USD", VN: "VND", VU: "VUV", WF: "XPF", WS: "WST", XK: "EUR", YE: "YER",
  YT: "EUR", ZA: "ZAR", ZM: "ZMW", ZW: "USD",
};

/**
 * Moedas de cobrança (cartão) que uma conta Stripe do BRASIL aceita — lista "supported_presentment_currencies" do país BR
 * em https://docs.stripe.com/currencies (lida em 05/12/2026). Fora dela (ex.: BHD, JOD, KWD, OMR, TND, VES, CUP, IRR,
 * GHS, IQD…) a cobrança sai em US$. Dá para trocar sem deploy: VERTAL_DOMAIN_BUY_CURRENCIES="brl,usd,eur,…".
 */
export const STRIPE_BR_PRESENTMENT: readonly string[] = (
  "usd aed afn all amd ang aoa ars aud awg azn bam bbd bdt bif bmd bnd bob brl bsd bwp byn bzd cad cdf chf clp cny cop " +
  "crc cve czk djf dkk dop dzd egp etb eur fjd fkp gbp gel gip gmd gnf gtq gyd hkd hnl htg huf idr ils inr isk jmd jpy " +
  "kes kgs khr kmf krw kyd kzt lak lbp lkr lrd lsl mad mdl mga mkd mmk mnt mop mur mvr mwk mxn myr mzn nad ngn nio nok " +
  "npr nzd pab pen pgk php pkr pln pyg qar ron rsd rub rwf sar sbd scr sek sgd shp sle sos srd std szl thb tjs top try " +
  "ttd twd tzs uah ugx uyu uzs vnd vuv wst xaf xcd xcg xof xpf yer zar zmw"
).toUpperCase().split(" ");

/** Stripe: valor = unidade inteira (sem centavos). https://docs.stripe.com/currencies#zero-decimal */
export const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
/** Stripe: três casas (e o último dígito tem que ser 0). */
export const THREE_DECIMAL = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
/** Stripe: casos especiais — vai com 2 casas no `amount`, mas só unidade inteira (final "00"). */
export const WHOLE_UNITS_TWO_DECIMAL = new Set(["ISK", "UGX"]);

/** Casas decimais do `amount` no Stripe. */
export function minorExponent(currency: string): 0 | 2 | 3 {
  const c = String(currency ?? "").toUpperCase();
  if (ZERO_DECIMAL.has(c)) return 0;
  if (THREE_DECIMAL.has(c)) return 3;
  return 2;
}

/** Mínimo de cobrança do Stripe (em unidades da moeda). https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts */
const STRIPE_MIN_UNITS: Record<string, number> = {
  USD: 0.5, AED: 2, ARS: 0.5, AUD: 0.5, BRL: 0.5, CAD: 0.5, CHF: 0.5, COP: 0.5, CZK: 15, DKK: 2.5, EUR: 0.5, GBP: 0.3,
  HKD: 4, HUF: 175, IDR: 0.5, ILS: 0.5, INR: 0.5, JPY: 50, KRW: 50, MXN: 10, MYR: 2, NOK: 3, NZD: 0.5, PHP: 0.5, PLN: 2,
  RON: 2, RUB: 0.5, SEK: 3, SGD: 0.5, THB: 10, ZAR: 0.5,
};
/** A conta liquida em BRL: toda cobrança convertida precisa valer pelo menos US$ 0,50 (mais folgado que R$ 0,50). */
export const MIN_CHARGE_USD_CENTS = 50;

export function stripeMinimumMinor(currency: string): number | null {
  const u = STRIPE_MIN_UNITS[String(currency ?? "").toUpperCase()];
  return u == null ? null : Math.round(u * 10 ** minorExponent(currency));
}

/** País válido (2 letras). Descarta os códigos especiais do Cloudflare: XX (desconhecido) e T1 (Tor). */
export function cleanCountry(v: unknown): string | null {
  const c = String(v ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) && c !== "XX" && c !== "T1" && c !== "ZZ" ? c : null;
}

/**
 * País do pedido pelos cabeçalhos HTTP. No Supabase o `cf-ipcountry` aparece nos logs do gateway (edge_logs), mas não
 * na lista do que chega à função (function_edge_logs) — não dá para contar com ele. Ordem: cabeçalhos de geolocalização
 * (cf-ipcountry, x-vercel-ip-country, cloudfront-viewer-country, x-country-code) → região do Accept-Language do
 * navegador ("pt-BR" → BR). Só o 1º idioma da lista conta, e só com região; "pt" sozinho não vira país.
 */
export const GEO_COUNTRY_HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code"] as const;
type HeaderGetter = { get(name: string): string | null } | null | undefined;
export function countryFromHeaders(headers: HeaderGetter): string | null {
  if (!headers || typeof headers.get !== "function") return null;
  for (const h of GEO_COUNTRY_HEADERS) {
    const c = cleanCountry(headers.get(h));
    if (c) return c;
  }
  return countryFromLocale(String(headers.get("accept-language") ?? "").split(",")[0]);
}

/** "pt-BR" / "pt_BR" / "es-419" → país (só região de 2 letras). */
export function countryFromLocale(locale: unknown): string | null {
  const m = /^[a-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})(?:[-_;]|$)/i.exec(String(locale ?? "").trim());
  return m ? cleanCountry(m[1]) : null;
}

/** Fuso do navegador (Intl) → país, para os fusos sem ambiguidade mais comuns. Fora da lista = null. */
const TZ_COUNTRY: Record<string, string> = {
  "America/Sao_Paulo": "BR", "America/Fortaleza": "BR", "America/Recife": "BR", "America/Bahia": "BR", "America/Belem": "BR",
  "America/Maceio": "BR", "America/Araguaina": "BR", "America/Santarem": "BR", "America/Manaus": "BR", "America/Cuiaba": "BR",
  "America/Campo_Grande": "BR", "America/Porto_Velho": "BR", "America/Boa_Vista": "BR", "America/Rio_Branco": "BR",
  "America/Eirunepe": "BR", "America/Noronha": "BR", "Brazil/East": "BR",
  "Europe/Lisbon": "PT", "Atlantic/Azores": "PT", "Atlantic/Madeira": "PT", "Europe/Madrid": "ES", "Europe/Paris": "FR",
  "Europe/Berlin": "DE", "Europe/Rome": "IT", "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Amsterdam": "NL",
  "America/Mexico_City": "MX", "America/Argentina/Buenos_Aires": "AR", "America/Buenos_Aires": "AR", "America/Santiago": "CL",
  "America/Bogota": "CO", "America/Lima": "PE", "America/Montevideo": "UY", "America/Asuncion": "PY", "Asia/Tokyo": "JP",
  "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Australia/Sydney": "AU", "Pacific/Auckland": "NZ",
};
export function countryFromTimeZone(tz: unknown): string | null {
  return TZ_COUNTRY[String(tz ?? "").trim()] ?? null;
}

/** País que o próprio navegador indica (fuso primeiro, depois a região do idioma). Só entra sem cartão/cliente/IP. */
export function clientCountryHint(timeZone: unknown, browserLocale: unknown): string | null {
  return countryFromTimeZone(timeZone) ?? countryFromLocale(browserLocale);
}

export type CountrySource = "card" | "customer" | "request" | "default";
/** Por que a cobrança caiu em US$ (o cartão do pedido mostra o aviso). */
export type CurrencyFallback = "unsupported" | "no_rate" | "below_minimum";

export interface CurrencyChoice {
  /** Moeda da cobrança (ISO 4217, maiúsculas). */
  currency: string;
  /** País do cliente, quando conhecido. */
  country: string | null;
  source: CountrySource;
  /** Moeda do país (a que o cliente deveria ver). Diferente de `currency` quando houve recuo para US$. */
  native: string;
  fallback: CurrencyFallback | null;
}

export interface CountryHints {
  cardCountry?: string | null;
  customerCountry?: string | null;
  requestCountry?: string | null;
}

/** Escolhe a moeda pelo país. O idioma não entra aqui. */
export function chooseCurrency(hints: CountryHints, supported: readonly string[] = STRIPE_BR_PRESENTMENT): CurrencyChoice {
  const order: Array<[CountrySource, unknown]> = [["card", hints.cardCountry], ["customer", hints.customerCountry], ["request", hints.requestCountry]];
  let country: string | null = null;
  let source: CountrySource = "default";
  for (const [s, v] of order) {
    const c = cleanCountry(v);
    if (c) { country = c; source = s; break; }
  }
  if (!country) return { currency: "USD", country: null, source: "default", native: "USD", fallback: null };
  const native = COUNTRY_CURRENCY[country] ?? "USD";
  // Stripe: cartão emitido no Brasil só pode ser cobrado em BRL.
  if (source === "card" && country === "BR") return { currency: "BRL", country, source, native: "BRL", fallback: null };
  const ok = supported.map((x) => x.toUpperCase()).includes(native);
  return ok ? { currency: native, country, source, native, fallback: null } : { currency: "USD", country, source, native, fallback: "unsupported" };
}

/** Recua para US$ (sem cotação, abaixo do mínimo). Mantém país e moeda nativa para o aviso. */
export function fallbackToUsd(choice: CurrencyChoice, why: CurrencyFallback): CurrencyChoice {
  return { ...choice, currency: "USD", fallback: why };
}

/**
 * US$ (centavos) → moeda local no `amount` do Stripe. Fora do dólar: câmbio × (1 + folga), arredondado PARA CIMA à
 * unidade inteira (R$ 84,00; ¥ 2.330; € 13,00) — preço redondo e válido em toda moeda (zero, duas e três casas, ISK/UGX).
 * Em US$ fica o valor exato em centavos.
 */
export function convertUsdCents(usdCents: number, currency: string, rate: number, bufferPercent: number): number {
  const c = currency.toUpperCase();
  if (c === "USD") return usdCents;
  const units = (usdCents / 100) * rate * (1 + bufferPercent / 100);
  const whole = Math.max(1, Math.ceil(units - 1e-9));
  return whole * 10 ** minorExponent(c);
}

/** Câmbio efetivo (unidades locais por US$ 1, já com a folga), para o selo e a auditoria. */
export function effectiveRate(rate: number, bufferPercent: number): number {
  return Math.round(rate * (1 + bufferPercent / 100) * 1e6) / 1e6;
}

export function meetsStripeMinimum(amountMinor: number, currency: string, usdCents: number): boolean {
  const min = stripeMinimumMinor(currency);
  return usdCents >= MIN_CHARGE_USD_CENTS && (min == null || amountMinor >= min);
}

const LANG_DEFAULT_LOCALE: Record<string, string> = { pt: "pt-BR", en: "en-US", es: "es-ES" };

function validLocale(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || s.length > 35) return null;
  try {
    const [c] = Intl.getCanonicalLocales(s);
    return c && Intl.NumberFormat.supportedLocalesOf([c]).length ? c : null;
  } catch {
    return null;
  }
}

/**
 * Locale do cliente para formatar o valor: o do navegador dele quando bate com o idioma da conversa; senão idioma +
 * país (pt + PT → pt-PT; es + MX → es-MX); senão o padrão do idioma.
 */
export function clientLocale(lang: string, country: string | null, browserLocale?: unknown): string {
  const b = validLocale(browserLocale);
  if (b && b.split("-")[0].toLowerCase() === lang) return b;
  const byCountry = country ? validLocale(`${lang}-${country}`) : null;
  return byCountry ?? LANG_DEFAULT_LOCALE[lang] ?? "pt-BR";
}

/** Valor no formato do cliente (Intl.NumberFormat). `minor` está nas casas do Stripe para essa moeda. */
export function formatMoney(minor: number, currency: string, locale: string): string {
  const c = String(currency || "USD").toUpperCase();
  const value = minor / 10 ** minorExponent(c);
  const loc = LANG_DEFAULT_LOCALE[locale] ?? validLocale(locale) ?? "pt-BR";
  let out: string;
  try {
    out = new Intl.NumberFormat(loc, { style: "currency", currency: c }).format(value);
  } catch {
    out = `${c} ${value.toFixed(minorExponent(c))}`;
  }
  return out.replace(/[\u00a0\u202f]/g, " ");
}

const NOTE: Record<string, (native: string, why: CurrencyFallback) => string> = {
  pt: (n, w) => w === "unsupported" ? `Cobrança em dólar (US$): o pagamento da Vertal ainda não aceita ${n}.`
    : w === "no_rate" ? `Cobrança em dólar (US$): não consegui a cotação de ${n} agora.`
    : `Cobrança em dólar (US$): o valor fica abaixo do mínimo de cobrança em ${n}.`,
  en: (n, w) => w === "unsupported" ? `Charged in US dollars: Vertal's payments don't support ${n} yet.`
    : w === "no_rate" ? `Charged in US dollars: I couldn't get the ${n} exchange rate right now.`
    : `Charged in US dollars: the amount is below the minimum charge in ${n}.`,
  es: (n, w) => w === "unsupported" ? `Cobro en dólares (US$): los pagos de Vertal aún no aceptan ${n}.`
    : w === "no_rate" ? `Cobro en dólares (US$): no pude obtener la cotización de ${n} ahora.`
    : `Cobro en dólares (US$): el monto queda por debajo del mínimo de cobro en ${n}.`,
};

/** Aviso do cartão do pedido quando a cobrança caiu em US$; null quando está na moeda do país. */
export function currencyNote(lang: string, choice: Pick<CurrencyChoice, "fallback" | "native">): string | null {
  if (!choice.fallback || choice.native === "USD") return null;
  return (NOTE[lang] ?? NOTE.pt)(choice.native, choice.fallback);
}

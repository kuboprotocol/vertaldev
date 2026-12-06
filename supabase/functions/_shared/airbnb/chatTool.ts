// Conector Airbnb · ferramenta "airbnb_search" do agente do Vertal Chat. Módulo puro.
// Só entra no prompt com a flag do servidor ligada para a conta E a conversa falando de hospedagem/estadia/Airbnb.
// Fora disso o prompt é byte a byte o de antes (mesmo padrão de CAMERAS / DNS_TOOLS).

export interface AirbnbAction {
  tool: "airbnb_search";
  place: string;
  checkin?: string;
  checkout?: string;
  adults?: number;
  children?: number;
  infants?: number;
  pets?: number;
  price_min?: number;
  price_max?: number;
  currency?: string;
  type?: string;
  amenities?: string[];
  bedrooms?: number;
  lang?: string;
}

export const AIRBNB_TOOL_PROMPT =
  '- {"tool":"airbnb_search","place":"cidade, estado/país","checkin":"AAAA-MM-DD","checkout":"AAAA-MM-DD","adults":2,"children":0,"pets":0,"price_min":0,"price_max":600,"currency":"BRL","type":"entire|private|shared|hotel","amenities":["wifi","pool","parking","kitchen","ac","washer","workspace","hot_tub"],"bedrooms":1,"lang":"pt|en|es"} → ' +
  'busca hospedagens no Airbnb: mostra um cartão com até 6 opções (nome, preço quando o Airbnb mostrou, nota, foto, link) e o botão "Abrir no Airbnb" com os filtros. Só "place" é obrigatório; preço é por noite na moeda do pedido. Não faz login nem reserva.';

export const AIRBNB_RULES =
  "Hospedagem: para pedido de hospedagem, estadia, onde ficar, aluguel por temporada, pousada/casa/apartamento para viagem ou Airbnb, use airbnb_search direto (sem perguntar antes se o destino estiver claro). " +
  "Converta datas relativas (\"fim de semana que vem\", \"20 a 27 de dezembro\") para AAAA-MM-DD com a data de hoje abaixo; sem datas, busque assim mesmo e diga em uma frase que com datas aparece o preço final. " +
  "Nunca invente preço, nota, disponibilidade ou anúncio: use só o que a ferramenta devolveu. Quem confirma e reserva é o próprio Airbnb (o usuário abre o link). " +
  "Não diga que a Vertal é parceira do Airbnb.";

const STAY_WORDS =
  /(^|[^\p{L}])(airbnb|air bnb|hospedage(m|ns)|hosped(ar|e|o)|pousadas?|onde ficar|lugar para ficar|aluguel por temporada|casa de temporada|estadias?|di[áa]rias?|hostel|alojamientos?|hospedajes?|d[óo]nde (me )?quedo|donde quedarme|alquiler vacacional|caba[ñn]as?|stays|place to stay|where to stay|lodging|accommodations?|vacation rentals?|holiday rentals?|cabins?|beach house|casa de praia|chal[ée]s?)(?=$|[^\p{L}])/iu;

export function wantsAirbnb(texts: Array<string | { content?: unknown } | unknown>): boolean {
  return texts.some((t) => {
    const s = typeof t === "string" ? t : t && typeof (t as { content?: unknown }).content === "string" ? (t as { content: string }).content : JSON.stringify(t ?? "");
    return STAY_WORDS.test(s) || s.includes('"tool":"airbnb_search"');
  });
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "");
const numOrUndef = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[^\d.,]/g, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Valida a ação do modelo. Sem destino → null (a ação some, como nas outras ferramentas). */
export function parseAirbnbAction(a: Record<string, unknown>): AirbnbAction | null {
  const place = clip(a.place ?? a.destination ?? a.location ?? a.query, 120);
  if (place.length < 2) return null;
  const out: AirbnbAction = { tool: "airbnb_search", place };
  for (const k of ["checkin", "checkout", "currency", "type", "lang"] as const) {
    const v = clip(a[k] ?? (k === "checkin" ? a.check_in : k === "checkout" ? a.check_out : k === "type" ? a.room_type : undefined), 40);
    if (v) out[k] = v;
  }
  for (const k of ["adults", "children", "infants", "pets", "price_min", "price_max", "bedrooms"] as const) {
    const v = numOrUndef(a[k] ?? (k === "adults" ? a.guests : k === "price_min" ? a.priceMin : k === "price_max" ? a.priceMax : undefined));
    if (v !== undefined) out[k] = v;
  }
  if (a.pets === true) out.pets = 1;
  const am = Array.isArray(a.amenities) ? a.amenities : typeof a.amenities === "string" ? a.amenities.split(",") : [];
  const amenities = am.map((x) => clip(x, 40)).filter(Boolean).slice(0, 8);
  if (amenities.length) out.amenities = amenities;
  return out;
}

export function airbnbPriceLabel(credits: number): string {
  return credits > 0
    ? `${credits} crédito${credits === 1 ? "" : "s"} quando mostra hospedagens (devolvido se falhar); só o link é grátis`
    : "grátis";
}

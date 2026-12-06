// Conector Airbnb (Vertal Chat) · parte pura: pedido → filtros → link da busca no airbnb.com, leitura do
// robots.txt e transformação das páginas lidas em até 6 hospedagens. Sem Deno nem DOM (vitest testa isto).
//
// Regras (docs/AIRBNB-CONECTOR.md):
// - O Airbnb não tem API pública. Nada de login, reserva, contornar bloqueio/captcha ou ler caminho que o
//   robots.txt do Airbnb proíbe. Uma página por pedido.
// - Nunca inventar preço: preço só aparece quando veio da página de resultados do próprio Airbnb, lida agora,
//   com as datas do pedido. Resultado de buscador (índice da web) não leva preço.
// - O link "Abrir no Airbnb" sempre existe (é o caminho de reserva: a pessoa confere e reserva no Airbnb).
import { parseDdgMarkdown } from "../chatWeb.ts";

export type AirbnbLang = "pt" | "en" | "es";
export const AIRBNB_LANGS: readonly AirbnbLang[] = ["pt", "en", "es"];

export type AirbnbRoomType = "entire" | "private" | "shared" | "hotel";

/** Comodidades com id conhecido no filtro amenities[] do airbnb.com. */
export const AIRBNB_AMENITIES = {
  wifi: 4,
  kitchen: 8,
  washer: 33,
  dryer: 34,
  ac: 5,
  heating: 30,
  workspace: 47,
  tv: 58,
  pool: 7,
  hot_tub: 25,
  parking: 9,
  gym: 15,
} as const;
export type AirbnbAmenity = keyof typeof AIRBNB_AMENITIES;

const ROOM_TYPE_PARAM: Record<AirbnbRoomType, string> = {
  entire: "Entire home/apt",
  private: "Private room",
  shared: "Shared room",
  hotel: "Hotel room",
};

export const AIRBNB_LIMITS = {
  maxListings: 6,
  placeChars: 120,
  maxGuests: 16,
  maxPrice: 1_000_000,
  /** Até quantos dias à frente aceitamos datas (o Airbnb abre o calendário ~2 anos). */
  maxDaysAhead: 730,
  maxNights: 365,
} as const;

export interface AirbnbQuery {
  place: string;
  checkin?: string;
  checkout?: string;
  adults?: number;
  children?: number;
  infants?: number;
  pets?: number;
  priceMin?: number;
  priceMax?: number;
  currency?: string;
  roomType?: AirbnbRoomType;
  amenities: AirbnbAmenity[];
  bedrooms?: number;
  beds?: number;
  bathrooms?: number;
  lang: AirbnbLang;
}

export interface AirbnbListing {
  id: string;
  name: string;
  url: string;
  /** Preço como o Airbnb mostrou (ex.: "R$ 350 noite"). Só vem da página do Airbnb lida agora. */
  price?: string;
  /** Total da estadia como o Airbnb mostrou (ex.: "R$ 2.450 no total"). */
  total?: string;
  rating?: string;
  reviews?: number;
  photo?: string;
  /** Linha curta (tipo do lugar, quartos) quando a página/buscador mostrou. */
  subtitle?: string;
}

export type AirbnbSource = "airbnb" | "web" | "none";

export interface AirbnbSearchResult {
  ok: boolean;
  lang: AirbnbLang;
  /** Link da busca completa no Airbnb, com os filtros. */
  url: string;
  /** Resumo dos filtros para o cartão ("Florianópolis · 20–27 dez · 2 hóspedes"). */
  label: string;
  mode: "read" | "link";
  source: AirbnbSource;
  listings: AirbnbListing[];
  /** Frase para o usuário (por que só o link, de onde vieram as hospedagens). */
  note: string;
  /** Créditos cobrados neste pedido (0 = grátis/estornado/admin). */
  credits: number;
  cached?: boolean;
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");

/** "1.200" / "1,200" / "350,50" / 600 → número. */
export function parseAmount(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !v.trim()) return NaN;
  let s = v.replace(/[^\d.,]/g, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else s = s.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return s ? Number(s) : NaN;
}

function int(v: unknown, min: number, max: number): number | undefined {
  const n = parseAmount(v);
  if (!Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  return r < min ? undefined : Math.min(r, max);
}

/** Idioma pelo texto (pt/en/es). Sem pista clara = pt (público principal do Vertal). */
export function detectAirbnbLang(text: string): AirbnbLang {
  const s = ` ${text.toLowerCase()} `;
  const es = (s.match(/\b(alojamiento|hospedaje|busca(me)?|quiero|noches?|personas|niños|para el|baratos?|cerca de|del|una casa|habitación|playa|semana que viene|en la)\b/g) ?? []).length;
  const pt = (s.match(/\b(hospedagem|hospedagens|pousada|quero|noites?|pessoas|crianças|para o|barat[oa]s?|perto d[eoa]|casa de praia|quarto|semana que vem|na praia|achar|ache|procure|você|voce|não|nao)\b/g) ?? []).length;
  const en = (s.match(/\b(find|stay|stays|place to stay|cheap|nights?|people|guests|kids|near|the|for|with|under|week|weekend|apartment|room|lodging)\b/g) ?? []).length;
  if (en > pt && en > es) return "en";
  if (es > pt && es >= en) return "es";
  return "pt";
}

const MONTHS: Record<string, number> = {
  jan: 1, janeiro: 1, january: 1, enero: 1, fev: 2, fevereiro: 2, feb: 2, february: 2, febrero: 2,
  mar: 3, "março": 3, marco: 3, march: 3, marzo: 3, abr: 4, abril: 4, apr: 4, april: 4,
  mai: 5, maio: 5, may: 5, mayo: 5, jun: 6, junho: 6, june: 6, junio: 6, jul: 7, julho: 7, july: 7, julio: 7,
  ago: 8, agosto: 8, aug: 8, august: 8, set: 9, setembro: 9, sep: 9, sept: 9, september: 9, septiembre: 9,
  out: 10, outubro: 10, oct: 10, october: 10, octubre: 10, nov: 11, novembro: 11, november: 11, noviembre: 11,
  dez: 12, dezembro: 12, dec: 12, december: 12, dic: 12, diciembre: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Data do pedido → YYYY-MM-DD. Aceita ISO, DD/MM/AAAA, DD/MM e "20 de dezembro" (sem ano = próxima ocorrência). */
export function normalizeDate(raw: unknown, today: string): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().toLowerCase();
  const [ty, tm, td] = today.split("-").map(Number);
  let y: number, m: number, d: number;
  let mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (mt) {
    [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  } else if ((mt = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/))) {
    d = Number(mt[1]);
    m = Number(mt[2]);
    y = mt[3] ? Number(mt[3].length === 2 ? `20${mt[3]}` : mt[3]) : ty;
    if (!mt[3] && (m < tm || (m === tm && d < td))) y = ty + 1;
  } else if ((mt = s.match(/^(\d{1,2})\s*(?:de\s+)?([a-zç]+)\.?(?:\s*(?:de\s+)?(\d{4}))?$/)) && MONTHS[mt[2]]) {
    d = Number(mt[1]);
    m = MONTHS[mt[2]];
    y = mt[3] ? Number(mt[3]) : ty;
    if (!mt[3] && (m < tm || (m === tm && d < td))) y = ty + 1;
  } else {
    return undefined;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const AMENITY_WORDS: Array<[AirbnbAmenity, RegExp]> = [
  ["wifi", /wi-?fi|internet/i],
  ["kitchen", /cozinha|kitchen|cocina/i],
  ["washer", /m[áa]quina de lavar|lavadora|washer|washing machine|lava-?roupas?/i],
  ["dryer", /secadora|dryer/i],
  ["ac", /ar[- ]condicionado|\bac\b|air[- ]condition|aire acondicionado/i],
  ["heating", /aquecimento|calefacci[óo]n|heating/i],
  ["workspace", /espa[çc]o de trabalho|home ?office|workspace|escritorio|lugar para trabajar/i],
  ["tv", /\btv\b|televis/i],
  ["pool", /piscina|\bpool\b/i],
  ["hot_tub", /hidromassagem|jacuzzi|ofur[ôo]|hot[ _]tub|banheira/i],
  ["parking", /estacionamento|garagem|parking|aparcamiento|estacionamiento|\bvaga\b/i],
  ["gym", /academia|\bgym\b|gimnasio/i],
];

/** Comodidades a partir de uma lista (chaves ou palavras livres). Ignora o que não tem id conhecido. */
export function normalizeAmenities(raw: unknown): AirbnbAmenity[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;]/) : [];
  const out = new Set<AirbnbAmenity>();
  for (const item of list) {
    const s = String(item ?? "").trim().toLowerCase();
    if (!s) continue;
    if (s in AIRBNB_AMENITIES) { out.add(s as AirbnbAmenity); continue; }
    for (const [k, re] of AMENITY_WORDS) if (re.test(s)) out.add(k);
  }
  return [...out].slice(0, 8);
}

function normalizeRoomType(raw: unknown): AirbnbRoomType | undefined {
  const s = String(raw ?? "").toLowerCase();
  if (!s || /any|qualquer|cualquier/.test(s)) return undefined;
  if (/shared|compartilh|compartid/.test(s)) return "shared";
  if (/hotel/.test(s)) return "hotel";
  if (/entire|inteir|casa toda|apartamento todo|completo|entero|whole/.test(s)) return "entire";
  if (/private|privad|privativ|quarto|habitaci[óo]n|room/.test(s)) return "private";
  return undefined;
}

/**
 * Completa o que o modelo não mandou a partir do texto do próprio pedido (hóspedes, faixa de preço,
 * pet, tipo, comodidades). Só preenche campo vazio: o que o modelo mandou vale mais.
 */
export function extractFromText(text: string): Record<string, unknown> {
  const s = text.toLowerCase();
  const out: Record<string, unknown> = {};
  const n = (re: RegExp) => { const m = s.match(re); return m ? Number(m[1]) : undefined; };
  const adults = n(/(\d{1,2})\s*(?:adult[oa]s?|adults?)/);
  const people = n(/(\d{1,2})\s*(?:pessoas|people|persons|personas|h[óo]spedes|guests|hu[ée]spedes)/);
  const kids = n(/(\d{1,2})\s*(?:crian[çc]as?|children|kids|ni[ñn]os|ni[ñn]as)/);
  const babies = n(/(\d{1,2})\s*(?:beb[êée]s?|babies|infants)/);
  if (adults) out.adults = adults;
  else if (people) out.adults = Math.max(1, people - (kids ?? 0));
  if (kids) out.children = kids;
  if (babies) out.infants = babies;
  if (/(^|[^\p{L}])(pet|pets|cachorro|cachorra|c[ãa]o|gato|dog|cat|perro|mascota)(?=$|[^\p{L}])/u.test(s)) out.pets = 1;
  const money = String.raw`(?:r\$|us\$|\$|€|eur|usd|brl)?\s*(\d+(?:[.,]\d+)*)`;
  const range = s.match(new RegExp(`(?:entre|between)\\s*${money}\\s*(?:e|and|y|a)\\s*${money}`));
  if (range) { out.price_min = range[1]; out.price_max = range[2]; }
  const max = s.match(new RegExp(`(?:at[ée]|no m[áa]ximo|m[áa]ximo|under|up to|max(?:imum)?|hasta|menos de|below)\\s*${money}`));
  if (!range && max) out.price_max = max[1];
  const min = s.match(new RegExp(`(?:a partir de|acima de|from|over|desde|m[áa]s de|more than)\\s*${money}`));
  if (!range && min) out.price_min = min[1];
  if (/r\$|reais|\bbrl\b/.test(s)) out.currency = "BRL";
  else if (/€|\beur\b|euros?/.test(s)) out.currency = "EUR";
  else if (/us\$|\busd\b|d[óo]lar/.test(s)) out.currency = "USD";
  const rooms = n(/(\d{1,2})\s*(?:quartos|bedrooms|habitaciones|dormit[óo]rios)/);
  if (rooms) out.bedrooms = rooms;
  const type = normalizeRoomType(s.match(/(casa inteira|apartamento inteiro|lugar inteiro|entire (?:home|place|apartment)|whole (?:home|place)|quarto (?:privativo|privado)|private room|quarto compartilhado|shared room|alojamiento entero|habitaci[óo]n privada)/)?.[1]);
  if (type) out.type = type;
  const am = AMENITY_WORDS.filter(([, re]) => re.test(s)).map(([k]) => k);
  if (am.length) out.amenities = am;
  return out;
}

export type NormalizeOutcome =
  | { ok: true; query: AirbnbQuery; notes: Array<"dates_dropped" | "dates_incomplete"> }
  | { ok: false; error: "missing_place"; lang: AirbnbLang };

/**
 * Ação do modelo (+ texto do pedido) → filtros válidos. Datas no passado, ao contrário ou longe demais
 * saem (a busca segue sem datas e a nota diz isso). Destino é o único campo obrigatório.
 */
export function normalizeAirbnbQuery(raw: Record<string, unknown>, opts: { today: string; text?: string; lang?: string }): NormalizeOutcome {
  const fromText = opts.text ? extractFromText(opts.text) : {};
  const pick = (k: string, ...alts: string[]): unknown => {
    for (const key of [k, ...alts]) if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") return raw[key];
    return fromText[k];
  };
  const langRaw = String(raw.lang ?? opts.lang ?? "").slice(0, 2).toLowerCase();
  const place = clip(pick("place", "destination", "location", "query"), AIRBNB_LIMITS.placeChars);
  const lang: AirbnbLang = (AIRBNB_LANGS as readonly string[]).includes(langRaw) ? (langRaw as AirbnbLang) : detectAirbnbLang(`${opts.text ?? ""} ${place}`);
  if (place.length < 2) return { ok: false, error: "missing_place", lang };
  const notes: Array<"dates_dropped" | "dates_incomplete"> = [];
  let checkin = normalizeDate(pick("checkin", "check_in"), opts.today);
  let checkout = normalizeDate(pick("checkout", "check_out"), opts.today);
  if (checkin && checkout) {
    const ahead = dayDiff(opts.today, checkin);
    const nights = dayDiff(checkin, checkout);
    if (ahead < 0 || nights <= 0 || nights > AIRBNB_LIMITS.maxNights || ahead > AIRBNB_LIMITS.maxDaysAhead) {
      notes.push("dates_dropped");
      checkin = undefined;
      checkout = undefined;
    }
  } else if (checkin || checkout) {
    notes.push("dates_incomplete");
    checkin = undefined;
    checkout = undefined;
  }
  let priceMin = int(pick("price_min", "priceMin"), 0, AIRBNB_LIMITS.maxPrice);
  let priceMax = int(pick("price_max", "priceMax"), 1, AIRBNB_LIMITS.maxPrice);
  if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  if (priceMin === 0) priceMin = undefined;
  const currency = String(pick("currency") ?? "").toUpperCase();
  const q: AirbnbQuery = {
    place,
    lang,
    amenities: normalizeAmenities(pick("amenities")),
    ...(checkin && checkout ? { checkin, checkout } : {}),
  };
  const adults = int(pick("adults", "guests"), 1, AIRBNB_LIMITS.maxGuests);
  const children = int(pick("children"), 1, AIRBNB_LIMITS.maxGuests);
  const infants = int(pick("infants"), 1, 5);
  const pets = raw.pets === true ? 1 : int(pick("pets"), 1, 5);
  if (adults) q.adults = adults;
  if (children) q.children = children;
  if (infants) q.infants = infants;
  if (pets) q.pets = pets;
  if (priceMin !== undefined) q.priceMin = priceMin;
  if (priceMax !== undefined) q.priceMax = priceMax;
  if (/^[A-Z]{3}$/.test(currency)) q.currency = currency;
  const roomType = normalizeRoomType(pick("type", "room_type", "roomType"));
  if (roomType) q.roomType = roomType;
  const bedrooms = int(pick("bedrooms", "min_bedrooms"), 1, 20);
  const beds = int(pick("beds", "min_beds"), 1, 30);
  const bathrooms = int(pick("bathrooms", "min_bathrooms"), 1, 20);
  if (bedrooms) q.bedrooms = bedrooms;
  if (beds) q.beds = beds;
  if (bathrooms) q.bathrooms = bathrooms;
  return { ok: true, query: q, notes };
}

/** Domínio do Airbnb no idioma da pessoa (moeda e textos do site acompanham o domínio .com.br). */
export function airbnbHost(lang: AirbnbLang): string {
  return lang === "pt" ? "www.airbnb.com.br" : "www.airbnb.com";
}

/** "Florianópolis, SC" → "Florian%C3%B3polis--SC" (formato do caminho /s/<lugar>/homes do Airbnb). */
export function airbnbPlaceSlug(place: string): string {
  return place
    .split(",")
    .map((part) => part.trim().replace(/[/?#\\%&]+/g, " ").replace(/\s+/g, "-"))
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("--");
}

/** Link da busca no Airbnb com todos os filtros (é o "Abrir no Airbnb"). */
export function buildAirbnbSearchUrl(q: AirbnbQuery): string {
  const p: string[] = [];
  const add = (k: string, v: string | number) => p.push(`${k}=${encodeURIComponent(String(v))}`);
  if (q.checkin && q.checkout) { add("checkin", q.checkin); add("checkout", q.checkout); }
  if (q.adults) add("adults", q.adults);
  if (q.children) add("children", q.children);
  if (q.infants) add("infants", q.infants);
  if (q.pets) add("pets", q.pets);
  if (q.priceMin !== undefined) add("price_min", q.priceMin);
  if (q.priceMax !== undefined) add("price_max", q.priceMax);
  if (q.roomType) add("room_types%5B%5D", ROOM_TYPE_PARAM[q.roomType]);
  for (const a of q.amenities) add("amenities%5B%5D", AIRBNB_AMENITIES[a]);
  if (q.bedrooms) add("min_bedrooms", q.bedrooms);
  if (q.beds) add("min_beds", q.beds);
  if (q.bathrooms) add("min_bathrooms", q.bathrooms);
  if (q.currency) add("currency", q.currency);
  const path = `/s/${airbnbPlaceSlug(q.place) || "homes"}/homes`;
  return `https://${airbnbHost(q.lang)}${path}${p.length ? `?${p.join("&")}` : ""}`;
}

/** Link de um anúncio com as datas/hóspedes do pedido (o Airbnb usa check_in/check_out no /rooms). */
export function buildAirbnbListingUrl(id: string, q: AirbnbQuery): string {
  const p = new URLSearchParams();
  if (q.checkin && q.checkout) { p.set("check_in", q.checkin); p.set("check_out", q.checkout); }
  if (q.adults) p.set("adults", String(q.adults));
  if (q.children) p.set("children", String(q.children));
  if (q.infants) p.set("infants", String(q.infants));
  if (q.pets) p.set("pets", String(q.pets));
  const s = p.toString();
  return `https://${airbnbHost(q.lang)}/rooms/${id}${s ? `?${s}` : ""}`;
}

// ─── robots.txt ─────────────────────────────────────────────────────────────

/** Nome do nosso agente no User-Agent (o grupo "*" vale enquanto o Airbnb não tiver um grupo com este nome). */
export const AIRBNB_BOT_UA = "VertalBot";

interface RobotsRule { allow: boolean; path: string }

/** Regras do grupo que vale para `agent` (grupo com o nome dele; senão "*"). */
export function robotsRulesFor(txt: string, agent: string = AIRBNB_BOT_UA): RobotsRule[] {
  const groups: Array<{ agents: string[]; rules: RobotsRule[] }> = [];
  let cur: { agents: string[]; rules: RobotsRule[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow" || key === "disallow") {
      if (key === "disallow" && !val) continue; // "Disallow:" vazio = tudo liberado
      cur.rules.push({ allow: key === "allow", path: val });
    }
  }
  const a = agent.toLowerCase();
  const own = groups.filter((g) => g.agents.some((x) => x !== "*" && a.includes(x)));
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function ruleMatches(rulePath: string, path: string): boolean {
  const anchored = rulePath.endsWith("$");
  const body = anchored ? rulePath.slice(0, -1) : rulePath;
  const re = new RegExp(`^${body.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path);
}

/**
 * O robots.txt deixa `agent` ler `pathWithQuery`? Regra mais longa vence; empate = Allow (padrão do Google).
 * Sem regra que case = liberado.
 */
export function robotsAllows(txt: string, pathWithQuery: string, agent: string = AIRBNB_BOT_UA): boolean {
  let best: RobotsRule | null = null;
  for (const r of robotsRulesFor(txt, agent)) {
    if (!ruleMatches(r.path, pathWithQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

// ─── Páginas lidas → hospedagens ────────────────────────────────────────────

const ROOM_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*airbnb\.[a-z.]{2,8}\/rooms\/(?:plus\/)?(\d{5,22})(?:[/?#]|$)/i;
const ROOM_LINK_RE = /\[([^\]]{0,300})\]\((https?:\/\/(?:[a-z0-9-]+\.)*airbnb\.[a-z.]{2,8}\/rooms\/(?:plus\/)?(\d{5,22})[^)\s]*)\)/gi;
const IMG_RE = /!\[[^\]]*\]\((https:\/\/a0\.muscache\.com\/[^)\s]+)\)/i;
const CUR = String.raw`(?:R\$|US\$|MX\$|COP\s?\$|ARS\s?\$|\$|€|£)`;
const PRICE_RE = new RegExp(`(${CUR}\\s?\\d[\\d.,]*)\\s*(?:\\/\\s*)?(?:por\\s+|per\\s+)?(noite|night|noche)`, "i");
const TOTAL_RE = new RegExp(`(${CUR}\\s?\\d[\\d.,]*)\\s*(no total|in total|en total|total)`, "i");
const RATING_RE = /(?:★\s?|\b)([1-5][.,]\d{1,2})\s*(?:\((\d[\d.,]*)\)|de 5|out of 5|·)/;
const STAR_RE = /★\s?([1-5](?:[.,]\d{1,2})?)/;

const cleanName = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s*[-–|·]\s*Airbnb(?:\s*\.[a-z.]+)?\s*$/i, "")
    .replace(/^Airbnb\s*[:|-]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

function ratingFrom(text: string): { rating?: string; reviews?: number } {
  const m = text.match(RATING_RE);
  if (m) {
    const reviews = m[2] ? Number(m[2].replace(/[.,]/g, "")) : undefined;
    return { rating: m[1].replace(",", "."), ...(reviews && Number.isFinite(reviews) ? { reviews } : {}) };
  }
  const s = text.match(STAR_RE);
  return s ? { rating: s[1].replace(",", ".") } : {};
}

/**
 * Markdown da página de resultados do Airbnb (lida pelo Jina Reader) → até 6 hospedagens.
 * Só é usado quando o robots.txt do Airbnb permite ler aquele caminho.
 */
export function parseAirbnbSearchMarkdown(md: string, q: AirbnbQuery, max: number = AIRBNB_LIMITS.maxListings): AirbnbListing[] {
  const hits = [...md.matchAll(ROOM_LINK_RE)];
  const out: AirbnbListing[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < hits.length && out.length < max; i++) {
    const id = hits[i][3];
    if (seen.has(id)) continue;
    // Bloco do anúncio: do primeiro link dele até o primeiro link do próximo anúncio (os detalhes vêm depois do
    // link). A foto costuma vir logo ANTES do link: procura a última imagem entre o anúncio anterior e este.
    let prevEnd = 0;
    for (let j = i - 1; j >= 0; j--) if (hits[j][3] !== id) { prevEnd = (hits[j].index ?? 0) + hits[j][0].length; break; }
    const start = hits[i].index ?? 0;
    let end = md.length;
    for (let j = i + 1; j < hits.length; j++) if (hits[j][3] !== id) { end = hits[j].index ?? md.length; break; }
    const block = md.slice(start, end);
    const pre = md.slice(Math.max(prevEnd, start - 800), start);
    const names = hits.filter((x) => x[3] === id).map((x) => cleanName(x[1])).filter((t) => t.length >= 3 && !/^(\d|★|R\$|\$|€)/.test(t));
    const name = names.sort((a, b) => b.length - a.length)[0];
    if (!name) continue;
    seen.add(id);
    const price = block.match(PRICE_RE);
    const total = block.match(TOTAL_RE);
    const preImgs = [...pre.matchAll(new RegExp(IMG_RE.source, "gi"))];
    const photo = preImgs.length ? preImgs[preImgs.length - 1][1] : block.match(IMG_RE)?.[1];
    out.push({
      id,
      name,
      url: buildAirbnbListingUrl(id, q),
      ...(price ? { price: `${price[1].replace(/\s+/g, " ")} ${price[2].toLowerCase()}` } : {}),
      ...(total ? { total: `${total[1].replace(/\s+/g, " ")} ${total[2].toLowerCase()}` } : {}),
      ...ratingFrom(block.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")),
      ...(photo ? { photo } : {}),
    });
  }
  return out;
}

/** Busca no buscador público por anúncios do Airbnb indexados (caminho que respeita o robots.txt do Airbnb). */
export function airbnbWebIndexQuery(q: AirbnbQuery): string {
  const type = q.roomType === "private" ? (q.lang === "en" ? "private room" : q.lang === "es" ? "habitación privada" : "quarto")
    : q.roomType === "entire" ? (q.lang === "en" ? "entire home" : q.lang === "es" ? "alojamiento entero" : "casa inteira") : "";
  return `site:airbnb.com rooms ${q.place}${type ? ` ${type}` : ""}`.slice(0, 200);
}

/** Região do buscador no idioma da pessoa. */
export function airbnbWebRegion(lang: AirbnbLang): string {
  return lang === "pt" ? "br-pt" : lang === "es" ? "es-es" : "us-en";
}

/**
 * Markdown da página de resultados do buscador → anúncios airbnb.<tld>/rooms/<id>. Sem preço (o índice da web
 * não tem o preço das suas datas); nome, nota quando o título/trecho traz, e link com as datas do pedido.
 */
export function parseAirbnbWebIndex(md: string, q: AirbnbQuery, max: number = AIRBNB_LIMITS.maxListings): AirbnbListing[] {
  const out: AirbnbListing[] = [];
  const seen = new Set<string>();
  for (const r of parseDdgMarkdown(md, 8)) {
    const m = r.url.match(ROOM_RE);
    if (!m || seen.has(m[1])) continue;
    const name = cleanName(r.title);
    if (name.length < 3) continue;
    seen.add(m[1]);
    const subtitle = cleanName(r.description).slice(0, 160);
    out.push({
      id: m[1],
      name,
      url: buildAirbnbListingUrl(m[1], q),
      ...ratingFrom(`${r.title} ${r.description}`),
      ...(subtitle ? { subtitle } : {}),
    });
    if (out.length >= max) break;
  }
  return out;
}

// ─── Textos (pt/en/es) ──────────────────────────────────────────────────────

const MONTH_SHORT: Record<AirbnbLang, string[]> = {
  pt: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"],
};

export interface AirbnbTexts {
  guests: (n: number) => string;
  title: string;
  open: string;
  fromAirbnb: string;
  fromWeb: string;
  linkOnly: string;
  unreadable: string;
  noResults: string;
  priceOnAirbnb: string;
  datesDropped: string;
  datesMissing: string;
  missingPlace: string;
  noCredits: string;
  busy: string;
  notAffiliated: string;
}

export const AIRBNB_TEXT: Record<AirbnbLang, AirbnbTexts> = {
  pt: {
    guests: (n) => `${n} hóspede${n === 1 ? "" : "s"}`,
    title: "Hospedagens no Airbnb",
    open: "Abrir no Airbnb",
    fromAirbnb: "Primeiras hospedagens da busca no Airbnb, lidas agora. Preço e disponibilidade são confirmados no Airbnb.",
    fromWeb: "Anúncios do Airbnb nesse destino encontrados na web. O preço das suas datas aparece ao abrir no Airbnb.",
    linkOnly: "Montei a busca com os seus filtros. Abra no Airbnb para ver preços e disponibilidade.",
    unreadable: "Não consegui mostrar as hospedagens aqui agora. A busca com os seus filtros abre direto no Airbnb.",
    noResults: "Não encontrei anúncios para mostrar aqui. A busca com os seus filtros abre direto no Airbnb.",
    priceOnAirbnb: "Preço no Airbnb",
    datesDropped: "As datas não valiam (no passado ou fora de ordem), então a busca está sem datas.",
    datesMissing: "Sem datas, o Airbnb não mostra o preço final. Diga as datas para eu refazer a busca.",
    missingPlace: "Para onde é a viagem?",
    noCredits: "Seus créditos acabaram, então não mostrei as hospedagens aqui. A busca com os seus filtros abre direto no Airbnb.",
    busy: "Muitas buscas seguidas: desta vez só montei o link. A busca com os seus filtros abre direto no Airbnb.",
    notAffiliated: "Vertal não é afiliada, patrocinada ou endossada pela Airbnb, Inc.",
  },
  en: {
    guests: (n) => `${n} guest${n === 1 ? "" : "s"}`,
    title: "Stays on Airbnb",
    open: "Open on Airbnb",
    fromAirbnb: "Top stays from the Airbnb search, read just now. Price and availability are confirmed on Airbnb.",
    fromWeb: "Airbnb listings in this area found on the web. The price for your dates shows when you open Airbnb.",
    linkOnly: "Your search is ready with your filters. Open it on Airbnb to see prices and availability.",
    unreadable: "I couldn't show the stays here right now. Your search opens on Airbnb with your filters.",
    noResults: "I didn't find listings to show here. Your search opens on Airbnb with your filters.",
    priceOnAirbnb: "Price on Airbnb",
    datesDropped: "The dates didn't work (in the past or out of order), so the search has no dates.",
    datesMissing: "Without dates Airbnb doesn't show final prices. Tell me your dates and I'll search again.",
    missingPlace: "Where are you going?",
    noCredits: "You're out of credits, so I didn't show the stays here. Your search opens on Airbnb with your filters.",
    busy: "Lots of searches in a row, so this time I only built the link. Your search opens on Airbnb with your filters.",
    notAffiliated: "Vertal is not affiliated with, sponsored by or endorsed by Airbnb, Inc.",
  },
  es: {
    guests: (n) => `${n} huésped${n === 1 ? "" : "es"}`,
    title: "Alojamientos en Airbnb",
    open: "Abrir en Airbnb",
    fromAirbnb: "Primeros alojamientos de la búsqueda en Airbnb, leídos ahora. Precio y disponibilidad se confirman en Airbnb.",
    fromWeb: "Anuncios de Airbnb en este destino encontrados en la web. El precio de tus fechas aparece al abrir Airbnb.",
    linkOnly: "Preparé la búsqueda con tus filtros. Ábrela en Airbnb para ver precios y disponibilidad.",
    unreadable: "No pude mostrar los alojamientos aquí ahora. La búsqueda con tus filtros se abre en Airbnb.",
    noResults: "No encontré anuncios para mostrar aquí. La búsqueda con tus filtros se abre en Airbnb.",
    priceOnAirbnb: "Precio en Airbnb",
    datesDropped: "Las fechas no eran válidas (pasadas o al revés), así que la búsqueda va sin fechas.",
    datesMissing: "Sin fechas, Airbnb no muestra el precio final. Dime las fechas y repito la búsqueda.",
    missingPlace: "¿A dónde vas?",
    noCredits: "Te quedaste sin créditos, así que no mostré los alojamientos aquí. La búsqueda con tus filtros se abre en Airbnb.",
    busy: "Muchas búsquedas seguidas: esta vez solo preparé el enlace. La búsqueda con tus filtros se abre en Airbnb.",
    notAffiliated: "Vertal no está afiliada, patrocinada ni respaldada por Airbnb, Inc.",
  },
};

/** "Florianópolis · 20–27 dez · 2 hóspedes · até R$ 600". */
export function airbnbQueryLabel(q: AirbnbQuery): string {
  const t = AIRBNB_TEXT[q.lang];
  const parts = [q.place];
  if (q.checkin && q.checkout) {
    const [, m1, d1] = q.checkin.split("-").map(Number);
    const [, m2, d2] = q.checkout.split("-").map(Number);
    const mo = MONTH_SHORT[q.lang];
    parts.push(m1 === m2 ? `${d1}–${d2} ${mo[m1 - 1]}` : `${d1} ${mo[m1 - 1]} – ${d2} ${mo[m2 - 1]}`);
  }
  const guests = (q.adults ?? 0) + (q.children ?? 0);
  if (guests) parts.push(t.guests(guests));
  const cur = q.currency === "BRL" || (!q.currency && q.lang === "pt") ? "R$ " : q.currency === "EUR" ? "€" : q.currency && q.currency !== "USD" ? `${q.currency} ` : "$";
  if (q.priceMin !== undefined && q.priceMax !== undefined) parts.push(`${cur}${q.priceMin}–${q.priceMax}`);
  else if (q.priceMax !== undefined) parts.push(`${q.lang === "en" ? "up to" : q.lang === "es" ? "hasta" : "até"} ${cur}${q.priceMax}`);
  else if (q.priceMin !== undefined) parts.push(`${q.lang === "en" ? "from" : q.lang === "es" ? "desde" : "a partir de"} ${cur}${q.priceMin}`);
  return parts.join(" · ");
}

/** Resumo para o modelo (DADOS): ele responde curto e nunca inventa preço. */
export function airbnbResultForModel(r: AirbnbSearchResult): string {
  const lines = [
    `Busca no Airbnb (${r.label}). Link completo com os filtros: ${r.url}`,
    r.source === "airbnb" ? "Origem: página de resultados do Airbnb lida agora." : r.source === "web" ? "Origem: anúncios do Airbnb indexados por um buscador público (sem preço das datas)." : "Só o link (nenhuma página lida).",
    ...r.listings.map((l, i) => `${i + 1}. ${l.name}${l.price ? ` · ${l.price}` : ""}${l.total ? ` · ${l.total}` : ""}${l.rating ? ` · nota ${l.rating}${l.reviews ? ` (${l.reviews})` : ""}` : ""} · ${l.url}`),
    `Nota para o usuário: ${r.note}`,
    "O cartão com as hospedagens e o botão para abrir no Airbnb já aparece para o usuário. Responda curto no idioma dele (uma frase + no máximo uma pergunta útil, como datas ou orçamento). Nunca invente preço, nota ou disponibilidade; quem confirma e reserva é o Airbnb.",
  ];
  return lines.join("\n").slice(0, 3_500);
}

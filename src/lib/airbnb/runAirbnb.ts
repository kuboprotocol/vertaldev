// Ação "airbnb_search" do Vertal Chat (fica fora de runAction.ts: lá entra só o "case").
// O servidor (creative-router {tool:"airbnb_search"}) decide quem usa, lê no máximo uma página e cobra/estorna.
// Se o servidor não responder, o cartão sai assim mesmo com o link da busca (montado aqui, sem rede).
import { supabase } from '@/integrations/supabase/client'
import type { Artifact } from '@/lib/chatAgent/artifacts'
import type { AirbnbAction } from '../../../supabase/functions/_shared/airbnb/chatTool'
import {
  AIRBNB_TEXT,
  airbnbQueryLabel,
  airbnbResultForModel,
  buildAirbnbSearchUrl,
  normalizeAirbnbQuery,
  type AirbnbLang,
  type AirbnbSearchResult,
} from '../../../supabase/functions/_shared/airbnb/search'

export type StaysArtifact = Extract<Artifact, { kind: 'stays' }>

interface Outcome {
  artifact?: Artifact
  error?: string
  result: { tool: string; ok: boolean; summary: string }
  needsFollowUp?: boolean
}

const LANGS: AirbnbLang[] = ['pt', 'en', 'es']
const AIRBNB_URL = /^https:\/\/(www\.)?airbnb\.[a-z.]{2,8}\//
const AIRBNB_ROOM_URL = /^https:\/\/(www\.)?airbnb\.[a-z.]{2,8}\/rooms\//

function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

/** Resposta do servidor → resultado válido (descarta campos estranhos; links só do Airbnb, fotos só do CDN dele). */
export function parseAirbnbResponse(data: unknown): AirbnbSearchResult | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const url = typeof d.url === 'string' && AIRBNB_URL.test(d.url) ? d.url : ''
  if (!url) return null
  const lang = (LANGS.includes(d.lang as AirbnbLang) ? d.lang : 'pt') as AirbnbLang
  const listings = (Array.isArray(d.listings) ? d.listings : [])
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .filter((l) => typeof l.url === 'string' && AIRBNB_ROOM_URL.test(l.url) && typeof l.name === 'string')
    .slice(0, 6)
    .map((l) => ({
      id: String(l.id ?? ''),
      name: String(l.name).slice(0, 140),
      url: String(l.url),
      ...(typeof l.price === 'string' ? { price: l.price.slice(0, 40) } : {}),
      ...(typeof l.total === 'string' ? { total: l.total.slice(0, 40) } : {}),
      ...(typeof l.rating === 'string' ? { rating: l.rating.slice(0, 5) } : {}),
      ...(typeof l.reviews === 'number' ? { reviews: l.reviews } : {}),
      ...(typeof l.photo === 'string' && /^https:\/\/a0\.muscache\.com\//.test(l.photo) ? { photo: l.photo } : {}),
      ...(typeof l.subtitle === 'string' ? { subtitle: l.subtitle.slice(0, 160) } : {}),
    }))
  return {
    ok: d.ok !== false,
    lang,
    url,
    label: typeof d.label === 'string' ? d.label.slice(0, 200) : '',
    mode: d.mode === 'link' ? 'link' : 'read',
    source: d.source === 'airbnb' || d.source === 'web' ? d.source : 'none',
    listings,
    note: typeof d.note === 'string' ? d.note.slice(0, 400) : '',
    credits: typeof d.credits === 'number' ? d.credits : 0,
    ...(d.cached === true ? { cached: true } : {}),
  }
}

/** Só o link, montado no navegador (servidor fora do ar). */
export function localLinkResult(action: AirbnbAction, lang?: string, today: string = localToday()): AirbnbSearchResult | null {
  const n = normalizeAirbnbQuery(action as unknown as Record<string, unknown>, { today, lang })
  if (!n.ok) return null
  return {
    ok: true,
    lang: n.query.lang,
    url: buildAirbnbSearchUrl(n.query),
    label: airbnbQueryLabel(n.query),
    mode: 'link',
    source: 'none',
    listings: [],
    note: AIRBNB_TEXT[n.query.lang].unreadable,
    credits: 0,
  }
}

export function staysArtifact(id: string, r: AirbnbSearchResult): StaysArtifact {
  return {
    id,
    kind: 'stays',
    title: AIRBNB_TEXT[r.lang].title,
    lang: r.lang,
    url: r.url,
    label: r.label,
    source: r.source,
    listings: r.listings,
    note: r.note,
  }
}

export async function runAirbnbSearchAction(action: AirbnbAction, ctx: { newId: () => string; lang?: string | null }): Promise<Outcome> {
  const lang = action.lang ?? ctx.lang ?? undefined
  let r: AirbnbSearchResult | null = null
  let missingPlace: string | null = null
  try {
    const { data, error } = await supabase.functions.invoke('creative-router', {
      body: { tool: 'airbnb_search', airbnb: { action, ...(lang ? { lang } : {}), timezone: deviceTimeZone() } },
    })
    if (!error) {
      const d = (data ?? {}) as Record<string, unknown>
      if (d.error === 'missing_place') missingPlace = typeof d.note === 'string' ? d.note : AIRBNB_TEXT.pt.missingPlace
      else r = parseAirbnbResponse(d)
    }
  } catch {
    r = null
  }
  if (missingPlace) {
    return { result: { tool: 'airbnb_search', ok: false, summary: `Falta o destino. Pergunte ao usuário: "${missingPlace}"` }, needsFollowUp: true }
  }
  r = r ?? localLinkResult(action, lang)
  if (!r) return { result: { tool: 'airbnb_search', ok: false, summary: 'Pedido de hospedagem sem destino. Pergunte para onde é a viagem.' }, needsFollowUp: true }
  return {
    artifact: staysArtifact(ctx.newId(), r),
    result: { tool: 'airbnb_search', ok: true, summary: airbnbResultForModel(r) },
    needsFollowUp: true,
  }
}

const LABEL: Record<AirbnbLang, string> = {
  pt: 'Buscando hospedagens no Airbnb',
  en: 'Searching stays on Airbnb',
  es: 'Buscando alojamientos en Airbnb',
}

export function airbnbActionLabel(action: AirbnbAction, uiLang?: string | null): string {
  const l = (LANGS.includes(action.lang as AirbnbLang) ? action.lang : LANGS.includes(uiLang as AirbnbLang) ? uiLang : 'pt') as AirbnbLang
  return LABEL[l]
}

// Pede ao go2rtc local a resposta WebRTC para uma oferta (POST /api/webrtc?src=<stream>, JSON {type,sdp}).
import { GO2RTC_API } from './config.mjs'

export async function answerOffer(streamKey, sdp, fetchImpl = fetch) {
  const r = await fetchImpl(`${GO2RTC_API}/api/webrtc?src=${encodeURIComponent(streamKey)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'offer', sdp }),
  })
  if (!r.ok) throw new Error(`go2rtc ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  if (j?.type !== 'answer' || typeof j.sdp !== 'string') throw new Error('go2rtc respondeu sem SDP')
  return j.sdp
}

export async function go2rtcOnvif(fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${GO2RTC_API}/api/onvif`)
    if (!r.ok) return null
    const j = await r.json()
    return Array.isArray(j?.sources) ? j.sources : null
  } catch { return null }
}

/** Garante que o stream existe no go2rtc já rodando (PUT /api/streams?name=&src=). Sem go2rtc: false. */
export async function ensureStream(key, source, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`${GO2RTC_API}/api/streams?name=${encodeURIComponent(key)}&src=${encodeURIComponent(source)}`, { method: 'PUT' })
    return r.ok
  } catch { return false }
}

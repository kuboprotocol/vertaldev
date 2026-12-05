// Testes da Ponte (node --test, sem dependências). A paridade com o TS do app fica em src/test/vertal-cameras.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSourceUrl, maskSourceUrl } from '../src/presets.mjs'
import { checkViewerProof, confirmDigits, normalizePairCode, pairChannel, roomChannel, viewerProof } from '../src/crypto.mjs'
import { parseProbeMatch, probeMessage } from '../src/onvif.mjs'
import { go2rtcYaml, streamKey } from '../src/config.mjs'
import { answerOffer } from '../src/go2rtc.mjs'

test('marcas', () => {
  assert.equal(buildSourceUrl('intelbras', { ip: '192.168.0.20', user: 'admin', pass: 'a@b', channel: 2, stream: 0 }), 'rtsp://admin:a%40b@192.168.0.20:554/cam/realmonitor?channel=2&subtype=0')
  assert.equal(buildSourceUrl('hikvision', { ip: '10.0.0.5', pass: 'x' }), 'rtsp://admin:x@10.0.0.5:554/Streaming/Channels/102')
  assert.throws(() => buildSourceUrl('rtsp', { url: 'http://x' }))
  assert.throws(() => buildSourceUrl('nada', {}))
  assert.equal(maskSourceUrl('rtsp://u:p@h/x'), 'rtsp://u:••••@h/x')
})

test('derivações (iguais às do app)', () => {
  assert.equal(normalizePairCode('abcd-efgh'), 'ABCDEFGH')
  assert.match(pairChannel('ABCDEFGH'), /^vcam-pair-[0-9a-f]{32}$/)
  assert.match(roomChannel('x'.repeat(43)), /^vcam-room-[0-9a-f]{40}$/)
  assert.match(confirmDigits('ABCDEFGH', 'n'), /^\d{4}$/)
  const p = viewerProof('s'.repeat(43), 'v', 'n')
  assert.equal(checkViewerProof('s'.repeat(43), 'v', 'n', p), true)
  assert.equal(checkViewerProof('t'.repeat(43), 'v', 'n', p), false)
})

test('ONVIF', () => {
  assert.match(probeMessage('id'), /NetworkVideoTransmitter/)
  const m = parseProbeMatch('<d:ProbeMatch><d:Scopes>onvif://www.onvif.org/name/IPC_Intelbras onvif://www.onvif.org/hardware/VIP-1230</d:Scopes><d:XAddrs>http://192.168.0.31/onvif/device_service</d:XAddrs></d:ProbeMatch>')
  assert.deepEqual(m, { xaddrs: ['http://192.168.0.31/onvif/device_service'], ip: '192.168.0.31', name: 'IPC Intelbras', hardware: 'VIP-1230' })
  assert.equal(parseProbeMatch('<x/>'), null)
})

test('go2rtc.yaml só local (API em 127.0.0.1, RTSP desligado)', () => {
  const y = go2rtcYaml({ cameras: [{ key: streamKey('Portão Principal'), source: 'rtsp://a:b@h/x' }] })
  assert.match(y, /listen: "127\.0\.0\.1:1984"/)
  assert.match(y, /portao-principal: "rtsp:\/\/a:b@h\/x"/)
})

test('oferta → resposta do go2rtc', async () => {
  const sdp = await answerOffer('portao', 'v=0', async (url, init) => {
    assert.match(url, /\/api\/webrtc\?src=portao$/)
    assert.equal(JSON.parse(init.body).type, 'offer')
    return { ok: true, json: async () => ({ type: 'answer', sdp: 'v=0 answer' }) }
  })
  assert.equal(sdp, 'v=0 answer')
})

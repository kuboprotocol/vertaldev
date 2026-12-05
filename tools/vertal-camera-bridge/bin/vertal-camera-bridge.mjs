#!/usr/bin/env node
// Vertal Camera Bridge · liga câmeras de segurança/DVR/NVR (RTSP/ONVIF) ao painel de câmeras do Vertal Dev.
// Usa o go2rtc (MIT, github.com/AlexxIT/go2rtc) para ler as câmeras na rede local e falar WebRTC.
// Só conexões de SAÍDA: sinalização por WebSocket (Supabase Realtime) e mídia por WebRTC (furo de NAT com STUN).
// Sem abrir porta no roteador. Senhas das câmeras ficam só no bridge.json desta máquina.
import { loadConfig, saveConfig, streamKey, CONFIG_PATH, GO2RTC_YAML } from '../src/config.mjs'
import { buildSourceUrl, maskSourceUrl, PRESETS } from '../src/presets.mjs'
import { discover } from '../src/onvif.mjs'
import { answerOffer, ensureStream, go2rtcOnvif } from '../src/go2rtc.mjs'
import { makeClient, openSignal } from '../src/signal.mjs'
import { checkViewerProof, confirmDigits, isRoomSecret, newNonce, normalizePairCode, pairChannel, roomChannel } from '../src/crypto.mjs'

const [, , cmd, ...rest] = process.argv
const args = {}
const pos = []
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const k = rest[i].slice(2); const v = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : 'true'; args[k] = v } else pos.push(rest[i])
}

const HELP = `Vertal Camera Bridge

  vertal-camera-bridge discover                       procura câmeras ONVIF na rede
  vertal-camera-bridge add <nome> --brand <marca> --ip <IP> --user <usuário> --pass <senha> [--channel 1] [--stream 1] [--port 554]
  vertal-camera-bridge add <nome> --brand rtsp --url rtsp://...
  vertal-camera-bridge list                           câmeras desta Ponte (senhas escondidas)
  vertal-camera-bridge remove <nome>
  vertal-camera-bridge pair <CÓDIGO> --server <url> --key <chave pública>   (o painel mostra o comando pronto)
  vertal-camera-bridge run                            fica ligado atendendo o painel

Marcas: ${Object.keys(PRESETS).join(', ')}
Config: ${CONFIG_PATH}   go2rtc: ${GO2RTC_YAML}`

async function main() {
  const cfg = loadConfig()
  if (cmd === 'discover') {
    const viaGo2rtc = await go2rtcOnvif()
    const found = await discover(Number(args.timeout ?? 3000))
    if (!found.length && !viaGo2rtc?.length) { console.log('Nenhuma câmera ONVIF respondeu. Confira se a câmera tem ONVIF ligado e está na mesma rede.'); return }
    for (const f of found) console.log(`${f.ip}\t${f.name || '-'}\t${f.hardware || '-'}\t${f.xaddrs[0]}`)
    for (const s of viaGo2rtc ?? []) console.log(`go2rtc\t${s.name ?? ''}\t${s.url ?? ''}`)
    console.log('\nAdicione com: vertal-camera-bridge add <nome> --brand onvif --ip <IP> --user admin --pass <senha>')
    return
  }
  if (cmd === 'add') {
    const name = pos.join(' ').trim()
    if (!name) throw new Error('dê um nome: add "Portão" --brand intelbras --ip ...')
    const brand = String(args.brand ?? 'rtsp')
    const source = buildSourceUrl(brand, args)
    const key = streamKey(name)
    if (cfg.cameras.some((c) => c.key === key)) throw new Error(`já existe uma câmera "${name}"`)
    cfg.cameras.push({ key, name, brand, source, cameraId: null, secret: null })
    saveConfig(cfg)
    console.log(`Adicionada: ${name} → ${maskSourceUrl(source)}\nAgora gere um código no painel (Câmeras > Conectar) e rode: vertal-camera-bridge pair <CÓDIGO>`)
    return
  }
  if (cmd === 'list') {
    for (const c of cfg.cameras) console.log(`${c.name}\t${c.brand}\t${maskSourceUrl(c.source)}\t${c.secret ? 'pareada' : 'não pareada'}`)
    if (!cfg.cameras.length) console.log('Nenhuma câmera. Use "add".')
    return
  }
  if (cmd === 'remove') {
    const key = streamKey(pos.join(' '))
    cfg.cameras = cfg.cameras.filter((c) => c.key !== key)
    saveConfig(cfg)
    console.log('Removida. Remova também no painel de câmeras.')
    return
  }
  if (cmd === 'pair') {
    const code = normalizePairCode(pos[0])
    if (!code) throw new Error('código inválido (8 letras, ex.: ABCD-EFGH)')
    if (args.server) cfg.server = String(args.server)
    if (args.key) cfg.key = String(args.key)
    if (args.name) cfg.name = String(args.name)
    if (!/^https:\/\//.test(cfg.server) || !cfg.key) throw new Error('faltam --server e --key (copie o comando pronto do painel)')
    const pending = cfg.cameras.filter((c) => !c.secret)
    if (!pending.length) throw new Error('nenhuma câmera nova para parear. Use "add" antes.')
    const client = await makeClient(cfg.server, cfg.key)
    const ch = openSignal(client, pairChannel(code))
    await ch.ready
    const nonce = newNonce()
    console.log(`Números de conferência: ${confirmDigits(code, nonce)}  (confira no painel e aprove)`)
    const hello = { t: 'hello', nonce, kind: 'bridge', name: cfg.name, cameras: pending.map((c) => ({ key: c.key, name: c.name, brand: c.brand })) }
    const approve = await new Promise((resolve) => {
      const iv = setInterval(() => ch.send('hello', hello), 3000)
      const t = setTimeout(() => { clearInterval(iv); resolve(null) }, 10 * 60 * 1000)
      ch.on('approve', (p) => { if (p.nonce === nonce) { clearInterval(iv); clearTimeout(t); resolve(p) } })
      ch.on('deny', (p) => { if (p.nonce === nonce) { clearInterval(iv); clearTimeout(t); resolve(null) } })
      ch.send('hello', hello)
    })
    ch.close()
    if (!approve) { console.log('Recusado ou o código venceu.'); process.exit(1) }
    for (const a of approve.cameras ?? []) {
      const c = cfg.cameras.find((x) => x.key === a.key)
      if (c && isRoomSecret(a.secret)) { c.cameraId = a.cameraId; c.secret = a.secret }
    }
    saveConfig(cfg)
    console.log('Pareado. Agora rode: vertal-camera-bridge run')
    process.exit(0)
  }
  if (cmd === 'run') {
    const cams = cfg.cameras.filter((c) => c.secret)
    if (!cams.length) throw new Error('nenhuma câmera pareada. Use "add" e "pair".')
    const client = await makeClient(cfg.server, cfg.key)
    for (const c of cams) {
      if (!(await ensureStream(c.key, c.source))) console.warn(`Aviso: go2rtc não respondeu em ${process.env.VERTAL_GO2RTC_API || 'http://127.0.0.1:1984'} (ele está rodando?)`)
      const ch = openSignal(client, roomChannel(c.secret))
      const used = []
      ch.on('ping', (p) => ch.send('pong', { id: p.id, name: c.name, viewers: 0, at: Date.now() }))
      ch.on('offer', async (p) => {
        if (p.key !== c.key || typeof p.sdp !== 'string' || used.includes(p.nonce)) return
        if (!checkViewerProof(c.secret, String(p.viewerId ?? ''), String(p.nonce ?? ''), p.proof)) { ch.send('refuse', { viewerId: p.viewerId, reason: 'bad_proof' }); return }
        used.push(p.nonce); if (used.length > 200) used.shift()
        try {
          const sdp = await answerOffer(c.key, p.sdp)
          ch.send('answer', { viewerId: p.viewerId, sdp })
          console.log(`${new Date().toISOString()} ${c.name}: alguém do painel abriu a câmera`)
        } catch (e) {
          ch.send('refuse', { viewerId: p.viewerId, reason: 'camera_unreachable' })
          console.error(`${c.name}: ${e.message}`)
        }
      })
      await ch.ready
      console.log(`Atendendo: ${c.name}`)
    }
    process.on('SIGINT', () => process.exit(0))
    return
  }
  console.log(HELP)
}

main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1) })

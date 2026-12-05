// Descoberta ONVIF (WS-Discovery, UDP multicast 239.255.255.250:3702) na rede local. Só lê; não muda nada.
import dgram from 'node:dgram'
import { randomUUID } from 'node:crypto'

export function probeMessage(id = randomUUID()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
<e:Header><w:MessageID>uuid:${id}</w:MessageID><w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To><w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>
<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>`
}

/** Resposta ProbeMatch → { xaddrs, ip, name, hardware }. */
export function parseProbeMatch(xml) {
  const s = String(xml ?? '')
  const xaddrs = (/<[^>]*XAddrs>([^<]+)</.exec(s)?.[1] ?? '').trim().split(/\s+/).filter(Boolean)
  const scopes = (/<[^>]*Scopes[^>]*>([^<]+)</.exec(s)?.[1] ?? '').trim().split(/\s+/)
  const scope = (k) => decodeURIComponent((scopes.find((x) => x.includes(`/${k}/`)) ?? '').split(`/${k}/`)[1] ?? '').replace(/_/g, ' ')
  let ip = ''
  try { ip = new URL(xaddrs[0]).hostname } catch { /* sem endereço */ }
  return xaddrs.length ? { xaddrs, ip, name: scope('name'), hardware: scope('hardware') } : null
}

export function discover(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const found = new Map()
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
    sock.on('message', (msg) => {
      const m = parseProbeMatch(msg.toString('utf8'))
      if (m && !found.has(m.ip)) found.set(m.ip, m)
    })
    sock.on('error', () => { try { sock.close() } catch { /* nada */ } resolve([...found.values()]) })
    sock.bind(0, () => {
      const buf = Buffer.from(probeMessage())
      sock.send(buf, 3702, '239.255.255.250')
      setTimeout(() => sock.send(buf, 3702, '239.255.255.250'), 500)
    })
    setTimeout(() => { try { sock.close() } catch { /* nada */ } resolve([...found.values()]) }, timeoutMs)
  })
}

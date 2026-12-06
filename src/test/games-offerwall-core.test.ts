// @vitest-environment node
import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  allowedImageSource,
  bytesMatchImageType,
  gamesImageId,
  gamesImageRefs,
  gamesImageType,
  isGamesImageId,
} from '../../supabase/functions/_shared/gamesImageProxy'
import {
  activityKey,
  buildClickUrl,
  clientIp,
  collectParams,
  flagOn,
  gameBoost,
  ipAllowed,
  isNetworkClickUrl,
  parsePostback,
  safeImage,
  sanitizeOffers,
  scrubBrand,
  verifyPostbackSignature,
} from '../../supabase/functions/_shared/gamesOfferwallCore'

const SECRET = 'test-secret-not-real'
const USER = '11111111-1111-4111-8111-111111111111'
const PK = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6'

const sign = (user: string, tx: string, amount: string, secret = SECRET) =>
  createHmac('sha256', secret).update(`${user}:${tx}:${amount}`).digest('hex')

function postbackUrl(over: Record<string, string> = {}) {
  const base: Record<string, string> = {
    userId: USER,
    transactionId: 'e794d89342e0c468f6dd81205999425b',
    offerId: '32-21022-15575424',
    offerName: 'World of Sea Battle',
    goalId: '',
    currencyAmount: '1750.2857',
    currencyName: 'Boost',
    payoutUsd: '1.750000',
    status: 'credited',
    test: '0',
    timestamp: '1756588800',
  }
  const p = { ...base, ...over }
  if (!('signature' in over)) p.signature = sign(p.userId, p.transactionId, p.currencyAmount)
  return `https://x.supabase.co/functions/v1/games-offerwall-postback?${new URLSearchParams(p)}`
}

async function check(url: string, body?: string) {
  const params = collectParams(url, body)
  const parsed = parsePostback(params)
  if (!parsed.ok) return { parsed, valid: false }
  const valid = await verifyPostbackSignature(SECRET, parsed.postback, params.get('userId') ?? '')
  return { parsed, valid }
}

describe('games offerwall postback', () => {
  it('accepts a correctly signed credit', async () => {
    const { parsed, valid } = await check(postbackUrl())
    expect(parsed.ok).toBe(true)
    expect(valid).toBe(true)
    if (parsed.ok) {
      expect(parsed.postback.status).toBe('credited')
      expect(parsed.postback.isTest).toBe(false)
      expect(parsed.postback.payoutUsd).toBe(1.75)
      expect(parsed.postback.offerName).toBe('World of Sea Battle')
    }
  })

  it('rejects a changed amount, a wrong secret and a changed user', async () => {
    const good = new URL(postbackUrl())
    good.searchParams.set('currencyAmount', '9999')
    expect((await check(good.toString())).valid).toBe(false)

    const wrongSecret = postbackUrl({ signature: sign(USER, 'e794d89342e0c468f6dd81205999425b', '1750.2857', 'other') })
    expect((await check(wrongSecret)).valid).toBe(false)

    const other = new URL(postbackUrl())
    other.searchParams.set('userId', '22222222-2222-4222-8222-222222222222')
    expect((await check(other.toString())).valid).toBe(false)
  })

  it('verifies the amount exactly as sent (fractional, not re-formatted)', async () => {
    const { valid } = await check(postbackUrl({ currencyAmount: '23.1000' }))
    expect(valid).toBe(true)
  })

  it('flags test postbacks', async () => {
    const { parsed, valid } = await check(postbackUrl({ test: '1' }))
    expect(valid).toBe(true)
    expect(parsed.ok && parsed.postback.isTest).toBe(true)
  })

  it('reads reversals from the status, and from a negative amount when status is missing', async () => {
    const r1 = await check(postbackUrl({ status: 'reversed', currencyAmount: '-1750.2857', payoutUsd: '-1.75' }))
    expect(r1.valid).toBe(true)
    expect(r1.parsed.ok && r1.parsed.postback.status).toBe('reversed')

    const r2 = await check(postbackUrl({ status: '', currencyAmount: '-5' }))
    expect(r2.parsed.ok && r2.parsed.postback.status).toBe('reversed')
  })

  it('accepts POST form bodies and documented aliases', async () => {
    const tx = 'abc123'
    const body = new URLSearchParams({ user_id: USER, txid: tx, amount: '10', sig: sign(USER, tx, '10'), status: 'credited' })
    const params = collectParams('https://x.supabase.co/functions/v1/games-offerwall-postback', body.toString())
    const parsed = parsePostback(params)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(await verifyPostbackSignature(SECRET, parsed.postback, USER)).toBe(true)
  })

  it('refuses bad input before any database work', () => {
    const bad = (over: Record<string, string>) => {
      const r = parsePostback(collectParams(postbackUrl(over)))
      return r.ok ? 'ok' : r.error
    }
    expect(bad({ userId: 'not-a-uuid' })).toBe('bad_user')
    expect(bad({ transactionId: '' })).toBe('bad_transaction')
    expect(bad({ signature: 'zz' })).toBe('bad_signature')
    expect(bad({ currencyAmount: 'abc' })).toBe('bad_amount')
    expect(bad({ status: 'pending' })).toBe('bad_status')
  })

  it('fails closed without a secret', async () => {
    const params = collectParams(postbackUrl())
    const parsed = parsePostback(params)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(await verifyPostbackSignature('', parsed.postback, USER)).toBe(false)
  })

  it('applies the optional IP allowlist', () => {
    expect(ipAllowed('1.2.3.4', '')).toBe(true)
    expect(ipAllowed('1.2.3.4', '1.2.3.4, 5.6.7.8')).toBe(true)
    expect(ipAllowed('9.9.9.9', '1.2.3.4')).toBe(false)
    expect(ipAllowed(null, '1.2.3.4')).toBe(false)
    expect(clientIp(new Headers({ 'x-forwarded-for': '7.7.7.7, 10.0.0.1' }))).toBe('7.7.7.7')
  })

  it('uses network:transaction as the Miner activity key', () => {
    expect(activityKey('tx1')).toBe('offerwall_gg:tx1')
  })

  it('reads flags as off unless clearly on', () => {
    expect(flagOn(undefined)).toBe(false)
    expect(flagOn('')).toBe(false)
    expect(flagOn('false')).toBe(false)
    expect(flagOn('true')).toBe(true)
    expect(flagOn('1')).toBe(true)
  })
})

describe('games offers (white label)', () => {
  const offers = [
    {
      id: 4021,
      externalId: '32-21022-15575424',
      provider: 'lootably',
      name: 'World of Sea Battle',
      description: 'Build a ship. Powered by Offerwall.GG https://offerwall.gg/x',
      requirements: 'Reach level 10 within 7 days.',
      image: 'https://cdn.example/offers/4021.png',
      previewUrl: 'https://offerwall.gg/track/Xk9',
      type: 'singlestep',
      categories: ['app', 'game', 'mobilegame'],
      devices: ['android'],
      clickUrl: `https://offerwall.gg/wall/${PK}/click/4021?userId=${USER}`,
    },
    { id: 5000, name: 'Survey', categories: ['survey'] },
    { id: 4021, name: 'World of Sea Battle', categories: ['game'] },
    { id: 7, name: 'Lootably', categories: ['game'] },
    { id: 8, name: 'Cash app', categories: ['app', 'signup'] },
  ]

  it('keeps only games, without duplicates, provider, network links or network names', () => {
    const out = sanitizeOffers(offers)
    expect(out).toHaveLength(1)
    const json = JSON.stringify(out)
    expect(json).not.toMatch(/offerwall|lootably|clickUrl|previewUrl|provider|externalId/i)
    expect(out[0]).toMatchObject({ id: '4021', name: 'World of Sea Battle', requirements: 'Reach level 10 within 7 days.' })
    expect(out[0].description).toBe('Build a ship.')
  })

  it('never sends the network image address to the browser', () => {
    const out = sanitizeOffers([{ id: 1, name: 'Sea', categories: ['game'], image: 'https://api.lootably.com/api/offerwall/image/1-2' }])
    expect(out[0].image).toBeNull()
  })

  it('scrubs brand words and links', () => {
    expect(scrubBrand('Play on OfferWall today via AdGem https://a.b/c')).toBe('Play on today via')
  })

  it('allows only https images outside the network domain', () => {
    expect(safeImage('https://cdn.example/a.png')).toBe('https://cdn.example/a.png')
    expect(safeImage('http://cdn.example/a.png')).toBeNull()
    expect(safeImage('https://offerwall.gg/logo.png')).toBeNull()
    expect(safeImage('https://api.lootably.com/api/offerwall/image/32-21837')).toBeNull()
    expect(safeImage('https://cdn.cpalead.com/a.png')).toBeNull()
    expect(safeImage('https://cdndn.s3.us-west-1.amazonaws.com/creatives/a.png')).toBe('https://cdndn.s3.us-west-1.amazonaws.com/creatives/a.png')
    expect(safeImage('javascript:alert(1)')).toBeNull()
  })

  it('only follows the network click tracker for our placement', () => {
    expect(isNetworkClickUrl(`https://offerwall.gg/wall/${PK}/click/1?userId=u`, PK)).toBe(true)
    expect(isNetworkClickUrl('https://evil.example/wall/x/click/1', PK)).toBe(false)
    expect(isNetworkClickUrl(`https://offerwall.gg/wall/${'f'.repeat(32)}/click/1`, PK)).toBe(false)
    expect(buildClickUrl(PK, '4021', USER)).toBe(`https://offerwall.gg/wall/${PK}/click/4021?userId=${USER}`)
  })
})

describe('games boost (mirror of vrc_day_breakdown)', () => {
  it('adds +1x per verified game, capped at 10x', () => {
    expect(gameBoost(0)).toBe(0)
    expect(gameBoost(1)).toBe(1)
    expect(gameBoost(3)).toBe(3)
    expect(gameBoost(10)).toBe(10)
    expect(gameBoost(25)).toBe(10)
    expect(gameBoost(-2)).toBe(0)
    expect(gameBoost(4, 2, 10)).toBe(8)
    expect(gameBoost(4, 0, 10)).toBe(0)
  })
})

describe('games pictures through vertal.dev', () => {
  const NET = 'https://api.lootably.com/api/offerwall/image/106-aff_1555a5d8e058'

  it('allows only the image hosts and path the offers API returns', () => {
    expect(allowedImageSource(NET)?.toString()).toBe(NET)
    expect(allowedImageSource('https://api.lootably.com/api/offerwall/image/81-271558')).not.toBeNull()
    for (const bad of [
      'http://api.lootably.com/api/offerwall/image/1-2',
      'https://api.lootably.com/api/users/1',
      'https://api.lootably.com/api/offerwall/image/1-2?u=http://x',
      'https://api.lootably.com/api/offerwall/image/1-2#x',
      'https://a:b@api.lootably.com/api/offerwall/image/1-2',
      'https://api.lootably.com:8080/api/offerwall/image/1-2',
      'https://evil.api.lootably.com/api/offerwall/image/1-2',
      'https://api.lootably.com.evil.example/api/offerwall/image/1-2',
      'https://10.0.0.1/api/offerwall/image/1-2',
      'https://[::1]/api/offerwall/image/1-2',
      'https://cdn.example/a.png',
      'javascript:alert(1)',
      '',
      null,
    ]) expect(allowedImageSource(bad)).toBeNull()
  })

  it('maps images to opaque vertal.dev ids (same URL, same id; never the URL itself)', async () => {
    const id = await gamesImageId(NET)
    expect(id).toMatch(/^[a-f0-9]{32}$/)
    expect(await gamesImageId(NET)).toBe(id)
    expect(await gamesImageId(NET + 'x')).not.toBe(id)
    expect(isGamesImageId(id)).toBe(true)
    expect(isGamesImageId('../x')).toBe(false)

    const { rows, byOffer } = await gamesImageRefs([
      { id: 1, image: NET },
      { id: 2, image: NET },
      { id: 3, image: 'https://cdn.example/a.png' },
      { id: 4 },
    ])
    expect(rows).toEqual([{ id, url: NET }])
    expect(byOffer.get('1')).toBe(`https://vertal.dev/api/games/img/${id}`)
    expect(byOffer.get('2')).toBe(`https://vertal.dev/api/games/img/${id}`)
    expect(byOffer.has('3')).toBe(false)
    expect(byOffer.has('4')).toBe(false)
    expect([...byOffer.values()].join(' ')).not.toMatch(/lootably|offerwall/i)
  })

  it('accepts only raster image types whose bytes match', () => {
    expect(gamesImageType('image/webp')).toBe('image/webp')
    expect(gamesImageType('image/JPG; charset=x')).toBe('image/jpeg')
    expect(gamesImageType('image/svg+xml')).toBeNull()
    expect(gamesImageType('text/html')).toBeNull()
    expect(gamesImageType(null)).toBeNull()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
    expect(bytesMatchImageType(png, 'image/png')).toBe(true)
    expect(bytesMatchImageType(png, 'image/webp')).toBe(false)
    expect(bytesMatchImageType(new TextEncoder().encode('<html>'), 'image/jpeg')).toBe(false)
    expect(bytesMatchImageType(new TextEncoder().encode('GIF89a...'), 'image/gif')).toBe(true)
  })
})

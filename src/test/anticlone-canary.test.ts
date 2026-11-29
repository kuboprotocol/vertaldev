// Anti-clone canary (docs/VERTAL-ANTICLONE.md): flag off = no-op; decoy = ordinary 401 + log/alert.
import { describe, expect, it, vi } from 'vitest';
import {
  canaryEnvFrom,
  checkCanary,
  clientIp,
  DECOY_HASHES,
  loadCanaryConfig,
  matchDecoy,
  presentedTokens,
  sha256Hex,
  type CanaryEvent,
  type CanaryStore,
} from '../../supabase/functions/_shared/anticlone/canary';
import { CANARY_DECOYS, VERTAL_RUNTIME_CONFIG, plantRuntimeConfig } from '../lib/anticlone/runtimeConfig';

const API = 'https://example.supabase.co/functions/v1/vertal-ai-api/v1/chat/completions';
const ON = { VERTAL_CANARY_ENABLED: 'true' };
const unauthorized = () => new Response(JSON.stringify({ error: { code: 'invalid_api_key' } }), { status: 401 });

function req(headers: Record<string, string>) {
  return new Request(API, { method: 'POST', headers, body: '{"model":"x"}' });
}

function memStore() {
  const rows = new Map<string, number>();
  const events: CanaryEvent[] = [];
  const store: CanaryStore = {
    async record(k, e) {
      events.push(e);
      const n = (rows.get(k) ?? 0) + 1;
      rows.set(k, n);
      return n;
    },
    async bumpAlertCounter(k) {
      const n = (rows.get(k) ?? 0) + 1;
      rows.set(k, n);
      return n;
    },
  };
  return { store, rows, events };
}

describe('decoys', () => {
  it('frontend decoys and server hashes are the same set', async () => {
    const pairs = await Promise.all(Object.entries(CANARY_DECOYS).map(async ([id, v]) => [await sha256Hex(v), id]));
    expect(Object.fromEntries(pairs)).toEqual({ ...DECOY_HASHES });
  });

  it('decoys use only Vertal formats (never a third-party provider format)', () => {
    for (const v of Object.values(CANARY_DECOYS)) {
      expect(v.startsWith('vtl_')).toBe(true);
      expect(v).not.toMatch(/^(sk[-_]|ghp_|github_pat_|AKIA|xox|sbp_|eyJ)/);
    }
    // The public-key decoy has the exact shape of a real vtl_ai_ key, so it is indistinguishable.
    expect(CANARY_DECOYS['decoy-ai-public-key']).toMatch(/^vtl_ai_[A-Za-z0-9_-]{43}$/);
  });

  it('plantRuntimeConfig sets a non-enumerable, read-only global once', () => {
    const target: Record<string, unknown> = {};
    plantRuntimeConfig(target);
    plantRuntimeConfig(target);
    expect((target as { __VERTAL_RUNTIME__?: unknown }).__VERTAL_RUNTIME__).toBe(VERTAL_RUNTIME_CONFIG);
    expect(Object.keys(target)).toEqual([]);
  });
});

describe('config', () => {
  it('is off by default', () => {
    const c = loadCanaryConfig({});
    expect(c.enabled).toBe(false);
    expect(c.alertEmail).toBe(false);
    expect(c.alertTo).toBe('kuboprotocol@gmail.com');
  });

  it('reads flags from VERTAL_GPU_CONFIG; a standalone secret wins', () => {
    const cfg = JSON.stringify({ VERTAL_CANARY_ENABLED: true, VERTAL_CANARY_ALERT_EMAIL_ENABLED: 'true', OTHER_KEY: 'x' });
    expect(loadCanaryConfig({ VERTAL_GPU_CONFIG: cfg }).enabled).toBe(true);
    expect(loadCanaryConfig({ VERTAL_GPU_CONFIG: cfg, VERTAL_CANARY_ENABLED: 'false' }).enabled).toBe(false);
    expect(canaryEnvFrom({ VERTAL_GPU_CONFIG: cfg }).OTHER_KEY).toBeUndefined();
    expect(loadCanaryConfig({ VERTAL_GPU_CONFIG: '{not json' }).enabled).toBe(false);
  });
});

describe('detection', () => {
  it('finds decoys in Authorization, x-api-key and apikey; ignores real-looking non-decoys', async () => {
    const d = CANARY_DECOYS['decoy-live-server-key'];
    expect(await matchDecoy(presentedTokens(new Headers({ Authorization: `Bearer ${d}` })))).toBe('decoy-live-server-key');
    expect(await matchDecoy(presentedTokens(new Headers({ 'x-api-key': d })))).toBe('decoy-live-server-key');
    expect(await matchDecoy(presentedTokens(new Headers({ apikey: CANARY_DECOYS['decoy-admin-token'] })))).toBe('decoy-admin-token');
    expect(await matchDecoy(presentedTokens(new Headers({ Authorization: 'Bearer vtl_ai_' + 'a'.repeat(43) })))).toBeNull();
    expect(await matchDecoy(presentedTokens(new Headers({ Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.x.y' })))).toBeNull();
  });

  it('prefers cf-connecting-ip, then the first x-forwarded-for', () => {
    expect(clientIp(new Headers({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }))).toBe('1.2.3.4');
    expect(clientIp(new Headers({ 'x-forwarded-for': '5.6.7.8, 9.9.9.9' }))).toBe('5.6.7.8');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});

describe('checkCanary', () => {
  const decoy = CANARY_DECOYS['decoy-ai-public-key'];

  it('flag off: returns null and touches nothing, even with a decoy', async () => {
    const { store, events } = memStore();
    const sendEmail = vi.fn();
    const log = vi.fn();
    const r = await checkCanary(req({ Authorization: `Bearer ${decoy}` }), 'vertal-ai-api', unauthorized, { env: {}, store, sendEmail, log });
    expect(r).toBeNull();
    expect(events).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('flag on, no decoy: returns null (real request path untouched)', async () => {
    const { store, events } = memStore();
    const r = await checkCanary(req({ Authorization: 'Bearer vtl_ai_' + 'b'.repeat(43) }), 'vertal-ai-api', unauthorized, { env: ON, store, log: () => {} });
    expect(r).toBeNull();
    expect(events).toHaveLength(0);
  });

  it('flag on + decoy: ordinary 401, event logged with hashed IP only, no e-mail without the sub-flag', async () => {
    const { store, events } = memStore();
    const sendEmail = vi.fn(async () => {});
    const lines: string[] = [];
    const r = await checkCanary(
      req({ Authorization: `Bearer ${decoy}`, 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'python-requests/2.32' }),
      'vertal-ai-api',
      unauthorized,
      { env: ON, store, sendEmail, log: (l) => lines.push(l), now: () => new Date('2026-11-29T03:00:00Z') },
    );
    expect(r?.status).toBe(401);
    expect(await r?.json()).toEqual({ error: { code: 'invalid_api_key' } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ decoy: 'decoy-ai-public-key', fn: 'vertal-ai-api', userAgent: 'python-requests/2.32', at: '2026-11-29T03:00:00.000Z' });
    expect(events[0].ipHash).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(events[0])).not.toContain('203.0.113.9');
    expect(lines.join('\n')).not.toContain('203.0.113.9');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('alert sub-flag: one e-mail per (decoy, IP, window) and a global hourly cap', async () => {
    const { store } = memStore();
    const sendEmail = vi.fn(async () => {});
    const env = { ...ON, VERTAL_CANARY_ALERT_EMAIL_ENABLED: 'true', VERTAL_CANARY_ALERT_MAX_PER_HOUR: '2' };
    const now = () => new Date('2026-11-29T03:00:00Z');
    const hit = (ip: string) =>
      checkCanary(req({ 'x-api-key': decoy, 'x-forwarded-for': ip }), 'vertal-ai-api', unauthorized, { env, store, sendEmail, log: () => {}, now });
    await hit('198.51.100.1');
    await hit('198.51.100.1'); // same window: logged, no second e-mail
    await hit('198.51.100.2');
    await hit('198.51.100.3'); // over the hourly cap
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [to, from, subject, text] = sendEmail.mock.calls[0] as unknown as string[];
    expect(to).toBe('kuboprotocol@gmail.com');
    expect(from).toContain('@');
    expect(subject).toContain('decoy-ai-public-key');
    expect(text).not.toContain('198.51.100.1');
  });

  it('store or e-mail failures never break the response', async () => {
    const store: CanaryStore = {
      record: async () => {
        throw new Error('db down');
      },
      bumpAlertCounter: async () => {
        throw new Error('db down');
      },
    };
    const sendEmail = vi.fn(async () => {
      throw new Error('resend down');
    });
    const env = { ...ON, VERTAL_CANARY_ALERT_EMAIL_ENABLED: 'true' };
    const r = await checkCanary(req({ Authorization: `Bearer ${decoy}` }), 'vertal-code-ai', unauthorized, { env, store, sendEmail, log: () => {} });
    expect(r?.status).toBe(401);
  });

  it('VERTAL_CANARY_LOG_DB=false keeps it console-only', async () => {
    const { store, events } = memStore();
    const lines: string[] = [];
    const r = await checkCanary(req({ Authorization: `Bearer ${decoy}` }), 'vertal-ai-api', unauthorized, {
      env: { ...ON, VERTAL_CANARY_LOG_DB: 'false' },
      store,
      log: (l) => lines.push(l),
    });
    expect(r?.status).toBe(401);
    expect(events).toHaveLength(0);
    expect(lines[0]).toContain('[anticlone] canary hit');
  });
});

// @vitest-environment node
// Leitura de página v2 do navd (reteste 06/12: "leia example.com" → título "example.com", sem H1, ~15 passos).
// O Worker só manda pageRead:true com a flag do KYC no celular (hoje só a conta do Laércio); fora dela nada muda.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { navdPageRead } from './navigatorRoutes';

describe('navd pageRead (Worker gate)', () => {
  const env = {} as never;
  it('true only when the KYC flag is on for the user', async () => {
    expect(await navdPageRead(env, 'Bearer x', 'u', vi.fn(async () => true))).toBe(true);
    expect(await navdPageRead(env, 'Bearer x', 'u', vi.fn(async () => false))).toBe(false);
  });
  it('flag lookup failing = off', async () => {
    expect(await navdPageRead(env, null, 'u', async () => { throw new Error('x'); })).toBe(false);
  });
  it('the /task body carries pageRead only when on (default body unchanged)', () => {
    const src = readFileSync('worker/navigatorRoutes.ts', 'utf-8');
    expect(src).toContain("...(pageRead ? { pageRead: true } : {}),");
    expect(src).toContain("const pageRead = await navdPageRead(env, request.headers.get('Authorization'), userId);");
  });
  it('navd reads it strictly (only literal true)', () => {
    const src = readFileSync('infra/vertal-browser/navd.py', 'utf-8');
    expect(src).toContain('S.page_read = body.get("pageRead") is True');
    expect(src).toContain('self.page_read = False');
  });
});

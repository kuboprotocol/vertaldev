// Crescer na internet (WEB_GROWTH) · cliente: chama creative-router {tool:"web_growth"} e guarda o acesso.
// Fora da flag/allowlist o servidor responde 404 e a tela/menu não aparecem.
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { uiLang, type UiLang } from '../../../supabase/functions/_shared/webGrowth/core';

export const WEB_GROWTH_ROUTE = '/crescer';

type EnvLike = Record<string, string | boolean | undefined>;

/** Rota/menu só existem no build com VITE_VERTAL_WEB_GROWTH=true (desligado por padrão). O servidor ainda libera por conta. */
export function isWebGrowthBuildEnabled(env: EnvLike = import.meta.env as unknown as EnvLike): boolean {
  return String(env.VITE_VERTAL_WEB_GROWTH ?? '').trim().toLowerCase() === 'true';
}

export interface GrowthCallResult<T = Record<string, unknown>> { ok: boolean; status: number; data: T & { error?: string; message?: string } }

export type GrowthCaller = (body: Record<string, unknown>) => Promise<GrowthCallResult>;

export const callGrowth: GrowthCaller = async (body) => {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'web_growth', growth: body } });
  if (!error) return { ok: true, status: 200, data: (data ?? {}) as Record<string, unknown> };
  const ctx = (error as { context?: unknown }).context;
  let parsed: Record<string, unknown> = {};
  let status = 500;
  if (ctx && typeof (ctx as Response).json === 'function') {
    status = (ctx as Response).status ?? 500;
    parsed = await (ctx as Response).clone().json().catch(() => ({}));
  }
  return { ok: false, status, data: parsed };
};

export function growthUiLang(): UiLang {
  const l = typeof navigator !== 'undefined' ? navigator.language : 'pt-BR';
  const doc = typeof document !== 'undefined' ? document.documentElement.lang : '';
  return uiLang(doc || l || 'pt-BR');
}

export interface GrowthAccess {
  enabled: boolean;
  configured: boolean;
  profile: Record<string, unknown> | null;
  channels: Array<{ key: string; name: string; status: { read: string; publish: string; measure: string }; note: string }>;
  caps: { repliesPerDay: number; postsPerDay: number; radarPerHour: number; hardRepliesPerDay: number };
  reads: { x: string; xApi: boolean; navigator: boolean };
  pricing: { radarCredits: number; charging: boolean; proposal: boolean };
}

let cache: Promise<GrowthAccess | null> | null = null;

export function loadGrowthAccess(call: GrowthCaller = callGrowth, fresh = false): Promise<GrowthAccess | null> {
  if (!cache || fresh) cache = call({ op: 'access' }).then((r) => (r.ok && r.data.enabled === true ? (r.data as unknown as GrowthAccess) : null)).catch(() => null);
  return cache;
}

export function useWebGrowthAccess(): GrowthAccess | null | undefined {
  const [a, setA] = useState<GrowthAccess | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadGrowthAccess().then((v) => { if (alive) setA(v); });
    return () => { alive = false; };
  }, []);
  return a;
}

// Comandos "/" — chamadas do navegador (acesso, cofre, memória, status de conectores).
// A chave de API só sai daqui para a função do cofre (kubo-secrets), nunca para o chat/LLM.
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;

/** Flag de build (padrão desligada). O servidor ainda decide quem pode (VERTAL_COMMANDS_* + allowlist). */
export function vertalCommandsUiEnabled(env: Record<string, unknown> | undefined = import.meta.env as Record<string, unknown>): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_COMMANDS ?? '').trim());
}

export interface VertalCommandsAccess {
  allowed: boolean;
  guide: boolean;
  lessons: boolean;
  redact: boolean;
}

export const NO_ACCESS: VertalCommandsAccess = { allowed: false, guide: false, lessons: false, redact: false };

export async function fetchVertalCommandsAccess(token: string, fetchImpl: typeof fetch = fetch): Promise<VertalCommandsAccess> {
  if (!token) return NO_ACCESS;
  try {
    const r = await fetchImpl(`${BASE}/vertal-ai-api/commands`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ action: 'status' }),
    });
    if (!r.ok) return NO_ACCESS;
    const d = (await r.json().catch(() => ({}))) as Partial<VertalCommandsAccess>;
    return { allowed: d.allowed === true, guide: d.guide === true, lessons: d.lessons === true, redact: d.redact === true };
  } catch {
    return NO_ACCESS;
  }
}

const cache = new Map<string, Promise<VertalCommandsAccess>>();

/** 'allowed' só quando o build liga E o servidor libera esta conta. */
export function useVertalCommandsAccess(): VertalCommandsAccess {
  const buildOn = vertalCommandsUiEnabled();
  const [state, setState] = useState<VertalCommandsAccess>(NO_ACCESS);
  useEffect(() => {
    if (!buildOn) return;
    let alive = true;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const s = data.session;
      if (!s?.access_token || !s.user?.id) return NO_ACCESS;
      let p = cache.get(s.user.id);
      if (!p) {
        p = fetchVertalCommandsAccess(s.access_token);
        cache.set(s.user.id, p);
      }
      return p;
    })()
      .then((a) => alive && setState(a))
      .catch(() => alive && setState(NO_ACCESS));
    return () => {
      alive = false;
    };
  }, [buildOn]);
  return state;
}

// ---------------------------------------------------------------------------
// Cofre (kubo-secrets): grava/troca sem nunca devolver o valor
// ---------------------------------------------------------------------------

interface VaultRow {
  id: string;
  env_key: string;
  role: 'owner' | 'grant';
  masked_hint: string | null;
}

async function vault<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('kubo-secrets', { body });
  if (error) throw new Error((data as { error?: string } | null)?.error ?? 'O cofre não respondeu.');
  if ((data as { error?: string } | null)?.error) throw new Error((data as { error: string }).error);
  return data as T;
}

/** Só nomes e máscaras (nunca valores). */
export async function vaultEnvKeys(): Promise<string[]> {
  try {
    const d = await vault<{ secrets?: VaultRow[] }>({ action: 'list' });
    return (d.secrets ?? []).filter((s) => s.role === 'owner').map((s) => s.env_key);
  } catch {
    return [];
  }
}

/** Salva (ou troca) a chave no cofre. Devolve só a máscara. */
export async function saveKeyToVault(input: { envKey: string; value: string; label: string; slug?: string }): Promise<{ masked: string; rotated: boolean }> {
  const value = input.value.trim();
  if (!value) throw new Error('Cole a chave.');
  const list = await vault<{ secrets?: VaultRow[] }>({ action: 'list' });
  const prev = (list.secrets ?? []).find((s) => s.role === 'owner' && s.env_key === input.envKey);
  if (prev) {
    const r = await vault<{ masked_hint?: string }>({ action: 'rotate', id: prev.id, value });
    return { masked: r.masked_hint ?? '••••', rotated: true };
  }
  const r = await vault<{ secret?: { masked_hint?: string } }>({
    action: 'create',
    name: input.label.slice(0, 80),
    env_key: input.envKey,
    value,
    group_name: 'conectores',
    description: 'Salva pelo comando /conectar ou /chaves (Vertal). O valor nunca vai para o chat.',
    bound_to: input.slug && /^[a-z0-9_-]{1,64}$/.test(input.slug) ? input.slug : null,
  });
  return { masked: r.secret?.masked_hint ?? '••••', rotated: false };
}

// ---------------------------------------------------------------------------
// Memória (mesmas operações do diálogo "Memória" do Vertal Chat)
// ---------------------------------------------------------------------------

async function memoryOp<T>(op_input: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'agent_op', op_input } });
  if (error) throw error;
  return data as T;
}

export async function forgetMemories(arg: { all: true } | { query: string }): Promise<number | 'all'> {
  if ('all' in arg) {
    await memoryOp({ op: 'memory_forget', all: true });
    return 'all';
  }
  const r = await memoryOp<{ forgotten?: number }>({ op: 'memory_forget', query: arg.query });
  return r.forgotten ?? 0;
}

// ---------------------------------------------------------------------------
// Conectores já ligados (para o guia não sugerir o que já está pronto). Melhor esforço.
// ---------------------------------------------------------------------------

export async function connectedSlugs(projectId?: string | null): Promise<string[]> {
  const out = new Set<string>();
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) return [];
  const tryTable = async (table: string, slug: string) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rows, error } = await (supabase.from(table as any) as any).select('id').eq('user_id', uid).limit(1);
      if (!error && (rows ?? []).length) out.add(slug);
    } catch {
      /* tabela sem acesso pelo navegador: segue sem */
    }
  };
  await Promise.all([
    tryTable('github_connections', 'github'),
    tryTable('gmail_accounts', 'gmail'),
    (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: rows } = await (supabase.from('api_credentials' as any) as any).select('connector_slug').eq('user_id', uid).limit(100);
        for (const r of (rows ?? []) as Array<{ connector_slug?: string }>) if (r.connector_slug) out.add(r.connector_slug);
      } catch {
        /* sem acesso */
      }
    })(),
    (async () => {
      try {
        const { callSpotify } = await import('@/lib/spotify/client');
        const r = await callSpotify({ op: 'status' });
        if (r.connected) out.add('spotify');
      } catch {
        /* sem Spotify */
      }
    })(),
    (async () => {
      try {
        const { vertalAiConnectorApi } = await import('@/lib/vertalAiConnector');
        const r = await vertalAiConnectorApi.status(projectId ?? null);
        if (r.active) out.add('vertal-ai');
      } catch {
        /* conector desligado */
      }
    })(),
  ]);
  return [...out];
}

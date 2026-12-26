// Nome, e-mail e foto do usuário para o layout novo (VERTAL_APP_SHELL).
import { useAuth } from '@/hooks/useAuth';

export function displayNameOf(meta: { full_name?: string; name?: string } | undefined, email: string | null | undefined): string {
  const raw = (meta?.full_name || meta?.name || '').trim();
  if (raw) return raw;
  const local = String(email ?? '').split('@')[0] ?? '';
  return local ? local.replace(/[._-]+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : 'Você';
}

export function useShellUser() {
  const { user } = useAuth();
  const meta = user?.user_metadata as { full_name?: string; name?: string; avatar_url?: string; picture?: string } | undefined;
  const name = displayNameOf(meta, user?.email);
  const avatar = meta?.avatar_url || meta?.picture || '';
  return { user, name, firstName: name.split(/\s+/)[0] ?? name, email: user?.email ?? '', avatar };
}

/** Nome do plano como o cliente lê (sem plano = grátis). */
export function planLabel(plan: string | null | undefined): string {
  const p = String(plan ?? '').trim();
  if (!p) return 'Plano grátis';
  return p.replace(/_/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

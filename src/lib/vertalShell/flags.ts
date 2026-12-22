/**
 * Layout novo do Vertal Dev (VERTAL_APP_SHELL; ver docs/VERTAL-APP-SHELL.md).
 *
 * O Vertal Chat vira a tela principal do Vertal Dev, com navegação em pílula (Início · Chat · Projetos) e o menu do
 * perfil com todas as ferramentas. Ligado por padrão; VITE_VERTAL_APP_SHELL=false desliga e tudo volta a ser como antes
 * (o /dashboard volta a ser a tela principal e as rotas /inicio somem). As telas antigas continuam nas mesmas rotas.
 */
export function vertalShellEnabled(env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): boolean {
  const v = String(env.VITE_VERTAL_APP_SHELL ?? '').trim().toLowerCase();
  return !(v === 'false' || v === '0' || v === 'off' || v === 'nao' || v === 'não');
}

export type ShellTab = 'inicio' | 'chat' | 'projetos';

export const SHELL_ROUTES: Record<ShellTab, string> = {
  inicio: '/inicio',
  chat: '/inicio/chat',
  projetos: '/inicio/projetos',
};

/** A tela principal depois do login com o layout novo. */
export const SHELL_MAIN_ROUTE = SHELL_ROUTES.chat;

/** Query que abre o painel completo antigo (/dashboard) mesmo com o layout novo ligado. */
export const CLASSIC_DASHBOARD_HREF = '/dashboard?classico=1';

/**
 * O /dashboard vai para o chat só quando é a entrada simples. Com qualquer query (ex.: ?checkout=success do Stripe,
 * ?classico=1) ou âncora, o painel antigo abre como sempre, para nada que depende dele se perder.
 */
export function dashboardShouldOpenShell(search: string, hash: string, env?: Record<string, unknown>): boolean {
  if (!vertalShellEnabled(env)) return false;
  const q = String(search ?? '').replace(/^\?/, '').trim();
  const h = String(hash ?? '').replace(/^#/, '').trim();
  return q === '' && h === '';
}

/** Aba ativa a partir do caminho (o que não for /inicio/... conta como Início). */
export function tabFromPath(pathname: string): ShellTab {
  const p = String(pathname ?? '').replace(/\/+$/, '');
  if (p === SHELL_ROUTES.chat) return 'chat';
  if (p === SHELL_ROUTES.projetos) return 'projetos';
  return 'inicio';
}

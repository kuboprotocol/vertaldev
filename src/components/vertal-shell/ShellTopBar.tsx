// Barra do topo do layout novo do Vertal Dev (VERTAL_APP_SHELL): logo, navegação em pílula e o avatar que abre o
// menu do perfil. Primeiro no celular: tudo cabe em 360 px e os alvos de toque têm 44 px.
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { LOGO_SRC } from '@/components/branding/AnimatedLogo';
import { SHELL_ROUTES, type ShellTab } from '@/lib/vertalShell/flags';
import { ShellAvatar } from './ShellAvatar';

const TABS: Array<{ id: ShellTab; label: string }> = [
  { id: 'inicio', label: 'Início' },
  { id: 'chat', label: 'Chat' },
  { id: 'projetos', label: 'Projetos' },
];

export function ShellTopBar({ active, onOpenProfile, className }: { active: ShellTab; onOpenProfile: () => void; className?: string }) {
  return (
    <div data-testid="vertal-shell-bar" className={cn('relative z-30 flex h-16 shrink-0 items-center gap-1.5 px-2 min-[380px]:gap-2 min-[380px]:px-3 sm:px-4', className)}>
      <Link
        to={SHELL_ROUTES.inicio}
        aria-label="Vertal Dev, início"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border/60 bg-card/70 shadow-sm backdrop-blur-xl transition hover:border-primary/50"
      >
        <img src={LOGO_SRC} alt="" className="h-6 w-auto" />
      </Link>
      <nav aria-label="Navegação principal" className="mx-auto flex min-w-0 items-center rounded-full border border-border/60 bg-card/70 p-1 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.6)] backdrop-blur-xl">
        {TABS.map((t) => {
          const on = t.id === active;
          return (
            <Link
              key={t.id}
              to={SHELL_ROUTES[t.id]}
              aria-current={on ? 'page' : undefined}
              data-testid={`vertal-shell-tab-${t.id}`}
              className={cn(
                'inline-flex h-9 items-center whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition min-[380px]:px-3.5 min-[380px]:text-sm sm:px-5',
                on ? 'bg-foreground text-background shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      <button
        type="button"
        onClick={onOpenProfile}
        aria-label="Abrir seu perfil e as ferramentas"
        data-testid="vertal-shell-avatar"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full ring-1 ring-primary/40 transition hover:ring-primary"
      >
        <ShellAvatar size="sm" />
      </button>
    </div>
  );
}

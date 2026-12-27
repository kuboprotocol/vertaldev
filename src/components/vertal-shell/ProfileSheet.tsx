// Menu do perfil do layout novo (VERTAL_APP_SHELL): nome e e-mail no topo, plano e créditos, TODAS as ferramentas
// que este usuário pode abrir (Painel Criativo, Canvas, Vibe Code, Carteira, SniperPay, Trader AI…) e a conta.
// Tela cheia no celular; painel à direita no computador.
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell, ChevronRight, Coins, Globe, Gift, HelpCircle, Info, LayoutDashboard, LogOut, Plug, ShieldCheck, UserRound, X,
} from 'lucide-react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { fetchPushStatus } from '@/lib/webPush/client'; // WEB_PUSH
import { useAuth } from '@/hooks/useAuth';
import { useSubscription } from '@/hooks/useSubscription';
import { CLASSIC_DASHBOARD_HREF } from '@/lib/vertalShell/flags';
import { groupFunctions, type ShellFunction } from '@/lib/vertalShell/functions';
import { ShellAvatar } from './ShellAvatar';
import { planLabel, useShellUser } from '@/lib/vertalShell/user';

function Card({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-3xl border border-border/60 bg-card/70 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.7)] backdrop-blur-xl">
      {label ? <h3 className="px-5 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</h3> : null}
      <ul className="divide-y divide-border/50">{children}</ul>
    </section>
  );
}

function Row({ icon: Icon, label, hint, to, onClick, testId }: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
  testId?: string;
}) {
  const body = (
    <>
      <Icon className="h-5 w-5 shrink-0 text-foreground/80" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-foreground">{label}</span>
        {hint ? <span className="block truncate text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </>
  );
  const cls = 'flex min-h-[56px] w-full items-center gap-4 px-5 py-3 text-left transition hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none';
  return (
    <li>
      {to ? (
        <DialogPrimitive.Close asChild>
          <Link to={to} className={cls} data-testid={testId}>{body}</Link>
        </DialogPrimitive.Close>
      ) : (
        <button type="button" onClick={onClick} className={cls} data-testid={testId}>{body}</button>
      )}
    </li>
  );
}

export function ProfileSheet({ open, onOpenChange, functions }: { open: boolean; onOpenChange: (v: boolean) => void; functions: ShellFunction[] }) {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { subscription, editsRemaining } = useSubscription();
  const { name, email } = useShellUser();
  const groups = groupFunctions(functions);
  // WEB_PUSH: a linha "Notificações no celular" só aparece quando o servidor libera a conta.
  const [pushOn, setPushOn] = useState(false);
  useEffect(() => {
    if (!open || pushOn) return;
    let alive = true;
    void fetchPushStatus().then((s) => alive && setPushOn(s.enabled === true)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, pushOn]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="vertal-profile-sheet"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background/95 text-foreground shadow-2xl outline-none backdrop-blur-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:inset-y-3 sm:left-auto sm:right-3 sm:w-[420px] sm:rounded-[28px] sm:border sm:border-border/60"
        >
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(80%_100%_at_20%_0%,hsl(var(--primary)/0.22),transparent_70%)]" />
          <header className="relative flex items-center gap-4 px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
            <ShellAvatar size="lg" />
            <div className="min-w-0 flex-1">
              <DialogPrimitive.Title className="truncate text-2xl font-semibold tracking-tight">{name}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="truncate text-sm text-muted-foreground">{email}</DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Fechar"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border/60 bg-card/80 transition hover:border-primary/50"
            >
              <X className="h-5 w-5" aria-hidden />
            </DialogPrimitive.Close>
          </header>

          <div className="relative min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <section aria-label="Plano" className="overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/15 via-card/80 to-card/70 backdrop-blur-xl">
              <div className="flex items-baseline gap-2 px-5 pb-3 pt-4">
                <span className="text-2xl font-semibold tracking-tight">Vertal Dev</span>
                <span className="font-serif text-lg italic text-primary">{planLabel(subscription?.plan)}</span>
              </div>
              <ul className="border-t border-border/50">
                <Row icon={Coins} label="Uso e plano" hint={`${editsRemaining ?? 0} créditos disponíveis`} to="/pricing" testId="vertal-profile-plan" />
              </ul>
            </section>

            {groups.map((g) => (
              <Card key={g.group} label={g.label}>
                {g.items.map((f) => (
                  <Row key={f.id} icon={f.icon} label={f.label} hint={f.hint} to={f.href} testId={`vertal-fn-${f.id}`} />
                ))}
              </Card>
            ))}

            <Card label="Sua conta">
              <Row icon={UserRound} label="Perfil" to="/profile" />
              <Row icon={Plug} label="Conexões" to="/connectors" />
              {pushOn ? <Row icon={Bell} label="Notificações no celular" hint="Avisos com o site fechado" to="/profile#notificacoes" testId="vertal-profile-push" /> : null}
              <Row icon={ShieldCheck} label="Segurança e segredos" to="/secrets" />
              <Row icon={Globe} label="Domínios" to="/domains" />
              <Row icon={Gift} label="Recompensas" to="/recompensas" />
              <Row icon={LayoutDashboard} label="Painel completo" hint="A tela de painel de antes" to={CLASSIC_DASHBOARD_HREF} testId="vertal-profile-classic" />
            </Card>

            <Card>
              <Row icon={HelpCircle} label="Suporte e feedback" to="/support" />
              <Row icon={Info} label="Sobre e documentação" to="/docs" />
              <Row
                icon={LogOut}
                label="Sair"
                testId="vertal-profile-signout"
                onClick={async () => {
                  onOpenChange(false);
                  await signOut();
                  navigate('/');
                }}
              />
            </Card>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

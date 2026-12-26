// Layout novo do Vertal Dev (VERTAL_APP_SHELL; ver docs/VERTAL-APP-SHELL.md).
// Início · Chat · Projetos numa pílula no topo; o avatar abre o menu do perfil com todas as ferramentas.
// O Chat é o Vertal Chat de sempre (mesmos painéis, agente e comandos) com a marca Vertal Dev e o Input Universal.
import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUp, ChevronRight, FolderOpen, LayoutGrid, Plus, Rocket, Search } from 'lucide-react';
import { VertalChat } from '@/components/vertal-chat/VertalChat';
import type { VertalChatPreset } from '@/components/vertal-chat/chatPreset';
import { CreativeEconomyGate } from '@/components/creative/CreativeEconomyComingSoon';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ShellTopBar } from '@/components/vertal-shell/ShellTopBar';
import { ProfileSheet } from '@/components/vertal-shell/ProfileSheet';
import { useShellFunctions } from '@/components/vertal-shell/useShellFunctions';
import { formatUpdated, useShellProjects, type ShellProject } from '@/components/vertal-shell/useShellProjects';
import { useShellUser } from '@/lib/vertalShell/user';
import { SHELL_CHAT_NAME, SHELL_CHAT_PLACEHOLDER, SHELL_INPUT_STARTERS } from '@/lib/vertalShell/chatPreset';
import { SHELL_ROUTES, type ShellTab } from '@/lib/vertalShell/flags';
import type { ShellFunction } from '@/lib/vertalShell/functions';
import { stashBuilderAsk } from '@/lib/builderAsk';
import { cn } from '@/lib/utils';

/** Fundo suave com a cor da marca (as abas Início e Projetos). */
function ShellBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-background">
      <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_15%_0%,hsl(var(--primary)/0.16),transparent_70%),radial-gradient(50%_40%_at_100%_100%,hsl(var(--primary)/0.08),transparent_70%)]" />
    </div>
  );
}

function SectionTitle({ children, action }: { children: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

function ProjectRow({ p }: { p: ShellProject }) {
  return (
    <li>
      <Link
        to={`/builder/${p.id}`}
        className="flex min-h-[64px] items-center gap-4 px-5 py-3 transition hover:bg-secondary/60"
        data-testid="vertal-shell-project"
      >
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary">
          <FolderOpen className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{p.title || 'Projeto sem nome'}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {formatUpdated(p.updated_at)}
            {p.is_published ? ' · Publicado' : ''}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

function ProjectsList({ projects, loading, failed }: { projects: ShellProject[]; loading: boolean; failed: boolean }) {
  if (loading) {
    return (
      <div className="space-y-2 p-4" aria-busy="true">
        {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-muted/40" />)}
      </div>
    );
  }
  if (failed) return <p className="px-5 py-6 text-sm text-muted-foreground">Não foi possível carregar seus projetos agora. Tente de novo em instantes.</p>;
  if (!projects.length) return <p className="px-5 py-6 text-sm text-muted-foreground">Você ainda não tem projetos. Peça um app no chat ou toque em Novo app.</p>;
  return <ul className="divide-y divide-border/50">{projects.map((p) => <ProjectRow key={p.id} p={p} />)}</ul>;
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('overflow-hidden rounded-3xl border border-border/60 bg-card/70 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.7)] backdrop-blur-xl', className)}>{children}</div>;
}

function HomeTab({ functions, onOpenProfile }: { functions: ShellFunction[]; onOpenProfile: () => void }) {
  const navigate = useNavigate();
  const { firstName } = useShellUser();
  const { projects, loading, failed } = useShellProjects();
  const [text, setText] = useState('');
  const featured = functions.filter((f) => f.featured);

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    // Mesma passagem que o /builder usa: a frase vai pela aba (sessionStorage), nunca pelo endereço, e o chat envia sozinho.
    stashBuilderAsk(t);
    navigate(`${SHELL_ROUTES.chat}?from=builder`);
  };

  return (
    <main id="main" className="mx-auto w-full max-w-3xl space-y-8 px-4 pb-16 pt-4">
      <div className="pt-4 text-center">
        <h1 className="font-serif text-3xl leading-tight sm:text-4xl">{firstName ? `Olá, ${firstName}.` : 'Olá.'}</h1>
        <p className="mt-2 text-muted-foreground">O que vamos criar hoje?</p>
      </div>

      <form onSubmit={send} aria-label="Input Universal" className="rounded-3xl border border-border/70 bg-card/80 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.6)] backdrop-blur-xl transition focus-within:border-primary/50">
        <textarea
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          aria-label="Pedido para o Vertal Dev"
          placeholder={SHELL_CHAT_PLACEHOLDER}
          data-testid="vertal-shell-input"
          className="block max-h-[200px] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/70"
        />
        <div className="flex items-center gap-2 px-3 pb-3 pt-1">
          <Link to={SHELL_ROUTES.chat} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border/60 px-3 text-xs font-medium text-muted-foreground transition hover:border-primary/50 hover:text-foreground">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Arquivos e voz no Chat
          </Link>
          <span className="flex-1" />
          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Enviar para o chat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </form>
      <ul className="-mt-4 flex flex-wrap justify-center gap-2" aria-label="Sugestões">
        {SHELL_INPUT_STARTERS.slice(0, 8).map((s) => (
          <li key={s.label}>
            <button type="button" onClick={() => setText(s.text)} className="rounded-full border border-border/60 bg-card/60 px-3 py-1.5 text-xs font-medium text-foreground/80 transition hover:border-primary/50">
              {s.label}
            </button>
          </li>
        ))}
      </ul>

      <section aria-label="Suas ferramentas">
        <SectionTitle action={<button type="button" onClick={onOpenProfile} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><LayoutGrid className="h-3.5 w-3.5" aria-hidden /> Ver todas</button>}>
          Suas ferramentas
        </SectionTitle>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {featured.map((f) => (
            <li key={f.id}>
              <Link to={f.href} data-testid={`vertal-home-fn-${f.id}`} className="flex h-full min-h-[104px] flex-col gap-2 rounded-3xl border border-border/60 bg-card/70 p-4 backdrop-blur-xl transition hover:border-primary/50">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-primary/15 text-primary"><f.icon className="h-5 w-5" aria-hidden /></span>
                <span className="text-sm font-semibold leading-tight">{f.label}</span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{f.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Projetos recentes">
        <SectionTitle action={<Link to={SHELL_ROUTES.projetos} className="text-xs font-medium text-primary hover:underline">Ver todos</Link>}>Projetos recentes</SectionTitle>
        <Panel>
          <ProjectsList projects={projects.slice(0, 3)} loading={loading} failed={failed} />
        </Panel>
      </section>
    </main>
  );
}

function ProjectsTab() {
  const { projects, loading, failed } = useShellProjects();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? projects.filter((p) => (p.title || '').toLowerCase().includes(s)) : projects;
  }, [projects, q]);
  return (
    <main id="main" className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-16 pt-4">
      <div className="flex items-center justify-between gap-3 pt-2">
        <h1 className="text-2xl font-semibold tracking-tight">Projetos</h1>
        <div className="flex gap-2">
          <Link to="/vibe-code" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border/60 bg-card/70 px-4 text-sm font-medium transition hover:border-primary/50">Vibe Code</Link>
          <Link to="/builder" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90">
            <Rocket className="h-4 w-4" aria-hidden /> Novo app
          </Link>
        </div>
      </div>
      <label className="flex h-12 items-center gap-3 rounded-full border border-border/60 bg-card/70 px-4 backdrop-blur-xl focus-within:border-primary/50">
        <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
        <span className="sr-only">Buscar projetos</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar projetos" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground/70" />
      </label>
      <Panel>
        <ProjectsList projects={list} loading={loading} failed={failed} />
      </Panel>
    </main>
  );
}

export default function VertalHomePage({ tab }: { tab: ShellTab }) {
  const [profileOpen, setProfileOpen] = useState(false);
  const functions = useShellFunctions();
  const openProfile = useCallback(() => setProfileOpen(true), []);

  const chatPreset = useMemo<VertalChatPreset>(
    () => ({
      name: SHELL_CHAT_NAME,
      placeholder: SHELL_CHAT_PLACEHOLDER,
      starters: SHELL_INPUT_STARTERS,
      shellBar: <ShellTopBar active="chat" onOpenProfile={openProfile} className="border-b border-border/40" />,
    }),
    [openProfile],
  );

  const sheet = <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} functions={functions} />;

  if (tab === 'chat') {
    return (
      <CreativeEconomyGate>
        <ErrorBoundary resourceName="VertalChat">
          <VertalChat preset={chatPreset} />
        </ErrorBoundary>
        {sheet}
      </CreativeEconomyGate>
    );
  }

  return (
    <div className="relative min-h-[100dvh] text-foreground" data-testid={`vertal-shell-${tab}`}>
      <ShellBackdrop />
      <div className="sticky top-0 z-30 bg-background/40 backdrop-blur-md">
        <ShellTopBar active={tab} onOpenProfile={openProfile} />
      </div>
      {tab === 'projetos' ? <ProjectsTab /> : <HomeTab functions={functions} onOpenProfile={openProfile} />}
      {sheet}
    </div>
  );
}

// Comandos "/" do Vertal Chat e do Vibe Code: paleta filtrável, cartão de chave mascarado e /ajuda.
// O hook que junta tudo está em useVertalCommands.tsx. Ver docs/VERTAL-COMANDOS-E-MEMORIA.md.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, ShieldCheck, Terminal } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { commandsFor, normalizeEnvKey, paletteItems, type CommandGate, type CommandLang, type CommandSurface, type PaletteItem } from '@/lib/vertalCommands/registry';
import { saveKeyToVault } from '@/lib/vertalCommands/client';
import { T } from './texts';

export interface KeyCardState {
  label: string;
  envKey: string;
  slug?: string;
  /** Só quando a chave foi colada no chat: fica no navegador até salvar ou descartar. */
  prefill?: string;
}


// ---------------------------------------------------------------------------
// Cartão de chave mascarado
// ---------------------------------------------------------------------------

export function VertalKeyCard({ state, lang, onClose }: { state: KeyCardState | null; lang: CommandLang; onClose: () => void }) {
  const t = T[lang];
  const [env, setEnv] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnv(state?.envKey ?? '');
    setValue(state?.prefill ?? '');
    setError(null);
  }, [state]);

  const close = () => {
    setValue('');
    onClose();
  };

  const save = async () => {
    const key = normalizeEnvKey(env);
    if (!key) return setError(t.invalidVar);
    setBusy(true);
    setError(null);
    try {
      const r = await saveKeyToVault({ envKey: key, value, label: state?.label ?? key, slug: state?.slug });
      toast.success(t.saved(state?.label ?? key, r.masked));
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" aria-hidden /> {t.keyTitle}
            {state?.label && state.label !== env ? <span className="text-sm font-normal text-muted-foreground">· {state.label}</span> : null}
          </DialogTitle>
          <DialogDescription>{t.keyDesc}</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{t.varName}</span>
          <input
            value={env}
            onChange={(e) => setEnv(e.target.value.toUpperCase())}
            className="w-full rounded-lg border border-border/60 bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary/60"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{t.value}</span>
          <input
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full rounded-lg border border-border/60 bg-background px-3 py-2 font-mono text-sm outline-none focus:border-primary/60"
            autoComplete="new-password"
            spellCheck={false}
            data-vertal-secret="true"
          />
        </label>
        {error && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <button type="button" onClick={close} className="rounded-lg border border-border/60 px-3 py-2 text-sm hover:bg-secondary">
            {t.discard}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy || !value.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden /> {t.save}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// /ajuda
// ---------------------------------------------------------------------------

export function VertalCommandsHelp(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  lang: CommandLang;
  surface: CommandSurface;
  gates?: Partial<Record<CommandGate, boolean>>;
  guideOn: boolean;
  onGuide: (v: boolean) => void;
}) {
  const t = T[props.lang];
  const list = commandsFor(props.surface, props.gates);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-primary" aria-hidden /> {t.helpTitle}
          </DialogTitle>
          <DialogDescription>{t.helpDesc}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-1.5">
          {list.map((c) => (
            <li key={c.id} className="rounded-lg border border-border/50 bg-card px-3 py-2">
              <span className="font-mono text-sm text-primary">{c.names[props.lang]}</span>
              {c.argHint && <span className="ml-1.5 text-xs text-muted-foreground">{c.argHint[props.lang]}</span>}
              <span className="block text-xs text-muted-foreground">{c.description[props.lang]}</span>
            </li>
          ))}
        </ul>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card px-3 py-2.5">
          <span className="text-sm">
            <span className="block font-medium">{t.guideToggle}</span>
            <span className="block text-xs text-muted-foreground">{t.guideHint}</span>
          </span>
          <Switch checked={props.guideOn} onCheckedChange={props.onGuide} aria-label={t.guideToggle} />
        </label>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Paleta "/" (filtrável, teclado: ↑ ↓ Enter/Tab Esc)
// ---------------------------------------------------------------------------

export function VertalCommandsPalette(props: {
  input: string;
  setInput: (v: string) => void;
  surface: CommandSurface;
  lang: CommandLang;
  gates?: Partial<Record<CommandGate, boolean>>;
  /** Acha a caixa de texto (para o teclado e, no modo portal, a posição). */
  getTextarea?: () => HTMLTextAreaElement | null;
  /** inline = dentro de um container "relative" (Vibe Code); portal = flutua acima da caixa (Chat). */
  mode?: 'inline' | 'portal';
  disabled?: boolean;
}) {
  const { input, setInput, surface, lang, gates, mode = 'inline', disabled } = props;
  const items = useMemo(() => (disabled ? [] : paletteItems(input, surface, lang, gates)), [input, surface, lang, gates, disabled]);
  const [active, setActive] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const state = useRef({ items, active, input });
  state.current = { items, active, input };
  const open = items.length > 0 && closedFor !== input;

  useEffect(() => setActive(0), [input]);

  const findTextarea = useCallback((): HTMLTextAreaElement | null => {
    if (props.getTextarea) return props.getTextarea();
    return boxRef.current?.parentElement?.querySelector('textarea') ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.getTextarea]);

  const pick = useCallback(
    (it: PaletteItem) => {
      setInput(it.insert);
      requestAnimationFrame(() => {
        const el = findTextarea();
        if (!el) return;
        el.focus();
        el.setSelectionRange(it.insert.length, it.insert.length);
      });
    },
    [setInput, findTextarea],
  );

  useEffect(() => {
    const el = findTextarea();
    if (!el || !open) return;
    const onKey = (e: KeyboardEvent) => {
      const { items: list, active: idx, input: cur } = state.current;
      if (!list.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        setClosedFor(cur);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        const it = list[Math.min(idx, list.length - 1)];
        // Comando já completo (sem argumento obrigatório): deixa o Enter enviar.
        if (e.key === 'Enter' && cur.trim() === it.insert.trim() && !it.insert.endsWith(' ')) return;
        if (e.key === 'Enter' && cur.trim() === it.name && !it.argHint) return;
        e.preventDefault();
        e.stopPropagation();
        pick(it);
      }
    };
    el.addEventListener('keydown', onKey, true);
    return () => el.removeEventListener('keydown', onKey, true);
  }, [open, findTextarea, pick]);

  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (mode !== 'portal' || !open) return;
    const update = () => setRect(findTextarea()?.getBoundingClientRect() ?? null);
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [mode, open, input, findTextarea]);

  const list = (
    <div
      ref={boxRef}
      role="listbox"
      aria-label={lang === 'en' ? 'Commands' : 'Comandos'}
      className={
        mode === 'inline'
          ? 'absolute bottom-full left-0 right-0 z-30 mb-2 max-h-72 overflow-y-auto rounded-xl border border-border/40 bg-[#0b0b0b]/95 shadow-2xl backdrop-blur-xl'
          : 'fixed z-[60] max-h-72 overflow-y-auto rounded-xl border border-border/60 bg-popover shadow-2xl'
      }
      style={mode === 'portal' && rect ? { left: rect.left, width: rect.width, bottom: window.innerHeight - rect.top + 8 } : undefined}
    >
      {open &&
        items.map((c, i) => (
          <button
            key={c.key}
            type="button"
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(c)}
            className={`flex w-full items-start gap-2 px-3 py-2 text-left ${i === active ? 'bg-white/10' : 'hover:bg-white/5'}`}
          >
            <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0">
              <span className="font-mono text-xs text-primary">{c.name}</span>
              {c.argHint && <span className="ml-1.5 text-[10px] text-muted-foreground/70">{c.argHint}</span>}
              <span className="block truncate text-[11px] text-muted-foreground">{c.description}</span>
            </span>
          </button>
        ))}
    </div>
  );

  // Inline: o container fica sempre montado (vazio quando fechado) para achar a caixa de texto vizinha.
  if (mode === 'inline') return open ? list : <div ref={boxRef} hidden />;
  if (!open || !rect || typeof document === 'undefined') return <div ref={boxRef} hidden />;
  return createPortal(list, document.body);
}

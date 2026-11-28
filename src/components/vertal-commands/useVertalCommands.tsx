// Comandos "/" do Vertal Chat e do Vibe Code: o hook que intercepta o envio (chave colada → cofre,
// comando novo → ação), dá a dica do guia e monta os diálogos. Tudo some com VITE_VERTAL_COMMANDS
// desligado ou com a conta fora da allowlist do servidor (VERTAL_COMMANDS_ENABLED + _USER_IDS).
import { useCallback, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MemoryDialog } from '@/components/vertal-chat/MemoryDialog';
import { supabase } from '@/integrations/supabase/client';
import { fetchCreditBalance } from '@/lib/creditBalance';
import {
  extractSecrets,
  isForgetAll,
  normalizeEnvKey,
  parseVertalCommand,
  resolveConnectTarget,
  suggestGuide,
  uiLang,
  type CommandGate,
  type CommandLang,
  type CommandSurface,
  type ParsedVertalCommand,
} from '@/lib/vertalCommands/registry';
import { connectedSlugs, forgetMemories, useVertalCommandsAccess, vaultEnvKeys } from '@/lib/vertalCommands/client';
import { VertalCommandsHelp, VertalKeyCard, type KeyCardState } from './VertalCommands';
import { GUIDE_DISMISSED_KEY, GUIDE_OFF_KEY, guideIsOff, readList, T } from './texts';

export interface UseVertalCommandsOptions {
  surface: CommandSurface;
  projectId?: string | null;
  gates?: Partial<Record<CommandGate, boolean>>;
  navigate: (to: string) => void;
  /** Chat: envia um texto pronto (ex.: /busca-web). */
  sendText?: (text: string) => void;
}

export function useVertalCommands(opts: UseVertalCommandsOptions) {
  const access = useVertalCommandsAccess();
  const on = access.allowed;
  const lang = useMemo<CommandLang>(() => uiLang(), []);
  const t = T[lang];
  const [keyCard, setKeyCard] = useState<KeyCardState | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [guideOff, setGuideOff] = useState(guideIsOff);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const run = useCallback(
    (cmd: ParsedVertalCommand): boolean => {
      const { navigate, projectId, sendText, surface } = optsRef.current;
      const needArg = () => toast.info(t.needArg(cmd.def.argHint?.[lang] ?? '…', cmd.def.names[lang]));
      switch (cmd.id) {
        case 'ajuda':
          setHelpOpen(true);
          return true;
        case 'memoria':
          setMemoryOpen(true);
          return true;
        case 'esquecer': {
          if (!cmd.arg) {
            needArg();
            return true;
          }
          if (isForgetAll(cmd.arg)) {
            if (!window.confirm(t.forgetConfirm)) return true;
            void forgetMemories({ all: true }).then(() => toast.success(t.forgotAll), () => toast.error(t.failed));
          } else {
            void forgetMemories({ query: cmd.arg }).then((n) => toast.success(t.forgot(typeof n === 'number' ? n : 0)), () => toast.error(t.failed));
          }
          return true;
        }
        case 'creditos':
          void (async () => {
            const uid = (await supabase.auth.getSession()).data.session?.user?.id;
            const n = uid ? await fetchCreditBalance(uid) : null;
            if (n === null) toast.info(t.noCredits, { action: { label: t.topUp, onClick: () => navigate('/pricing') } });
            else toast.info(t.credits(n), { action: { label: t.topUp, onClick: () => navigate('/pricing') } });
          })();
          return true;
        case 'busca-web':
          if (!cmd.arg) {
            needArg();
            return true;
          }
          if (surface !== 'chat' || !sendText) return false;
          sendText(t.webPrompt(cmd.arg));
          return true;
        case 'chaves': {
          if (!cmd.arg) {
            navigate('/secrets');
            return true;
          }
          const env = normalizeEnvKey(cmd.arg.split(/\s+/)[0]);
          if (!env) {
            toast.info(t.invalidVar);
            return true;
          }
          setKeyCard({ label: env, envKey: env });
          return true;
        }
        case 'conectar': {
          if (!cmd.arg) {
            navigate('/connectors');
            return true;
          }
          const target = resolveConnectTarget(cmd.arg);
          if (!target) {
            toast.info(t.unknownTarget);
            navigate('/connectors');
            return true;
          }
          if (target.how === 'one_click') {
            void import('@/lib/vertalAiConnector')
              .then(({ vertalAiConnectorApi }) => vertalAiConnectorApi.activate(projectId ?? null))
              .then(() => toast.success(t.vertalAiOn), (e: unknown) => toast.error(e instanceof Error ? e.message : t.failed));
            return true;
          }
          if (target.how === 'api_key' && target.envKey) {
            setKeyCard({ label: target.label, envKey: target.envKey, slug: target.slug });
            return true;
          }
          navigate(target.route ?? '/connectors');
          return true;
        }
        case 'crm':
          return false; // o Chat já tem o próprio /crm
        default:
          return false;
      }
    },
    [lang, t],
  );

  /** Dica do guia depois de um pedido normal (no máximo 1; dispensável; nunca bloqueia). */
  const guide = useCallback(
    (text: string) => {
      if (!access.guide || guideIsOff()) return;
      const dismissed = readList(GUIDE_DISMISSED_KEY);
      const first = suggestGuide(text, { lang, dismissed });
      if (!first) return;
      void (async () => {
        const [slugs, envs] = await Promise.all([connectedSlugs(optsRef.current.projectId), first.envKey ? vaultEnvKeys() : Promise.resolve([] as string[])]);
        const connected = first.envKey && envs.includes(first.envKey) ? [...slugs, first.slug] : slugs;
        const g = suggestGuide(text, { lang, dismissed, connected });
        if (!g) return;
        toast(g.text, {
          id: 'vertal-guide',
          duration: 12_000,
          description: g.steps.map((s, i) => `${i + 1}. ${s}`).join('  '),
          action: { label: t.connect, onClick: () => void run(parseVertalCommand(g.command, optsRef.current.surface)!) },
          cancel: {
            label: t.notAgain,
            onClick: () => {
              try {
                window.localStorage.setItem(GUIDE_DISMISSED_KEY, JSON.stringify([...new Set([...readList(GUIDE_DISMISSED_KEY), g.slug])]));
              } catch {
                /* sem storage */
              }
            },
          },
        });
      })();
    },
    [access.guide, lang, run, t],
  );

  /**
   * Chamar ANTES de enviar. true = tratado aqui (não envie): chave colada (vai para o cartão do
   * cofre, nunca para o chat) ou comando novo. false = siga o caminho de sempre.
   */
  const intercept = useCallback(
    (text: string): boolean => {
      if (!on) return false;
      if (access.redact) {
        const { values } = extractSecrets(text);
        if (values.length) {
          const v = values[0];
          setKeyCard({ label: v.envKey, envKey: v.envKey, prefill: v.value });
          toast.warning(t.pasted);
          return true;
        }
      }
      const cmd = parseVertalCommand(text, optsRef.current.surface, optsRef.current.gates);
      if (cmd && run(cmd)) return true;
      if (!text.trim().startsWith('/')) guide(text);
      return false;
    },
    [on, access.redact, run, guide, t],
  );

  const ui = on ? (
    <>
      <VertalKeyCard state={keyCard} lang={lang} onClose={() => setKeyCard(null)} />
      <VertalCommandsHelp
        open={helpOpen}
        onOpenChange={setHelpOpen}
        lang={lang}
        surface={opts.surface}
        gates={opts.gates}
        guideOn={!guideOff && access.guide}
        onGuide={(v) => {
          setGuideOff(!v);
          try {
            window.localStorage.setItem(GUIDE_OFF_KEY, v ? 'off' : 'on');
          } catch {
            /* sem storage */
          }
        }}
      />
      <MemoryDialog open={memoryOpen} onOpenChange={setMemoryOpen} />
    </>
  ) : null;

  return { on, lang, access, intercept, ui };
}

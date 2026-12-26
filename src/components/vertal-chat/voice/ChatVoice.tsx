// Vertal Chat · Voz — botão "Ouvir/Parar" em cada resposta, "Falar as respostas automaticamente" (desligado por
// padrão) e escolha da voz: "Minha voz" (clonada no Clonador, com consentimento lá), vozes prontas (amostra grátis)
// ou a voz do navegador (grátis, também usada como reserva).
//
// Liga/desliga: VITE_VERTAL_CHAT_VOICE=true no build E VERTAL_CHAT_VOICE_ENABLED (+ _USER_IDS, vazio = só o Laércio)
// no servidor. Sem as duas, nada daqui aparece e o chat fica como antes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Play, Square, Volume2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  bcp47, chatLangCode, chatVoiceBuildEnabled, effectiveVoice, warmChatVoice, getChatVoicePrefs, setChatVoicePrefs, useChatVoiceConfig, useChatVoicePrefs,
  type ChatVoiceConfig,
} from '@/lib/chatVoice/client';
import { chatVoicePlayer, voiceButtonActive, type PlayerState } from '@/lib/chatVoice/player';
import { chatVoiceUiLang, tv } from '@/lib/chatVoice/texts';

const PRESET_SAMPLE_BASE = '/voices/presets';

function usePlayerState(): PlayerState {
  const [s, setS] = useState(() => chatVoicePlayer.getState());
  useEffect(() => chatVoicePlayer.subscribe(setS), []);
  return s;
}

/** Nome da voz para mostrar ("Feminina · Português (BR)", nome da voz clonada, "Voz do navegador"). */
export function voiceLabel(cfg: ChatVoiceConfig | null, voice: string): string {
  const ui = chatVoiceUiLang();
  if (voice === 'browser') return tv('browser');
  if (voice.startsWith('preset:')) {
    const p = cfg?.presets?.find((x) => `preset:${x.id}` === voice);
    if (p) return p.label[ui] ?? p.label.pt;
  }
  if (voice.startsWith('mine:')) {
    const v = cfg?.voices?.find((x) => `mine:${x.id}` === voice);
    return v ? `${tv('mine')} · ${v.name}` : tv('mine');
  }
  return voice;
}

/** Voz liberada para esta conta (build + servidor)? */
export function useChatVoiceEnabled(): boolean {
  const cfg = useChatVoiceConfig();
  return chatVoiceBuildEnabled() && Boolean(cfg?.enabled);
}

/** Idioma do ditado: o da conversa quando a voz está liberada; senão pt-BR (como antes). */
export function useChatDictationLang(): string {
  const on = useChatVoiceEnabled();
  return on ? bcp47(chatLangCode()) : 'pt-BR';
}

/** Chamar no toque de Enviar: libera o áudio no celular para a leitura automática da resposta. */
export function chatVoiceUnlockOnSend(): void {
  if (!chatVoiceBuildEnabled() || !getChatVoicePrefs().auto) return;
  chatVoicePlayer.unlock();
  warmChatVoice('send'); // liga o motor enquanto a resposta é escrita (07/12/2026)
}

function speakMessage(cfg: ChatVoiceConfig | null, messageId: string, text: string, voice: string) {
  void chatVoicePlayer.speak(messageId, text, { voice, voiceLabel: voiceLabel(cfg, voice) });
}

// ─── Botão por resposta ─────────────────────────────────────────────────

export function ChatVoiceReplyButton({ messageId, text, pending }: { messageId: string; text: string; pending?: boolean }) {
  const cfg = useChatVoiceConfig();
  const prefs = useChatVoicePrefs();
  const st = usePlayerState();
  if (!chatVoiceBuildEnabled() || !cfg?.enabled || pending || !text.trim()) return null;
  const mine = st.messageId === messageId;
  // CHAT_VOICE (07/12): em erro ("sem voz no navegador") ou bloqueado (toque para tocar) nada está tocando → botão volta a "Ouvir".
  const active = voiceButtonActive(mine, st.phase);
  const voice = effectiveVoice(cfg, prefs, chatLangCode());

  const onClick = () => {
    if (active) {
      chatVoicePlayer.stop();
      return;
    }
    chatVoicePlayer.unlock();
    speakMessage(cfg, messageId, text, voice);
  };

  const showNote = mine && st.note;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-chat-voice-reply>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={active ? tv('stop') : tv('listen')}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition',
          active ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border/60 hover:border-primary/50 hover:text-foreground',
        )}
      >
        {active && st.phase === 'preparing' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        ) : active ? (
          <Square className="h-3 w-3 fill-current" aria-hidden />
        ) : (
          <Volume2 className="h-3.5 w-3.5" aria-hidden />
        )}
        {active ? tv('stop') : tv('listen')}
      </button>
      {mine && st.phase === 'preparing' && (
        <span role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
          {st.cold ? tv('preparingCold') : tv('preparing')}
          {st.cold && (
            <button type="button" onClick={() => chatVoicePlayer.useBrowserNow()} className="underline underline-offset-2 hover:text-foreground">
              {tv('useBrowserNow')}
            </button>
          )}
        </span>
      )}
      {mine && st.phase === 'playing' && st.voiceLabel && (
        <span role="status" aria-live="polite">{tv('playing', { v: st.voiceLabel })}{voice !== 'browser' ? ` · ${tv('synthetic')}` : ''}</span>
      )}
      {mine && st.phase === 'fallback' && <span role="status" aria-live="polite" className="font-medium text-foreground/80">{tv('fallback')}</span>}
      {showNote && <span role="status">{tv(st.note as Exclude<typeof st.note, null>)}</span>}
      {mine && st.truncatedAt && active && <span>{tv('truncated', { n: st.truncatedAt })}</span>}
    </div>
  );
}

// ─── Leitura automática ─────────────────────────────────────────────────

/**
 * Lê sozinho cada resposta NOVA (que terminou nesta visita) quando "Falar automaticamente" está ligado.
 * Conversas abertas do histórico nunca são lidas sozinhas.
 */
export function useChatVoiceAutoRead(
  messages: Array<{ id: string; role: string; text: string; pending?: boolean }>, conversationId?: string | null,
): void {
  const cfg = useChatVoiceConfig();
  // Trocou de conversa (ou saiu do chat): para o que estiver tocando.
  useEffect(() => () => { if (chatVoiceBuildEnabled()) chatVoicePlayer.stop(); }, [conversationId]);
  const prefs = useChatVoicePrefs();
  const seenPending = useRef(new Set<string>());
  const done = useRef(new Set<string>());
  useEffect(() => {
    if (!chatVoiceBuildEnabled() || !cfg?.enabled) return;
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      if (m.pending) {
        seenPending.current.add(m.id);
        continue;
      }
      if (!seenPending.current.has(m.id) || done.current.has(m.id)) continue;
      done.current.add(m.id);
      if (prefs.auto && m.text.trim()) speakMessage(cfg, m.id, m.text, effectiveVoice(cfg, prefs, chatLangCode()));
    }
  }, [messages, cfg, prefs]);
}

// ─── Configuração (botão no compositor + janela) ────────────────────────

export function ChatVoiceSettingsButton({ onOpenCloner }: { onOpenCloner: () => void }) {
  const cfg = useChatVoiceConfig();
  const [open, setOpen] = useState(false);
  if (!chatVoiceBuildEnabled() || !cfg?.enabled) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(true); warmChatVoice('picker'); }}
        aria-label={tv('settingsTitle')}
        title={tv('settingsTitle')}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
      >
        <Volume2 className="h-4 w-4" aria-hidden />
      </button>
      <ChatVoiceSettingsDialog open={open} onOpenChange={setOpen} cfg={cfg} onOpenCloner={() => { setOpen(false); onOpenCloner(); }} />
    </>
  );
}

function ChatVoiceSettingsDialog({
  open, onOpenChange, cfg, onOpenCloner,
}: { open: boolean; onOpenChange: (v: boolean) => void; cfg: ChatVoiceConfig; onOpenCloner: () => void }) {
  const prefs = useChatVoicePrefs();
  const ui = chatVoiceUiLang();
  const current = effectiveVoice(cfg, prefs, chatLangCode());
  const sample = useRef<HTMLAudioElement | null>(null);
  const [sampling, setSampling] = useState<string | null>(null);

  const stopSample = useCallback(() => {
    try { sample.current?.pause(); } catch { /* nada */ }
    setSampling(null);
  }, []);
  useEffect(() => { if (!open) stopSample(); }, [open, stopSample]);

  const playSample = (id: string) => {
    if (sampling === id) return stopSample();
    stopSample();
    const a = sample.current ?? new Audio();
    sample.current = a;
    a.src = `${PRESET_SAMPLE_BASE}/${id}.mp3`;
    a.onended = () => setSampling(null);
    setSampling(id);
    void a.play().catch(() => setSampling(null));
  };
  const pick = (voice: string) => {
    setChatVoicePrefs({ voice });
    chatVoicePlayer.unlock();
  };

  const cost = cfg.cost_per_charge ?? 1;
  const row = (voice: string, label: string, extra?: React.ReactNode, hint?: string) => (
    <li key={voice} className="flex items-center gap-2">
      <button
        type="button"
        role="radio"
        aria-checked={current === voice}
        onClick={() => pick(voice)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition',
          current === voice ? 'border-primary/60 bg-primary/10' : 'border-border/60 hover:border-primary/40',
        )}
      >
        <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', current === voice ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
          {current === voice && <Check className="h-3 w-3" aria-hidden />}
        </span>
        <span className="min-w-0">
          <span className="block truncate">{label}</span>
          {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
        </span>
      </button>
      {extra}
    </li>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tv('settingsTitle')}</DialogTitle>
          <DialogDescription>{tv('settingsIntro')}</DialogDescription>
        </DialogHeader>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/60 px-3 py-2.5">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]"
            checked={prefs.auto}
            onChange={(e) => {
              setChatVoicePrefs({ auto: e.target.checked });
              if (e.target.checked) { chatVoicePlayer.unlock(); warmChatVoice('auto'); }
            }}
          />
          <span>
            <span className="block text-sm font-medium">{tv('auto')}</span>
            <span className="block text-xs text-muted-foreground">{tv('autoHint')}</span>
          </span>
        </label>

        <div role="radiogroup" aria-label={tv('voice')} className="space-y-4">
          {cfg.own_voice && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tv('mine')}</h3>
              <ul className="space-y-2">
                {(cfg.voices ?? []).map((v) => row(`mine:${v.id}`, v.name))}
              </ul>
              {!(cfg.voices ?? []).length && <p className="text-sm text-muted-foreground">{tv('mineNone')}</p>}
              <button
                type="button"
                onClick={onOpenCloner}
                className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1.5 text-sm hover:border-primary/50"
              >
                <Mic className="h-3.5 w-3.5 text-primary" aria-hidden />
                {(cfg.voices ?? []).length ? tv('cloneAnother') : tv('clone')}
              </button>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tv('presets')}</h3>
            <ul className="space-y-2">
              {(cfg.presets ?? []).map((p) =>
                row(
                  `preset:${p.id}`,
                  p.label[ui] ?? p.label.pt,
                  <button
                    type="button"
                    onClick={() => playSample(p.id)}
                    aria-label={`${tv('sample')}: ${p.label[ui] ?? p.label.pt}`}
                    title={tv('sample')}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/60 text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  >
                    {sampling === p.id ? <Square className="h-3 w-3 fill-current" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
                  </button>,
                ),
              )}
            </ul>
          </section>

          <section className="space-y-2">
            <ul>{row('browser', tv('browser'), undefined, tv('browserHint'))}</ul>
          </section>
        </div>

        <p className="text-xs text-muted-foreground">{cost > 0 ? tv('price', { c: cost }) : tv('priceFree')}</p>
      </DialogContent>
    </Dialog>
  );
}

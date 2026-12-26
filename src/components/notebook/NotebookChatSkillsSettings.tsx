// Chaves do Notebook para o Vertal Chat (NOTEBOOK_SKILLS): gravar sozinho o que o chat cria e compartilhar a versão
// anônima das skills. As duas começam ligadas; a pessoa pode desligar e apagar o que já compartilhou.
import { useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  forgetMySharedSkills,
  notebookAutoSaveOn,
  notebookShareSkillsOn,
  notebookSkillsBuildOn,
  setNotebookAutoSave,
  setNotebookShareSkills,
} from '@/lib/notebook/chatSync';

function Toggle({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/5"
    >
      <span className={cn('mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full p-0.5 transition', on ? 'bg-emerald-400/80' : 'bg-white/15')}>
        <span className={cn('h-4 w-4 rounded-full bg-white transition', on && 'translate-x-4')} />
      </span>
      <span>
        <span className="block text-sm font-medium text-white">{label}</span>
        <span className="block text-xs text-slate-400">{hint}</span>
      </span>
    </button>
  );
}

export function NotebookChatSkillsSettings() {
  const [autosave, setAutosave] = useState(notebookAutoSaveOn);
  const [share, setShare] = useState(notebookShareSkillsOn);
  const [busy, setBusy] = useState(false);
  if (!notebookSkillsBuildOn()) return null;
  return (
    <section aria-label="Vertal Chat e skills" className="max-w-2xl rounded-2xl border border-white/10 bg-white/[0.03] p-2">
      <Toggle
        on={autosave}
        label="Salvar sozinho o que o Vertal Chat cria"
        hint='Documentos, planilhas, apresentações, e-mails e e-books vão para o caderno "Vertal Chat" e viram skills suas.'
        onChange={(v) => {
          setNotebookAutoSave(v);
          setAutosave(v);
        }}
      />
      <Toggle
        on={share}
        label="Ajudar outros usuários com as minhas skills"
        hint="Só o esqueleto do documento, sem nomes, contatos, documentos, links, valores de conta ou chaves."
        onChange={(v) => {
          setNotebookShareSkills(v);
          setShare(v);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const removed = await forgetMySharedSkills();
          setBusy(false);
          if (removed === null) toast.error('Não deu para apagar agora. Tente de novo.');
          else toast.success(removed ? `${removed} skill(s) compartilhada(s) apagada(s).` : 'Nenhuma skill sua estava compartilhada.');
        }}
        className="mx-3 mb-1 mt-1 text-xs text-slate-400 underline-offset-2 hover:text-white hover:underline disabled:opacity-50"
      >
        Apagar as skills que já compartilhei
      </button>
    </section>
  );
}

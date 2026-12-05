// Aviso "Nova versão disponível — recarregar" (pedaço do app que sumiu depois de um deploy; ver src/lib/staleChunk.ts).
import { useState } from 'react';
import { isPageBusy } from '@/lib/pageBusy';
import { reloadNowForNewVersion } from '@/lib/staleChunk';

/**
 * Aviso no lugar da tela que não carregou. Recebe as props do componente original: se ele tinha `onClose`
 * (diálogos como o visualizador de arquivos), "Fechar" chama.
 */
export function StaleVersionNotice(props: { onClose?: unknown; inline?: boolean }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const busy = isPageBusy();
  const close = () => {
    setHidden(true);
    if (typeof props.onClose === 'function') (props.onClose as () => void)();
  };
  return (
    <div
      role="alert"
      data-testid="stale-version-notice"
      className={
        props.inline
          ? 'mx-auto my-8 flex w-full max-w-md items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-foreground shadow-lg'
          : 'fixed inset-x-0 bottom-4 z-[1000] mx-auto flex w-[min(92vw,28rem)] items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-foreground shadow-xl'
      }
    >
      <div className="flex-1 space-y-2">
        <p className="text-xs text-muted-foreground">
          {busy
            ? 'Publicamos uma versão nova. Envie ou remova seus anexos antes de recarregar para não perdê-los.'
            : 'Publicamos uma versão nova. Recarregue para abrir esta parte.'}
        </p>
        <button
          type="button"
          onClick={reloadNowForNewVersion}
          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          Nova versão disponível — recarregar
        </button>
      </div>
      {!props.inline && (
        <button
          type="button"
          aria-label="Fechar"
          onClick={close}
          className="rounded-md px-2 text-base leading-none text-muted-foreground hover:text-foreground"
        >
          ×
        </button>
      )}
    </div>
  );
}

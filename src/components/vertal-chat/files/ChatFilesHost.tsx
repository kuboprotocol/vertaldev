// Vertal Chat · Arquivos — diálogos (visualizador e Meus arquivos), montados uma vez pelo compositor.
import { Suspense } from 'react';
import { lazy } from '@/lib/lazyWithRetry';
import { closeChatFile, closeChatFilesLibrary, useFilesUi } from './events';

const ChatFileViewer = lazy(() => import('./ChatFileViewer').then((m) => ({ default: m.ChatFileViewer })));
const ChatFilesLibrary = lazy(() => import('./ChatFilesLibrary').then((m) => ({ default: m.ChatFilesLibrary })));

export function ChatFilesHost() {
  const ui = useFilesUi();
  return (
    <Suspense fallback={null}>
      {ui.libraryOpen && <ChatFilesLibrary onClose={closeChatFilesLibrary} />}
      {ui.openFileId && <ChatFileViewer fileId={ui.openFileId} onClose={closeChatFile} />}
    </Suspense>
  );
}

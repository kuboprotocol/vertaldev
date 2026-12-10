// MEDIA_V2 · o cartão de imagem pede "Fazer vídeo desta imagem" (evento) e o Vertal Chat abre o Video Studio.
import { useEffect, useRef } from 'react';
import { MEDIA_MAKE_VIDEO_EVENT } from './mediaClient';

export function useMediaV2MakeVideo(open: () => void): void {
  const ref = useRef(open);
  ref.current = open;
  useEffect(() => {
    const on = () => ref.current();
    window.addEventListener(MEDIA_MAKE_VIDEO_EVENT, on);
    return () => window.removeEventListener(MEDIA_MAKE_VIDEO_EVENT, on);
  }, []);
}

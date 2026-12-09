// KYC no celular: o site pede FOTO (campo só aceita imagem, ex.: X) e a pessoa escolheu um PDF.
// Converte a 1ª página do PDF em JPEG no próprio celular (pdf.js), a pessoa vê a imagem antes de enviar.
// Falhou (PDF protegido, sem página, aparelho fraco) → null e a página pede uma foto.
import { KYC_LIMITS } from '../../../supabase/functions/_shared/kycHandoff';

type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> } };
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy?: () => Promise<void> };

/** Largura alvo da imagem (documento legível sem passar do limite de 4 MB). */
export const PDF_PHOTO_WIDTH = 1600;

export function isPdfBlob(b: Blob | null | undefined): boolean {
  return !!b && b.type === 'application/pdf';
}

export function photoName(name: string): string {
  const base = String(name || 'documento').replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 60) || 'documento';
  return `${base}.jpg`;
}

export async function pdfFirstPageToJpeg(pdf: Blob, width = PDF_PHOTO_WIDTH): Promise<Blob | null> {
  try {
    const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
    const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const data = new Uint8Array(await pdf.arrayBuffer());
    const doc = (await pdfjs.getDocument({ data }).promise) as unknown as PdfDoc;
    if (!doc.numPages) return null;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, width / base.width) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    await doc.destroy?.();
    for (const q of [0.9, 0.8, 0.7, 0.6]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= KYC_LIMITS.maxFileBytes) return blob;
    }
    return null;
  } catch {
    return null;
  }
}

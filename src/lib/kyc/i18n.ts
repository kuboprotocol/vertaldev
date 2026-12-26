// Textos do "KYC no celular" em pt-BR (padrão), en e es. Fora desses idiomas: inglês.
// Tom: frases curtas, sem jargão, sem exclamação. Nada de "IA" nem nomes de motor.
import type { KycLang } from '../../../supabase/functions/_shared/kycHandoff';
import type { FaceTip } from './faceGuide';
import type { DocTip } from './docGuide';

export interface KycTexts {
  cardTitle: string;
  cardWhy: Record<'liveness' | 'selfie' | 'document' | 'identity', string>;
  cardScan: string;
  cardOpenHere: string;
  cardCopy: string;
  cardCopied: string;
  cardExpiresIn: (min: number, sec: number) => string;
  cardVendorNote: (vendor: string) => string;
  cardLiveOnly: string;
  cardPrivacy: string;
  cardCancel: string;
  status: Record<'waiting' | 'opened' | 'applied' | 'done' | 'cancelled' | 'expired' | 'failed', string>;
  statusFiles: (n: number) => string;
  /** A tarefa do navegador parou com a passagem aberta (o link deixa de valer). */
  statusRunStopped: string;
  phoneTitle: string;
  phoneIntro: Record<'liveness' | 'selfie' | 'document' | 'identity', string>;
  phoneVendorButton: (vendor: string) => string;
  phoneVendorThen: string;
  phoneSiteButton: string;
  phoneSiteThen: string;
  phoneDoneButton: string;
  phoneCancelButton: string;
  phoneTakePhoto: string;
  phoneTakeSelfie: string;
  phoneChoose: string;
  phoneSlot: Record<'front' | 'back' | 'selfie' | 'any', string>;
  phoneSent: string;
  reviewTitle: string;
  reviewBody: (site: string | null) => string;
  reviewSend: string;
  reviewRetake: string;
  reviewTooBig: (mb: string) => string;
  reviewShrink: string;
  sending: string;
  sentOk: string;
  allDone: string;
  closeTab: string;
  errors: Record<'expired' | 'used_elsewhere' | 'invalid_link' | 'ended' | 'too_large' | 'type' | 'no_file_input' | 'live_camera_only' | 'camera_denied' | 'camera_missing' | 'generic' | 'needs_photo' | 'page_changed', string>;
  /** PDF virou foto (1ª página) porque o site só aceita imagem. */
  pdfConverted: string;
  /** A página do site mudou: o mesmo link já vale para o campo novo. */
  pageChangedResent: string;
  face: Record<FaceTip, string>;
  doc: Record<DocTip, string>;
  cameraStart: string;
  cameraLoading: string;
  captureNow: string;
  noRetouch: string;
}

const pt: KycTexts = {
  cardTitle: 'Continuar no celular',
  cardWhy: {
    liveness: 'O site pede prova de vida. Isso precisa da câmera do seu celular.',
    selfie: 'O site pede uma selfie. Faça pelo seu celular, com a sua câmera.',
    document: 'O site pede foto do documento. Tire ou escolha pelo seu celular.',
    identity: 'O site pede verificação de identidade. Continue pelo seu celular.',
  },
  cardScan: 'Aponte a câmera do celular para o código.',
  cardOpenHere: 'Abrir aqui',
  cardCopy: 'Copiar link',
  cardCopied: 'Link copiado',
  cardExpiresIn: (m, s) => `O link vale por ${m}:${String(s).padStart(2, '0')} e só abre em um aparelho.`,
  cardVendorNote: (v) => `A verificação é da ${v}. No celular você abre o link oficial dela.`,
  cardLiveOnly: 'Esta etapa usa a câmera ao vivo. Ela é feita só no seu celular, nunca no navegador na nuvem.',
  cardPrivacy: 'A câmera nunca é simulada. Fotos não ficam guardadas: vão direto para o site e somem depois.',
  cardCancel: 'Cancelar',
  status: {
    waiting: 'Esperando você abrir no celular',
    opened: 'Aberto no celular',
    applied: 'Arquivo colocado no site',
    done: 'Concluído no celular. O agente continua.',
    cancelled: 'Cancelado. O agente parou e nada foi enviado.',
    expired: 'O link expirou. O agente parou; peça de novo quando quiser.',
    failed: 'Não deu certo. O agente parou e nada foi enviado.',
  },
  statusFiles: (n) => (n === 1 ? '1 arquivo colocado no site' : `${n} arquivos colocados no site`),
  statusRunStopped: 'A tarefa parou. Este link não vale mais; peça de novo quando quiser.',
  phoneTitle: 'Verificação no seu celular',
  phoneIntro: {
    liveness: 'O site pede prova de vida. Faça aqui, com a câmera deste aparelho.',
    selfie: 'O site pede uma selfie.',
    document: 'O site pede foto do documento.',
    identity: 'O site pede para verificar sua identidade.',
  },
  phoneVendorButton: (v) => `Abrir a verificação da ${v}`,
  phoneVendorThen: 'Depois de concluir lá, volte aqui e toque em "Terminei".',
  phoneSiteButton: 'Abrir o site neste celular',
  phoneSiteThen: 'Faça a etapa no site e volte aqui. Talvez você precise entrar na sua conta.',
  phoneDoneButton: 'Terminei',
  phoneCancelButton: 'Cancelar',
  phoneTakePhoto: 'Tirar foto',
  phoneTakeSelfie: 'Tirar selfie',
  phoneChoose: 'Escolher do celular',
  phoneSlot: { front: 'Frente do documento', back: 'Verso do documento', selfie: 'Selfie', any: 'Documento' },
  phoneSent: 'Enviado',
  reviewTitle: 'Confira antes de enviar',
  reviewBody: (site) => `Esta imagem vai para ${site ?? 'o site'}, do jeito que está. Nada foi editado.`,
  reviewSend: 'Enviar ao site',
  reviewRetake: 'Tirar outra',
  reviewTooBig: (mb) => `O arquivo tem ${mb} MB. O limite é 4 MB.`,
  reviewShrink: 'Reduzir o tamanho (mesma foto, menos pixels)',
  sending: 'Enviando…',
  sentOk: 'Pronto. Coloquei no site.',
  pdfConverted: 'O site só aceita foto: transformei a 1ª página do PDF em imagem. Confira antes de enviar.',
  pageChangedResent: 'O site mudou de página; mandei para o campo novo.',
  allDone: 'Tudo certo. Pode voltar ao computador: o agente continua.',
  closeTab: 'Você já pode fechar esta aba.',
  errors: {
    expired: 'Este link expirou. Peça um novo no Vertal.',
    used_elsewhere: 'Este link já foi aberto em outro aparelho.',
    invalid_link: 'Link inválido.',
    ended: 'Esta verificação já terminou.',
    too_large: 'Arquivo grande demais (máximo 4 MB).',
    type: 'Use foto (JPG, PNG, WEBP, HEIC) ou PDF.',
    no_file_input: 'O site mudou de página e não achei um campo para o arquivo. Veja o agente no computador.',
    needs_photo: 'Este site pede uma FOTO do documento (não aceita PDF). Tire uma foto ou escolha uma imagem.',
    page_changed: 'O site mudou de página. Já ajustei o link para o campo novo: toque em enviar de novo.',
    live_camera_only: 'Esta etapa usa só a câmera ao vivo do site.',
    camera_denied: 'A câmera foi bloqueada. Libere nas permissões do navegador ou escolha uma foto do celular.',
    camera_missing: 'Não encontrei câmera neste aparelho. Escolha uma foto do celular.',
    generic: 'Algo falhou. Tente de novo em instantes.',
  },
  face: {
    no_face: 'Coloque o rosto dentro do oval',
    many_faces: 'Só uma pessoa na foto',
    center: 'Centralize o rosto',
    closer: 'Aproxime o celular',
    farther: 'Afaste um pouco o celular',
    more_light: 'Procure um lugar com mais luz',
    too_bright: 'Luz forte demais. Saia da frente da janela',
    remove_glasses: 'Tire os óculos',
    look_camera: 'Olhe para a câmera',
    hold_still: 'Fique parado…',
    ok: 'Perfeito',
  },
  doc: {
    fit_document: 'Encaixe o documento no retângulo',
    closer: 'Aproxime o celular do documento',
    more_light: 'Procure um lugar com mais luz',
    too_bright: 'Reflexo forte. Incline um pouco o documento',
    blurry: 'Imagem tremida. Segure firme',
    hold_still: 'Segure firme…',
    ok: 'Perfeito',
  },
  cameraStart: 'Abrir a câmera',
  cameraLoading: 'Abrindo a câmera…',
  captureNow: 'Tirar agora',
  noRetouch: 'Sem filtros nem retoques: a foto vai exatamente como a câmera captou.',
};

const en: KycTexts = {
  cardTitle: 'Continue on your phone',
  cardWhy: {
    liveness: 'The site asks for a liveness check. That needs your phone camera.',
    selfie: 'The site asks for a selfie. Take it on your phone, with your own camera.',
    document: 'The site asks for a photo of your ID. Take or pick it on your phone.',
    identity: 'The site asks you to verify your identity. Continue on your phone.',
  },
  cardScan: 'Point your phone camera at the code.',
  cardOpenHere: 'Open here',
  cardCopy: 'Copy link',
  cardCopied: 'Link copied',
  cardExpiresIn: (m, s) => `The link works for ${m}:${String(s).padStart(2, '0')} and opens on one device only.`,
  cardVendorNote: (v) => `The check is run by ${v}. On your phone you open their official link.`,
  cardLiveOnly: 'This step uses the live camera. It happens only on your phone, never in the cloud browser.',
  cardPrivacy: 'The camera is never simulated. Photos are not stored: they go straight to the site and are deleted after.',
  cardCancel: 'Cancel',
  status: {
    waiting: 'Waiting for you to open it on your phone',
    opened: 'Opened on your phone',
    applied: 'File placed on the site',
    done: 'Done on your phone. The agent continues.',
    cancelled: 'Cancelled. The agent stopped and nothing was sent.',
    expired: 'The link expired. The agent stopped; ask again whenever you like.',
    failed: 'That did not work. The agent stopped and nothing was sent.',
  },
  statusFiles: (n) => (n === 1 ? '1 file placed on the site' : `${n} files placed on the site`),
  statusRunStopped: 'The task stopped. This link no longer works; ask again whenever you like.',
  phoneTitle: 'Verification on your phone',
  phoneIntro: {
    liveness: 'The site asks for a liveness check. Do it here, with this device camera.',
    selfie: 'The site asks for a selfie.',
    document: 'The site asks for a photo of your ID.',
    identity: 'The site asks you to verify your identity.',
  },
  phoneVendorButton: (v) => `Open the ${v} check`,
  phoneVendorThen: 'When you finish there, come back and tap "I\'m done".',
  phoneSiteButton: 'Open the site on this phone',
  phoneSiteThen: 'Do the step on the site, then come back. You may need to sign in.',
  phoneDoneButton: "I'm done",
  phoneCancelButton: 'Cancel',
  phoneTakePhoto: 'Take photo',
  phoneTakeSelfie: 'Take selfie',
  phoneChoose: 'Choose from phone',
  phoneSlot: { front: 'Front of ID', back: 'Back of ID', selfie: 'Selfie', any: 'Document' },
  phoneSent: 'Sent',
  reviewTitle: 'Check before sending',
  reviewBody: (site) => `This image goes to ${site ?? 'the site'} exactly as it is. Nothing was edited.`,
  reviewSend: 'Send to the site',
  reviewRetake: 'Take another',
  reviewTooBig: (mb) => `The file is ${mb} MB. The limit is 4 MB.`,
  reviewShrink: 'Make it smaller (same photo, fewer pixels)',
  sending: 'Sending…',
  sentOk: 'Done. It is on the site.',
  pdfConverted: 'The site only takes photos: I turned page 1 of the PDF into an image. Check it before sending.',
  pageChangedResent: 'The site moved to another page; I sent it to the new field.',
  allDone: 'All set. Go back to your computer: the agent continues.',
  closeTab: 'You can close this tab now.',
  errors: {
    expired: 'This link expired. Ask for a new one in Vertal.',
    used_elsewhere: 'This link was already opened on another device.',
    invalid_link: 'Invalid link.',
    ended: 'This check has already ended.',
    too_large: 'File too large (4 MB max).',
    type: 'Use a photo (JPG, PNG, WEBP, HEIC) or a PDF.',
    no_file_input: 'The site moved to another page and there is no file field there. Check the agent on your computer.',
    needs_photo: 'This site wants a PHOTO of the document (no PDF). Take a photo or pick an image.',
    page_changed: 'The site moved to another page. The link now points to the new field: tap send again.',
    live_camera_only: 'This step only uses the site\'s live camera.',
    camera_denied: 'The camera is blocked. Allow it in your browser settings or pick a photo.',
    camera_missing: 'No camera found on this device. Pick a photo instead.',
    generic: 'Something failed. Try again in a moment.',
  },
  face: {
    no_face: 'Put your face inside the oval',
    many_faces: 'Only one person in the photo',
    center: 'Center your face',
    closer: 'Move the phone closer',
    farther: 'Move the phone a bit away',
    more_light: 'Find a brighter spot',
    too_bright: 'Too bright. Move away from the window',
    remove_glasses: 'Take off your glasses',
    look_camera: 'Look at the camera',
    hold_still: 'Hold still…',
    ok: 'Perfect',
  },
  doc: {
    fit_document: 'Fit the document inside the frame',
    closer: 'Move the phone closer to the document',
    more_light: 'Find a brighter spot',
    too_bright: 'Strong glare. Tilt the document a little',
    blurry: 'Blurry. Hold steady',
    hold_still: 'Hold steady…',
    ok: 'Perfect',
  },
  cameraStart: 'Open camera',
  cameraLoading: 'Opening camera…',
  captureNow: 'Take it now',
  noRetouch: 'No filters, no retouching: the photo goes exactly as the camera captured it.',
};

const es: KycTexts = {
  cardTitle: 'Continuar en el celular',
  cardWhy: {
    liveness: 'El sitio pide una prueba de vida. Necesita la cámara de tu celular.',
    selfie: 'El sitio pide una selfie. Hazla en tu celular, con tu cámara.',
    document: 'El sitio pide una foto del documento. Tómala o elígela en tu celular.',
    identity: 'El sitio pide verificar tu identidad. Continúa en tu celular.',
  },
  cardScan: 'Apunta la cámara del celular al código.',
  cardOpenHere: 'Abrir aquí',
  cardCopy: 'Copiar enlace',
  cardCopied: 'Enlace copiado',
  cardExpiresIn: (m, s) => `El enlace vale por ${m}:${String(s).padStart(2, '0')} y solo abre en un dispositivo.`,
  cardVendorNote: (v) => `La verificación es de ${v}. En el celular abres su enlace oficial.`,
  cardLiveOnly: 'Este paso usa la cámara en vivo. Se hace solo en tu celular, nunca en el navegador en la nube.',
  cardPrivacy: 'La cámara nunca se simula. Las fotos no se guardan: van directo al sitio y se borran después.',
  cardCancel: 'Cancelar',
  status: {
    waiting: 'Esperando que lo abras en el celular',
    opened: 'Abierto en el celular',
    applied: 'Archivo colocado en el sitio',
    done: 'Listo en el celular. El agente continúa.',
    cancelled: 'Cancelado. El agente se detuvo y no se envió nada.',
    expired: 'El enlace venció. El agente se detuvo; pídelo de nuevo cuando quieras.',
    failed: 'No funcionó. El agente se detuvo y no se envió nada.',
  },
  statusFiles: (n) => (n === 1 ? '1 archivo colocado en el sitio' : `${n} archivos colocados en el sitio`),
  statusRunStopped: 'La tarea se detuvo. Este enlace ya no sirve; pídelo de nuevo cuando quieras.',
  phoneTitle: 'Verificación en tu celular',
  phoneIntro: {
    liveness: 'El sitio pide una prueba de vida. Hazla aquí, con la cámara de este dispositivo.',
    selfie: 'El sitio pide una selfie.',
    document: 'El sitio pide una foto del documento.',
    identity: 'El sitio pide verificar tu identidad.',
  },
  phoneVendorButton: (v) => `Abrir la verificación de ${v}`,
  phoneVendorThen: 'Cuando termines allí, vuelve aquí y toca "Terminé".',
  phoneSiteButton: 'Abrir el sitio en este celular',
  phoneSiteThen: 'Haz el paso en el sitio y vuelve aquí. Quizás tengas que iniciar sesión.',
  phoneDoneButton: 'Terminé',
  phoneCancelButton: 'Cancelar',
  phoneTakePhoto: 'Tomar foto',
  phoneTakeSelfie: 'Tomar selfie',
  phoneChoose: 'Elegir del celular',
  phoneSlot: { front: 'Frente del documento', back: 'Reverso del documento', selfie: 'Selfie', any: 'Documento' },
  phoneSent: 'Enviado',
  reviewTitle: 'Revisa antes de enviar',
  reviewBody: (site) => `Esta imagen va ${site ? `a ${site}` : 'al sitio'} tal como está. No se editó nada.`,
  reviewSend: 'Enviar al sitio',
  reviewRetake: 'Tomar otra',
  reviewTooBig: (mb) => `El archivo tiene ${mb} MB. El límite es 4 MB.`,
  reviewShrink: 'Reducir el tamaño (misma foto, menos píxeles)',
  sending: 'Enviando…',
  sentOk: 'Listo. Ya está en el sitio.',
  pdfConverted: 'El sitio solo acepta fotos: convertí la 1ª página del PDF en imagen. Revísala antes de enviar.',
  pageChangedResent: 'El sitio cambió de página; lo envié al campo nuevo.',
  allDone: 'Todo listo. Vuelve a la computadora: el agente continúa.',
  closeTab: 'Ya puedes cerrar esta pestaña.',
  errors: {
    expired: 'Este enlace venció. Pide uno nuevo en Vertal.',
    used_elsewhere: 'Este enlace ya se abrió en otro dispositivo.',
    invalid_link: 'Enlace inválido.',
    ended: 'Esta verificación ya terminó.',
    too_large: 'Archivo demasiado grande (máximo 4 MB).',
    type: 'Usa una foto (JPG, PNG, WEBP, HEIC) o un PDF.',
    no_file_input: 'El sitio cambió de página y no hay campo para el archivo. Revisa el agente en la computadora.',
    needs_photo: 'Este sitio pide una FOTO del documento (no acepta PDF). Toma una foto o elige una imagen.',
    page_changed: 'El sitio cambió de página. El enlace ya apunta al campo nuevo: toca enviar otra vez.',
    live_camera_only: 'Este paso solo usa la cámara en vivo del sitio.',
    camera_denied: 'La cámara está bloqueada. Permítela en el navegador o elige una foto.',
    camera_missing: 'No encontré cámara en este dispositivo. Elige una foto.',
    generic: 'Algo falló. Inténtalo de nuevo en un momento.',
  },
  face: {
    no_face: 'Pon tu cara dentro del óvalo',
    many_faces: 'Solo una persona en la foto',
    center: 'Centra tu cara',
    closer: 'Acerca el celular',
    farther: 'Aleja un poco el celular',
    more_light: 'Busca un lugar con más luz',
    too_bright: 'Demasiada luz. Aléjate de la ventana',
    remove_glasses: 'Quítate los lentes',
    look_camera: 'Mira a la cámara',
    hold_still: 'Quédate quieto…',
    ok: 'Perfecto',
  },
  doc: {
    fit_document: 'Encaja el documento en el recuadro',
    closer: 'Acerca el celular al documento',
    more_light: 'Busca un lugar con más luz',
    too_bright: 'Mucho reflejo. Inclina un poco el documento',
    blurry: 'Imagen movida. Sostén firme',
    hold_still: 'Sostén firme…',
    ok: 'Perfecto',
  },
  cameraStart: 'Abrir la cámara',
  cameraLoading: 'Abriendo la cámara…',
  captureNow: 'Tomar ahora',
  noRetouch: 'Sin filtros ni retoques: la foto va tal como la captó la cámara.',
};

export const KYC_TEXTS: Record<KycLang, KycTexts> = { pt, en, es };

export function kycTexts(lang: KycLang): KycTexts {
  return KYC_TEXTS[lang] ?? pt;
}

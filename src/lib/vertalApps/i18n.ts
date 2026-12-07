/** Vertal Apps · textos em pt-BR, en e es (mesma regra do resto do produto: língua do usuário, senão pt-BR). */
export type AppsLang = "pt" | "en" | "es";

export function pickAppsLang(...candidates: Array<string | null | undefined>): AppsLang {
  for (const c of candidates) {
    const s = String(c ?? "").toLowerCase();
    if (s.startsWith("pt")) return "pt";
    if (s.startsWith("es")) return "es";
    if (s.startsWith("en")) return "en";
  }
  return "pt";
}

const pt = {
  installAsApp: "Instalar como app",
  recentApps: "Seus apps mais recentes",
  noApps: "Você ainda não tem apps salvos. Crie um no Vertal Chat ou no Vibe Code e volte aqui.",
  change: "Trocar",
  whatItCanDo: "O que este app pode fazer",
  permsIntro: "Tudo começa desligado. Ligue só o que você confia. Dá para mudar depois.",
  isolated: "O app roda isolado: não vê sua conta Vertal, suas senhas nem os outros apps.",
  perm_notifications: "Notificações",
  perm_notifications_d: "Mostrar avisos no aparelho enquanto o app estiver aberto.",
  perm_files: "Arquivos",
  perm_files_d: "Abrir arquivos que você escolher e salvar downloads.",
  perm_camera: "Câmera",
  perm_camera_d: "Usar a câmera quando o app pedir.",
  perm_microphone: "Microfone",
  perm_microphone_d: "Usar o microfone quando o app pedir.",
  perm_location: "Localização",
  perm_location_d: "Saber onde o aparelho está quando o app pedir.",
  prepare: "Preparar e abrir",
  preparing: "Preparando o app…",
  thisDevice: "Neste aparelho",
  onPhone: "No celular ou tablet",
  qrHint: "Aponte a câmera do celular para o código. Ele vale por 15 minutos.",
  qrMake: "Mostrar QR code",
  qrError: "Não deu para gerar o QR code agora.",
  myApps: "Meus apps instalados",
  myAppsEmpty: "Nenhum app instalado neste aparelho.",
  open: "Abrir",
  remove: "Remover",
  removeConfirm: "Remover este app deste aparelho? Os dados dele aqui também saem.",
  removedOsHint: "Se o ícone continuar na tela, segure o ícone e escolha Desinstalar.",
  permissions: "Permissões",
  updateNow: "Procurar atualização",
  updated: "Atualizado para a versão mais nova.",
  upToDate: "Já está na versão mais nova.",
  offline: "Sem internet. Usando a versão salva no aparelho.",
  installNow: "Instalar",
  installed: "Instalado. Abra pelo ícone na tela inicial ou no menu de apps.",
  iosSteps: "No Safari, toque em Compartilhar e depois em “Adicionar à Tela de Início”.",
  macSteps: "No Safari, abra o menu Arquivo e escolha “Adicionar ao Dock”.",
  menuSteps: "Abra o menu do navegador e escolha “Instalar app” ou “Adicionar à tela inicial”. No Firefox do computador, use Chrome, Edge ou Safari para instalar.",
  notReady: "Este app ainda não foi preparado neste aparelho.",
  notReadyHint: "No Vertal Dev, toque em “Instalar como app”, ou leia o QR code mostrado no computador.",
  notAvailable: "Este recurso ainda não está disponível na sua conta.",
  loadError: "Não deu para carregar o app.",
  askNotifications: "Este app quer mandar notificações. Permitir?",
  allow: "Permitir",
  notNow: "Agora não",
  filesBlocked: "Este app tentou abrir arquivos. Libere em Permissões se você confia nele.",
  shortcuts: "Atalhos: Ctrl/⌘+K abre este menu · Ctrl/⌘+Shift+U procura atualização",
  close: "Fechar",
  backToVertal: "Ir para o Vertal Dev",
  safety: "O Vertal não revisa o código de cada app. Instale e libere permissões só para apps que você confia.",
};

type Dict = typeof pt;

const en: Dict = {
  installAsApp: "Install as app",
  recentApps: "Your latest apps",
  noApps: "You have no saved apps yet. Build one in Vertal Chat or Vibe Code and come back.",
  change: "Change",
  whatItCanDo: "What this app can do",
  permsIntro: "Everything starts off. Turn on only what you trust. You can change it later.",
  isolated: "The app runs isolated: it can't see your Vertal account, your passwords or other apps.",
  perm_notifications: "Notifications",
  perm_notifications_d: "Show alerts on this device while the app is open.",
  perm_files: "Files",
  perm_files_d: "Open files you pick and save downloads.",
  perm_camera: "Camera",
  perm_camera_d: "Use the camera when the app asks.",
  perm_microphone: "Microphone",
  perm_microphone_d: "Use the microphone when the app asks.",
  perm_location: "Location",
  perm_location_d: "Know where the device is when the app asks.",
  prepare: "Prepare and open",
  preparing: "Preparing the app…",
  thisDevice: "On this device",
  onPhone: "On a phone or tablet",
  qrHint: "Point your phone camera at the code. It works for 15 minutes.",
  qrMake: "Show QR code",
  qrError: "Couldn't make the QR code right now.",
  myApps: "My installed apps",
  myAppsEmpty: "No apps installed on this device.",
  open: "Open",
  remove: "Remove",
  removeConfirm: "Remove this app from this device? Its data here goes too.",
  removedOsHint: "If the icon is still on screen, long-press it and choose Uninstall.",
  permissions: "Permissions",
  updateNow: "Check for update",
  updated: "Updated to the latest version.",
  upToDate: "Already on the latest version.",
  offline: "No internet. Using the version saved on this device.",
  installNow: "Install",
  installed: "Installed. Open it from the home screen or your apps menu.",
  iosSteps: "In Safari, tap Share, then “Add to Home Screen”.",
  macSteps: "In Safari, open the File menu and choose “Add to Dock”.",
  menuSteps: "Open the browser menu and choose “Install app” or “Add to Home screen”. On desktop Firefox, use Chrome, Edge or Safari to install.",
  notReady: "This app isn't set up on this device yet.",
  notReadyHint: "In Vertal Dev, tap “Install as app”, or scan the QR code shown on your computer.",
  notAvailable: "This feature isn't available on your account yet.",
  loadError: "Couldn't load the app.",
  askNotifications: "This app wants to send notifications. Allow?",
  allow: "Allow",
  notNow: "Not now",
  filesBlocked: "This app tried to open files. Allow it in Permissions if you trust it.",
  shortcuts: "Shortcuts: Ctrl/⌘+K opens this menu · Ctrl/⌘+Shift+U checks for updates",
  close: "Close",
  backToVertal: "Go to Vertal Dev",
  safety: "Vertal doesn't review each app's code. Install and grant permissions only to apps you trust.",
};

const es: Dict = {
  installAsApp: "Instalar como app",
  recentApps: "Tus apps más recientes",
  noApps: "Todavía no tienes apps guardadas. Crea una en Vertal Chat o Vibe Code y vuelve.",
  change: "Cambiar",
  whatItCanDo: "Qué puede hacer esta app",
  permsIntro: "Todo empieza apagado. Activa solo lo que confías. Puedes cambiarlo después.",
  isolated: "La app corre aislada: no ve tu cuenta Vertal, tus contraseñas ni otras apps.",
  perm_notifications: "Notificaciones",
  perm_notifications_d: "Mostrar avisos en el dispositivo mientras la app está abierta.",
  perm_files: "Archivos",
  perm_files_d: "Abrir archivos que elijas y guardar descargas.",
  perm_camera: "Cámara",
  perm_camera_d: "Usar la cámara cuando la app lo pida.",
  perm_microphone: "Micrófono",
  perm_microphone_d: "Usar el micrófono cuando la app lo pida.",
  perm_location: "Ubicación",
  perm_location_d: "Saber dónde está el dispositivo cuando la app lo pida.",
  prepare: "Preparar y abrir",
  preparing: "Preparando la app…",
  thisDevice: "En este dispositivo",
  onPhone: "En el celular o tablet",
  qrHint: "Apunta la cámara del celular al código. Vale por 15 minutos.",
  qrMake: "Mostrar código QR",
  qrError: "No se pudo generar el código QR ahora.",
  myApps: "Mis apps instaladas",
  myAppsEmpty: "No hay apps instaladas en este dispositivo.",
  open: "Abrir",
  remove: "Quitar",
  removeConfirm: "¿Quitar esta app de este dispositivo? Sus datos aquí también se borran.",
  removedOsHint: "Si el ícono sigue en la pantalla, mantenlo presionado y elige Desinstalar.",
  permissions: "Permisos",
  updateNow: "Buscar actualización",
  updated: "Actualizada a la versión más nueva.",
  upToDate: "Ya está en la versión más nueva.",
  offline: "Sin internet. Usando la versión guardada en el dispositivo.",
  installNow: "Instalar",
  installed: "Instalada. Ábrela desde la pantalla de inicio o el menú de apps.",
  iosSteps: "En Safari, toca Compartir y luego “Agregar a inicio”.",
  macSteps: "En Safari, abre el menú Archivo y elige “Agregar al Dock”.",
  menuSteps: "Abre el menú del navegador y elige “Instalar app” o “Agregar a la pantalla de inicio”. En Firefox de escritorio, usa Chrome, Edge o Safari para instalar.",
  notReady: "Esta app todavía no está preparada en este dispositivo.",
  notReadyHint: "En Vertal Dev, toca “Instalar como app”, o lee el código QR que aparece en la computadora.",
  notAvailable: "Esta función todavía no está disponible en tu cuenta.",
  loadError: "No se pudo cargar la app.",
  askNotifications: "Esta app quiere enviar notificaciones. ¿Permitir?",
  allow: "Permitir",
  notNow: "Ahora no",
  filesBlocked: "Esta app intentó abrir archivos. Actívalo en Permisos si confías en ella.",
  shortcuts: "Atajos: Ctrl/⌘+K abre este menú · Ctrl/⌘+Shift+U busca actualizaciones",
  close: "Cerrar",
  backToVertal: "Ir a Vertal Dev",
  safety: "Vertal no revisa el código de cada app. Instala y da permisos solo a apps en las que confías.",
};

export const APPS_TEXTS: Record<AppsLang, Dict> = { pt, en, es };
export type AppsTextKey = keyof Dict;

export function appsT(lang: AppsLang): Dict {
  return APPS_TEXTS[lang] ?? pt;
}

/** Língua do aparelho: escolha salva no Vertal (vertal:lang), senão o navegador, senão pt-BR. */
export function deviceAppsLang(): AppsLang {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("vertal:lang");
  } catch {
    /* ignore */
  }
  return pickAppsLang(saved, typeof navigator !== "undefined" ? navigator.language : null);
}

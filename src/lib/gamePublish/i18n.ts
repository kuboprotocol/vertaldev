// Publicar jogo · textos da tela em pt-BR, en e es (Ajustes → idioma, ou ?lang=).
export type GpLang = 'pt' | 'en' | 'es'

export function gpLang(hint: string | null | undefined): GpLang {
  const s = (hint ?? '').toLowerCase()
  if (s.startsWith('es')) return 'es'
  if (s.startsWith('en')) return 'en'
  return 'pt'
}

export interface GpText {
  title: string
  lead: string
  project: string
  projectNone: string
  notGame: string
  tabs: { itch: string; steam: string; desktop: string; web: string; android: string }
  itch: {
    intro: string
    keyLabel: string
    keyHelp: string
    keyLink: string
    connect: string
    connected: (user: string) => string
    disconnect: string
    pickGame: string
    noGames: string
    newGame: string
    orTarget: string
    channel: string
    version: string
    publish: string
    browserNote: string
  }
  steam: {
    intro: string
    reqTitle: string
    req: string[]
    appId: string
    depot: (p: string) => string
    builder: string
    builderHelp: string
    setLive: string
    setLiveHelp: string
    save: string
    saved: string
    password: string
    passwordHelp: string
    publish: string
    launchTitle: string
    guardTitle: string
    guardHelp: string
    guardSend: string
    forget: string
  }
  desktop: { intro: string; build: string; download: (p: string) => string; note: string }
  android: { intro: string; build: string; apk: string; aab: string; note: string }
  web: { intro: string; build: string; done: string; open: string } // PUBLISH_WEB_VAULT
  jobs: { title: string; empty: string; status: Record<string, string>; open: string; cancel: string; queuedSlow: string }
  steps: { building: string; uploading: string; queued: string }
  errors: Record<string, string>
}

const PT: GpText = {
  title: 'Publicar jogo',
  lead: 'Leve o jogo que você fez no Vertal para o itch.io ou para a Steam. O pacote é montado a partir do seu projeto; nada é publicado sem você clicar.',
  project: 'Projeto',
  projectNone: 'Escolha um projeto',
  notGame: 'Este projeto não parece um jogo. Dá para publicar mesmo assim.',
  tabs: { itch: 'itch.io', steam: 'Steam', desktop: 'Versão para PC', web: 'Web', android: 'Android' },
  itch: {
    intro: 'Publica a versão HTML5 (joga no navegador) na página do seu jogo no itch.io.',
    keyLabel: 'Chave de API do itch.io',
    keyHelp: 'No itch.io: Configurações → Chaves de API → Gerar nova chave. Ela fica cifrada no Vertal e só é usada para enviar os seus jogos.',
    keyLink: 'Abrir chaves de API',
    connect: 'Conectar itch.io',
    connected: (u) => `Conectado como ${u}`,
    disconnect: 'Desconectar',
    pickGame: 'Página do jogo no itch.io',
    noGames: 'Nenhuma página de jogo ainda. Crie uma no itch.io (tipo HTML) e volte aqui.',
    newGame: 'Criar página no itch.io',
    orTarget: 'ou cole o endereço (fulano.itch.io/meu-jogo)',
    channel: 'Canal',
    version: 'Versão (opcional)',
    publish: 'Publicar no itch.io',
    browserNote: 'No primeiro envio, abra a página do jogo no itch.io, marque o arquivo como "jogado no navegador" e salve. Os próximos envios mantêm isso.',
  },
  steam: {
    intro: 'A Steam não tem login de terceiros para publicar: o envio usa o SteamPipe com a sua própria conta Steamworks.',
    reqTitle: 'Antes do primeiro envio',
    req: [
      'Conta de parceiro Steamworks própria (partner.steamgames.com), com dados fiscais e bancários.',
      'Taxa Steam Direct de US$ 100 por jogo, paga por você direto à Valve.',
      'App ID do jogo e um Depot ID para cada sistema (Windows, Linux, macOS).',
      'Uma conta Steam só para builds, com permissão de "Editar metadados do app" e "Publicar".',
    ],
    appId: 'App ID',
    depot: (p) => `Depot ID · ${p}`,
    builder: 'Usuário da conta de build',
    builderHelp: 'Só o nome de usuário fica salvo. A senha é pedida a cada envio e apagada no fim.',
    setLive: 'Ligar na branch (opcional)',
    setLiveHelp: 'Ex.: beta. A branch padrão a Steam só deixa ligar pelo site do Steamworks.',
    save: 'Salvar dados da Steam',
    saved: 'Dados da Steam salvos',
    password: 'Senha da conta de build',
    passwordHelp: 'Usada só neste envio, cifrada até o executor usar e apagada no fim (ou em 30 min).',
    publish: 'Montar e enviar para a Steam',
    launchTitle: 'Opções de inicialização no Steamworks',
    guardTitle: 'Código Steam Guard',
    guardHelp: 'A Steam pediu o código. Digite o código do app Steam (ou do e-mail) agora.',
    guardSend: 'Enviar código',
    forget: 'Esquecer dados da Steam',
  },
  desktop: {
    intro: 'Gera o jogo para Windows, Linux e macOS (Electron) para você testar ou distribuir.',
    build: 'Gerar versões para PC',
    download: (p) => `Baixar ${p}`,
    note: 'O app de macOS não é assinado: no primeiro uso, clique com o botão direito → Abrir.',
  },
  android: { intro: 'Exporta o jogo para Android: um APK para instalar direto no celular (controles de toque já ligados) e um AAB para a Google Play.', build: 'Exportar Android', apk: 'Baixar APK', aab: 'Baixar AAB', note: 'O APK é assinado com uma chave de teste (instale permitindo "fontes desconhecidas"). O AAB vai sem assinatura: para a Google Play, assine com a sua chave de upload no Play Console. Nada é enviado para a Play pelo Vertal.' },
  web: { intro: 'Publica o jogo num link público da Vertal (joga no navegador, sem instalar). Publicar de novo atualiza o mesmo link.', build: 'Publicar na web', done: 'Publicado:', open: 'Abrir o jogo' },
  jobs: {
    title: 'Envios',
    empty: 'Nenhum envio ainda.',
    status: { queued: 'Na fila', running: 'Montando e enviando', needs_guard_code: 'Esperando o código Steam Guard', done: 'Pronto', failed: 'Falhou', canceled: 'Cancelado' },
    open: 'Abrir',
    cancel: 'Cancelar',
    queuedSlow: 'O executor começa em até 10 minutos.',
  },
  steps: { building: 'Montando o pacote do jogo…', uploading: 'Enviando o pacote…', queued: 'Envio na fila.' },
  errors: {
    itch_key_format: 'Essa chave não parece uma chave de API do itch.io.',
    itch_key_invalid: 'O itch.io recusou essa chave. Gere outra em Configurações → Chaves de API.',
    itch_unreachable: 'Não consegui falar com o itch.io agora. Tente de novo em instantes.',
    itch_not_connected: 'Conecte o itch.io primeiro.',
    itch_target: 'Escolha a página do jogo (fulano.itch.io/meu-jogo).',
    itch_target_owner: 'Essa página é de outra conta do itch.io.',
    itch_channel: 'Canal inválido (use letras, números, - ou _).',
    steam_app_id: 'App ID inválido.',
    steam_depots: 'Informe pelo menos um Depot ID.',
    steam_depots_dup: 'Cada sistema precisa de um Depot ID diferente.',
    steam_depot_windows: 'Depot ID do Windows inválido.',
    steam_depot_linux: 'Depot ID do Linux inválido.',
    steam_depot_mac: 'Depot ID do macOS inválido.',
    steam_builder: 'Usuário inválido.',
    steam_set_live: 'Nome de branch inválido.',
    steam_set_live_default: 'A branch padrão só pode ser ligada pelo site do Steamworks.',
    steam_not_configured: 'Salve os dados da Steam primeiro.',
    steam_username: 'Informe o usuário da conta de build.',
    steam_password: 'Informe a senha da conta de build.',
    guard_code_format: 'O código tem 5 letras ou números.',
    empty_project: 'Este projeto ainda não tem arquivos para publicar.',
    upload_failed: 'Não consegui enviar o pacote. Tente de novo.',
    rate_limited: 'Muitos pedidos seguidos. Espere um pouco.',
    daily_quota: 'Você chegou ao limite de hoje para este tipo de envio. Amanhã libera de novo.',
    feature_paused: 'Este envio está pausado agora pela equipe do Vertal. Tente mais tarde.',
    not_found: 'Publicar jogo ainda não está liberado para esta conta.',
    unavailable: 'O serviço não respondeu. Tente de novo.',
  },
}

const EN: GpText = {
  title: 'Publish game',
  lead: 'Take the game you made on Vertal to itch.io or Steam. The package is built from your project; nothing goes live until you click.',
  project: 'Project',
  projectNone: 'Choose a project',
  notGame: "This project doesn't look like a game. You can still publish it.",
  tabs: { itch: 'itch.io', steam: 'Steam', desktop: 'Desktop build', web: 'Web', android: 'Android' },
  itch: {
    intro: 'Publishes the HTML5 build (plays in the browser) to your game page on itch.io.',
    keyLabel: 'itch.io API key',
    keyHelp: 'On itch.io: Settings → API keys → Generate new API key. It is stored encrypted and only used to upload your games.',
    keyLink: 'Open API keys',
    connect: 'Connect itch.io',
    connected: (u) => `Connected as ${u}`,
    disconnect: 'Disconnect',
    pickGame: 'Game page on itch.io',
    noGames: 'No game pages yet. Create one on itch.io (kind: HTML) and come back.',
    newGame: 'Create page on itch.io',
    orTarget: 'or paste the address (user.itch.io/my-game)',
    channel: 'Channel',
    version: 'Version (optional)',
    publish: 'Publish to itch.io',
    browserNote: 'After the first upload, open the game page on itch.io, mark the file as "played in the browser" and save. Later uploads keep it.',
  },
  steam: {
    intro: 'Steam has no third-party publishing login: uploads use SteamPipe with your own Steamworks account.',
    reqTitle: 'Before the first upload',
    req: [
      'Your own Steamworks partner account (partner.steamgames.com), with tax and bank info.',
      'Steam Direct fee of US$100 per game, paid by you directly to Valve.',
      'The game App ID and one Depot ID per OS (Windows, Linux, macOS).',
      'A Steam account just for builds, with "Edit app metadata" and "Publish" permissions.',
    ],
    appId: 'App ID',
    depot: (p) => `Depot ID · ${p}`,
    builder: 'Build account username',
    builderHelp: 'Only the username is saved. The password is asked on every upload and erased at the end.',
    setLive: 'Set live on branch (optional)',
    setLiveHelp: 'E.g. beta. Steam only lets you set the default branch live on the Steamworks site.',
    save: 'Save Steam details',
    saved: 'Steam details saved',
    password: 'Build account password',
    passwordHelp: 'Used for this upload only, encrypted until the runner uses it and erased at the end (or after 30 min).',
    publish: 'Build and upload to Steam',
    launchTitle: 'Launch options in Steamworks',
    guardTitle: 'Steam Guard code',
    guardHelp: 'Steam asked for the code. Type the code from the Steam app (or email) now.',
    guardSend: 'Send code',
    forget: 'Forget Steam details',
  },
  desktop: {
    intro: 'Builds the game for Windows, Linux and macOS (Electron) so you can test or distribute it.',
    build: 'Build desktop versions',
    download: (p) => `Download ${p}`,
    note: 'The macOS app is unsigned: the first time, right-click → Open.',
  },
  android: { intro: 'Exports the game for Android: an APK to install straight on a phone (touch controls on) and an AAB for Google Play.', build: 'Export Android', apk: 'Download APK', aab: 'Download AAB', note: 'The APK is signed with a test key (allow "unknown sources" to install). The AAB is unsigned: for Google Play, sign it with your own upload key in Play Console. Vertal never uploads anything to Play.' },
  web: { intro: 'Publishes the game to a public Vertal link (plays in the browser, nothing to install). Publishing again updates the same link.', build: 'Publish on the web', done: 'Published:', open: 'Open the game' },
  jobs: {
    title: 'Uploads',
    empty: 'No uploads yet.',
    status: { queued: 'Queued', running: 'Building and uploading', needs_guard_code: 'Waiting for Steam Guard code', done: 'Done', failed: 'Failed', canceled: 'Canceled' },
    open: 'Open',
    cancel: 'Cancel',
    queuedSlow: 'The runner starts within 10 minutes.',
  },
  steps: { building: 'Building the game package…', uploading: 'Uploading the package…', queued: 'Upload queued.' },
  errors: {
    itch_key_format: "That doesn't look like an itch.io API key.",
    itch_key_invalid: 'itch.io rejected that key. Generate a new one in Settings → API keys.',
    itch_unreachable: "Couldn't reach itch.io right now. Try again shortly.",
    itch_not_connected: 'Connect itch.io first.',
    itch_target: 'Choose the game page (user.itch.io/my-game).',
    itch_target_owner: 'That page belongs to another itch.io account.',
    itch_channel: 'Invalid channel (letters, numbers, - or _).',
    steam_app_id: 'Invalid App ID.',
    steam_depots: 'Enter at least one Depot ID.',
    steam_depots_dup: 'Each OS needs a different Depot ID.',
    steam_depot_windows: 'Invalid Windows Depot ID.',
    steam_depot_linux: 'Invalid Linux Depot ID.',
    steam_depot_mac: 'Invalid macOS Depot ID.',
    steam_builder: 'Invalid username.',
    steam_set_live: 'Invalid branch name.',
    steam_set_live_default: 'The default branch can only be set live on the Steamworks site.',
    steam_not_configured: 'Save your Steam details first.',
    steam_username: 'Enter the build account username.',
    steam_password: 'Enter the build account password.',
    guard_code_format: 'The code is 5 letters or numbers.',
    empty_project: 'This project has no files to publish yet.',
    upload_failed: "Couldn't upload the package. Try again.",
    rate_limited: 'Too many requests. Wait a moment.',
    daily_quota: "You reached today's limit for this kind of build. It resets tomorrow.",
    feature_paused: 'This kind of build is paused by the Vertal team right now. Try again later.',
    not_found: "Publishing games isn't enabled for this account yet.",
    unavailable: "The service didn't respond. Try again.",
  },
}

const ES: GpText = {
  title: 'Publicar juego',
  lead: 'Lleva el juego que hiciste en Vertal a itch.io o a Steam. El paquete se arma desde tu proyecto; nada se publica sin tu clic.',
  project: 'Proyecto',
  projectNone: 'Elige un proyecto',
  notGame: 'Este proyecto no parece un juego. Puedes publicarlo igual.',
  tabs: { itch: 'itch.io', steam: 'Steam', desktop: 'Versión para PC', web: 'Web', android: 'Android' },
  itch: {
    intro: 'Publica la versión HTML5 (se juega en el navegador) en la página de tu juego en itch.io.',
    keyLabel: 'Clave de API de itch.io',
    keyHelp: 'En itch.io: Settings → API keys → Generate new API key. Se guarda cifrada y solo se usa para subir tus juegos.',
    keyLink: 'Abrir claves de API',
    connect: 'Conectar itch.io',
    connected: (u) => `Conectado como ${u}`,
    disconnect: 'Desconectar',
    pickGame: 'Página del juego en itch.io',
    noGames: 'Aún no hay páginas de juego. Crea una en itch.io (tipo HTML) y vuelve.',
    newGame: 'Crear página en itch.io',
    orTarget: 'o pega la dirección (usuario.itch.io/mi-juego)',
    channel: 'Canal',
    version: 'Versión (opcional)',
    publish: 'Publicar en itch.io',
    browserNote: 'Tras la primera subida, abre la página en itch.io, marca el archivo como "se juega en el navegador" y guarda. Las siguientes subidas lo mantienen.',
  },
  steam: {
    intro: 'Steam no tiene login de terceros para publicar: la subida usa SteamPipe con tu propia cuenta de Steamworks.',
    reqTitle: 'Antes de la primera subida',
    req: [
      'Cuenta de socio de Steamworks propia (partner.steamgames.com), con datos fiscales y bancarios.',
      'Tarifa Steam Direct de US$100 por juego, pagada por ti directamente a Valve.',
      'El App ID del juego y un Depot ID por sistema (Windows, Linux, macOS).',
      'Una cuenta de Steam solo para builds, con permisos de "Editar metadatos" y "Publicar".',
    ],
    appId: 'App ID',
    depot: (p) => `Depot ID · ${p}`,
    builder: 'Usuario de la cuenta de build',
    builderHelp: 'Solo se guarda el usuario. La contraseña se pide en cada subida y se borra al final.',
    setLive: 'Activar en la rama (opcional)',
    setLiveHelp: 'Ej.: beta. La rama predeterminada solo se activa en el sitio de Steamworks.',
    save: 'Guardar datos de Steam',
    saved: 'Datos de Steam guardados',
    password: 'Contraseña de la cuenta de build',
    passwordHelp: 'Se usa solo en esta subida, cifrada hasta que el ejecutor la usa y se borra al final (o a los 30 min).',
    publish: 'Armar y subir a Steam',
    launchTitle: 'Opciones de inicio en Steamworks',
    guardTitle: 'Código Steam Guard',
    guardHelp: 'Steam pidió el código. Escribe ahora el código de la app de Steam (o del correo).',
    guardSend: 'Enviar código',
    forget: 'Olvidar datos de Steam',
  },
  desktop: {
    intro: 'Genera el juego para Windows, Linux y macOS (Electron) para probarlo o distribuirlo.',
    build: 'Generar versiones para PC',
    download: (p) => `Descargar ${p}`,
    note: 'La app de macOS no está firmada: la primera vez, clic derecho → Abrir.',
  },
  android: { intro: 'Exporta el juego para Android: un APK para instalar directo en el celular (controles táctiles activados) y un AAB para Google Play.', build: 'Exportar Android', apk: 'Descargar APK', aab: 'Descargar AAB', note: 'El APK va firmado con una clave de prueba (permite "orígenes desconocidos" para instalar). El AAB va sin firmar: para Google Play, fírmalo con tu clave de subida en Play Console. Vertal no sube nada a Play.' },
  web: { intro: 'Publica el juego en un enlace público de Vertal (se juega en el navegador, sin instalar). Publicar de nuevo actualiza el mismo enlace.', build: 'Publicar en la web', done: 'Publicado:', open: 'Abrir el juego' },
  jobs: {
    title: 'Subidas',
    empty: 'Aún no hay subidas.',
    status: { queued: 'En cola', running: 'Armando y subiendo', needs_guard_code: 'Esperando el código Steam Guard', done: 'Listo', failed: 'Falló', canceled: 'Cancelado' },
    open: 'Abrir',
    cancel: 'Cancelar',
    queuedSlow: 'El ejecutor empieza en hasta 10 minutos.',
  },
  steps: { building: 'Armando el paquete del juego…', uploading: 'Subiendo el paquete…', queued: 'Subida en cola.' },
  errors: {
    itch_key_format: 'Eso no parece una clave de API de itch.io.',
    itch_key_invalid: 'itch.io rechazó esa clave. Genera otra en Settings → API keys.',
    itch_unreachable: 'No pude hablar con itch.io ahora. Intenta de nuevo en un momento.',
    itch_not_connected: 'Conecta itch.io primero.',
    itch_target: 'Elige la página del juego (usuario.itch.io/mi-juego).',
    itch_target_owner: 'Esa página es de otra cuenta de itch.io.',
    itch_channel: 'Canal inválido (letras, números, - o _).',
    steam_app_id: 'App ID inválido.',
    steam_depots: 'Indica al menos un Depot ID.',
    steam_depots_dup: 'Cada sistema necesita un Depot ID distinto.',
    steam_depot_windows: 'Depot ID de Windows inválido.',
    steam_depot_linux: 'Depot ID de Linux inválido.',
    steam_depot_mac: 'Depot ID de macOS inválido.',
    steam_builder: 'Usuario inválido.',
    steam_set_live: 'Nombre de rama inválido.',
    steam_set_live_default: 'La rama predeterminada solo se activa en el sitio de Steamworks.',
    steam_not_configured: 'Guarda primero los datos de Steam.',
    steam_username: 'Indica el usuario de la cuenta de build.',
    steam_password: 'Indica la contraseña de la cuenta de build.',
    guard_code_format: 'El código tiene 5 letras o números.',
    empty_project: 'Este proyecto aún no tiene archivos para publicar.',
    upload_failed: 'No pude subir el paquete. Intenta de nuevo.',
    rate_limited: 'Demasiadas solicitudes. Espera un poco.',
    daily_quota: 'Llegaste al límite de hoy para este tipo de envío. Mañana se libera.',
    feature_paused: 'Este envío está en pausa por el equipo de Vertal. Intenta más tarde.',
    not_found: 'Publicar juegos aún no está habilitado para esta cuenta.',
    unavailable: 'El servicio no respondió. Intenta de nuevo.',
  },
}

export const GP_UI: Record<GpLang, GpText> = { pt: PT, en: EN, es: ES }

export function gpErrorText(lang: GpLang, code: string | null | undefined): string {
  const t = GP_UI[lang]
  return (code && t.errors[code]) || t.errors.unavailable
}

/**
 * Receitas de projeto do Vertal Chat (PROJECT_RECIPES; ver docs/VERTAL-RECEITAS-DE-PROJETO.md).
 *
 * Os 20 projetos de código aberto que mais cresceram no GitHub no fim de 2026 (lista do vídeo "TOP 20 FREE GitHub
 * Projects That EXPLODED at the End of 2026", canal NOVA ONDA, 23/12/2026) viram 20 receitas: o que o Vertal Chat faz
 * na hora com as ferramentas que já existem (doNow) e como o Vibe Code monta um app próprio do cliente com a mesma
 * ideia (build). Nada aqui copia código, marca ou arte desses projetos: a receita descreve a IDEIA e os limites.
 *
 * O nome de cada projeto original fica só como referência interna (`inspiredBy`): o agente nunca diz para o cliente que
 * vai "instalar" ou "copiar" o projeto de outra pessoa; quando o cliente quer o original, o agente indica a página
 * oficial do projeto (pesquisa na web) e avisa para baixar só de lá.
 *
 * Puro (sem Deno, sem rede): testado em src/test/project-recipes.test.ts.
 */

export type RecipeStatus =
  /** O Vertal Chat faz na hora e o Vibe Code monta o app. */
  | 'full'
  /** O Vibe Code monta o app (ou o código do programa); o chat orienta. */
  | 'build'
  /** O chat faz uma parte; o resto fica de fora por limite real (nuvem, termos de uso, direitos). */
  | 'partial'
  /** Só guia: explica, compara e mostra o passo a passo do projeto oficial. */
  | 'guide';

export interface ProjectRecipe {
  /** Posição no vídeo (1 = mais estrelas). */
  rank: number;
  id: string;
  /** Projeto que inspirou a receita (só referência interna; nunca prometer o original). */
  inspiredBy: string;
  /** Nome curto em português (interno; o agente responde no idioma do cliente). */
  title: string;
  /** Nome curto em inglês (documentação e vídeo). */
  titleEn: string;
  /** O que é, em uma frase. */
  what: string;
  whatEn: string;
  status: RecipeStatus;
  /** Frases que ligam a receita (já sem acento e em minúsculas; pt, en e es). */
  terms: string[];
  /** O que o Vertal Chat faz agora, com as ferramentas que existem. */
  doNow: string;
  /** Como o Vibe Code monta o app próprio do cliente. */
  build: string;
  /** Limites que o agente respeita sempre. */
  limits: string[];
}

const ORIGINAL_ONLY = 'nome, marca, logotipo, arte, textos e código do app são do cliente (originais); nada copiado de outro produto';
const DESKTOP = 'o Vertal Chat roda na nuvem: não instala nem mexe no computador do cliente; o Vibe Code entrega o código-fonte e o passo a passo para o cliente compilar e instalar';
const OFFICIAL = 'quem quiser o projeto original baixa só da página oficial dele (o agente acha com web_search e avisa sobre sites falsos)';

export const PROJECT_RECIPES: ProjectRecipe[] = [
  {
    rank: 20,
    id: 'tv-home',
    inspiredBy: 'Aerial',
    title: 'Tela inicial limpa para Smart TV',
    titleEn: 'Clean home screen for smart TVs',
    what: 'troca a tela inicial cheia de propaganda da TV por uma tela limpa só com os apps do cliente, com descanso de tela de vídeos aéreos',
    whatEn: 'replaces an ad-filled TV home screen with a clean one that shows only your apps, plus an aerial-video screensaver',
    status: 'full',
    terms: ['aerial', 'aereal', 'tela inicial da tv', 'tela inicial limpa', 'launcher', 'lancador', 'home screen da tv', 'tv sem propaganda', 'propaganda na tv', 'android tv', 'google tv', 'smart tv', 'smarttv', 'descanso de tela', 'screensaver', 'pantalla de inicio', 'tv box'],
    doNow: 'pergunte marca e modelo da TV (ou use o que o cliente já disse) e entregue o passo a passo DESSE modelo a partir da lista de modelos que vem junto; sem root e dá para desfazer. Para TV que não é Android/Google TV (Tizen, webOS, VIDAA, Roku, Fire OS), explique que a tela inicial não troca e ofereça a tela limpa como página web aberta no navegador da TV',
    build: 'Android TV/Google TV: {"tool":"vibe_code","op":"start","prompt":"launcher para Android TV em Kotlin + Jetpack Compose for TV: grade só com os apps instalados, ordem que o cliente escolhe, controle remoto (D-pad) em tudo, descanso de tela com vídeos aéreos próprios ou de licença livre, sem anúncios, gera APK"}. Outras TVs: {"tool":"app","prompt":"tela inicial web para TV, navegável pelo controle remoto, atalhos para os apps/sites do cliente"}',
    limits: ['sem root e sem apagar app de sistema; tudo reversível', 'vídeos do descanso de tela: do cliente ou de licença livre (nada copiado de outra marca)', 'confirme o modelo em Configurações > Sobre antes do passo a passo: o sistema muda por país e por ano'],
  },
  {
    rank: 19,
    id: 'office-ai',
    inspiredBy: 'GenOffice',
    title: 'Escritório com IA (Word, Excel, PowerPoint, PDF)',
    titleEn: 'AI office suite (Word, Excel, PowerPoint, PDF)',
    what: 'abre e salva Word, Excel, PowerPoint e PDF; o cliente pede a mudança por escrito e a IA altera o arquivo mostrando onde mexeu',
    whatEn: 'opens and saves Word, Excel, PowerPoint and PDF; you ask for a change in writing and the AI edits the file and shows exactly what changed',
    status: 'full',
    terms: ['genoffice', 'gen office', 'pacote office', 'office com ia', 'editar meu word', 'editar minha planilha', 'editar meu pdf', 'editar minha apresentacao', 'office suite', 'suite de oficina'],
    doNow: 'arquivo novo: {"tool":"document"}, {"tool":"spreadsheet"} ou {"tool":"slides"}; arquivo que o cliente mandou: leia o arquivo, faça a mudança pedida e liste em tópicos curtos exatamente o que mudou (antes → depois)',
    build: '{"tool":"vibe_code","op":"start","prompt":"suíte de escritório web: abre/salva DOCX, XLSX, PPTX e PDF, painel de pedido em texto para a IA editar, mostra as alterações destacadas antes de aceitar, edição sem IA funciona offline"}',
    limits: ['mostre o que mudou antes de entregar a versão final', 'arquivo do cliente não vai para terceiros além do que a edição exige'],
  },
  {
    rank: 18,
    id: 'voxel-game',
    inspiredBy: 'Horizon',
    title: 'Jogo de blocos (voxel) leve e original',
    titleEn: 'Lightweight original voxel game',
    what: 'jogo de mundo de blocos que roda leve, com mundo, bichos e saves próprios',
    whatEn: 'a lightweight block-world game with its own world, creatures and saves',
    status: 'partial',
    terms: ['minecraft', 'jogo de blocos', 'jogo voxel', 'voxel', 'mundo de blocos', 'block game', 'juego de bloques'],
    doNow: 'explique que o Vertal não refaz nem roda um jogo que já existe (nome, arte, mundo e arquivos são de outra empresa) e ofereça um jogo de blocos ORIGINAL: nome, visual, criaturas e regras do cliente',
    build: 'agente de jogos / Vibe Code: jogo voxel original em three.js (chunks, luz simples, salvar mundo no navegador, criaturas próprias); se a ferramenta game_agent estiver na sua lista, use ela',
    limits: ['nunca recriar jogo existente nem usar arquivos, texturas, sons ou nomes dele', ORIGINAL_ONLY],
  },
  {
    rank: 17,
    id: 'phone-dashboard',
    inspiredBy: 'PhoneBox',
    title: 'Celular velho como painel do computador',
    titleEn: 'Old phone as a PC dashboard',
    what: 'o celular da gaveta vira uma telinha na mesa: uso do processador e da memória, música, volume e atalhos de toque',
    whatEn: 'turns an old phone into a desk display: CPU and memory use, music, volume and touch shortcuts',
    status: 'build',
    terms: ['phonebox', 'phone box', 'celular velho', 'celular antigo', 'painel do computador', 'painel do pc', 'stream deck', 'old phone dashboard', 'telefono viejo'],
    doNow: 'explique como funciona (app no celular + um programinha no PC que manda os números pela rede de casa) e ofereça montar os dois',
    build: '{"tool":"vibe_code","op":"start","prompt":"painel para celular antigo (PWA) + agente pequeno para o PC (Node ou Rust) na rede local: blocos arrastáveis de CPU, memória, música, volume e atalhos; pareamento por código de 6 dígitos; sem root e sem conta"}',
    limits: [DESKTOP, 'o agente do PC só aceita conexão da rede local e com o código de pareamento'],
  },
  {
    rank: 16,
    id: 'word-editor',
    inspiredBy: 'WordCraft',
    title: 'Editor de texto com cara de Word',
    titleEn: 'Word-style text editor',
    what: 'editor com abas, estilos, corretor e controle de alterações; abre e salva DOCX e exporta PDF, também no navegador',
    whatEn: 'an editor with ribbons, styles, spell check and track changes; opens and saves DOCX, exports PDF, also in the browser',
    status: 'full',
    terms: ['wordcraft', 'word craft', 'editor de texto', 'editor tipo word', 'parecido com o word', 'alternativa ao word', 'word alternative', 'editor de texto como word', 'procesador de texto'],
    doNow: 'texto pronto em DOCX/PDF: {"tool":"document","prompt":"…"}',
    build: '{"tool":"vibe_code","op":"start","prompt":"editor de texto web estilo Word com visual próprio: faixa de abas, estilos de título, corretor ortográfico, controle de alterações, abrir/salvar DOCX, exportar PDF, funciona offline (PWA)"}',
    limits: [ORIGINAL_ONLY],
  },
  {
    rank: 15,
    id: 'parametric-cad',
    inspiredBy: 'SolidCraft',
    title: 'Projeto 3D paramétrico para peça de verdade',
    titleEn: 'Parametric 3D CAD for real parts',
    what: 'desenha a peça, muda uma medida e o resto se ajusta; caixa, engrenagem, chapa dobrada e envio para impressora 3D',
    whatEn: 'draw a part, change one measurement and the rest adjusts; boxes, gears, sheet metal and one-click 3D printing',
    status: 'full',
    terms: ['solidcraft', 'solid craft', 'cad 3d', 'cad parametrico', 'peca 3d', 'impressora 3d', 'impressao 3d', 'stl', 'engrenagem', 'chapa dobrada', '3d printing', 'parametric cad', 'pieza 3d'],
    doNow: 'peça pedida em texto: entregue o modelo paramétrico em OpenSCAD (variáveis de medida no topo) e uma página {"tool":"app"} que mostra a peça em 3D e baixa o STL; planta de casa continua no {"tool":"cad"}',
    build: '{"tool":"vibe_code","op":"start","prompt":"CAD 3D paramétrico no navegador: esboço com cotas, extrusão, furos, padrões, engrenagem e chapa dobrada por parâmetros, mudar uma medida recalcula tudo, exportar STL e 3MF"}',
    limits: ['avise que medidas para peça mecânica precisam ser conferidas antes de imprimir/fabricar'],
  },
  {
    rank: 14,
    id: 'photo-to-3d',
    inspiredBy: 'img2threejs',
    title: 'Foto vira objeto 3D em código',
    titleEn: 'Photo to 3D object in code',
    what: 'a partir de uma foto, a IA refaz o objeto peça por peça em código 3D editável e avisa o que teve que imaginar',
    whatEn: 'from one photo, the AI rebuilds the object piece by piece as editable 3D code and says what it had to imagine',
    status: 'full',
    terms: ['img2threejs', 'imagitu', 'foto para 3d', 'foto em 3d', 'imagem para 3d', 'objeto 3d da foto', 'reconstruir em 3d', 'photo to 3d', 'image to 3d', 'foto a 3d', 'threejs'],
    doNow: 'com a foto do cliente: descreva as partes, monte o objeto com formas simples em three.js e entregue numa página {"tool":"app"} que gira o objeto; liste o que não aparece na foto e foi imaginado (parte de trás, medidas)',
    build: '{"tool":"vibe_code","op":"start","prompt":"app foto→3D: envia a foto, a IA gera cena three.js editável peça por peça, painel para ajustar cada peça, exportar GLB, aviso do que foi estimado"}',
    limits: ['sem foto, peça a foto numa frase', 'deixe claro o que é estimativa'],
  },
  {
    rank: 13,
    id: 'file-explorer',
    inspiredBy: 'Arke',
    title: 'Explorador de arquivos rápido',
    titleEn: 'Fast file explorer',
    what: 'explorador que não trava: busca na hora, duas pastas lado a lado e cópia rápida de muitos arquivos',
    whatEn: 'a file explorer that never freezes: instant search, two folders side by side and fast bulk copy',
    status: 'build',
    terms: ['arke', 'explorador de arquivos', 'gerenciador de arquivos', 'file explorer', 'file manager', 'explorador de archivos', 'duas pastas lado a lado'],
    doNow: 'explique o que dá para fazer e ofereça montar o programa; para quem quer o original: ' + OFFICIAL,
    build: '{"tool":"vibe_code","op":"start","prompt":"explorador de arquivos para Windows/Mac/Linux em Tauri + Rust: índice para busca instantânea, painel duplo, fila de cópia em paralelo, sem travar a interface"}',
    limits: [DESKTOP, OFFICIAL],
  },
  {
    rank: 12,
    id: 'doc-to-text',
    inspiredBy: 'anydoc',
    title: 'Documento vira texto limpo',
    titleEn: 'Any document to clean text',
    what: 'Word, PowerPoint, Excel, PDF e livro digital viram texto limpo pronto para colar numa IA, sem o arquivo sair do computador',
    whatEn: 'Word, PowerPoint, Excel, PDF and e-books become clean text ready to paste into an AI, without the file leaving your computer',
    status: 'full',
    terms: ['anydoc', 'nd doc', 'pdf para texto', 'converter pdf', 'documento em texto', 'extrair texto', 'texto limpo', 'markdown do pdf', 'pdf to text', 'convert pdf', 'pdf a texto', 'epub para texto'],
    doNow: 'arquivo que o cliente mandou: devolva o texto limpo (títulos, listas e tabelas em Markdown) direto na resposta; muitos PDFs: {"tool":"notebook_feed","instructions":"…"}',
    build: '{"tool":"app","prompt":"conversor no navegador: solta DOCX, PPTX, XLSX, PDF ou EPUB e recebe Markdown limpo com botão copiar; a conversão roda no próprio navegador, nada é enviado"}',
    limits: ['na versão app, nada sai do navegador do cliente'],
  },
  {
    rank: 11,
    id: 'desk-agent',
    inspiredBy: 'OpenWorker',
    title: 'Ajudante que pesquisa, escreve e organiza',
    titleEn: 'Helper that researches, writes and organizes',
    what: 'o cliente pede numa frase e o agente pesquisa, escreve ou arruma arquivos, pedindo aprovação nas ações que o cliente escolher',
    whatEn: 'you ask in one sentence and the agent researches, writes or tidies files, asking for approval on the actions you choose',
    status: 'partial',
    terms: ['openworker', 'open worker', 'arrumar minha pasta', 'organizar meus arquivos', 'agente no meu computador', 'ajudante no pc', 'desktop agent', 'organizar carpeta'],
    doNow: 'o próprio Vertal Chat já é esse ajudante: pesquise ({"tool":"web_search"}), escreva ({"tool":"document"}) e organize o que está no Vertal (galeria, Notebook, repositórios no GitMoon), sempre confirmando antes de apagar ou mover',
    build: 'quem quer rodar no próprio PC: {"tool":"vibe_code","op":"start","prompt":"agente de mesa que conversa com um modelo local ou na nuvem, lista de ações que pedem aprovação, registro do que fez"}',
    limits: ['pastas do computador do cliente ficam fora (o chat roda na nuvem)', 'apagar, mover ou enviar algo sempre pede o sim do cliente'],
  },
  {
    rank: 10,
    id: 'pc-games-android',
    inspiredBy: 'DroidDeck',
    title: 'Biblioteca de jogos do PC no Android',
    titleEn: 'PC game library on Android',
    what: 'leva a biblioteca da Steam (e Epic, GOG, Xbox) para o celular Android, para jogar o que o cliente já comprou',
    whatEn: 'brings your Steam (plus Epic, GOG, Xbox) library to Android to play games you already own',
    status: 'guide',
    terms: ['droiddeck', 'droid deck', 'steam no celular', 'steam no android', 'jogos do pc no celular', 'steam on android', 'steam en android'],
    doNow: 'explique como funciona, os requisitos (celular forte: Snapdragon com Adreno 650 ou melhor e bastante espaço) e que vale só para jogos que o cliente comprou; mostre o passo a passo do projeto oficial',
    build: 'não é app para o Vibe Code montar; no máximo um painel próprio da coleção do cliente usando as APIs oficiais das lojas',
    limits: ['só jogos comprados pelo cliente; nada de jogo pirata nem burlar proteção', OFFICIAL],
  },
  {
    rank: 9,
    id: 'download-manager',
    inspiredBy: 'Mister Download Manager',
    title: 'Gerenciador de downloads grátis',
    titleEn: 'Free download manager',
    what: 'alternativa aberta ao IDM: filas, downloads em partes paralelas e botão no navegador, sem propaganda e sem cadastro',
    whatEn: 'an open alternative to IDM: queues, parallel segmented downloads and a browser button, no ads and no sign-up',
    status: 'full',
    terms: ['mister download', 'download manager', 'gerenciador de download', 'alternativa ao idm', 'idm gratis', 'acelerador de download', 'gestor de descargas'],
    doNow: 'baixar um vídeo de um link: {"tool":"download","url":"…","format":"mp4"} (só conteúdo que o cliente pode baixar)',
    build: '{"tool":"vibe_code","op":"start","prompt":"gerenciador de downloads em Tauri + Rust: filas, download em partes paralelas com retomada, limite de velocidade, extensão de navegador que envia o link"}',
    limits: [DESKTOP, 'nada de burlar DRM, paywall ou baixar conteúdo pirata'],
  },
  {
    rank: 8,
    id: 'workout-log',
    inspiredBy: 'openGym',
    title: 'Diário de treino sem assinatura',
    titleEn: 'Workout log with no subscription',
    what: 'monta a semana de treino, lembra o peso da última vez e marca o descanso entre as séries; os dados ficam com o cliente',
    whatEn: 'plan your training week, remember last session’s weights and time rest between sets; your data stays with you',
    status: 'full',
    terms: ['opengym', 'open gym', 'diario de treino', 'app de treino', 'treino da semana', 'ficha de treino', 'workout', 'gym log', 'rutina de gimnasio'],
    doNow: 'ficha da semana em planilha: {"tool":"spreadsheet","prompt":"…"}; descanso entre séries: {"tool":"timer","op":"start","minutes":…}',
    build: '{"tool":"vibe_code","op":"start","prompt":"diário de treino PWA: biblioteca de exercícios com ilustrações próprias, montar a semana, lembrar a última carga, cronômetro de descanso, dados salvos no aparelho, exportar CSV"}',
    limits: ['sem promessa de resultado de saúde; dor ou lesão → profissional', 'ilustrações próprias ou de licença livre'],
  },
  {
    rank: 7,
    id: 'video-editor',
    inspiredBy: 'Concat',
    title: 'Editor de vídeo no lugar do CapCut',
    titleEn: 'Video editor to replace CapCut',
    what: 'legenda automática, recorte de fundo, separação de voz e efeitos, sem marca d’água e exportando em 4K',
    whatEn: 'auto captions, background removal, voice separation and effects, no watermark and 4K export',
    status: 'full',
    terms: ['capcut', 'editor de video', 'editar video', 'legenda automatica', 'separar voz', 'video editor', 'editor de video gratis', 'editar mi video'],
    doNow: 'vídeo que o cliente mandou: video_autocut (se estiver na sua lista) ou {"tool":"clips"}; vídeo curto novo: {"tool":"open_panel","panel":"shorts"}; siga a ação que o Input Universal indicar para a peça',
    build: '{"tool":"vibe_code","op":"start","prompt":"editor de vídeo web (ffmpeg.wasm): linha do tempo, cortes, legenda automática, remover fundo, separar voz da música, efeitos, exportar até 4K sem marca d’água, funciona offline"}',
    limits: ['só vídeos e músicas que o cliente pode usar'],
  },
  {
    rank: 6,
    id: 'interactive-explainer',
    inspiredBy: 'Anatomy',
    title: 'Explicação interativa que se mexe',
    titleEn: 'Interactive moving explainer',
    what: 'o cliente pede uma explicação e recebe uma máquina com dezenas de peças que se mexe quando passa o mouse',
    whatEn: 'ask for an explanation and get a machine with dozens of parts that moves when you hover over it',
    status: 'full',
    terms: ['como funciona por dentro', 'explicacao interativa', 'explicar com animacao', 'maquina animada', 'diagrama animado', 'interactive explainer', 'explicacion interactiva'],
    doNow: '{"tool":"app","prompt":"explicação interativa de <assunto>: diagrama SVG/three.js com peças nomeadas que se mexem ao passar o mouse ou tocar, legenda curta em cada peça, botão de passo a passo"}',
    build: 'Vibe Code: biblioteca de explicações interativas para aula ou vídeo, com editor de peças e exportar como vídeo curto',
    limits: ['confira os fatos técnicos antes de animar'],
  },
  {
    rank: 5,
    id: 'task-manager',
    inspiredBy: 'Argus',
    title: 'Gerenciador de tarefas melhor que o do Windows',
    titleEn: 'Better task manager',
    what: 'abre em menos de um segundo, mostra até a temperatura do processador e guarda 30 dias de histórico',
    whatEn: 'opens in under a second, shows CPU temperature and keeps 30 days of history',
    status: 'build',
    terms: ['argus', 'gerenciador de tarefas', 'task manager', 'temperatura do processador', 'monitor do pc', 'administrador de tareas'],
    doNow: 'explique o que dá para ver e ofereça montar o programa; para quem quer o original: ' + OFFICIAL,
    build: '{"tool":"vibe_code","op":"start","prompt":"gerenciador de tarefas em Tauri + Rust (sysinfo): processos, CPU, memória, disco, rede e temperatura, histórico de 30 dias em SQLite, 14 idiomas, abre em menos de 1 segundo"}',
    limits: [DESKTOP, OFFICIAL],
  },
  {
    rank: 4,
    id: 'voice-control',
    inspiredBy: 'Freefall',
    title: 'Você fala e ele clica',
    titleEn: 'You speak, it clicks',
    what: 'comando por voz que mexe no computador (clica, digita, rola e pesquisa), com modo de ensaio que só mostra onde ia clicar',
    whatEn: 'voice commands that operate the computer (click, type, scroll, search), with a rehearsal mode that only shows where it would click',
    status: 'partial',
    terms: ['freefall', 'free fall', 'controlar o computador por voz', 'falo e ele clica', 'comando de voz no pc', 'voice control', 'control por voz'],
    doNow: 'no Vertal o cliente já pode falar com o chat e o chat executa as ferramentas dele; para sites, mostre primeiro o plano de cliques (modo ensaio) e só aja com o sim do cliente',
    build: '{"tool":"vibe_code","op":"start","prompt":"assistente de voz para desktop: transcrição, plano de ações mostrado antes (modo ensaio ligado por padrão), confirmação para enviar, pagar ou apagar, modelo escolhido pelo cliente"}',
    limits: [DESKTOP, 'pagar, enviar, apagar ou entrar em conta sempre pede confirmação'],
  },
  {
    rank: 3,
    id: 'build-your-version',
    inspiredBy: 'Craft Anything',
    title: 'Estuda um app e faz a sua versão',
    titleEn: 'Study an app and build your own version',
    what: 'o cliente aponta um site, jogo ou app; a IA estuda como funciona e escreve um projeto novo do zero, do cliente',
    whatEn: 'point at a site, game or app; the AI studies how it works and writes a brand-new project of your own from scratch',
    status: 'full',
    terms: ['craft anything', 'faz a minha versao', 'minha propria versao', 'um app parecido com', 'site parecido com', 'clonar o site', 'clonar o app', 'clone do site', 'clone do app', 'build my own version', 'mi propia version'],
    doNow: 'leia a página pública indicada, liste em tópicos as funções que o cliente quer e o que será diferente, e só então {"tool":"vibe_code","op":"start","prompt":"…"} com nome, visual e textos novos',
    build: 'Vibe Code com a lista de funções acima; compare com a lista (funções), nunca com a aparência do original',
    limits: ['nada de copiar marca, logotipo, arte, textos, código ou banco de dados de outro produto', 'jogo: ideia nova, nunca a recriação de um jogo existente', 'não entrar em área com login ou paga do produto estudado', ORIGINAL_ONLY],
  },
  {
    rank: 2,
    id: 'local-ai',
    inspiredBy: 'Strata',
    title: 'IA grande em computador comum',
    titleEn: 'Big AI on an everyday PC',
    what: 'roda modelo de IA grande em PC com placa de vídeo de 6 GB dividindo o peso entre placa, memória e SSD; sem internet e sem mensalidade',
    whatEn: 'runs large AI models on a PC with a 6 GB graphics card by splitting the load across GPU, RAM and SSD; offline, no subscription',
    status: 'guide',
    terms: ['strata', 'estrata', 'ia local', 'ia no meu pc', 'rodar ia no computador', 'modelo local', 'ollama', 'llama.cpp', 'local ai', 'ia sin internet', 'ia offline'],
    doNow: 'pergunte placa de vídeo, memória e sistema; indique o tamanho de modelo que cabe e o passo a passo do projeto oficial; se o cliente quiser, monte o app de conversa que usa o modelo local dele',
    build: '{"tool":"vibe_code","op":"start","prompt":"app de conversa que se liga a um servidor de modelo local (API compatível com OpenAI em localhost), histórico salvo no aparelho, troca de modelo"}',
    limits: [DESKTOP, OFFICIAL, 'sem promessa de velocidade: depende do computador'],
  },
  {
    rank: 1,
    id: 'live-globe',
    inspiredBy: "God's Eye View",
    title: 'Globo 3D com dados públicos ao vivo',
    titleEn: 'Live 3D globe with public data',
    what: 'globo 3D no navegador com aviões voando agora, satélites, terremotos e furacões, marcando o que é estimativa',
    whatEn: 'a 3D globe in the browser with live flights, satellites, earthquakes and hurricanes, marking what is an estimate',
    status: 'partial',
    terms: ["god's eye", 'gods eye', 'god eye view', 'olho de deus', 'satelite espiao', 'globo 3d', 'avioes ao vivo', 'mapa de avioes', 'radar de voos', 'satelites ao vivo', 'terremotos ao vivo', 'live globe', 'flight tracker', 'globo terraqueo'],
    doNow: '{"tool":"app","prompt":"globo 3D (globe.gl/three.js) com dados públicos: voos (OpenSky Network), satélites (CelesTrak + satellite.js), terremotos (USGS), furacões (NOAA); legenda dizendo fonte e o que é estimativa"}',
    build: 'Vibe Code com a mesma lista; navios só com a chave AIS do próprio cliente; perguntas por voz viram filtros no mapa',
    limits: ['só dados públicos e abertos, respeitando os termos de cada fonte (OpenSky é para uso não comercial)', 'sem câmeras ao vivo, sem rastrear pessoas, casas ou veículos de alguém', 'marque na tela o que é estimativa'],
  },
];

export const RECIPE_BY_ID: Record<string, ProjectRecipe> = Object.fromEntries(PROJECT_RECIPES.map((r) => [r.id, r]));

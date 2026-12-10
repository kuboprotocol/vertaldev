// Publicar jogo · ferramenta "game_publish" do agente do Vertal Chat. Módulo puro.
// Só entra no prompt com a flag ligada para a conta E a conversa falando de publicar jogo/itch.io/Steam.
// Fora disso o prompt é byte a byte o de antes (mesmo padrão de VERTAL_CAMERAS / DNS_TOOLS).

export const GAME_PUBLISH_OPS = ["status", "open", "online_check"] as const;
export type GamePublishOp = (typeof GAME_PUBLISH_OPS)[number];
export type GameStore = "itch" | "steam" | "desktop" | "android" | "web";

export interface GamePublishAction {
  tool: "game_publish";
  op: GamePublishOp;
  /** Loja sugerida na tela (itch.io, Steam, versão para PC, Android = APK + AAB, ou link web). */
  store?: GameStore;
  /** id (uuid) do projeto do jogo; vazio = a tela abre no projeto mais recente. */
  project?: string;
}

export const GAME_PUBLISH_PRICE_LABEL = "grátis (o envio roda no servidor; Steam Direct cobra US$ 100 por jogo direto do criador)";

export const GAME_PUBLISH_TOOL_PROMPT =
  '- {"tool":"game_publish","op":"status|open|online_check","store":"itch|steam|desktop|android|web","project":"uuid do projeto (opcional; obrigatório em online_check)"} → publicar um jogo feito no Vertal (Chat ou Vibe Code) no itch.io (um clique, versão jogável no navegador) ou na Steam (versões para Windows/Linux/macOS + envio pelo SteamPipe), ou só baixar a versão para PC. ' +
  '"status" diz o que já está conectado (itch.io, Steam) e os últimos envios; "open" abre a tela "Publicar jogo" já com a loja escolhida ' +
  '(store "android" = exportar APK para instalar no celular + AAB para a Google Play; nada é enviado para a Play); ' +
  '(Fase 7: android e desktop servem para QUALQUER app web do Vibe Code, não só jogo: a tela detecta e um app sai como APK em pé com voltar do sistema + versões para Windows/Linux/macOS); ' +
  '"online_check" testa ao vivo os serviços online do jogo (conquista, save na nuvem e leitura, placar) e diz o que funcionou.';

export const GAME_PUBLISH_RULES =
  "Publicar jogo: quando o usuário quiser publicar/lançar/vender um jogo que ele fez aqui, ofereça itch.io (rápido, grátis, roda no navegador) e Steam, e use game_publish (op status primeiro, depois open com a loja escolhida). " +
  "Na Steam, explique em uma frase: cada criador precisa da própria conta Steamworks (parceiro), pagar a taxa Steam Direct de US$ 100 por jogo direto à Valve e criar o App ID e os Depot IDs; a senha e o código Steam Guard são pedidos só na hora do envio e nunca ficam guardados. " +
  "No itch.io, a chave de API do próprio usuário (itch.io → Configurações → Chaves de API) conecta em um passo; a página do jogo precisa existir no itch.io (o envio não cria a página). " +
  "Android: quando pedirem o jogo no celular/APK/Android/Play Store, use op open com store android (APK de teste + AAB sem assinatura; a conta da Google Play, a taxa de US$ 25 e a assinatura de upload são do criador). " +
  "Depois de publicar um jogo com conquistas/placar, ofereça o op online_check com o project para confirmar que save na nuvem, conquistas e placar respondem. " +
  "Nunca peça senha, chave ou código na conversa: mande abrir a tela (op open).";

const WORDS =
  /(^|[^\p{L}])(itch(\.io)?|steam(works|pipe)?|publicar (o |meu |esse |este )?jogo|publique (o |meu )?jogo|lan[çc]ar (o |meu )?jogo|vender (o |meu )?jogo|publish (my |the |this )?game|release (my |the )?game|publicar (mi |el )?juego|exportar (para|pra) (pc|windows|desktop|android|celular)|vers[ãa]o (para|pra) (pc|windows|desktop|android|celular)|apk|aab|exportar android|export (to )?android|play store|google play|(meu |o |esse |este )?app (para|pra|no) (o )?(celular|android|windows|desktop|pc)|aplicativo (android|para celular|pra celular|desktop)|exportar (o |meu )?app)(?=$|[^\p{L}])/iu;

export function wantsGamePublish(texts: Array<string | { content?: unknown } | unknown>): boolean {
  return texts.some((t) => {
    const s = typeof t === "string" ? t : t && typeof (t as { content?: unknown }).content === "string" ? (t as { content: string }).content : JSON.stringify(t ?? "");
    return WORDS.test(s) || s.includes('"tool":"game_publish"');
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida a ação do modelo. Inválida → null (a ação some, como nas outras ferramentas). */
export function parseGamePublishAction(a: Record<string, unknown>): GamePublishAction | null {
  const op = a.op as GamePublishOp;
  if (!GAME_PUBLISH_OPS.includes(op)) return null;
  const store = a.store === "itch" || a.store === "steam" || a.store === "desktop" || a.store === "android" || a.store === "web" ? a.store : undefined;
  const project = typeof a.project === "string" && UUID_RE.test(a.project.trim()) ? a.project.trim().toLowerCase() : undefined;
  if (op === "online_check" && !project) return null;
  return { tool: "game_publish", op, ...(store ? { store } : {}), ...(project ? { project } : {}) };
}

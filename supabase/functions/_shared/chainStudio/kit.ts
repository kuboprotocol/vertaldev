// Vertal Chain Studio · liga a ficha da rede (CHAIN SPEC) ao Vibe Code e ao Vertal Chat. Módulo puro.
// Flag própria no VERTAL_GPU_CONFIG: VERTAL_CHAIN_STUDIO_ENABLED + VERTAL_CHAIN_STUDIO_USER_IDS
// (vazio = só a conta do Laércio; "*" = todos — abrir para todos é decisão dele).
// Desligada = nada muda: o prompt e os arquivos do Vibe Code ficam byte a byte iguais.
import { buildChainProject, CHAIN_KIT_VERSION, CHAIN_MARKER_PATH } from "./blueprints.ts";
import { type ChainSpec, CHAIN_SPEC_HEADER, parseSpecText, STACK_INFO, validateSpec, wantsChainStudio } from "./spec.ts";

type Env = Record<string, string | undefined>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ON = /^(1|true|yes|on|sim|ligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;
export const CHAIN_STUDIO_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const; // Laércio

export interface ChainStudioConfig { enabled: boolean; allUsers: boolean; userIds: string[] }

function fromGpuConfig(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[key];
    return Array.isArray(v) ? v.map(String).join(",") : v === undefined || v === null ? "" : String(v);
  } catch {
    return "";
  }
}

/** Padrão DESLIGADO: só liga com VERTAL_CHAIN_STUDIO_ENABLED=true (ou "all"). */
export function chainStudioConfig(env: Env): ChainStudioConfig {
  const en = fromGpuConfig(env, "VERTAL_CHAIN_STUDIO_ENABLED");
  if (!en || OFF.test(en) || !(ON.test(en) || ALL.test(en))) return { enabled: false, allUsers: false, userIds: [] };
  const ids = fromGpuConfig(env, "VERTAL_CHAIN_STUDIO_USER_IDS").replace(/[[\]"]/g, "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s === "*" || UUID_RE.test(s));
  const own = ids.filter((s) => s !== "*");
  return { enabled: true, allUsers: ALL.test(en) || ids.includes("*"), userIds: own.length ? own : [...CHAIN_STUDIO_OWNER_IDS] };
}

export function chainStudioAllowed(cfg: ChainStudioConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}

const norm = (p: string) => p.replace(/^\.?\//, "");

export interface ChainKitTurn {
  on: boolean;
  /** Ficha neste pedido (aplica o blueprint). */
  spec: ChainSpec | null;
  /** O projeto já é do Chain Studio (tem chain-studio.json). */
  existing: boolean;
  problems: string[];
}

export const CHAIN_KIT_OFF: ChainKitTurn = { on: false, spec: null, existing: false, problems: [] };

/** Decide o turno do Vibe Code. Flag desligada → CHAIN_KIT_OFF (nada muda). */
export function chainKitForRequest(opts: { env: Env; userId: string | null | undefined; prompt: string; tree: string[] }): ChainKitTurn {
  if (!chainStudioAllowed(chainStudioConfig(opts.env), opts.userId)) return CHAIN_KIT_OFF;
  const existing = opts.tree.some((p) => norm(p) === CHAIN_MARKER_PATH);
  const spec = parseSpecText(opts.prompt);
  if (!spec && !existing && !wantsChainStudio(opts.prompt)) return CHAIN_KIT_OFF;
  const problems = spec ? validateSpec(spec).map((p) => `${p.field}: ${p.message}`) : [];
  return { on: true, spec: problems.length ? null : spec, existing, problems };
}

/** Bloco do prompt do agente. Off → "". */
export function chainKitPromptBlock(turn: ChainKitTurn): string {
  if (!turn.on) return "";
  const lines = ["\n\n## Vertal Chain Studio (ligado neste pedido)"];
  if (turn.spec) {
    const paths = Object.keys(buildChainProject(turn.spec).files);
    lines.push(
      `O Vertal gera SOZINHO o projeto completo desta rede (${STACK_INFO[turn.spec.stack].label}, chain ID ${turn.spec.chainId}) a partir da ficha "${CHAIN_SPEC_HEADER}" do pedido: configs oficiais com versões fixadas, contratos OpenZeppelin com testes Foundry e Slither, explorer, faucet, carteira e o console React.`,
      `NÃO escreva nem altere estes arquivos (o Vertal grava): ${paths.join(", ")}.`,
      "Você escreve SÓ docs/OVERVIEW.md: um resumo de 1 página para o dono da rede (o que é, para quem, por que esta stack, próximos 3 passos), no idioma do pedido, sem promessas de preço ou lucro.",
    );
  } else if (turn.problems.length) {
    lines.push(`A ficha da rede tem problemas: ${turn.problems.join("; ")}. Não gere arquivos; explique em poucas linhas o que corrigir.`);
  } else if (turn.existing) {
    lines.push("Este projeto é uma rede do Vertal Chain Studio (chain-studio.json). Mantenha chain-studio.json coerente com o que mudar.");
  } else {
    lines.push(
      "O pedido fala de criar uma blockchain/rede/L2. Não invente configuração de nó: o Vertal gera tudo a partir de uma ficha.",
      `Responda SEM gerar arquivos: peça em uma mensagem curta só o que falta (stack: OP Stack, Arbitrum Orbit, Avalanche L1, Cosmos SDK, Polkadot SDK ou devnet EVM; nome; símbolo do token) e diga que a tela /chain-studio monta a ficha em 1 minuto.`,
    );
  }
  lines.push(
    "Regras fixas: nada de chave privada em arquivo (só .env.example vazio e keystore/carteira do próprio usuário); deploy só em testnet; mainnet fica bloqueada no código; quem assina é sempre a carteira do usuário.",
  );
  return lines.join("\n");
}

/** Caminhos que o Vertal escreve (o Vibe rápido e o agente não escrevem). */
export function chainKitPaths(turn: ChainKitTurn): string[] {
  return turn.on && turn.spec ? Object.keys(buildChainProject(turn.spec).files) : [];
}

/** Grava o blueprint nas propostas (depois da revisão do agente, como o Game Kit). */
export function applyChainKit(
  proposed: Map<string, { content: string; reason?: string }>,
  turn: ChainKitTurn,
): { added: string[]; dropped: string[] } {
  if (!turn.on || !turn.spec) return { added: [], dropped: [] };
  const project = buildChainProject(turn.spec);
  const dropped: string[] = [];
  for (const p of [...proposed.keys()]) if (project.files[norm(p)] !== undefined) { proposed.delete(p); dropped.push(p); }
  const added: string[] = [];
  for (const [p, c] of Object.entries(project.files)) {
    proposed.set(p, { content: c, reason: `Vertal Chain Studio ${CHAIN_KIT_VERSION}` });
    added.push(p);
  }
  return { added, dropped };
}

/** Vertal Chat: regras quando a conversa pede uma blockchain (flag ligada). */
export const CHAIN_STUDIO_CHAT_RULES =
  "Vertal Chain Studio (criar blockchain / L2 / L3 / rollup / appchain / parachain / token da própria rede):\n" +
  "1) Stacks de mercado: OP Stack (L2 Superchain na Sepolia), Arbitrum Orbit (L2/L3 na Arbitrum Sepolia/Base Sepolia/Sepolia), Avalanche L1 (Subnet-EVM, Fuji), Cosmos SDK (appchain com IBC, Ignite), Polkadot SDK (parachain, Paseo) e devnet EVM local (Anvil). Contratos: ERC-20 (sempre), ERC-721, ERC-1155, ERC-4626, Governor+Timelock.\n" +
  "2) Se faltar o essencial (stack, nome, símbolo), pergunte UMA vez, curto, com sugestão padrão (ex.: \"OP Stack L2 na Sepolia, nome X, token XYZ?\"), ou abra a tela guiada com {\"tool\":\"chain_studio\",\"op\":\"open\"} já com o que souber.\n" +
  "3) Com o essencial, mande {\"tool\":\"vibe_code\",\"op\":\"start\",\"prompt\":\"<ficha>\"} com a ficha EXATA neste formato (uma linha por campo):\n" +
  `${CHAIN_SPEC_HEADER}\nStack: op-stack|arbitrum-orbit|avalanche-l1|cosmos-sdk|polkadot-sdk|evm-devnet\nName: <nome>\nChain ID: <número; vazio = o Vertal sorteia um livre>\nLayer: L1|L2|L3\nSettlement: sepolia|arbitrum-sepolia|base-sepolia|fuji|paseo|local\nToken: <SÍMBOLO> | <nome do token> | supply <inteiro> | cap <inteiro>\nContracts: erc20, erc721, erc1155, erc4626, governor\nLanguage: pt-BR|en|es\n` +
  "   Chain ID vazio = o Vertal escolhe um livre (conferido ao vivo) antes de enviar; o número volta no resultado do vibe_code: SEMPRE diga esse chain ID na resposta (nunca deixe o campo em branco).\n" +
  "4) Diga a verdade sobre custos: gerar o projeto usa créditos normais do Vibe Code; rodar a rede pública exige servidores e gás de teste por conta do dono (o Vertal não hospeda nós nem paga RPC). Deploy só em testnet, assinado pela carteira do usuário; mainnet é bloqueada. Nunca peça chave privada.";

export const CHAIN_STUDIO_TOOL_PROMPT =
  '- {"tool":"chain_studio","op":"open|status","stack":"op-stack|arbitrum-orbit|avalanche-l1|cosmos-sdk|polkadot-sdk|evm-devnet","name":"nome","symbol":"TOKEN"} → Vertal Chain Studio: "open" abre a tela guiada /chain-studio (escolher stack, nome, chain ID, token, camadas e contratos e criar no Vibe Code); "status" diz o que está liberado. Grátis.';

export const CHAIN_STUDIO_OPS = ["open", "status"] as const;
export interface ChainStudioAction { tool: "chain_studio"; op: (typeof CHAIN_STUDIO_OPS)[number]; stack?: string; name?: string; symbol?: string }

export function parseChainStudioAction(a: Record<string, unknown>): ChainStudioAction | null {
  const op = a.op as ChainStudioAction["op"];
  if (!(CHAIN_STUDIO_OPS as readonly string[]).includes(op)) return null;
  const stack = typeof a.stack === "string" && (Object.keys(STACK_INFO) as string[]).includes(a.stack) ? a.stack : undefined;
  const name = typeof a.name === "string" ? a.name.trim().slice(0, 40) : undefined;
  const symbol = typeof a.symbol === "string" ? a.symbol.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11) : undefined;
  return { tool: "chain_studio", op, ...(stack ? { stack } : {}), ...(name ? { name } : {}), ...(symbol ? { symbol } : {}) };
}

export function wantsChainStudioChat(userTexts: string[]): boolean {
  return userTexts.slice(-6).some((t) => wantsChainStudio(t) || String(t).includes('"tool":"chain_studio"'));
}

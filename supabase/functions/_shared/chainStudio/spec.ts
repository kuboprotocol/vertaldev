// Vertal Chain Studio · a ficha da blockchain (CHAIN SPEC). Módulo puro (Deno + navegador + Vitest).
// Uma ficha válida vira um projeto completo (ver blueprints.ts). Regras fixas daqui:
//   - só redes de TESTE como camada de liquidação (settlement) e para deploy; mainnet é impossível no código;
//   - o chain ID novo não pode ser de uma rede conhecida (lista fixa abaixo + checagem ao vivo no chainid.network);
//   - nada de chave privada na ficha.

export const CHAIN_STACKS = ["evm-devnet", "op-stack", "arbitrum-orbit", "avalanche-l1", "cosmos-sdk", "polkadot-sdk"] as const;
export type ChainStack = (typeof CHAIN_STACKS)[number];

export const CHAIN_CONTRACTS = ["erc20", "erc721", "erc1155", "erc4626", "governor"] as const;
export type ChainContract = (typeof CHAIN_CONTRACTS)[number];

export type ChainLang = "pt-BR" | "en" | "es";
export type ChainLayer = "L1" | "L2" | "L3";

/** Redes de liquidação/deploy permitidas. Todas são testnets (ou a rede local). */
export interface Settlement {
  id: string;
  name: string;
  chainId: number | null;
  layer: 0 | 1 | 2;
  rpc: string;
  explorer: string;
  faucet: string;
  currency: string;
}

export const SETTLEMENTS: Record<string, Settlement> = {
  local: { id: "local", name: "Rede local (sua máquina)", chainId: null, layer: 0, rpc: "http://127.0.0.1:8545", explorer: "", faucet: "", currency: "ETH" },
  sepolia: { id: "sepolia", name: "Ethereum Sepolia", chainId: 11155111, layer: 1, rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io", faucet: "https://cloud.google.com/application/web3/faucet/ethereum/sepolia", currency: "ETH" },
  "base-sepolia": { id: "base-sepolia", name: "Base Sepolia", chainId: 84532, layer: 2, rpc: "https://sepolia.base.org", explorer: "https://sepolia.basescan.org", faucet: "https://docs.base.org/base-chain/tools/network-faucets", currency: "ETH" },
  "op-sepolia": { id: "op-sepolia", name: "OP Sepolia", chainId: 11155420, layer: 2, rpc: "https://sepolia.optimism.io", explorer: "https://sepolia-optimism.etherscan.io", faucet: "https://console.optimism.io/faucet", currency: "ETH" },
  "arbitrum-sepolia": { id: "arbitrum-sepolia", name: "Arbitrum Sepolia", chainId: 421614, layer: 2, rpc: "https://sepolia-rollup.arbitrum.io/rpc", explorer: "https://sepolia.arbiscan.io", faucet: "https://faucet.quicknode.com/arbitrum/sepolia", currency: "ETH" },
  fuji: { id: "fuji", name: "Avalanche Fuji", chainId: 43113, layer: 1, rpc: "https://api.avax-test.network/ext/bc/C/rpc", explorer: "https://testnet.snowtrace.io", faucet: "https://core.app/tools/testnet-faucet/", currency: "AVAX" },
  paseo: { id: "paseo", name: "Polkadot Paseo (testnet)", chainId: null, layer: 1, rpc: "wss://paseo-rpc.n.dwellir.com", explorer: "https://paseo.subscan.io", faucet: "https://faucet.polkadot.io/", currency: "PAS" },
};

/** Testnets onde o painel aceita deploy com a carteira do usuário (EVM). Qualquer outro chainId é recusado. */
export const DEPLOY_TESTNET_CHAIN_IDS: readonly number[] = [11155111, 84532, 11155420, 421614, 43113];

/** Redes conhecidas (principais + testes) que o chain ID novo não pode repetir. 31337/1337 ficam livres para devnet local. */
export const RESERVED_CHAIN_IDS: ReadonlySet<number> = new Set([
  1, 2, 3, 4, 5, 10, 14, 16, 19, 25, 30, 31, 40, 42, 50, 56, 57, 58, 61, 66, 69, 82, 88, 97, 100, 106, 108, 122, 128, 137, 146, 148, 169,
  196, 204, 250, 252, 255, 288, 314, 324, 335, 369, 388, 420, 480, 529, 592, 690, 698, 747, 919, 957, 1030, 1088, 1101, 1111, 1116, 1135,
  1284, 1285, 1287, 1301, 1329, 1559, 1625, 1666, 1890, 1923, 1946, 2020, 2222, 2741, 2818, 4002, 4200, 4689, 5000, 5003, 5115, 5330,
  6001, 6342, 7000, 7560, 7700, 7777, 8217, 8453, 9000, 9001, 10143, 11011, 11124, 13371, 17000, 18233, 25925, 33139, 34443, 42161, 42170,
  42220, 43113, 43114, 44787, 48900, 50104, 57073, 59140, 59141, 59144, 60808, 80001, 80002, 80084, 80094, 81457, 84531, 84532, 128123,
  167000, 167009, 200901, 300, 421613, 421614, 534351, 534352, 560048, 656476, 713715, 763373, 808813, 810180, 7777777, 11155111,
  11155420, 168587773, 245022934, 1313161554, 1666600000,
]);

export const MAX_EVM_CHAIN_ID = 4_294_967_295; // 2^32-1: limite prático das carteiras (MetaMask) e do EIP-155 com v de 1 byte em ferramentas antigas

export interface ChainSpec {
  stack: ChainStack;
  /** Nome que as pessoas veem (ex.: "Vertal Testnet"). */
  name: string;
  /** Nome técnico (minúsculas, números e hífen), derivado do nome. */
  slug: string;
  /** EVM: chain ID numérico. Cosmos: chain-id textual (ex.: "minharede-1"). Polkadot: ParaId (>= 2000). */
  chainId: number | string;
  layer: ChainLayer;
  settlement: string;
  token: { name: string; symbol: string; decimals: number; supply: string; cap: string };
  contracts: ChainContract[];
  blockTimeSec: number;
  gasLimit: number;
  lang: ChainLang;
}

export interface SpecProblem { field: string; message: string }

const STACK_ALIASES: Array<[RegExp, ChainStack]> = [
  [/\b(op[- ]?stack|optimism|superchain|op[- ]?rollup|bedrock)\b/i, "op-stack"],
  [/\b(arbitrum|orbit|nitro)\b/i, "arbitrum-orbit"],
  [/\b(avalanche|avax|subnet|subnet-evm|avalanche[- ]l1)\b/i, "avalanche-l1"],
  [/\b(cosmos|ignite|ibc|tendermint|cometbft|appchain cosmos)\b/i, "cosmos-sdk"],
  [/\b(polkadot|substrate|parachain|paraid|kusama|paseo)\b/i, "polkadot-sdk"],
  [/\b(devnet|anvil|hardhat|local|evm local|rede local)\b/i, "evm-devnet"],
];

export function stackFromText(text: string): ChainStack | null {
  for (const [re, s] of STACK_ALIASES) if (re.test(text)) return s;
  return null;
}

export const STACK_INFO: Record<ChainStack, { label: string; layer: ChainLayer; settlements: string[]; defaultSettlement: string; evm: boolean; walletKind: "metamask" | "keplr" | "polkadot-js" }> = {
  "evm-devnet": { label: "EVM devnet (Anvil)", layer: "L1", settlements: ["local"], defaultSettlement: "local", evm: true, walletKind: "metamask" },
  "op-stack": { label: "OP Stack L2 (Superchain)", layer: "L2", settlements: ["sepolia"], defaultSettlement: "sepolia", evm: true, walletKind: "metamask" },
  "arbitrum-orbit": { label: "Arbitrum Orbit (L2/L3)", layer: "L3", settlements: ["arbitrum-sepolia", "base-sepolia", "sepolia"], defaultSettlement: "arbitrum-sepolia", evm: true, walletKind: "metamask" },
  "avalanche-l1": { label: "Avalanche L1 (Subnet-EVM)", layer: "L1", settlements: ["fuji", "local"], defaultSettlement: "fuji", evm: true, walletKind: "metamask" },
  "cosmos-sdk": { label: "Cosmos SDK appchain (IBC)", layer: "L1", settlements: ["local"], defaultSettlement: "local", evm: false, walletKind: "keplr" },
  "polkadot-sdk": { label: "Polkadot SDK parachain", layer: "L1", settlements: ["paseo", "local"], defaultSettlement: "paseo", evm: false, walletKind: "polkadot-js" },
};

export function slugify(name: string): string {
  return String(name ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "minha-rede";
}

/** Chain ID aleatório de 6–9 dígitos (estável por nome, para a mesma ficha gerar o mesmo número). */
export function suggestChainId(seed: string): number {
  let h = 2166136261;
  for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  let id = 100_000 + (h % 899_000_000);
  while (RESERVED_CHAIN_IDS.has(id)) id++;
  return id;
}

const ONLY_DIGITS = /^\d{1,30}$/;

/** Completa o que faltou com padrões seguros. Não valida (ver validateSpec). */
export type ChainSpecInput = Omit<Partial<ChainSpec>, "token"> & { token?: Partial<ChainSpec["token"]> };

export function normalizeSpec(input: ChainSpecInput): ChainSpec {
  const stack = (CHAIN_STACKS as readonly string[]).includes(String(input.stack)) ? (input.stack as ChainStack) : "evm-devnet";
  const info = STACK_INFO[stack];
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ").slice(0, 40) || "Minha Rede";
  const slug = slugify(input.slug || name);
  const settlement = info.settlements.includes(String(input.settlement)) ? String(input.settlement) : info.defaultSettlement;
  let layer: ChainLayer = info.layer;
  if (stack === "arbitrum-orbit") layer = SETTLEMENTS[settlement]?.layer === 2 ? "L3" : "L2";
  const symbol = String(input.token?.symbol ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11) || slug.replace(/-/g, "").slice(0, 4).toUpperCase() || "TKN";
  const supply = ONLY_DIGITS.test(String(input.token?.supply ?? "")) ? String(input.token?.supply) : "100000000";
  const capIn = ONLY_DIGITS.test(String(input.token?.cap ?? "")) ? String(input.token?.cap) : "";
  const cap = capIn && BigInt(capIn) >= BigInt(supply) ? capIn : (BigInt(supply) * 10n).toString();
  let chainId: number | string;
  if (stack === "cosmos-sdk") {
    const raw = String(input.chainId ?? "").trim().toLowerCase();
    chainId = /^[a-z][a-z0-9-]{1,40}-\d{1,4}$/.test(raw) ? raw : `${slug}-1`;
  } else if (stack === "polkadot-sdk") {
    const n = Number(input.chainId);
    chainId = Number.isInteger(n) && n >= 2000 && n <= 4_000_000 ? n : 4000 + (suggestChainId(slug) % 1000);
  } else {
    const n = Number(input.chainId);
    chainId = Number.isSafeInteger(n) && n > 0 ? n : suggestChainId(slug);
  }
  const contracts = Array.from(new Set(["erc20", ...(input.contracts ?? [])].filter((c) => (CHAIN_CONTRACTS as readonly string[]).includes(c)))) as ChainContract[];
  const blockTime = Number(input.blockTimeSec);
  const gas = Number(input.gasLimit);
  const lang: ChainLang = input.lang === "en" || input.lang === "es" ? input.lang : "pt-BR";
  return {
    stack, name, slug, chainId, layer, settlement,
    token: {
      name: String(input.token?.name ?? "").trim().slice(0, 40) || `${name} Token`,
      symbol, decimals: 18, supply, cap,
    },
    contracts,
    blockTimeSec: Number.isFinite(blockTime) && blockTime >= 1 && blockTime <= 30 ? Math.round(blockTime) : 2,
    gasLimit: Number.isInteger(gas) && gas >= 8_000_000 && gas <= 500_000_000 ? gas : 60_000_000,
    lang,
  };
}

export function validateSpec(spec: ChainSpec): SpecProblem[] {
  const p: SpecProblem[] = [];
  if (!(CHAIN_STACKS as readonly string[]).includes(spec.stack)) p.push({ field: "stack", message: "Stack desconhecida." });
  if (!/^[\p{L}\p{N} .'-]{2,40}$/u.test(spec.name)) p.push({ field: "name", message: "Nome com 2 a 40 letras, números, espaço, ponto ou hífen." });
  if (!/^[a-z0-9-]{2,32}$/.test(spec.slug)) p.push({ field: "slug", message: "Nome técnico inválido." });
  const info = STACK_INFO[spec.stack];
  if (info && !info.settlements.includes(spec.settlement)) p.push({ field: "settlement", message: `Para ${info.label}, a liquidação é em: ${info.settlements.join(", ")}.` });
  if (!SETTLEMENTS[spec.settlement]) p.push({ field: "settlement", message: "Rede de liquidação desconhecida (só testnets)." });
  if (info?.evm) {
    const n = Number(spec.chainId);
    if (!Number.isSafeInteger(n) || n < 1 || n > MAX_EVM_CHAIN_ID) p.push({ field: "chainId", message: `Chain ID entre 1 e ${MAX_EVM_CHAIN_ID}.` });
    else if (RESERVED_CHAIN_IDS.has(n)) p.push({ field: "chainId", message: `O chain ID ${n} já é de uma rede conhecida. Escolha outro.` });
  }
  if (spec.stack === "cosmos-sdk" && !/^[a-z][a-z0-9-]{1,40}-\d{1,4}$/.test(String(spec.chainId))) p.push({ field: "chainId", message: 'Chain-id Cosmos no formato "nome-1".' });
  if (spec.stack === "polkadot-sdk") { const n = Number(spec.chainId); if (!Number.isInteger(n) || n < 2000) p.push({ field: "chainId", message: "ParaId a partir de 2000." }); }
  if (!/^[A-Z0-9]{2,11}$/.test(spec.token.symbol)) p.push({ field: "token.symbol", message: "Símbolo com 2 a 11 letras maiúsculas ou números." });
  if (!/^[\p{L}\p{N} .'-]{2,40}$/u.test(spec.token.name)) p.push({ field: "token.name", message: "Nome do token com 2 a 40 caracteres." });
  if (!ONLY_DIGITS.test(spec.token.supply) || BigInt(spec.token.supply) < 1n) p.push({ field: "token.supply", message: "Oferta inicial: número inteiro maior que zero." });
  if (!ONLY_DIGITS.test(spec.token.cap) || BigInt(spec.token.cap) < BigInt(ONLY_DIGITS.test(spec.token.supply) ? spec.token.supply : "0")) p.push({ field: "token.cap", message: "O teto precisa ser maior ou igual à oferta inicial." });
  if (BigInt(ONLY_DIGITS.test(spec.token.cap) ? spec.token.cap : "0") > 10n ** 30n) p.push({ field: "token.cap", message: "Teto grande demais (máx. 10^30 unidades)." });
  return p;
}

export function toWei(units: string, decimals = 18): string {
  return (BigInt(units) * 10n ** BigInt(decimals)).toString();
}

// ── Ficha em texto (vai no pedido do Vibe Code; o Chat e a tela /chain-studio escrevem igual) ─────────────

export const CHAIN_SPEC_HEADER = "CHAIN SPEC (Vertal Chain Studio)";

export function specToText(spec: ChainSpec): string {
  return [
    CHAIN_SPEC_HEADER,
    `Stack: ${spec.stack}`,
    `Name: ${spec.name}`,
    `Chain ID: ${spec.chainId}`,
    `Layer: ${spec.layer}`,
    `Settlement: ${spec.settlement}`,
    `Token: ${spec.token.symbol} | ${spec.token.name} | supply ${spec.token.supply} | cap ${spec.token.cap}`,
    `Contracts: ${spec.contracts.join(", ")}`,
    `Block time: ${spec.blockTimeSec}s`,
    `Gas limit: ${spec.gasLimit}`,
    `Language: ${spec.lang}`,
  ].join("\n");
}

const SPEC_LINE = /^\s*(?:CHAIN SPEC\b.*|(?:Stack|Name|Chain ID|Layer|Settlement|Token|Contracts|Block time|Gas limit|Language)\s*:.*)$/i;

/** A ficha do texto deixou o "Chain ID:" vazio (o Vertal escolhe)? */
export function specChainIdBlank(text: string): boolean {
  const s = String(text ?? "");
  const at = s.search(/CHAIN SPEC/i);
  if (at < 0) return false;
  const m = s.slice(at, at + 4000).match(/^\s*Chain ID\s*:(.*)$/im);
  return !m || !m[1].trim();
}

/** Troca a ficha do texto pela ficha completa (mesmo formato de specToText). Sem ficha → texto igual. */
export function replaceSpecText(text: string, spec: ChainSpec): string {
  const lines = String(text ?? "").split(/\r?\n/);
  const start = lines.findIndex((l) => /CHAIN SPEC/i.test(l));
  if (start < 0) return String(text ?? "");
  let end = start + 1;
  while (end < lines.length && SPEC_LINE.test(lines[end])) end++;
  return [...lines.slice(0, start), specToText(spec), ...lines.slice(end)].join("\n");
}

/** Lê a ficha de um texto (pedido do usuário/Chat). null se o texto não tiver a ficha. */
export function parseSpecText(text: string): ChainSpec | null {
  const s = String(text ?? "");
  const at = s.search(/CHAIN SPEC/i);
  if (at < 0) return null;
  const body = s.slice(at, at + 4000);
  const get = (k: string) => body.match(new RegExp(`^\\s*${k}\\s*:\\s*(.+)$`, "im"))?.[1]?.trim() ?? "";
  const stackRaw = get("Stack").toLowerCase();
  const stack = ((CHAIN_STACKS as readonly string[]).includes(stackRaw) ? stackRaw : stackFromText(stackRaw)) as ChainStack | null;
  if (!stack) return null;
  const tok = get("Token").split("|").map((x) => x.trim());
  const supply = tok.find((x) => /^supply\s/i.test(x))?.replace(/^supply\s+/i, "").replace(/[._,\s]/g, "");
  const cap = tok.find((x) => /^cap\s/i.test(x))?.replace(/^cap\s+/i, "").replace(/[._,\s]/g, "");
  const contracts = get("Contracts").toLowerCase().split(/[\s,;]+/).map((c) => c.replace(/-/g, "")).filter(Boolean) as ChainContract[];
  const langRaw = get("Language").toLowerCase();
  return normalizeSpec({
    stack,
    name: get("Name"),
    chainId: /^\d+$/.test(get("Chain ID")) ? Number(get("Chain ID")) : get("Chain ID"),
    settlement: get("Settlement").toLowerCase(),
    token: { symbol: tok[0], name: tok[1], supply: supply ?? "", cap: cap ?? "" },
    contracts,
    blockTimeSec: Number(get("Block time").replace(/s$/i, "")),
    gasLimit: Number(get("Gas limit").replace(/[._,\s]/g, "")),
    lang: langRaw.startsWith("en") ? "en" : langRaw.startsWith("es") ? "es" : "pt-BR",
  });
}

// ── Pedido em linguagem natural ────────────────────────────────────────────────────────────────────────

const CREATE = String.raw`(?:cri(?:e|ar|a)|fa(?:ç|c)a|fazer|monte|montar|gere|gerar|lance|lan(?:ç|c)ar|build|create|make|launch|spin up|crea|crear|construa|construir|quero|preciso de|i want|i need)`;
const OWN = String.raw`(?:uma|um|una|un|a|an|my|minha|meu|mi|nova|novo|new|own|propia|pr[óo]pri[ao]|nuestra|la|el|o)`;
const CHAIN_NOUN = String.raw`(?:blockchain|block chain|cadeia de blocos|rollup|appchain|app-chain|parachain|subnet|l2|l3|layer ?[123]|camada ?[123]|chain|cadena)`;
/** "crie uma blockchain", "quero minha própria L2", "create my own rollup", "crear una appchain" (não pega "app de blockchain"). */
const CREATE_CHAIN = new RegExp(String.raw`(^|[^\p{L}])${CREATE}\s+(?:${OWN}\s+){0,2}${CHAIN_NOUN}(?=$|[^\p{L}])`, "iu");
/** Nomes de stack de rede + verbo de criar. */
const STACK_NAMES = /(^|[^\p{L}])(op stack|op-stack|superchain|arbitrum orbit|orbit chain|cosmos sdk|ignite cli|polkadot sdk|substrate|parachain|avalanche l1|subnet-evm|chain studio)(?=$|[^\p{L}])/iu;
const CREATE_RE = new RegExp(String.raw`(^|[^\p{L}])${CREATE}(?=$|[^\p{L}])`, "iu");

export function wantsChainStudio(text: string): boolean {
  const s = String(text ?? "");
  if (/CHAIN SPEC/i.test(s)) return true;
  return CREATE_CHAIN.test(s) || (STACK_NAMES.test(s) && CREATE_RE.test(s));
}

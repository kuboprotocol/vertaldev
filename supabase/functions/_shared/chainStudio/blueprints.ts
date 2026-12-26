// Vertal Chain Studio · ficha (ChainSpec) → projeto completo e compilável. Módulo puro e determinístico:
// a mesma ficha gera sempre os mesmos arquivos (testes e o Vibe Code dependem disso).
//
// Cada blueprint usa as ferramentas oficiais da stack com versões fixadas (versions.ts) e nunca embute chave
// privada: scripts leem chaves do ambiente/keystore do próprio operador, no computador dele.
import { chainText } from "./i18n.ts";
import { CHAIN_SPEC_HEADER, DEPLOY_TESTNET_CHAIN_IDS, type ChainSpec, SETTLEMENTS, specToText, STACK_INFO, toWei } from "./spec.ts";
import { CHAIN_TEMPLATE_FILES } from "./templates.generated.ts";
import { NITRO_IMAGE, OP_IMAGES, UPSTREAM_DOCS, VERSIONS } from "./versions.ts";

export const CHAIN_KIT_VERSION = "1.0.0";
export const CHAIN_MARKER_PATH = "chain-studio.json";

export interface ChainProject {
  files: Record<string, string>;
  /** Comando para subir a rede local (mostrado no console e no painel). */
  startCommand: string;
  /** Parâmetros EIP-3085 (wallet_addEthereumChain) para redes EVM; null nas outras. */
  addNetwork: AddEthereumChainParameter | null;
}

export interface AddEthereumChainParameter {
  chainId: string;
  chainName: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrls: string[];
  blockExplorerUrls?: string[];
}

const CONTRACT_META: Record<string, { label: string; file: string; artifact: string[] }> = {
  erc20: { label: "ERC-20 (permit, votes, cap)", file: "contracts/src/ChainToken.sol", artifact: ["ChainToken"] },
  erc721: { label: "ERC-721 + EIP-2981", file: "contracts/src/ChainNFT.sol", artifact: ["ChainNFT"] },
  erc1155: { label: "ERC-1155", file: "contracts/src/ChainCollection.sol", artifact: ["ChainCollection"] },
  erc4626: { label: "ERC-4626 vault", file: "contracts/src/ChainVault.sol", artifact: ["ChainVault"] },
  governor: { label: "Governor + Timelock", file: "contracts/src/ChainGovernor.sol", artifact: ["ChainTimelock", "ChainGovernor"] },
};

export function contractMeta() { return CONTRACT_META; }

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const hex = (n: number) => `0x${n.toString(16)}`;

/** Porta RPC local de cada stack (o que o console e a carteira usam por padrão). */
function localNetwork(spec: ChainSpec): { rpc: string; ws: string; explorer: string } {
  switch (spec.stack) {
    case "arbitrum-orbit": return { rpc: "http://127.0.0.1:8449", ws: "ws://127.0.0.1:8548", explorer: "http://localhost" };
    case "avalanche-l1": return { rpc: "http://127.0.0.1:9650/ext/bc/<BLOCKCHAIN_ID>/rpc", ws: "", explorer: "http://localhost" };
    case "cosmos-sdk": return { rpc: "http://127.0.0.1:26657", ws: "ws://127.0.0.1:26657/websocket", explorer: "" };
    case "polkadot-sdk": return { rpc: "http://127.0.0.1:9944", ws: "ws://127.0.0.1:9944", explorer: "" };
    default: return { rpc: "http://127.0.0.1:8545", ws: "ws://127.0.0.1:8546", explorer: "http://localhost" };
  }
}

function nativeCurrency(spec: ChainSpec): { name: string; symbol: string; decimals: number } {
  // OP Stack, Orbit e devnet usam ETH como gás (o token ERC-20 é um contrato à parte). Avalanche L1 tem moeda nativa própria.
  if (spec.stack === "avalanche-l1") return { name: spec.token.name, symbol: spec.token.symbol, decimals: 18 };
  return { name: "Ether", symbol: "ETH", decimals: 18 };
}

function startCommand(spec: ChainSpec): string {
  switch (spec.stack) {
    case "evm-devnet": return "make devnet";
    case "op-stack": return "make op-up";
    case "arbitrum-orbit": return "make orbit-node";
    case "avalanche-l1": return "make avalanche-local";
    case "cosmos-sdk": return "make cosmos-serve";
    case "polkadot-sdk": return "make polkadot-dev";
  }
}

function runbook(spec: ChainSpec): Array<{ title: string; cmd?: string }> {
  const pt = spec.lang === "pt-BR", es = spec.lang === "es";
  const L = (p: string, e: string, s: string) => (pt ? p : es ? s : e);
  const evm = STACK_INFO[spec.stack].evm;
  const steps: Array<{ title: string; cmd?: string }> = [];
  steps.push({ title: L("Instale as ferramentas (uma vez)", "Install the tools (once)", "Instala las herramientas (una vez)"), cmd: "make tools" });
  if (evm) steps.push({ title: L("Teste e analise os contratos", "Test and analyze the contracts", "Prueba y analiza los contratos"), cmd: "make contracts-test && make contracts-audit" });
  switch (spec.stack) {
    case "evm-devnet":
      steps.push({ title: L("Suba a rede local", "Start the local chain", "Levanta la red local"), cmd: "make devnet" });
      steps.push({ title: L("Faça o deploy dos contratos na rede local", "Deploy the contracts to the local chain", "Despliega los contratos en la red local"), cmd: "make contracts-deploy-local" });
      break;
    case "op-stack":
      steps.push({ title: L("Gere as contas dos papéis (admin, batcher, proposer…)", "Create the role accounts (admin, batcher, proposer…)", "Crea las cuentas de los roles (admin, batcher, proposer…)"), cmd: "make op-roles" });
      steps.push({ title: L("Crie o intent do op-deployer", "Create the op-deployer intent", "Crea el intent de op-deployer"), cmd: "make op-init" });
      steps.push({ title: L("Implante os contratos L1 na Sepolia (sua carteira paga o gás de teste)", "Deploy the L1 contracts on Sepolia (your wallet pays test gas)", "Despliega los contratos L1 en Sepolia (tu billetera paga gas de prueba)"), cmd: "make op-apply" });
      steps.push({ title: L("Suba sequencer, batcher e proposer", "Start sequencer, batcher and proposer", "Levanta sequencer, batcher y proposer"), cmd: "make op-up" });
      break;
    case "arbitrum-orbit":
      steps.push({ title: L("Instale o Orbit SDK", "Install the Orbit SDK", "Instala el Orbit SDK"), cmd: "make orbit-install" });
      steps.push({ title: L("Crie o rollup na rede pai de teste", "Create the rollup on the test parent chain", "Crea el rollup en la red padre de prueba"), cmd: "make orbit-create" });
      steps.push({ title: L("Gere o node-config.json e suba o nó Nitro", "Generate node-config.json and start the Nitro node", "Genera node-config.json y levanta el nodo Nitro"), cmd: "make orbit-node" });
      break;
    case "avalanche-l1":
      steps.push({ title: L("Crie a L1 com Subnet-EVM", "Create the L1 with Subnet-EVM", "Crea la L1 con Subnet-EVM"), cmd: "make avalanche-create" });
      steps.push({ title: L("Rode localmente (ou na Fuji)", "Run locally (or on Fuji)", "Ejecuta localmente (o en Fuji)"), cmd: "make avalanche-local" });
      break;
    case "cosmos-sdk":
      steps.push({ title: L("Gere a appchain com o Ignite", "Scaffold the appchain with Ignite", "Genera la appchain con Ignite"), cmd: "make cosmos-scaffold" });
      steps.push({ title: L("Suba a rede com o faucet", "Start the chain with the faucet", "Levanta la red con el faucet"), cmd: "make cosmos-serve" });
      break;
    case "polkadot-sdk":
      steps.push({ title: L("Baixe e compile o template de parachain", "Fetch and build the parachain template", "Descarga y compila la plantilla de parachain"), cmd: "make polkadot-build" });
      steps.push({ title: L("Rode em modo dev com o Omni Node", "Run in dev mode with Omni Node", "Ejecuta en modo dev con Omni Node"), cmd: "make polkadot-dev" });
      break;
  }
  if (evm) {
    steps.push({ title: L("Abra o explorador de blocos (Blockscout)", "Open the block explorer (Blockscout)", "Abre el explorador de bloques (Blockscout)"), cmd: "make explorer" });
    steps.push({ title: L("Ligue o faucet da sua rede", "Start your chain's faucet", "Enciende el faucet de tu red"), cmd: "make faucet" });
  }
  return steps;
}

// ── contratos ────────────────────────────────────────────────────────────────────────────────────────────

function contractsConfig(spec: ChainSpec) {
  const has = (c: string) => spec.contracts.includes(c as never);
  return {
    token: { name: spec.token.name, symbol: spec.token.symbol, capWei: toWei(spec.token.cap), initialSupplyWei: toWei(spec.token.supply) },
    nft: { enabled: has("erc721"), name: `${spec.name} Pass`, symbol: `${spec.token.symbol.slice(0, 8)}P`, baseURI: "ipfs://REPLACE_WITH_YOUR_CID/", royaltyBps: 500 },
    collection: { enabled: has("erc1155"), uri: "ipfs://REPLACE_WITH_YOUR_CID/{id}.json" },
    vault: { enabled: has("erc4626"), name: `${spec.token.name} Vault`, symbol: `v${spec.token.symbol}`.slice(0, 11) },
    governor: { enabled: has("governor"), name: `${spec.name} Governor`, votingDelayBlocks: 1, votingPeriodBlocks: 50400, quorumPercent: 4, timelockDelaySeconds: 86400 },
  };
}

function contractFiles(spec: ChainSpec): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, c] of Object.entries(CHAIN_TEMPLATE_FILES)) if (p.startsWith("contracts/")) out[p] = c;
  out["contracts/contracts.config.json"] = json(contractsConfig(spec));
  out["contracts/ci/contracts.yml"] = `# Copie para .github/workflows/contracts.yml no seu repositório (o Vibe Code não grava em .github/workflows).
name: contracts
on:
  push:
    paths: ["contracts/**", ".github/workflows/contracts.yml"]
  pull_request:
    paths: ["contracts/**"]
jobs:
  test-and-audit:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: contracts
    steps:
      - uses: actions/checkout@v4
      - uses: foundry-rs/foundry-toolchain@v1
        with:
          version: stable
      - name: Dependencies (pinned)
        run: forge install --no-git OpenZeppelin/openzeppelin-contracts@${VERSIONS.openzeppelin.version} foundry-rs/forge-std@${VERSIONS.forgeStd.version}
      - name: Build
        run: forge build --sizes
      - name: Test
        run: forge test -vvv
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Slither (static analysis)
        run: |
          pip install slither-analyzer==${VERSIONS.slither.version}
          slither . --config-file slither.config.json --fail-high
`;
  return out;
}

// ── carteira ─────────────────────────────────────────────────────────────────────────────────────────────

export function addNetworkParams(spec: ChainSpec, rpcUrl?: string): AddEthereumChainParameter | null {
  if (!STACK_INFO[spec.stack].evm) return null;
  const net = localNetwork(spec);
  return {
    chainId: hex(Number(spec.chainId)),
    chainName: spec.name,
    nativeCurrency: nativeCurrency(spec),
    rpcUrls: [rpcUrl ?? net.rpc],
    ...(net.explorer ? { blockExplorerUrls: [net.explorer] } : {}),
  };
}

function keplrChainInfo(spec: ChainSpec) {
  const prefix = spec.slug.replace(/[^a-z]/g, "").slice(0, 10) || "chain";
  const denom = `u${spec.token.symbol.toLowerCase()}`;
  const cur = { coinDenom: spec.token.symbol, coinMinimalDenom: denom, coinDecimals: 6 };
  return {
    chainId: String(spec.chainId),
    chainName: spec.name,
    rpc: "http://127.0.0.1:26657",
    rest: "http://127.0.0.1:1317",
    bip44: { coinType: 118 },
    bech32Config: {
      bech32PrefixAccAddr: prefix, bech32PrefixAccPub: `${prefix}pub`, bech32PrefixValAddr: `${prefix}valoper`,
      bech32PrefixValPub: `${prefix}valoperpub`, bech32PrefixConsAddr: `${prefix}valcons`, bech32PrefixConsPub: `${prefix}valconspub`,
    },
    currencies: [cur],
    feeCurrencies: [{ ...cur, gasPriceStep: { low: 0.01, average: 0.025, high: 0.04 } }],
    stakeCurrency: cur,
  };
}

function walletFiles(spec: ChainSpec): Record<string, string> {
  const out: Record<string, string> = {};
  const add = addNetworkParams(spec);
  if (add) {
    out["wallet/add-network.json"] = json(add);
    // Formato do repositório ethereum-lists/chains (base do chainlist.org) para quando a rede for pública.
    out["wallet/chainlist.json"] = json({
      name: spec.name,
      chain: spec.token.symbol,
      rpc: ["https://REPLACE-WITH-YOUR-PUBLIC-RPC"],
      faucets: [],
      nativeCurrency: nativeCurrency(spec),
      infoURL: "https://REPLACE-WITH-YOUR-SITE",
      shortName: spec.slug,
      chainId: Number(spec.chainId),
      networkId: Number(spec.chainId),
      ...(spec.stack === "op-stack" || spec.stack === "arbitrum-orbit"
        ? { parent: { type: "L2", chain: `eip155-${SETTLEMENTS[spec.settlement]?.chainId ?? 0}` } }
        : {}),
    });
  }
  if (spec.stack === "cosmos-sdk") out["wallet/keplr-chain.json"] = json(keplrChainInfo(spec));
  return out;
}

// ── explorer + faucet (EVM) ──────────────────────────────────────────────────────────────────────────────

function explorerFiles(spec: ChainSpec): Record<string, string> {
  const compose = spec.stack === "evm-devnet" ? "anvil.yml" : "geth.yml";
  const cur = nativeCurrency(spec);
  return {
    "explorer/start.sh": `#!/usr/bin/env bash
# Blockscout ${VERSIONS.blockscout.version} (explorador de blocos open source) apontando para a sua rede.
# Fonte: ${UPSTREAM_DOCS.blockscout}
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d blockscout ]; then
  git clone --depth 1 --branch ${VERSIONS.blockscout.version} --filter=blob:none --sparse https://github.com/blockscout/blockscout.git blockscout
  git -C blockscout sparse-checkout set docker-compose
fi
cd blockscout/docker-compose
# Identidade da rede (backend + frontend)
sed -i.bak -e 's/^# CHAIN_ID=.*/CHAIN_ID=${Number(spec.chainId)}/' -e 's/^COIN=.*/COIN=${cur.symbol}/' -e 's/^COIN_NAME=.*/COIN_NAME=${cur.name}/' envs/common-blockscout.env
sed -i.bak -e 's/^NEXT_PUBLIC_NETWORK_NAME=.*/NEXT_PUBLIC_NETWORK_NAME=${spec.name.replace(/[/&]/g, "")}/' -e 's/^NEXT_PUBLIC_NETWORK_ID=.*/NEXT_PUBLIC_NETWORK_ID=${Number(spec.chainId)}/' -e 's/^NEXT_PUBLIC_NETWORK_CURRENCY_NAME=.*/NEXT_PUBLIC_NETWORK_CURRENCY_NAME=${cur.name}/' -e 's/^NEXT_PUBLIC_NETWORK_CURRENCY_SYMBOL=.*/NEXT_PUBLIC_NETWORK_CURRENCY_SYMBOL=${cur.symbol}/' envs/common-frontend.env
${compose === "anvil.yml" ? `sed -i.bak -e "s/'31337'/'${Number(spec.chainId)}'/g" anvil.yml\n` : ""}docker compose -f ${compose} up -d
echo "Blockscout: http://localhost (a primeira indexação leva alguns minutos)"
`,
    "explorer/README.md": `# Explorer (Blockscout ${VERSIONS.blockscout.version})

\`make explorer\` baixa só a pasta \`docker-compose\` do Blockscout na tag fixada, ajusta nome, chain ID e moeda da sua rede e sobe tudo com Docker. O RPC esperado é \`http://localhost:8545\` (padrão do Blockscout${spec.stack === "arbitrum-orbit" ? "; no Orbit troque `ETHEREUM_JSONRPC_HTTP_URL` para a porta 8449 em envs/common-blockscout.env" : ""}).

Fonte oficial: ${UPSTREAM_DOCS.blockscout}
`,
  };
}

function faucetFiles(spec: ChainSpec): Record<string, string> {
  return {
    "faucet/package.json": json({ name: `${spec.slug}-faucet`, private: true, type: "module", scripts: { start: "node server.mjs" }, dependencies: { viem: "^2.21.0" } }),
    "faucet/.env.example": `# Faucet da SUA rede. A chave é de uma conta sua, só com moedas de teste desta rede. Nunca use uma chave com dinheiro real.
# Vazio = valores desta rede: RPC ${localNetwork(spec).rpc}, chain ID ${Number(spec.chainId)}, 0.5 por envio, porta 8787.
RPC_URL=
CHAIN_ID=
FAUCET_PRIVATE_KEY=
DRIP_AMOUNT_ETHER=
PORT=
`,
    "faucet/server.mjs": `// Faucet simples para a rede ${spec.name}: 1 envio por endereço a cada 24 h. Roda no seu servidor, com a sua chave.
import { createServer } from 'node:http'
import { createWalletClient, createPublicClient, http, parseEther, isAddress, defineChain } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const MAINNETS = new Set([${[1, 10, 56, 100, 137, 250, 324, 1101, 5000, 8453, 42161, 42170, 43114, 59144, 81457, 534352, 7777777].join(", ")}])
const env = process.env
const RPC_URL = env.RPC_URL || ${JSON.stringify(localNetwork(spec).rpc)}
const CHAIN_ID = env.CHAIN_ID || '${Number(spec.chainId)}'
const FAUCET_PRIVATE_KEY = env.FAUCET_PRIVATE_KEY
const DRIP_AMOUNT_ETHER = env.DRIP_AMOUNT_ETHER || '0.5'
const PORT = env.PORT || '8787'
if (!FAUCET_PRIVATE_KEY) throw new Error('Defina FAUCET_PRIVATE_KEY no .env (conta sua, só com moedas de teste; veja .env.example)')
const id = Number(CHAIN_ID)
if (MAINNETS.has(id)) throw new Error('Faucet recusado: isto é uma rede principal (mainnet).')
const chain = defineChain({ id, name: ${JSON.stringify(spec.name)}, nativeCurrency: ${JSON.stringify(nativeCurrency(spec))}, rpcUrls: { default: { http: [RPC_URL] } } })
const account = privateKeyToAccount(FAUCET_PRIVATE_KEY)
const wallet = createWalletClient({ account, chain, transport: http(RPC_URL) })
const pub = createPublicClient({ chain, transport: http(RPC_URL) })
const last = new Map()
const DAY = 24 * 60 * 60 * 1000

createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-headers', 'content-type')
  if (req.method === 'OPTIONS') return res.end()
  if (req.method !== 'POST' || req.url !== '/drip') { res.statusCode = 404; return res.end() }
  let body = ''
  for await (const c of req) body += c
  try {
    const { address } = JSON.parse(body || '{}')
    if (!isAddress(address)) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'endereço inválido' })) }
    const key = address.toLowerCase() + '|' + (req.socket.remoteAddress ?? '')
    if (Date.now() - (last.get(key) ?? 0) < DAY) { res.statusCode = 429; return res.end(JSON.stringify({ error: 'volte em 24 h' })) }
    if ((await pub.getChainId()) !== id) throw new Error('RPC_URL aponta para outra rede')
    const hash = await wallet.sendTransaction({ to: address, value: parseEther(DRIP_AMOUNT_ETHER) })
    last.set(key, Date.now())
    res.end(JSON.stringify({ hash }))
  } catch (e) {
    res.statusCode = 500
    res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }))
  }
}).listen(Number(PORT), () => console.log('faucet em http://localhost:' + PORT + '/drip'))
`,
  };
}

// ── stacks ───────────────────────────────────────────────────────────────────────────────────────────────

function devnetFiles(spec: ChainSpec): Record<string, string> {
  return {
    "chain/devnet/start.sh": `#!/usr/bin/env bash
# Rede EVM local com o Anvil (Foundry). Contas de teste do Anvil: só para uso local, nunca em rede pública.
set -euo pipefail
cd "$(dirname "$0")"
exec anvil --chain-id ${Number(spec.chainId)} --block-time ${spec.blockTimeSec} --gas-limit ${spec.gasLimit} --host 0.0.0.0 --port 8545 --state ./state.json
`,
    "chain/devnet/docker-compose.yml": `services:
  anvil:
    image: ghcr.io/foundry-rs/foundry:stable
    entrypoint: ["anvil"]
    command: ["--chain-id", "${Number(spec.chainId)}", "--block-time", "${spec.blockTimeSec}", "--gas-limit", "${spec.gasLimit}", "--host", "0.0.0.0", "--port", "8545", "--state", "/data/state.json"]
    ports: ["8545:8545"]
    volumes: ["./data:/data"]
`,
  };
}

function opStackFiles(spec: ChainSpec): Record<string, string> {
  const id = Number(spec.chainId);
  return {
    "chain/op-stack/.env.example": `# Preencha no SEU computador. Nunca suba este arquivo para o git.
# RPC da Sepolia (L1). Um público e grátis: ${SETTLEMENTS.sepolia.rpc}
L1_RPC_URL=
# API "beacon" da Sepolia (o op-node lê os blobs por ela). Use a do seu provedor de RPC.
L1_BEACON_URL=
# Conta que paga o gás de TESTE do deploy L1 (op-deployer apply). Use uma conta só de testnet.
DEPLOYER_PRIVATE_KEY=
# Preenchidos por "make op-roles" (keys/*.json):
SEQUENCER_PRIVATE_KEY=
BATCHER_PRIVATE_KEY=
PROPOSER_PRIVATE_KEY=
# IP público deste servidor para outros nós acharem o seu (vazio = 127.0.0.1, só local).
P2P_ADVERTISE_IP=
`,
    "chain/op-stack/.gitignore": ".env\nkeys/\n.deployer/state.json\nop-reth-data/\njwt.txt\n",
    "chain/op-stack/scripts/01-roles.sh": `#!/usr/bin/env bash
# Cria uma conta para cada papel do rollup (como no tutorial oficial). As chaves ficam em keys/ (fora do git).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p keys && chmod 700 keys
for role in admin base_fee_vault_recipient l1_fee_vault_recipient sequencer_fee_vault_recipient operator_fee_vault_recipient system_config unsafe_block_signer batcher proposer; do
  if [ ! -f "keys/$role.json" ]; then
    cast wallet new --json > "keys/$role.json"
    chmod 600 "keys/$role.json"
  fi
  echo "$role: $(jq -r '(.data // .)[0].address' keys/$role.json)"
done
echo "Envie ETH de teste da Sepolia para: deployer (sua conta), batcher e proposer."
echo "Chaves privadas dos papéis (para o .env): jq -r '(.data // .)[0].private_key' keys/<papel>.json"
`,
    "chain/op-stack/scripts/02-init.sh": `#!/usr/bin/env bash
# op-deployer init (${VERSIONS.opDeployer.version}) + endereços dos papéis no intent.toml.
# Fonte: https://docs.optimism.io/chain-operators/tutorials/create-l2-rollup/op-deployer-setup
set -euo pipefail
cd "$(dirname "$0")/.."
op-deployer init --l1-chain-id ${SETTLEMENTS.sepolia.chainId} --l2-chain-ids ${id} --workdir .deployer --intent-type standard-overrides
node scripts/patch-intent.mjs .deployer/intent.toml keys ${spec.gasLimit}
echo "Confira .deployer/intent.toml antes do apply."
`,
    "chain/op-stack/scripts/patch-intent.mjs": `// Preenche os endereços dos papéis no intent.toml gerado pelo op-deployer init (chaves ficam em keys/).
import { readFileSync, writeFileSync } from 'node:fs'
const [file, dir, gasLimit] = process.argv.slice(2)
// cast wallet new --json: versões novas devolvem { data: [...] }, antigas devolvem [...]
const addr = (role) => { const j = JSON.parse(readFileSync(\`\${dir}/\${role}.json\`, 'utf8')); return (Array.isArray(j) ? j : j.data)[0].address }
const map = {
  l1ProxyAdminOwner: addr('admin'),
  l2ProxyAdminOwner: addr('admin'),
  baseFeeVaultRecipient: addr('base_fee_vault_recipient'),
  l1FeeVaultRecipient: addr('l1_fee_vault_recipient'),
  sequencerFeeVaultRecipient: addr('sequencer_fee_vault_recipient'),
  operatorFeeVaultRecipient: addr('operator_fee_vault_recipient'),
  systemConfigOwner: addr('system_config'),
  unsafeBlockSigner: addr('unsafe_block_signer'),
  batcher: addr('batcher'),
  proposer: addr('proposer'),
}
let toml = readFileSync(file, 'utf8')
for (const [k, v] of Object.entries(map)) {
  const re = new RegExp('^(\\\\s*' + k + '\\\\s*=\\\\s*)"[^"]*"', 'm')
  if (re.test(toml)) toml = toml.replace(re, '$1"' + v + '"')
  else console.warn('campo não encontrado no intent:', k)
}
if (gasLimit && /^\\d+$/.test(gasLimit)) toml = toml.replace(/^(\\s*gasLimit\\s*=\\s*)\\d+/m, '$1' + gasLimit)
writeFileSync(file, toml)
console.log('intent.toml atualizado')
`,
    "chain/op-stack/scripts/03-apply.sh": `#!/usr/bin/env bash
# Implanta os contratos L1 na Sepolia e gera genesis.json + rollup.json.
set -euo pipefail
cd "$(dirname "$0")/.."
source .env
op-deployer apply --workdir .deployer --l1-rpc-url "$L1_RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY"
op-deployer inspect genesis --workdir .deployer ${id} > genesis.json
op-deployer inspect rollup --workdir .deployer ${id} > rollup.json
openssl rand -hex 32 > jwt.txt
BATCH_INBOX=$(jq -r '.batch_inbox_address' rollup.json)
GAME_FACTORY=$(jq -r '.opChainDeployments[0].DisputeGameFactoryProxy // .opChainDeployments[0].disputeGameFactoryProxyAddress' .deployer/state.json)
{
  echo "OP_BATCHER_BATCH_INBOX_ADDR=$BATCH_INBOX"
  echo "OP_PROPOSER_GAME_FACTORY_ADDRESS=$GAME_FACTORY"
} > .env.generated
echo "Pronto: genesis.json, rollup.json, jwt.txt e .env.generated"
`,
    "chain/op-stack/docker-compose.yml": `# OP Stack (${VERSIONS.opNode.version} op-node, ${VERSIONS.opReth.version} op-reth): sequencer + batcher + proposer.
# Flags conforme o tutorial oficial "Create L2 Rollup" (cliente de execução: op-reth, o recomendado hoje).
services:
  op-reth:
    image: ${OP_IMAGES.opReth}
    volumes: [".:/workspace"]
    working_dir: /workspace
    ports: ["8545:8545", "8546:8546"]
    command:
      - "node"
      - "--chain=/workspace/genesis.json"
      - "--datadir=/workspace/op-reth-data"
      - "--http"
      - "--http.addr=0.0.0.0"
      - "--http.port=8545"
      - "--http.corsdomain=*"
      - "--http.api=eth,net,txpool,web3"
      - "--ws"
      - "--ws.addr=0.0.0.0"
      - "--ws.port=8546"
      - "--ws.origins=*"
      - "--ws.api=eth,net,web3"
      - "--authrpc.addr=0.0.0.0"
      - "--authrpc.port=8551"
      - "--authrpc.jwtsecret=/workspace/jwt.txt"
      - "--rollup.disable-tx-pool-gossip"
      - "--builder.deadline=2"
      - "--builder.interval=100ms"
  op-node:
    image: ${OP_IMAGES.opNode}
    depends_on: [op-reth]
    volumes: [".:/workspace"]
    working_dir: /workspace
    ports: ["8547:8547", "9222:9222"]
    env_file: [.env]
    command:
      - "op-node"
      - "--l1=\${L1_RPC_URL}"
      - "--l1.beacon=\${L1_BEACON_URL}"
      - "--l2=http://op-reth:8551"
      - "--l2.jwt-secret=/workspace/jwt.txt"
      - "--l2.enginekind=reth"
      - "--rollup.config=/workspace/rollup.json"
      - "--sequencer.enabled=true"
      - "--sequencer.stopped=false"
      - "--verifier.l1-confs=4"
      - "--p2p.listen.ip=0.0.0.0"
      - "--p2p.listen.tcp=9222"
      - "--p2p.listen.udp=9222"
      - "--p2p.advertise.ip=\${P2P_ADVERTISE_IP:-127.0.0.1}"
      - "--p2p.sequencer.key=\${SEQUENCER_PRIVATE_KEY}"
      - "--rpc.addr=0.0.0.0"
      - "--rpc.port=8547"
      - "--log.level=info"
  op-batcher:
    image: ${OP_IMAGES.opBatcher}
    depends_on: [op-node]
    env_file: [.env, .env.generated]
    environment:
      OP_BATCHER_L1_RPC_URL: \${L1_RPC_URL}
      OP_BATCHER_L2_ETH_RPC: http://op-reth:8545
      OP_BATCHER_ROLLUP_RPC: http://op-node:8547
      OP_BATCHER_PRIVATE_KEY: \${BATCHER_PRIVATE_KEY}
      OP_BATCHER_POLL_INTERVAL: 1s
      OP_BATCHER_SUB_SAFETY_MARGIN: 6
      OP_BATCHER_NUM_CONFIRMATIONS: 1
      OP_BATCHER_SAFE_ABORT_NONCE_TOO_LOW_COUNT: 3
      OP_BATCHER_MAX_CHANNEL_DURATION: 1
      OP_BATCHER_DATA_AVAILABILITY_TYPE: calldata
      OP_BATCHER_RPC_PORT: 8548
    command: ["op-batcher", "--rpc.addr=0.0.0.0", "--resubmission-timeout=30s", "--log.level=info"]
  op-proposer:
    image: ${OP_IMAGES.opProposer}
    depends_on: [op-node]
    env_file: [.env, .env.generated]
    environment:
      OP_PROPOSER_L1_RPC_URL: \${L1_RPC_URL}
      OP_PROPOSER_ROLLUP_RPC: http://op-node:8547
      OP_PROPOSER_PRIVATE_KEY: \${PROPOSER_PRIVATE_KEY}
      OP_PROPOSER_GAME_TYPE: 0
      OP_PROPOSER_PROPOSAL_INTERVAL: 3600s
      OP_PROPOSER_POLL_INTERVAL: 20s
      OP_PROPOSER_WAIT_NODE_SYNC: "true"
      OP_PROPOSER_ALLOW_NON_FINALIZED: "true"
    command: ["op-proposer", "--rpc.port=8560", "--log.level=info"]
`,
  };
}

function orbitFiles(spec: ChainSpec): Record<string, string> {
  const parent = spec.settlement === "sepolia" ? "sepolia" : spec.settlement === "base-sepolia" ? "baseSepolia" : "arbitrumSepolia";
  const anytrust = spec.layer === "L3";
  return {
    "chain/orbit/package.json": json({
      name: `${spec.slug}-orbit`, private: true, type: "module",
      scripts: { create: "tsx src/create-rollup.ts", "node-config": "tsx src/prepare-node-config.ts" },
      dependencies: { "@arbitrum/chain-sdk": VERSIONS.chainSdk.version, viem: "^1.20.0", dotenv: "^16.4.5" },
      devDependencies: { tsx: "^4.19.2", typescript: "^5.6.3" },
    }),
    "chain/orbit/.env.example": `# Preencha no SEU computador. Contas só de testnet.
# RPC da rede-mãe. Vazio = o público da ${SETTLEMENTS[spec.settlement]?.name ?? "rede"}: ${SETTLEMENTS[spec.settlement]?.rpc ?? ""}
PARENT_CHAIN_RPC=
DEPLOYER_PRIVATE_KEY=
BATCH_POSTER_PRIVATE_KEY=
VALIDATOR_PRIVATE_KEY=
# Só para L2 que liquida na Ethereum Sepolia:
ETHEREUM_BEACON_RPC_URL=
# Preenchido por "make orbit-create":
ORBIT_DEPLOYMENT_TRANSACTION_HASH=
`,
    "chain/orbit/.gitignore": ".env\nnode_modules/\nnode-config.json\n",
    "chain/orbit/src/create-rollup.ts": `// Cria o rollup Orbit "${spec.name}" (chain ID ${Number(spec.chainId)}) na rede pai de teste ${SETTLEMENTS[spec.settlement]?.name}.
// Baseado no exemplo oficial create-rollup-eth do Orbit SDK (@arbitrum/chain-sdk ${VERSIONS.chainSdk.version}).
import { createPublicClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ${parent} } from 'viem/chains'
import { prepareChainConfig, createRollupPrepareDeploymentParamsConfig, createRollup } from '@arbitrum/chain-sdk'
import { sanitizePrivateKey } from '@arbitrum/chain-sdk/utils'
import { config } from 'dotenv'
config()

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error('Defina ' + k + ' no .env'); return v }
const parentChain = ${parent}
if (![${DEPLOY_TESTNET_CHAIN_IDS.join(", ")}].includes(parentChain.id)) throw new Error('Só redes pai de teste.')
const parentChainPublicClient = createPublicClient({ chain: parentChain, transport: http(process.env.PARENT_CHAIN_RPC) })
const deployer = privateKeyToAccount(sanitizePrivateKey(need('DEPLOYER_PRIVATE_KEY')))
const batchPoster = privateKeyToAccount(sanitizePrivateKey(need('BATCH_POSTER_PRIVATE_KEY'))).address
const validator = privateKeyToAccount(sanitizePrivateKey(need('VALIDATOR_PRIVATE_KEY'))).address
const chainId = ${Number(spec.chainId)}

async function main() {
  const createRollupConfig = createRollupPrepareDeploymentParamsConfig(parentChainPublicClient, {
    chainId: BigInt(chainId),
    owner: deployer.address,
    chainConfig: prepareChainConfig({
      chainId,
      arbitrum: { InitialChainOwner: deployer.address, DataAvailabilityCommittee: ${anytrust} },
    }),
  })
  const result = await createRollup({
    params: { config: createRollupConfig, batchPosters: [batchPoster], validators: [validator] },
    account: deployer,
    parentChainPublicClient,
  })
  console.log('Rollup criado. Guarde no .env: ORBIT_DEPLOYMENT_TRANSACTION_HASH=' + result.transactionReceipt.transactionHash)
}

main().catch((e) => { console.error(e); process.exit(1) })
`,
    "chain/orbit/src/prepare-node-config.ts": `// Gera node-config.json para o nó Nitro a partir da transação de criação (exemplo oficial prepare-node-config).
import { writeFile } from 'fs/promises'
import { Chain, createPublicClient, http } from 'viem'
import { ${parent} } from 'viem/chains'
import { ChainConfig, PrepareNodeConfigParams, createRollupPrepareTransaction, createRollupPrepareTransactionReceipt, prepareNodeConfig } from '@arbitrum/chain-sdk'
import { getParentChainLayer } from '@arbitrum/chain-sdk/utils'
import { config } from 'dotenv'
config()

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error('Defina ' + k + ' no .env'); return v }
const getRpcUrl = (chain: Chain) => process.env.PARENT_CHAIN_RPC || chain.rpcUrls.default.http[0]
const parentChain = ${parent}
const parentChainPublicClient = createPublicClient({ chain: parentChain, transport: http(process.env.PARENT_CHAIN_RPC) })

async function main() {
  const txHash = need('ORBIT_DEPLOYMENT_TRANSACTION_HASH') as \`0x\${string}\`
  const tx = createRollupPrepareTransaction(await parentChainPublicClient.getTransaction({ hash: txHash }))
  const txReceipt = createRollupPrepareTransactionReceipt(await parentChainPublicClient.getTransactionReceipt({ hash: txHash }))
  const cfg = tx.getInputs()[0].config
  const chainConfig: ChainConfig = JSON.parse(cfg.chainConfig)
  const params: PrepareNodeConfigParams = {
    chainName: ${JSON.stringify(spec.name)},
    chainConfig,
    coreContracts: txReceipt.getCoreContracts(),
    batchPosterPrivateKey: need('BATCH_POSTER_PRIVATE_KEY') as \`0x\${string}\`,
    validatorPrivateKey: need('VALIDATOR_PRIVATE_KEY') as \`0x\${string}\`,
    stakeToken: cfg.stakeToken,
    parentChainId: parentChain.id,
    parentChainRpcUrl: getRpcUrl(parentChain),
  }
  if (getParentChainLayer(parentChainPublicClient.chain.id) === 1) params.parentChainBeaconRpcUrl = need('ETHEREUM_BEACON_RPC_URL')
  await writeFile('node-config.json', JSON.stringify(prepareNodeConfig(params), null, 2))
  console.log('node-config.json escrito')
}

main().catch((e) => { console.error(e); process.exit(1) })
`,
    "chain/orbit/docker-compose.yml": `# Nó Nitro (${VERSIONS.nitroNode.version}) da sua rede Orbit, lendo o node-config.json gerado pelo SDK.
services:
  nitro:
    image: ${NITRO_IMAGE}
    volumes: ["./:/home/user/.arbitrum"]
    ports: ["8449:8449"]
    command: ["--conf.file", "/home/user/.arbitrum/node-config.json"]
`,
  };
}

function avalancheFiles(spec: ChainSpec): Record<string, string> {
  return {
    "chain/avalanche/create.sh": `#!/usr/bin/env bash
# Avalanche L1 com Subnet-EVM via Avalanche CLI ${VERSIONS.avalancheCli.version} (validação PoA, padrões de teste).
# A moeda nativa da L1 é ${spec.token.symbol}. O CLI pergunta a alocação inicial e o dono do Validator Manager.
set -euo pipefail
OWNER=\${VALIDATOR_MANAGER_OWNER:?Defina VALIDATOR_MANAGER_OWNER com o endereço 0x da SUA carteira}
avalanche blockchain create ${spec.slug.replace(/-/g, "")} --evm --evm-chain-id ${Number(spec.chainId)} --evm-token ${spec.token.symbol} --proof-of-authority --validator-manager-owner "$OWNER" --test-defaults
`,
    "chain/avalanche/deploy-local.sh": `#!/usr/bin/env bash
# Sobe uma rede Avalanche local com a sua L1 e mostra o RPC (troque <BLOCKCHAIN_ID> no console pelo que o CLI imprimir).
set -euo pipefail
avalanche blockchain deploy ${spec.slug.replace(/-/g, "")} --local
`,
    "chain/avalanche/deploy-fuji.sh": `#!/usr/bin/env bash
# Implanta na Fuji (testnet). Precisa de AVAX de teste no P-Chain (faucet: ${SETTLEMENTS.fuji.faucet}). Mainnet não é suportado aqui.
set -euo pipefail
avalanche blockchain deploy ${spec.slug.replace(/-/g, "")} --fuji
`,
  };
}

function cosmosFiles(spec: ChainSpec): Record<string, string> {
  const prefix = spec.slug.replace(/[^a-z]/g, "").slice(0, 10) || "chain";
  const denom = `u${spec.token.symbol.toLowerCase()}`;
  const supply = BigInt(spec.token.supply) * 1_000_000n;
  const alice = (supply * 6n) / 10n, bob = (supply * 3n) / 10n, faucet = supply - alice - bob;
  return {
    "chain/cosmos/scaffold.sh": `#!/usr/bin/env bash
# Appchain Cosmos SDK com o Ignite CLI ${VERSIONS.ignite.version} (IBC já vem no app gerado).
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d ${spec.slug} ]; then
  ignite scaffold chain ${spec.slug} --address-prefix ${prefix} --default-denom ${denom} --skip-git
fi
cp config.yml ${spec.slug}/config.yml
echo "Pronto. Rode: make cosmos-serve"
`,
    "chain/cosmos/config.yml": `# Ignite config (versão 1). Tokenomics da rede ${spec.name}: ${spec.token.supply} ${spec.token.symbol} (denom ${denom}, 6 casas).
version: 1
validation: sovereign
default_denom: ${denom}
accounts:
- name: alice
  coins:
  - ${alice}${denom}
- name: bob
  coins:
  - ${bob}${denom}
- name: faucet
  coins:
  - ${faucet}${denom}
faucet:
  name: faucet
  coins:
  - 5000000${denom}
validators:
- name: alice
  bonded: ${alice / 2n}${denom}
genesis:
  chain_id: ${spec.chainId}
client:
  openapi:
    path: docs/static/openapi.json
`,
  };
}

function polkadotFiles(spec: ChainSpec): Record<string, string> {
  return {
    "chain/polkadot/setup.sh": `#!/usr/bin/env bash
# Parachain com o template oficial ${VERSIONS.parachainTemplate.version} (Polkadot SDK). Compilar leva um tempo (Rust).
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d parachain ]; then
  git clone --depth 1 --branch ${VERSIONS.parachainTemplate.version} https://github.com/paritytech/polkadot-sdk-parachain-template.git parachain
fi
cd parachain
cargo build --profile production
chain-spec-builder create --relay-chain "rococo-local" --runtime \\
  target/production/wbuild/parachain-template-runtime/parachain_template_runtime.wasm named-preset development
echo "chain_spec.json gerado. Rode: make polkadot-dev"
`,
    "chain/polkadot/dev.sh": `#!/usr/bin/env bash
# Modo dev (sem relay chain): blocos selados a cada ${spec.blockTimeSec}s. RPC em ws://127.0.0.1:9944
set -euo pipefail
cd "$(dirname "$0")/parachain"
polkadot-omni-node --chain chain_spec.json --dev --dev-block-time ${spec.blockTimeSec * 1000}
`,
    "chain/polkadot/PASEO.md": `# Rumo à Paseo (testnet do Polkadot)

ParaId desejado: **${spec.chainId}** (o número real é reservado na rede).

1. Pegue PAS de teste: ${SETTLEMENTS.paseo.faucet}
2. Reserve um ParaId em Polkadot.js → Network → Parachains → Parathreads (+ ParaId).
3. Gere o chain spec com o ParaId reservado e o \`--relay-chain paseo\`, exporte genesis state e o wasm, e registre o parathread.
4. Compre coretime (Coretime chain da Paseo) para produzir blocos.

Guia oficial: ${UPSTREAM_DOCS["polkadot-sdk"]}
`,
  };
}

function makefile(spec: ChainSpec): string {
  const evm = STACK_INFO[spec.stack].evm;
  const lines: string[] = [".PHONY: tools console"];
  const tools: string[] = [];
  if (evm) tools.push("\tcurl -L https://foundry.paradigm.xyz | bash && foundryup", "\tpip install slither-analyzer==" + VERSIONS.slither.version);
  if (spec.stack === "op-stack") tools.push("\t@echo 'Baixe op-deployer " + VERSIONS.opDeployer.version + " em https://github.com/ethereum-optimism/optimism/releases e instale jq + Docker'");
  if (spec.stack === "avalanche-l1") tools.push("\tcurl -sSfL https://raw.githubusercontent.com/ava-labs/avalanche-cli/main/scripts/install.sh | sh -s " + VERSIONS.avalancheCli.version);
  if (spec.stack === "cosmos-sdk") tools.push("\tcurl https://get.ignite.com/cli@" + VERSIONS.ignite.version + "! | bash");
  if (spec.stack === "polkadot-sdk") tools.push("\tcargo install --locked polkadot-omni-node staging-chain-spec-builder");
  lines.push("tools:", ...(tools.length ? tools : ["\t@true"]), "", "console:", "\tnpm install && npm run dev", "");
  if (evm) {
    lines.push(
      "contracts-deps:", `\tcd contracts && forge install --no-git OpenZeppelin/openzeppelin-contracts@${VERSIONS.openzeppelin.version} foundry-rs/forge-std@${VERSIONS.forgeStd.version}`, "",
      "contracts-test: contracts-deps", "\tcd contracts && forge build --sizes && forge test -vvv", "",
      "contracts-audit: contracts-deps", "\tcd contracts && slither . --config-file slither.config.json --fail-high", "",
      "contracts-deploy-local: contracts-deps", "\tcd contracts && forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --unlocked --sender $$(cast rpc eth_accounts --rpc-url http://127.0.0.1:8545 | jq -r '.[0]') --broadcast", "",
      "contracts-deploy-testnet: contracts-deps", "\t@test -n \"$(RPC_URL)\" || (echo 'Use: make contracts-deploy-testnet RPC_URL=<rpc de teste> ACCOUNT=<keystore do cast>' && exit 1)", "\tcd contracts && forge script script/Deploy.s.sol --rpc-url $(RPC_URL) --account $(ACCOUNT) --broadcast", "",
      "explorer:", "\tbash explorer/start.sh", "",
      "faucet:", "\tcd faucet && npm install && node --env-file=.env server.mjs", "",
    );
  }
  switch (spec.stack) {
    case "evm-devnet": lines.push("devnet:", "\tbash chain/devnet/start.sh", ""); break;
    case "op-stack": lines.push("op-roles:", "\tbash chain/op-stack/scripts/01-roles.sh", "", "op-init:", "\tbash chain/op-stack/scripts/02-init.sh", "", "op-apply:", "\tbash chain/op-stack/scripts/03-apply.sh", "", "op-up:", "\tcd chain/op-stack && docker compose up -d", ""); break;
    case "arbitrum-orbit": lines.push("orbit-install:", "\tcd chain/orbit && npm install", "", "orbit-create:", "\tcd chain/orbit && npm run create", "", "orbit-node:", "\tcd chain/orbit && npm run node-config && docker compose up -d", ""); break;
    case "avalanche-l1": lines.push("avalanche-create:", "\tbash chain/avalanche/create.sh", "", "avalanche-local:", "\tbash chain/avalanche/deploy-local.sh", "", "avalanche-fuji:", "\tbash chain/avalanche/deploy-fuji.sh", ""); break;
    case "cosmos-sdk": lines.push("cosmos-scaffold:", "\tbash chain/cosmos/scaffold.sh", "", "cosmos-serve:", `\tcd chain/cosmos/${spec.slug} && ignite chain serve`, ""); break;
    case "polkadot-sdk": lines.push("polkadot-build:", "\tbash chain/polkadot/setup.sh", "", "polkadot-dev:", "\tbash chain/polkadot/dev.sh", ""); break;
  }
  return lines.join("\n");
}

function readme(spec: ChainSpec, steps: Array<{ title: string; cmd?: string }>): string {
  const t = chainText(spec.lang);
  const info = STACK_INFO[spec.stack];
  const set = SETTLEMENTS[spec.settlement];
  const evm = info.evm;
  const items = [
    `- \`chain/\` — ${info.label} (${spec.layer}${set ? `, ${set.name}` : ""})`,
    evm ? "- `contracts/` — Foundry + OpenZeppelin " + VERSIONS.openzeppelin.version + ": " + spec.contracts.map((c) => CONTRACT_META[c]?.label).filter(Boolean).join(", ") : "",
    evm ? "- `explorer/` — Blockscout " + VERSIONS.blockscout.version : "",
    evm ? "- `faucet/` — faucet da rede (viem)" : "",
    "- `wallet/` — " + (evm ? "EIP-3085 (MetaMask) + chainlist" : spec.stack === "cosmos-sdk" ? "Keplr chain info" : "Polkadot.js"),
    "- `docs/` — RUNBOOK, SECURITY, BRIDGE, TOKENOMICS",
    "- `src/` — console (React) · `npm run dev`",
  ].filter(Boolean);
  return [
    `# ${spec.name}`,
    "",
    t.readmeIntro,
    "",
    `| | |`,
    `|---|---|`,
    `| Stack | ${info.label} |`,
    `| Chain ID | \`${spec.chainId}\` |`,
    `| Layer | ${spec.layer} |`,
    `| Settlement | ${set?.name ?? spec.settlement} |`,
    `| Token | ${spec.token.name} (${spec.token.symbol}) · ${spec.token.supply} / cap ${spec.token.cap} |`,
    "",
    `## ${t.whatYouGet}`,
    "",
    ...items,
    "",
    `## ${t.quickStart}`,
    "",
    ...steps.map((s, i) => `${i + 1}. ${s.title}${s.cmd ? `\n   \`\`\`bash\n   ${s.cmd}\n   \`\`\`` : ""}`),
    "",
    `## ${t.safety}`,
    "",
    ...t.safetyLines.map((l) => `- ${l}`),
    "",
    "## Upstream",
    "",
    `- ${UPSTREAM_DOCS[spec.stack]}`,
    "",
    "```",
    specToText(spec),
    "```",
    "",
  ].join("\n");
}

function securityDoc(spec: ChainSpec): string {
  const evm = STACK_INFO[spec.stack].evm;
  return `# Security checklist

${evm ? `## Contracts (run before any deploy)

- [x] OpenZeppelin ${VERSIONS.openzeppelin.version}, solc ${VERSIONS.solc.version} pinned, optimizer on, EVM cancun.
- [x] Two-step ownership (Ownable2Step) on every owned contract: hand it to a multisig (e.g. a Safe) after deploy.
- [x] ERC-20 hard cap enforced in \`_update\`; mint is owner-only.
- [x] ERC-4626 vault with decimals offset 3 (OpenZeppelin mitigation for the first-depositor inflation attack) + test.
- [x] Governor proposals always pass through a TimelockController; the deployer renounces the timelock admin role in the deploy script.
- [x] Deploy script refuses public mainnets.
- [ ] \`make contracts-test\` green (Foundry unit + fuzz tests).
- [ ] \`make contracts-audit\` green (Slither ${VERSIONS.slither.version}, fails on high).
- [ ] External audit before any mainnet use.
` : ""}
## Keys

- Never commit \`.env\`, \`keys/\` or keystores. Each \`.gitignore\` here already excludes them.
- Sign with a hardware wallet or \`cast wallet import\` keystore; never paste a key into a website or chat.
- Role keys (sequencer, batcher, proposer, validator) are operational hot keys: fund them only with test tokens.
`;
}

function bridgeDoc(spec: ChainSpec): string {
  switch (spec.stack) {
    case "op-stack": return "# Bridge\n\nThe OP Stack Standard Bridge is deployed by op-deployer. Find `L1StandardBridgeProxy` and `OptimismPortalProxy` in `chain/op-stack/.deployer/state.json`. ETH and ERC-20 deposits/withdrawals: https://docs.optimism.io/app-developers/guides/bridging/standard-bridge\n";
    case "arbitrum-orbit": return "# Bridge\n\nThe rollup's native bridge (Inbox/Outbox) is created by `createRollup`. For ERC-20s, deploy the token bridge with the Orbit SDK example `create-token-bridge-eth`: https://github.com/OffchainLabs/arbitrum-orbit-sdk/tree/v0.28.0/examples/create-token-bridge-eth\n";
    case "avalanche-l1": return "# Bridge\n\nAvalanche L1s talk through Avalanche Interchain Messaging (ICM/Warp, enabled by default in the CLI) and the Interchain Token Transfer (ICTT) contracts: https://build.avax.network/docs/cross-chain\n";
    case "cosmos-sdk": return `# Bridge (IBC)\n\nThe Ignite app ships with IBC. Connect to another chain with the Hermes relayer ${VERSIONS.hermes.version}: https://hermes.informal.systems\n`;
    case "polkadot-sdk": return "# Bridge (XCM)\n\nParachains exchange messages and assets with XCM through the relay chain. Open HRMP channels on Paseo after registration: https://docs.polkadot.com/develop/interoperability/\n";
    default: return "# Bridge\n\nA local devnet has no bridge. Move to OP Stack or Orbit (same contracts) when you need a settlement layer.\n";
  }
}

function tokenomicsDoc(spec: ChainSpec): string {
  return `# Tokenomics

| | |
|---|---|
| Name | ${spec.token.name} |
| Symbol | ${spec.token.symbol} |
| Decimals | ${STACK_INFO[spec.stack].evm ? 18 : spec.stack === "cosmos-sdk" ? "6 (denom u" + spec.token.symbol.toLowerCase() + ")" : "runtime default"} |
| Initial supply | ${spec.token.supply} |
| Hard cap | ${spec.token.cap} |
| Gas token | ${nativeCurrency(spec).symbol}${spec.stack === "op-stack" || spec.stack === "arbitrum-orbit" ? " (the ERC-20 is a separate contract; custom gas tokens are an advanced option of each stack)" : ""} |

Initial supply goes to the deployer's own wallet. Distribution (team, treasury, community, vesting) should be done after deploy through the Governor/Timelock or a multisig, never from a hot key.
`;
}

function consoleChainTs(spec: ChainSpec, steps: Array<{ title: string; cmd?: string }>): string {
  const info = STACK_INFO[spec.stack];
  const set = SETTLEMENTS[spec.settlement];
  const net = localNetwork(spec);
  const data = {
    name: spec.name,
    stack: spec.stack,
    stackLabel: info.label,
    chainId: spec.chainId,
    layer: spec.layer,
    evm: info.evm,
    settlement: { id: set?.id ?? spec.settlement, name: set?.name ?? spec.settlement, rpc: set?.rpc ?? "", evm: !!set && set.chainId !== null },
    network: { rpc: net.rpc, ws: net.ws, explorer: net.explorer },
    token: { name: spec.token.name, symbol: spec.token.symbol, supplyWei: toWei(spec.token.supply), capWei: toWei(spec.token.cap) },
    contracts: info.evm ? spec.contracts.map((c) => ({ id: c, label: CONTRACT_META[c].label, file: CONTRACT_META[c].file })) : [],
    wallet: { kind: info.walletKind, addNetwork: addNetworkParams(spec), keplr: spec.stack === "cosmos-sdk" ? keplrChainInfo(spec) : null },
    startCommand: startCommand(spec),
    runbook: steps,
    versions: versionList(spec),
    text: (({ safetyLines: _s, ...rest }) => rest)(chainText(spec.lang)),
  };
  return `// Gerado pelo Vertal Chain Studio ${CHAIN_KIT_VERSION} a partir da ficha da rede. Pode editar à vontade.\nimport type { ChainConsole } from './types'\n\nexport const CHAIN: ChainConsole = ${JSON.stringify(data, null, 2)}\n`;
}

function versionList(spec: ChainSpec): string[] {
  const v = VERSIONS;
  const common = STACK_INFO[spec.stack].evm ? [`OpenZeppelin ${v.openzeppelin.version}`, `solc ${v.solc.version}`, `Blockscout ${v.blockscout.version}`] : [];
  const by: Record<string, string[]> = {
    "evm-devnet": [`Foundry ${v.foundry.version}`],
    "op-stack": [`${v.opDeployer.version}`, `op-node ${v.opNode.version}`, `op-reth ${v.opReth.version}`, `op-batcher ${v.opBatcher.version}`, `op-proposer ${v.opProposer.version}`],
    "arbitrum-orbit": [`@arbitrum/chain-sdk ${v.chainSdk.version}`, `nitro-node ${v.nitroNode.version}`],
    "avalanche-l1": [`Avalanche CLI ${v.avalancheCli.version}`, `Subnet-EVM ${v.subnetEvm.version}`],
    "cosmos-sdk": [`Ignite ${v.ignite.version}`, `Hermes ${v.hermes.version}`],
    "polkadot-sdk": [`parachain-template ${v.parachainTemplate.version}`, `${v.polkadotSdk.version}`],
  };
  return [...(by[spec.stack] ?? []), ...common];
}

/** Ficha → projeto completo. Determinístico. */
export function buildChainProject(spec: ChainSpec): ChainProject {
  const info = STACK_INFO[spec.stack];
  const steps = runbook(spec);
  const files: Record<string, string> = {};
  // console (React/Vite) na raiz: é o que o Preview do Vibe Code mostra
  for (const [p, c] of Object.entries(CHAIN_TEMPLATE_FILES)) if (p.startsWith("console/")) files[p.slice("console/".length)] = c;
  files["package.json"] = files["package.json"].replace('"name": "chain-console"', `"name": "${spec.slug}-console"`);
  files["index.html"] = files["index.html"].replace("<title>Chain Console</title>", `<title>${spec.name.replace(/[<>&]/g, "")} · Console</title>`).replace('lang="en"', `lang="${spec.lang}"`);
  files["src/chain.ts"] = consoleChainTs(spec, steps);
  if (info.evm) {
    Object.assign(files, contractFiles(spec), explorerFiles(spec), faucetFiles(spec));
  }
  Object.assign(files, walletFiles(spec));
  switch (spec.stack) {
    case "evm-devnet": Object.assign(files, devnetFiles(spec)); break;
    case "op-stack": Object.assign(files, opStackFiles(spec)); break;
    case "arbitrum-orbit": Object.assign(files, orbitFiles(spec)); break;
    case "avalanche-l1": Object.assign(files, avalancheFiles(spec)); break;
    case "cosmos-sdk": Object.assign(files, cosmosFiles(spec)); break;
    case "polkadot-sdk": Object.assign(files, polkadotFiles(spec)); break;
  }
  files["Makefile"] = makefile(spec);
  files["README.md"] = readme(spec, steps);
  files["docs/RUNBOOK.md"] = `# Runbook\n\n${steps.map((s, i) => `${i + 1}. ${s.title}${s.cmd ? `\n\n   \`${s.cmd}\`` : ""}`).join("\n\n")}\n\nOfficial guide: ${UPSTREAM_DOCS[spec.stack]}\n`;
  files["docs/SECURITY.md"] = securityDoc(spec);
  files["docs/BRIDGE.md"] = bridgeDoc(spec);
  files["docs/TOKENOMICS.md"] = tokenomicsDoc(spec);
  files[".gitignore"] = "node_modules/\ndist/\n.env\n**/.env\nkeys/\n";
  files[CHAIN_MARKER_PATH] = json({
    kit: "vertal-chain-studio",
    kitVersion: CHAIN_KIT_VERSION,
    header: CHAIN_SPEC_HEADER,
    spec,
    network: { ...localNetwork(spec), chainId: spec.chainId, currency: nativeCurrency(spec) },
    settlement: SETTLEMENTS[spec.settlement] ?? null,
    deployTestnets: info.evm ? DEPLOY_TESTNET_CHAIN_IDS : [],
    contracts: info.evm ? spec.contracts.map((c) => ({ id: c, file: CONTRACT_META[c].file, artifacts: CONTRACT_META[c].artifact })) : [],
    versions: versionList(spec),
  });
  return { files, startCommand: startCommand(spec), addNetwork: addNetworkParams(spec) };
}

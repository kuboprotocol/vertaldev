// Vertal Chain Studio · versões fixadas dos componentes oficiais (upstream). Conferidas em 2026-12-10 nas
// páginas de release de cada projeto (GitHub releases / registro de imagens). Atualize aqui e rode os testes.

export interface PinnedVersion { name: string; version: string; source: string }

export const VERSIONS = {
  solc: { name: "solc", version: "0.8.30", source: "https://github.com/ethereum/solidity/releases" },
  openzeppelin: { name: "OpenZeppelin Contracts", version: "v5.7.0", source: "https://github.com/OpenZeppelin/openzeppelin-contracts/releases/tag/v5.7.0" },
  forgeStd: { name: "forge-std", version: "v1.17.0", source: "https://github.com/foundry-rs/forge-std/releases/tag/v1.17.0" },
  foundry: { name: "Foundry", version: "stable (1.10.x)", source: "https://getfoundry.sh" },
  slither: { name: "Slither", version: "0.11.6", source: "https://github.com/crytic/slither/releases/tag/0.11.6" },
  opDeployer: { name: "op-deployer", version: "op-deployer/v0.10.1", source: "https://github.com/ethereum-optimism/optimism/releases/tag/op-deployer%2Fv0.10.1" },
  opNode: { name: "op-node", version: "v1.22.0", source: "https://github.com/ethereum-optimism/optimism/releases/tag/op-node%2Fv1.22.0" },
  opReth: { name: "op-reth", version: "v2.12.0", source: "https://github.com/ethereum-optimism/optimism/releases/tag/op-reth%2Fv2.12.0" },
  opBatcher: { name: "op-batcher", version: "v1.19.1", source: "https://github.com/ethereum-optimism/optimism/releases/tag/op-batcher%2Fv1.19.1" },
  opProposer: { name: "op-proposer", version: "v1.18.0", source: "https://github.com/ethereum-optimism/optimism/releases/tag/op-proposer%2Fv1.18.0" },
  chainSdk: { name: "@arbitrum/chain-sdk (Orbit SDK)", version: "0.28.0", source: "https://github.com/OffchainLabs/arbitrum-orbit-sdk/releases/tag/v0.28.0" },
  nitroNode: { name: "offchainlabs/nitro-node", version: "v3.13.0-b72783f", source: "https://github.com/OffchainLabs/nitro/releases/tag/v3.13.0" },
  avalancheCli: { name: "Avalanche CLI", version: "v1.9.7", source: "https://github.com/ava-labs/avalanche-cli/releases/tag/v1.9.7" },
  subnetEvm: { name: "Subnet-EVM", version: "v0.8.0", source: "https://github.com/ava-labs/subnet-evm/releases/tag/v0.8.0" },
  ignite: { name: "Ignite CLI", version: "v29.10.1", source: "https://github.com/ignite/cli/releases/tag/v29.10.1" },
  hermes: { name: "Hermes IBC relayer", version: "v1.13.3", source: "https://github.com/informalsystems/hermes/releases/tag/v1.13.3" },
  parachainTemplate: { name: "polkadot-sdk-parachain-template", version: "v0.0.5", source: "https://github.com/paritytech/polkadot-sdk-parachain-template/releases/tag/v0.0.5" },
  polkadotSdk: { name: "Polkadot SDK", version: "polkadot-stable2611", source: "https://github.com/paritytech/polkadot-sdk/releases/tag/polkadot-stable2611" },
  blockscout: { name: "Blockscout", version: "v12.1.0", source: "https://github.com/blockscout/blockscout/releases/tag/v12.1.0" },
  viem: { name: "viem", version: "2.x", source: "https://viem.sh" },
} as const satisfies Record<string, PinnedVersion>;

export const OP_IMAGES = {
  opReth: `us-docker.pkg.dev/oplabs-tools-artifacts/images/op-reth:${VERSIONS.opReth.version}`,
  opNode: `us-docker.pkg.dev/oplabs-tools-artifacts/images/op-node:${VERSIONS.opNode.version}`,
  opBatcher: `us-docker.pkg.dev/oplabs-tools-artifacts/images/op-batcher:${VERSIONS.opBatcher.version}`,
  opProposer: `us-docker.pkg.dev/oplabs-tools-artifacts/images/op-proposer:${VERSIONS.opProposer.version}`,
} as const;

export const NITRO_IMAGE = `offchainlabs/nitro-node:${VERSIONS.nitroNode.version}`;

/** Documentação oficial usada em cada blueprint (vai no README do projeto gerado). */
export const UPSTREAM_DOCS: Record<string, string> = {
  "op-stack": "https://docs.optimism.io/chain-operators/tutorials/create-l2-rollup/index",
  "arbitrum-orbit": "https://docs.arbitrum.io/launch-arbitrum-chain/arbitrum-chain-sdk-introduction",
  "avalanche-l1": "https://build.avax.network/docs/tooling/avalanche-cli",
  "cosmos-sdk": "https://docs.ignite.com",
  "polkadot-sdk": "https://github.com/paritytech/polkadot-sdk-parachain-template",
  "evm-devnet": "https://getfoundry.sh/anvil/overview",
  blockscout: "https://github.com/blockscout/blockscout/tree/v12.1.0/docker-compose",
};

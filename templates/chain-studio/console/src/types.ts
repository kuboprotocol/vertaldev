export interface ChainConsole {
  name: string
  stack: string
  stackLabel: string
  chainId: number | string
  layer: string
  evm: boolean
  settlement: { id: string; name: string; rpc: string; evm: boolean }
  network: { rpc: string; ws: string; explorer: string }
  token: { name: string; symbol: string; supplyWei: string; capWei: string }
  contracts: Array<{ id: string; label: string; file: string }>
  wallet: {
    kind: 'metamask' | 'keplr' | 'polkadot-js'
    addNetwork: Record<string, unknown> | null
    keplr: Record<string, unknown> | null
  }
  startCommand: string
  runbook: Array<{ title: string; cmd?: string }>
  versions: string[]
  text: Record<string, string>
}

// Vertal Trade AI · Fase 8 no front: motivo humano (sem código cru), guia de carteiras com "falta saldo", histórico
// unificado com conferência na rede e permissões de tokens. callTrade falso; nenhuma carteira real.
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { HumanRejectionNote, PermissionsTab, UnifiedHistoryTab, WalletGuideCard } from '@/components/vertal-trade/Phase8Panels'
import { TRADE_P8_UI } from '@/lib/vertalTrade/i18nPhase8'
import { GUIDE_UI } from '@/lib/vertalTrade/walletGuide'

const TXH = '0x' + 'ab'.repeat(32)
vi.mock('@/lib/vertalTrade/solanaWallets', () => ({ discoverSolanaWallets: vi.fn(async () => []) }))
vi.mock('@/lib/vertalWallet/eip6963', () => ({ findMetaMask: vi.fn(async () => null) }))
vi.mock('@/lib/vertalTrade/client', async (orig) => {
  const m = await orig<typeof import('@/lib/vertalTrade/client')>()
  return {
    ...m,
    callTrade: vi.fn(async (op: string) => {
      if (op === 'history_unified') return { ok: true, status: 200, data: { rows: [{ id: 'p1', kind: 'proposal', chain: 'base-sepolia', side: 'sell', asset: 'USDC', amount: '1', valueUsd: 1, state: 'confirmed', txHash: TXH, explorerTx: `https://sepolia.basescan.org/tx/${TXH}`, createdAt: '2026-12-09T10:00:00.000Z', fee: { status: 'collected', feeUsd: 0.001, feeBase: '1000', asset: 'USDC' }, receipt: { status: 'verified', method: 'erc20_transfer_log' } }] } }
      if (op === 'history_integrity') return { ok: true, status: 200, data: { results: [{ id: 'p1', verdict: 'mismatch' }] } }
      if (op === 'allowances') return { ok: false, status: 400, error: 'wallet_not_connected' }
      return { ok: true, status: 200, data: {} }
    }),
  }
})
afterEach(() => cleanup())

describe('Fase 8 · front', () => {
  it('recusa mostra o motivo em palavras simples; o código cru fica só no data-code', () => {
    render(<HumanRejectionNote lang="pt" p={{ state: 'rejected', risk: { vetoes: ['order_book_too_thin'] }, simulation: { ok: false, error: 'InvalidAccountForFee' } }} onGuide={() => {}} />)
    const box = screen.getByTestId('vt-p8-rejection')
    expect(box.textContent).toContain('O livro de ofertas está raso demais')
    expect(box.textContent).toContain('Falta saldo de teste')
    expect(box.textContent).not.toContain('order_book_too_thin')
    expect(box.textContent).not.toContain('InvalidAccountForFee')
    expect(box.getAttribute('data-code')).toContain('order_book_too_thin')
  })
  it('guia: carteira ligada sem saldo de teste → "falta SOL/ETH de teste para a taxa" + faucet', async () => {
    const status = { chains: [{ key: 'stellar-testnet', enabled: false }], wallets: { solana: { address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM' }, evm: null } }
    render(<WalletGuideCard lang="pt" status={status} balances={{ 'solana-devnet': [{ symbol: 'SOL', baseUnits: '0', decimals: 9 }] }} />)
    expect(screen.getByText(GUIDE_UI.pt.title)).toBeTruthy()
    expect(screen.getByTestId('vt-p8-needs-funds').textContent).toBe(GUIDE_UI.pt.needsFunds)
    expect(screen.queryByTestId('vt-p8-guide-stellar-testnet')).toBeNull() // Stellar desligada não aparece
    expect(screen.getByText('faucet.solana.com').getAttribute('href')).toBe('https://faucet.solana.com')
    expect(document.body.innerHTML).not.toMatch(/<input[^>]*(seed|private|chave)/i)
  })
  it('histórico unificado: linha com recibo e "Conferir na rede" mostra o que não bate', async () => {
    render(<UnifiedHistoryTab lang="pt" />)
    await waitFor(() => expect(screen.getAllByTestId('vt-p8-row')).toHaveLength(1))
    fireEvent.click(screen.getByText(TRADE_P8_UI.pt.unified.check))
    await waitFor(() => expect(screen.getByText(TRADE_P8_UI.pt.verdict.mismatch)).toBeTruthy())
  })
  it('permissões sem carteira: mensagem clara', async () => {
    render(<PermissionsTab lang="en" />)
    fireEvent.click(screen.getByText(TRADE_P8_UI.en.perms.scan))
    await waitFor(() => expect(screen.getByTestId('vt-p8-perm-msg').textContent).toBe(TRADE_P8_UI.en.perms.noWallet))
  })
})

# Busca na web do Vibe Code (Vertal)

Antes de gerar código, quando o pedido cita uma API, biblioteca ou serviço, o `vibe-code-agent`
faz 1–2 buscas (DuckDuckGo + Jina Reader, caminho grátis do Vertal Chat) e lê até 2 páginas de
documentação. Até ~3 mil caracteres entram como **dados** numa mensagem separada (nunca no prompt
de sistema). Passo no chat: "Pesquisando documentação (Vertal)". Orçamento de 9 s, fallback silencioso.

Código: `supabase/functions/_shared/vibeWebDocs.ts` (puro) e `vibeWebDocsStore.ts` (rede).
Testes: `src/test/vibe-web-docs.test.ts`, `src/test/vibe-web-charge.test.ts`.

## Flags (segredo avulso ou chave dentro do `VERTAL_GPU_CONFIG`; o avulso vence)

| Chave | Padrão | O que faz |
|---|---|---|
| `VERTAL_VIBE_WEB_SEARCH_ENABLED` | desligada | Liga a busca. |
| `VERTAL_VIBE_WEB_SEARCH_USER_IDS` | só a conta de teste | Allowlist (ids separados por vírgula, ou `"*"` = todos). |
| `VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED` | desligada | Liga a cobrança da busca. |
| `VERTAL_VIBE_WEB_SEARCH_CREDITS` | `5` | Créditos por pedido com documentação útil (0 desliga a cobrança). |
| `VERTAL_VIBE_WEB_SEARCH_CREDIT_RESERVE` | `4` | Saldo que precisa sobrar para a geração depois da busca. |

## Cobrança (decisão do Laércio, 2026-11-28: 5 créditos pela pesquisa)

- **Uma cobrança por pedido** do Vibe Code em que a busca rodou e trouxe documentação útil
  (≥ 200 caracteres lidos somando as páginas). Não é por página.
- **Não cobra** se a busca falhou, estourou o tempo ou não achou nada; se achou pouco texto, usa
  como referência mas não cobra.
- **Mesmo débito do Vibe Code em produção**: RPC `execute_atomic_credit_deduction`
  (categoria `vibe_code_agent`, motivo `vibe_code_agent:web_search`). Não depende da cobrança v2.
- **Idempotência**: chave `vibe-web-<user>-<hash do pedido>-<janela de 10 min>`. Antes de cobrar,
  procura a chave da janela atual e da anterior em `credit_transactions`; se existir, reaproveita
  sem cobrar ("já cobrados"). Dois retries simultâneos: o RPC devolve `replayed` pela mesma chave.
  O texto do pedido não vai na chave (só o hash).
- **Saldo insuficiente** (menor que preço + reserva, ou assinatura não encontrada): pula a busca
  antes de qualquer rede, mostra "Busca na web pulada: saldo insuficiente…" e o pedido segue sem
  documentação. Se o saldo acabar na hora do débito, também segue sem a documentação.
- **No chat**: passo "Documentação consultada (Vertal) · 5 créditos" e o evento `credits`
  (`-5 créditos`, saldo depois), o mesmo que o Vibe Code já manda nas outras cobranças.
- O `vibe-code-agent/index.ts` não muda (engine guard intacto): a cobrança vive no
  `vibeWebDocsStore.ts`, chamando o PostgREST com a service role da própria função.

## Para ligar

1. Merge deste PR (deploy automático da função).
2. Em `VERTAL_GPU_CONFIG`: `VERTAL_VIBE_WEB_SEARCH_ENABLED=true`, a allowlist desejada e
   `VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED=true` (opcionalmente `..._CREDITS` / `..._CREDIT_RESERVE`).

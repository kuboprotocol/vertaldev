# Vertal Chain Studio

Cria o projeto completo de uma blockchain/L2/L3 a partir de uma ficha (CHAIN SPEC), com as ferramentas oficiais de cada stack e versões fixadas.

## Stacks
OP Stack L2 (Sepolia, op-reth + op-node), Arbitrum Orbit L2/L3 (Arbitrum Sepolia, Base Sepolia, Sepolia), Avalanche L1 (Subnet-EVM, Fuji), Cosmos SDK (Ignite, IBC), Polkadot SDK (parachain, Paseo) e devnet EVM (Anvil).

## Onde aparece
- **Vertal Chat**: ferramenta `chain_studio` (`open` abre `/chain-studio`; `status`). Com a ficha completa o chat manda `vibe_code start` com a ficha.
- **/chain-studio**: tela guiada (stack, nome, chain ID conferido ao vivo no chainid.network, camada/liquidação, token, contratos) → "Criar no Vibe Code" cria um projeto novo e envia a ficha uma vez.
- **Vibe Code**: com a ficha no pedido, o `vibe-code-agent` grava o blueprint determinístico (o modelo só escreve `docs/OVERVIEW.md`). Projeto com `chain-studio.json` ganha a aba **Rede**: status do RPC, explorer, adicionar à MetaMask e deploy dos contratos padrão com a carteira do usuário.

## Regras fixas
- Nada de chave privada guardada pelo Vertal; quem assina é a carteira do usuário (EIP-1193).
- Deploy só em testnets conhecidas ou na própria rede do usuário; mainnet bloqueada no código (`deployAllowed`).
- O Vertal não hospeda nós nem paga RPC. Rodar a rede pública é por conta do dono.

## Flag (VERTAL_GPU_CONFIG)
- `VERTAL_CHAIN_STUDIO_ENABLED=true` liga; `VERTAL_CHAIN_STUDIO_USER_IDS` = ids (vazio = só a conta do Laércio; `*` = todos, decisão dele).
- Desligada: prompt e arquivos do Vibe Code ficam iguais; `chain_studio` no creative-router responde 404; a tela mostra 404 e a aba não aparece.

## Arquivos
- Contratos: `templates/chain-studio/contracts` (Foundry, OpenZeppelin v5.7.0; testes + Slither).
- Gerados: `node scripts/chain-studio-templates.mjs` (templates) e `--artifacts templates/chain-studio/contracts/out` (ABI + bytecode). CI: `.github/workflows/chain-studio.yml` (`--check`).
- Servidor: `supabase/functions/_shared/chainStudio/*`. Navegador: `src/lib/chainStudio/*`, `src/pages/ChainStudioPage.tsx`, `src/components/vibe-code/ChainStudioPanel.tsx`.

## Fora do escopo (decisões do dono)
Abrir para todos; RPC/nós hospedados; mainnet; aplicar `op-deployer apply` / Orbit `createRollup` na Sepolia (precisa de carteira com ETH de teste do dono).

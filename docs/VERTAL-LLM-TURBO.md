# VERTAL LLM Turbo (11/12/2026)

Melhorias nas LLMs da Vertal AI / VERTAL Code AI **sem aumentar o custo**. Tudo é aditivo e começa
**desligado**: nada muda até alguém mexer no `VERTAL_GPU_CONFIG` (ou apontar a GPU para o app novo).

## 1. GPU própria "next" (app Modal paralelo `vertal-llm-next`)

Arquivo: `infra/vertal-gpu-modal/vertal_llm_next.py`. O `vertal_llm.py` de produção não foi tocado.

| | Produção hoje (`vertal-llm`) | Next (`vertal-llm-next`) |
|---|---|---|
| Modelo | Qwen2.5-Coder-14B-Instruct-AWQ | Qwen3-Coder-30B-A3B-Instruct (AWQ 4 bits, QuantTrio, rev `c58857a7`), Apache-2.0, MoE com ~3B ativos |
| GPU | A10G, 1 contêiner, escala a zero | A10G, 1 contêiner, escala a zero (igual) |
| Partida a frio | ~50–60 s (medido 26/11 e 08/12) | **9,3 s e 13,2 s** (snapshot de memória CPU+GPU do Modal, vLLM em sleep mode) |
| Ocioso antes de desligar | 120 s | 60 s |
| Geração (1 pedido) | 48,8 tok/s | **112–123 tok/s** |
| 1º token quente | ~0,04 s local / ~0,3 s pela internet | 0,05 s local / 0,28 s pela internet |
| Prompt de 7 000 tokens | — | 3,0 s no total (resposta de 119 tokens) |
| Agente (8 tarefas no formato JSON real do VERTAL Code AI) | 5/8, 2 com erro de sintaxe | **6/8, 0 erro de sintaxe** |
| HumanEval (25 problemas, greedy) | 22/25 | **23/25** |

- O 1º boot depois de cada `modal deploy` cria o snapshot (~3 min, uma vez só).
- O modelo novo escreve respostas mais completas (≈3× mais texto nas tarefas de agente): com GPU quente,
  um turno de agente leva ~37% mais segundos de GPU, mas a economia de partida a frio + ociosidade é maior
  (a maior parte do gasto do `vertal-llm` em dezembro foi subir e esperar, não gerar).
- Especulação n-gram foi testada e **ficou desligada**: deixou 13% mais lento (112 → 98 tok/s).
- Segurança: um proxy na porta pública só deixa passar `/v1/chat/completions`, `/v1/models` e `/health` com
  Bearer; as rotas de desenvolvimento do vLLM (`/sleep`, `/wake_up`…) ficam em 127.0.0.1 (testado: 401 sem
  token, 404 em `/sleep`).
- Mesmo segredo Modal (`vertal-gpu-auth`), mesmo nome servido (`vertal-coder-gpu`): o roteador não muda.

Custo estimado (A10G US$0,99/h):

| Cenário | Hoje | Next |
|---|---|---|
| Pedido isolado que acorda a GPU (subir + gerar 500 tok + ocioso) | ~186 s ≈ US$0,051 → **US$51 / 1 000** | ~76 s ≈ US$0,021 → **US$21 / 1 000** |
| GPU quente, 500 tokens de saída | ~10,7 s ≈ **US$2,95 / 1 000** | ~4,8 s ≈ **US$1,31 / 1 000** |

### Ligar / voltar
- Ligar: `VERTAL_GPU_CONFIG.VERTAL_OLLAMA_URL_2 = "https://kuboprotocol--vertal-llm-next-serve-serve.us-east.modal.run"`
  e `VERTAL_CODE_AI_OWN_HEALTH_WINDOW_S = "50"` (o app novo desliga após 60 s ocioso). Token e modelo ficam iguais.
- Voltar: `VERTAL_OLLAMA_URL_2 = "https://kuboprotocol--vertal-llm-serve.us-east.modal.run"` e remover
  `VERTAL_CODE_AI_OWN_HEALTH_WINDOW_S`. Sem deploy.
- Trocar o modelo do app next (ex.: manter o 14B só com snapshot): `VERTAL_LLM_NEXT_MODEL=Qwen/Qwen2.5-Coder-14B-Instruct-AWQ VERTAL_LLM_NEXT_REVISION=main modal deploy vertal_llm_next.py`.

## 2. `VERTAL_LLM_TURBO` (código, desligado por padrão)

Uma chave JSON dentro do `VERTAL_GPU_CONFIG` (sem segredo novo). Ausente, `{}` ou inválida = desligado.

```json
"VERTAL_LLM_TURBO": {"gpuMinTokens": 3000, "compactHistory": true, "cache": false, "cacheTtlS": 900}
```

| Campo | O que faz | Onde |
|---|---|---|
| `gpuMinTokens` | Pedido com menos de N tokens de entrada **não tenta nem acorda** a GPU própria (sem ping). Vai para VM → Ollama Cloud (plano já pago) → grátis. Hoje cada pedido pequeno da API ou do Code AI com a GPU fria acordava a GPU (~1–3 min de A10G) mesmo quando quem respondia era o Ollama Cloud. | `chainRunner.ts` (Code AI) e `apiStream.ts` (Vertal AI API) |
| `compactHistory` | Nas respostas antigas do agente (todas menos as 2 últimas), o conteúdo de `write_file` já aplicado vira um marcador; JSON continua válido; sistema/usuário/erros do verificador nunca mudam. Menos tokens por turno (teste: −25% ou mais em 3 turnos). | `chainRunner.ts` |
| `cache` / `cacheTtlS` | Cache de resposta exata (mesmas mensagens, json, maxTokens, esforço e cadeia) na tabela **já existente** `ai_gateway_cache` (`task_kind = vca_resp_cache`, chave SHA-256, sem migração). Acerto = custo zero, rótulo "Vertal Cache", classe `free` (não cobra GPU). | `chainRunner.ts` + `vertal-code-ai/index.ts` |

Rollback: remover `VERTAL_LLM_TURBO` do `VERTAL_GPU_CONFIG`.

Testes: `src/test/vertal-llm-turbo.test.ts` (desligado = mesma cadeia e nenhuma leitura de cache; GPU
pulada só quando ligado; compactação não muta a entrada; cache com acerto sem chamar modelo; cache fora do ar
não derruba; travas de custo/segurança do app Modal next).

## 3. Outras medições (sem código)
- Ollama Cloud (plano Pro): nas 8 tarefas de agente, `kimi-k2.7-code` 7/8 (p50 ~4 s), `kimi-k3` 8/8
  (p50 ~5 s), `glm-5.4` 8/8 (mais lento, até 15,6 s), `minimax-m3` 8/8 (p50 ~4 s), `deepseek-v4.1-flash` 8/8
  (p50 ~1,9 s). Trocar = `VERTAL_OLLAMA_CLOUD_CODE_MODEL`; consumo de créditos de cada modelo não foi medido.
- VM CPU (`vertal-coder` 1.5B): em 12/12 ~02:00 UTC a VM estava com carga 6–9 em 4 vCPU e o 1.5B gerou só
  1,6–1,7 tok/s. O teste do `qwen3.5:2b` foi interrompido para não pesar na produção (modelo removido).

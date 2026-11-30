# Vibe Code rápido (VERTAL_VIBE_FAST)

Objetivo: app novo pedido pelo Vertal Chat (ou direto no Vibe Code) pronto em menos de ~90 s, com a mesma
qualidade (5+ arquivos que abrem com `npm install && npm run dev`, IA pelo conector Vertal AI, sem nome de motor).

## Medição de antes (30/11/2026, conta do Laércio, vibe-code-agent v199)

Pedido: "cria um app de lista de tarefas com IA" no Vertal Chat → Vibe Code. Total **277,7 s**.
Fonte: `ai_gateway_runs` + passos gravados em `vibe_messages` (conversa 2e8a9f2d…).

| Passo | Tempo | Detalhe |
|---|---|---|
| Preparo (memória, histórico, conectores, guias, roteamento) | ~12 s | prompt de ~6.900 tokens |
| Chamada 1 (tier flash) | 77,1 s | modelo de raciocínio, 18.000 tokens de saída = teto (6.000 + 12.000 de folga para raciocínio) → JSON cortado |
| Chamada 2 (retry no tier pro, `callWithTierFallback`) | 75,8 s | de novo 18.000 tokens, cortada |
| Chamada 3 ("responda de novo", `parseRetried`) | 112,8 s | de novo 18.000 tokens, cortada; o JSON fechado à força virou a entrega |
| Diffs/gravação | ~1 s | |

96% do tempo foi o motor de raciocínio gerando o app inteiro numa só resposta e batendo no teto 3 vezes.
Pior: a entrega tinha só configs + `src/main.tsx` + os 2 arquivos do conector Vertal AI ("9 arquivos"),
**sem `src/App.tsx`** — o app não abria. A rodada das 16:04 (flag v2 desligada) levou 83 s com 1 chamada
de 18.000 tokens que por sorte fechou.

## O que muda (só com a flag, só para app novo = projeto sem arquivos e sem app do chat como base)

1. **Plano curto** (1 chamada, até 2.000 tokens): lista de arquivos (5–14) com tamanho s/m/l + um
   *contrato* compartilhado (tipos, exports, props, chaves de storage, tokens do tema, como chamar a IA).
2. **Arquivos em grupos paralelos** (até 5 de uma vez): configs juntas; o resto empacotado por peso
   (s=1, m=2, l=4, máx. 4 por grupo). Cada grupo bem abaixo do teto de saída, então não corta.
3. **Motor sem raciocínio** para o volume de código (DeepSeek oficial `deepseek-chat`, thinking desligado
   pelo `deepseekCompat`); os modelos do roteador continuam de reserva se ele falhar.
4. **Arquivo que faltou ou cortou → 1 chamada só para ele.** Nunca refaz o app inteiro.
5. **Auto-revisão** (lint + bloqueadores de design): corrige só o arquivo com problema, em paralelo, 1 rodada.
6. **Marca branca nos passos**: "Modelo escolhido: …" vira "Estimativa: N crédito(s)"; detalhes com
   motor/fornecedor viram "Motor Vertal" (vale também para o caminho antigo, para quem está na flag).
7. **Progresso ao vivo**: "Planejando o app", "Gerando src/App.tsx…", "Gerado …" a cada grupo.
8. Plano inutilizável, pergunta ao usuário, motor fora ou metade dos arquivos faltando → **o loop antigo
   roda como antes** (rede de segurança). "Parar" continua parando.

Não muda: prompt (Hallmark, Karpathy, Vertal AI, memória, conectores entram igual — o prefixo repetido
das chamadas paralelas é barato), cobrança (mesma estimativa), arquivos determinísticos (Vertal AI,
SniperPay, Login Vertal), diffs/preview/apply, pedidos em projeto existente (loop normal).

Busca na web do Vibe Code: segue atrás de `VERTAL_VIBE_WEB_SEARCH_ENABLED` (desligada), não entra no tempo.

## Re-teste ao vivo com a flag (30/11, conta do Laércio) e ajustes (#374)

| Rodada | Tempo | O que houve |
|---|---|---|
| 1 | ~306–322 s | o plano bateu no teto de 2.000 tokens (2.000/2.000) → plano cortado → caiu no loop antigo (3 chamadas cortadas de novo) |
| 2 | **~37 s** | plano 9,6 s + 6 grupos em paralelo (2,9–11,0 s) + 2 correções (6,6–6,9 s); 16 arquivos, auditoria 100/100, sem nome de motor. Mas `src/App.tsx` importava 4 componentes fora do plano → não compilava |

Ajustes:
- plano com teto de 4.000 tokens e contrato até 2.000 caracteres; plano cortado ganha **uma** nova tentativa mais curta
  (máx. 10 arquivos) antes de qualquer fallback;
- prompt de cada grupo: "importe SÓ arquivos da lista";
- depois dos grupos, `unresolvedImports` acha import relativo (`./`, `../`, `@/`) para arquivo que não existe e gera
  esses arquivos numa rodada paralela (até 8), seguindo o uso real no arquivo que importa; o log
  `[vibe-fast] ok` traz `dangling` (o que ainda ficou sem arquivo).

### Re-teste 30/11 (3): `./components/AiPanel` sem arquivo

Um build ao vivo terminou com `App.tsx` importando `./components/AiPanel`, mas o arquivo nunca foi gerado: a rodada
de imports chamou o motor e a resposta foi descartada porque o caminho não batia exatamente. Agora:

- **caminho "quase igual" é aceito** (`collectGroupFiles` / `sameImportTarget`): mesma coisa módulo extensão
  (`.ts/.tsx/.js/.jsx`), caixa, prefixo `src/` e `pasta/index.*`. Gravado no caminho esperado (ou em
  `<esperado>/index.tsx` quando veio como pasta, para os imports relativos do arquivo continuarem certos). Pedido de
  1 arquivo que volta com 1 arquivo de mesma folha em outra pasta também é aceito;
- **import com caixa diferente de um arquivo que já existe** (`aiPanel.tsx`): o import é corrigido no importador,
  sem chamar o motor (`rewriteImportSpec`);
- **até 2 rodadas** de imports (`FAST_IMPORT_ROUNDS`);
- **ainda faltando: versão mínima que compila** (`fastStubFile`) com os exports que o importador usa (default,
  nomeados, `type`, hooks), passo visível "Criada versão mínima…" e log `[vibe-fast] stub [...]`. Máximo
  `FAST_MAX_STUBS` (6) no app;
- **checagem final**: depois da auto-revisão, nenhum import local pode ficar sem arquivo; se ficar, o caminho
  rápido devolve `fast_imports_unresolved` e o **caminho antigo** roda.

### Falso positivo "delimitador ']' sem par" em `src/lib/ai.ts`

Era o verificador: ele lia regex literal como código (`/[\[{]/`) e um ``` ` ``` dentro de regex
(`/```(?:json)?…```/`) como início de template string. O caminho rápido usa agora `fastLint`: o mesmo lint, mas um
aviso de delimitador só fica se `fastDelimiterProblem` (regex literal, `${…}` aninhado, apóstrofo em texto JSX)
também achar o problema. Erros reais continuam pegos. O lint do loop antigo (`vibeAgentCore.ts`) não foi alterado
(regra "não mexer no motor"); dá para trocar lá também com o OK do Laércio.

## Flags (dentro de `VERTAL_GPU_CONFIG`; o projeto está acima do limite de 100 secrets)

| Chave | Valor | Efeito |
|---|---|---|
| `VERTAL_VIBE_FAST_ENABLED` | `"true"` | liga; sem valor = desligada para todos (byte a byte como antes) |
| `VERTAL_VIBE_FAST_USER_IDS` | vazio | só a conta do Laércio (5441b397…); `"*"` = todos (só com o OK dele) |
| `VERTAL_VIBE_FAST_MODEL` | `deepseek-chat` | motor sem raciocínio (DeepSeek oficial) |
| `VERTAL_VIBE_FAST_CONCURRENCY` | `5` | chamadas em paralelo (1–8) |

Rollback: tirar `VERTAL_VIBE_FAST_ENABLED` (ou `"false"`) do `VERTAL_GPU_CONFIG`. Sem deploy.

## Código

- `supabase/functions/_shared/vibeFastBuild.ts` — puro: flag, prompts, plano, grupos, orquestração
  (`runVibeFastBuild`, com o motor injetado) e marca branca (`vibeFastScrubStep`).
- `supabase/functions/vibe-code-agent/index.ts` — 11 linhas novas marcadas `VIBE_FAST`, nenhuma linha
  existente alterada (engine guard: `vibeFastAllow` em `scripts/vertal-code-ai/engine-guard.mjs`).
- Testes: `src/test/vibe-fast-build.test.ts` (regressões: resposta cortada refaz só o arquivo que faltou,
  App.tsx sempre entra, fallback, "Parar", marca branca, guarda do motor).

## Logs

Cada build rápido escreve `[vibe-fast] ok {"plan":…,"files":…,"missing":…,"repair":…,"total":…,"calls":…}`
(ou `[vibe-fast] fallback after …`) nos logs da edge function, e cada chamada fica em `ai_gateway_runs`
com `provider = "vibe-fast"`.

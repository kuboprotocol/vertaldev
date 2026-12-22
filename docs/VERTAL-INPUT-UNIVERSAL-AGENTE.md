# Input Universal como ferramenta do agente da Vertal AI

Marcador no código: `UNIVERSAL_INPUT_AGENT`. Pedido do Laércio em 22/12/2026: "Pegue o Input Universal e coloque
dentro do Vertal Chat e do Vibe Code. Ele será uma ferramenta de uso do agente da VERTAL AI (...) sem esquecer das
skills dele. Tudo sincronizado e funcionando sem conflitos."

## O que muda para o cliente

Nada na tela. O agente passa a entender o pedido do mesmo jeito que o Input Universal do Painel Criativo e responde
com as ações certas: "3 stories e uma música para minha padaria" vira 3 artes no formato story e a música, com o
mesmo conceito; o que ainda não tem conector (transcrição de áudio) não é prometido; o que a equipe desligou em
`/admin/conectores` não é usado.

## Como funciona

```
pedido do cliente
  → interpret()            (o mesmo da tela: supabase/functions/_shared/universalInput/interpret.ts)
  → universalAgentPlan()   capacidade → ação exata da ferramenta naquela superfície (Chat ou Vibe Code)
  → ajustes da admin       vertal_universal_settings (conector ou agente desligado), cache de 1 minuto
  → skills do pedido       catálogo (VERTAL_SKILLS_CATALOG), método aprendido (VERTAL_SKILLS_MOTOR) e
                           skills do Vertal Notebook (NOTEBOOK_SKILLS), ligadas ao passo em que ajudam
  → mensagem de DADOS      "[INPUT UNIVERSAL …]" na janela do modelo, separada do system prompt
```

- **Vertal Chat** (`creative-router`): a mensagem entra só na primeira rodada do turno (com resultados de ferramenta
  já na mesa, não entra, para não repetir ações). Cada passo traz a ação JSON exata (`design` com formato e nível,
  `music` com instrumental, `spreadsheet`, `slides`, `ebook` com capítulos, `download` com o link, `cad`, `figcraft`,
  `app`/`vibe_code`…).
- **Vibe Code** (`vibe-code-agent`): diz o que vira código, o que vira recurso dentro do app que está sendo construído
  e o que não é código (o Vertal Chat faz; o agente diz isso numa frase, sem prometer).
- **Skills sincronizadas**: o Input Universal não escolhe skills de novo; ele usa as que o catálogo, o motor e o
  Notebook já escolheram e diz em qual passo cada uma ajuda. A ferramenta executa, a skill orienta a qualidade.
  Nome de skill nunca aparece para o cliente (o motor já limpa a resposta com `scrubSkillNames`).
- **Sem conflitos**: o Input Universal não muda preços, cobrança, confirmações, persona nem segurança; quando um guia
  aponta outra ferramenta, vale a ação do Input Universal (é a que existe neste app). Pedido que é só conversa ou
  texto (ou, no Vibe Code, só o próprio app) não ganha mensagem: o agente fica exatamente como antes.
- **Uma fonte só**: `src/lib/universalInput/interpret.ts` e os tipos puros re-exportam os arquivos de
  `supabase/functions/_shared/universalInput/`. O teste confere que todo conector da tela tem rota no agente e
  vice-versa.

## Liga e desliga (Supabase → Edge Functions → Secrets)

| Variável | Padrão | Efeito |
|---|---|---|
| `VERTAL_UNIVERSAL_INPUT_AGENT` | ligado | `off`, `false` ou `0` desliga sem deploy |
| `VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS` | vazio = todos | lista de ids separada por vírgula limita a esses usuários |

Nenhum segredo novo é obrigatório e nenhuma tabela nova: a tabela `vertal_universal_settings` já existe (migração
`20261217230000`).

## Arquivos

- `supabase/functions/_shared/universalInput/types.ts`, `interpret.ts`: tipos e intérprete compartilhados.
- `supabase/functions/_shared/universalInput/agentTool.ts`: rotas por capacidade, plano, skills e mensagem (puro).
- `supabase/functions/_shared/universalInput/server.ts`: flag, allowlist e ajustes da admin.
- `creative-router/index.ts` e `vibe-code-agent/index.ts`: 3 linhas novas cada, marcadas `UNIVERSAL_INPUT_AGENT`
  (engine guard: `universalInputAgentAllow`).
- Testes: `src/test/universal-input-agent.test.ts`.

## Correção junto

"baixar o vídeo" caía em "vídeo curto" porque o termo curto "vídeo" vinha antes na lista. A regra de download agora
vem antes da de vídeo (vale para a tela e para o agente).

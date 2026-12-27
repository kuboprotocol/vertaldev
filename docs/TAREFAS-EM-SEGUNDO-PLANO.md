# Tarefas em segundo plano (BG_TASKS)

Pedido do Laércio (26/12/2026): no Vertal Chat e no Vibe Code, sair da tela (outra conversa, outro projeto, outro
app, celular bloqueado) fazia o trabalho parar, e era preciso escrever "continue". Agora o trabalho segue no
servidor, dá para pedir outra coisa enquanto isso, a tela mostra o andamento ao voltar e o push avisa.

**Desligado por padrão.** Nada muda para ninguém até a flag ser ligada.

## Por que parava

| Onde | Causa |
|---|---|
| Vertal Chat | O laço do agente (pergunta ao modelo → ações → nova rodada) roda **dentro do navegador** (`src/hooks/useVertalChat.ts`). Tela fechada, app no fundo ou outra conversa = laço parado. |
| Vibe Code | O pedido roda no servidor, mas a queda da conexão era tratada como **"Parar"** (`req.signal.aborted`), e sem `EdgeRuntime.waitUntil` a função podia ser encerrada junto com a conexão. |

## Como funciona agora (com a flag)

### Vertal Chat
1. A pessoa sai da tela no meio de um pedido (aba escondida, `pagehide`, outra conversa, nova conversa, sai da página).
2. O navegador entrega ao servidor o estado do pedido: histórico, respostas e resultados das ferramentas até ali
   (`creative-router`, `tool: "bg_task"`, `op: "start"`). Nunca vai chave nem token no corpo.
3. O servidor segue as rodadas sozinho (`_shared/bgTasks/server.ts`): cada passo chama o mesmo `agent_chat` do
   navegador, **com os mesmos créditos e limites de sempre**, usando o JWT da própria pessoa só no cabeçalho
   (nunca gravado). Detector de laço e teto de passos do LONG_RUN valem aqui também (teto: 300 passos ou 3 h).
4. Ferramentas que rodam no servidor: busca na web, leitura de página, memória (listar), clima de uma cidade e
   e-book por páginas (acompanha o trabalho do `creative-ebook` até 50 min).
5. Ferramentas que precisam do aparelho (painéis, aprovações, navegador, envios, pagamentos, apps, imagens…): a
   tarefa espera e o push avisa **"Vertal Chat: preciso de você"**. Ao voltar, o cartão mostra **Continuar aqui**:
   o aparelho faz essas ações (com as aprovações de sempre) e devolve o resultado ao servidor, que continua.
6. No fim, a resposta é gravada na conversa (com o e-book, se houve) e o push avisa **"Vertal Chat: pronto"**.
7. O token da sessão vale ~1 h. Se vencer no meio, a tarefa espera e segue sozinha quando a pessoa abrir o Vertal.

Fica no aparelho como antes: o **modo plano** (tarefas em etapas do motor do Vibe Code dentro do chat).

### Vibe Code
- Sair da tela não é mais "Parar": o pedido termina no servidor (`waitUntil` + ping) e grava a conversa.
- **Parar** vira um pedido explícito (`op: "stop"` → `agent_runs.stop_requested`), conferido entre as voltas.
- Ao voltar, o cartão mostra que o pedido continua no servidor; quando termina, a conversa recarrega.
- **Executar todas**: se a pessoa saiu, o servidor segue a próxima tarefa do plano sozinho (até 20), parando em
  erro, em aprovação pendente ou no "Parar".
- O push avisa **"Vibe Code: pronto"** (ou "não consegui terminar") só para quem saiu da tela.

## Push

Usa o push do Vertal Dev (WEB_PUSH, PR #694), tipo **Tarefas do Vertal Chat** (a pessoa liga/desliga em Perfil →
Notificações no celular). O aviso abre a conversa certa (`/creative/chat?conversa=<id>` ou `/vibe-code?conversation=<id>`).

## Ligar (administrador)

Na tabela `public.vertal_flags`:

```sql
insert into public.vertal_flags (name, value) values
  ('VERTAL_BG_TASKS', 'on'),
  ('VERTAL_BG_TASKS_USER_IDS', '<uuid da conta>')   -- vários separados por vírgula; '*' = todos
on conflict (name) do update set value = excluded.value;
```

Desligar: `update public.vertal_flags set value = 'off' where name = 'VERTAL_BG_TASKS';` (as funções leem a tabela a
cada 30 s; o navegador relê a cada 5 min). Com a flag desligada, tudo volta a ser como antes.

## Peças

- `supabase/migrations/20261227080000_agent_runs.sql` — tabela `agent_runs` (a pessoa só lê as próprias linhas) e
  `agent_run_claim` (um passo por vez por tarefa).
- `supabase/functions/_shared/bgTasks/core.ts` — lógica pura (flag, onde cada ação roda, estado, rodadas, aviso).
- `supabase/functions/_shared/bgTasks/server.ts` — rotas `status/start/step/resume/stop/seen` e o passo do chat;
  registro, "Parar" e fim do pedido do Vibe Code.
- `creative-router/index.ts` e `vibe-code-agent/index.ts` — só linhas novas marcadas `BG_TASKS` (engine guard).
- `src/lib/bgTasks/*`, `src/components/bg-tasks/BgRunBanner.tsx` — entrega ao sair, acompanhamento e cartão.
- Testes: `src/test/bg-tasks.test.ts`.

## Limites conhecidos

- Ações que só o aparelho faz não rodam com a tela fechada: a tarefa espera e avisa.
- O app nativo de Android não recebe o push web (precisa do Firebase); recebe ao abrir o site.
- Uma tarefa ativa por conversa. Se a pessoa mandar outra mensagem na mesma conversa enquanto a tarefa roda, as duas
  respostas aparecem na conversa.

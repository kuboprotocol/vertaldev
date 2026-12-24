# Automações do negócio no Vertal Chat (NEGOCIO_AUTOMACOES)

Pedido de 24/12/2026: as 6 automações escolhidas. Tudo por API oficial; nada de robô em navegador
(WhatsApp Web, Instagram, Facebook e X proíbem e bloqueiam a conta).

| # | Automação | Como funciona | Onde liga |
|---|---|---|---|
| 1 | Resposta automática | Mensagem nova no WhatsApp ou Telegram → a IA responde com as informações do negócio que o dono escreveu. Limite por dia (padrão 30, conta no banco, vira à meia-noite do fuso), 1 crédito por resposta, para se o contato manda mais de 20 mensagens por hora, se pede "parar" ou "atendente". WhatsApp: só dentro da janela de 24 h (a resposta sai logo depois da mensagem do cliente). | Conectores → WhatsApp → Automações |
| 2 | Contatos na Planilha | Primeiro contato de alguém → linha na planilha escolhida (Data, Canal, Nome, Contato, Primeira mensagem) pelo app Google Sheets do Vertal Fluxos (ação `createSpreadsheetRow`). Texto que começa com = + - @ entra como texto. | Mesma tela (precisa do Google Sheets conectado) |
| 3 | Pedidos de horário | Com a resposta automática ligada: cliente pede dia e hora → a IA responde que vai confirmar e o pedido fica pendente (futuro, até 90 dias). O dono recebe aviso no Vertal Chat e confirma ou recusa na tela: confirmar cria o evento no Google Agenda (se o Gmail conectado tem escopo de agenda) ou na agenda do Vertal, e o cliente recebe o aviso. | Mesma tela |
| 4 | Resumo diário | Tarefa do Agendador do Vertal Chat. As tarefas agendadas ganharam a ferramenta `channel_inbox` (mensagens do WhatsApp e Telegram do próprio usuário, até 72 h) além de `gmail_search`. O dono pede no chat: "Todo dia às 8h, me mande um resumo do que chegou no WhatsApp, no Telegram e no meu e-mail". | Vertal Chat (Agendador) |
| 5 | Bot do Telegram | O dono cria o bot no @BotFather e cola o token. O Vertal confere (`getMe`), registra o webhook (`setWebhook` com segredo derivado) e guarda o token criptografado. Só conversas privadas. Mensagens entram na mesma caixa e nas automações 1 a 4. | Mesma tela |
| 6 | Instagram e Facebook | Pela Graph API oficial no Vertal Fluxos: publicar pela ferramenta `social`, mensagens do Instagram por `fluxos` (`listConversations`, `conversationMessages`, `sendMessage`). A tela mostra o estado da conexão. Depende do app da Meta do Vertal aprovado (revisão de `instagram_manage_messages` e páginas). | Conectores → Instagram / Facebook |

O Vertal Chat recebe uma regra com o estado real (o que está ligado, pedidos pendentes, como fazer o resumo, estado do
Instagram/Facebook) quando a conversa fala de automações ou desses canais.

## Ligar (servidor)

1. Migration `20261224080000_negocio_automacoes.sql` (tabelas novas + caixa aceita `telegram` + função do limite diário).
2. Segredos: `VERTAL_AUTOMACOES=on` e `VERTAL_AUTOMACOES_USER_IDS=<uuid>` (vírgulas; `*` = todos). Vazio = ninguém.
   WhatsApp continua precisando de `VERTAL_WHATSAPP_NEGOCIO` (docs/WHATSAPP-NEGOCIO.md). Telegram só precisa desta flag.
3. Funções novas declaradas no `supabase/config.toml` (a integração do Supabase com o GitHub cria; o GitMoon só atualiza):
   `telegram-negocio-webhook` (`verify_jwt = false`).
4. Desligar: apagar `VERTAL_AUTOMACOES`. As respostas automáticas param na hora; o webhook do Telegram responde 404.

## Custos

- Vertal: 1 crédito por resposta automática (IA). Planilha, agenda, Telegram e resumo (sem `fluxos` pago) não cobram.
- Meta (WhatsApp): por mensagem entregue; atendimento grátis até 1.000/mês por número, depois ≈ R$ 0,035 (tabela de terceiros, out/2026).
- Telegram e Google: sem custo.

## Regras da Meta e do Telegram

- WhatsApp: assistente de IA de uso geral é proibido desde 15/01/2026; atendimento de uma empresa aos próprios clientes é permitido.
- Ninguém recebe mensagem sem ter escrito antes (resposta automática só responde; nada de disparo em massa).

## Código

- `supabase/functions/_shared/negocioAutomacoes/core.ts` — puro (flag, validação, decisão, prompt, horário, planilha, Telegram, regra do chat).
- `supabase/functions/_shared/negocioAutomacoes/server.ts` — o que roda quando chega mensagem; Telegram; pedidos de horário.
- `supabase/functions/_shared/negocioAutomacoes/edge.ts` — regra do chat (leve, importada pelo creative-router).
- `supabase/functions/telegram-negocio-webhook`, `whatsapp-negocio-webhook`, `whatsapp-negocio` (ops `automacoes_*`, `telegram_*`, `booking_decide`).
- `supabase/functions/vertal-chat-scheduler/engine.ts` — ferramenta `channel_inbox` das tarefas agendadas.
- `src/components/connectors/AutomacoesPanel.tsx`, `src/lib/negocioAutomacoes/ui.ts`.
- Testes: `src/lib/negocioAutomacoes/*.test.ts(x)`.

## Ligar sem gastar chave (tabela `vertal_flags`)

O projeto do Supabase aceita no máximo 100 chaves (Edge Function Secrets) e já chegou lá. Por isso os botões de liga e
desliga também podem ficar na tabela `public.vertal_flags` (nome, valor). A chave do Supabase, se existir, vale primeiro;
sem ela, vale a tabela. Só nomes `VERTAL_*` sem cara de segredo (KEY, TOKEN, SECRET, PASSWORD) são lidos do banco.
As funções releem a tabela a cada 30 segundos. Exemplo (SQL Editor, como admin):

```sql
insert into public.vertal_flags (name, value) values
  ('VERTAL_AUTOMACOES', 'on'),
  ('VERTAL_AUTOMACOES_USER_IDS', '<id da conta>'),
  ('VERTAL_WHATSAPP_NEGOCIO', 'on'),
  ('VERTAL_WHATSAPP_NEGOCIO_USER_IDS', '<id da conta>')
on conflict (name) do update set value = excluded.value;
```

Para desligar: `delete from public.vertal_flags where name = 'VERTAL_AUTOMACOES';` (ou valor `off`).

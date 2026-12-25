# Notificação por push do Vertal Dev (WEB_PUSH)

O Vertal avisa a pessoa no celular ou no computador mesmo com o site fechado (Web Push com VAPID, o padrão dos
navegadores). Não precisa de conta no Firebase nem de chave nova no Supabase.

**Desligado por padrão.** Nada muda para ninguém até a flag ser ligada.

## Onde funciona

| Aparelho | Navegador |
|---|---|
| Android | Chrome, Edge, Firefox, Samsung Internet |
| Computador | Chrome, Edge, Firefox, Safari (macOS 13+) |
| iPhone / iPad | Só com o Vertal adicionado à Tela de Início (Compartilhar → Adicionar à Tela de Início), iOS/iPadOS 16.4 ou mais novo |

O app nativo de Android (Capacitor) **não** recebe por aqui: lá o push precisa do Firebase Cloud Messaging (conta e
`google-services.json`), que fica para depois. O app nativo de iPhone continua com o APNs que já existia
(`supabase/functions/_shared/apns.ts`).

## O que avisa

| Tipo (liga/desliga na tela) | Quando | De onde |
|---|---|---|
| Lembretes e compromissos | Na hora marcada | `vertal-chat-scheduler/engine.ts` (lembrete e compromisso) |
| Tarefas agendadas do Vertal Chat | Tarefa terminou, falhou de vez, ou o gatilho de e-mail agiu | `vertal-chat-scheduler/engine.ts` |
| Mensagens do WhatsApp e Telegram | Mensagem nova no número/bot do cliente; pedido de horário | `whatsapp-negocio-webhook`, `telegram-negocio-webhook`, `_shared/negocioAutomacoes/server.ts` |
| Builds e publicações | Build nativo terminou (pronto ou falhou) | `cloud-sessions` |

"Rodar agora" no Agendador não avisa (a pessoa está na tela). O texto das mensagens do WhatsApp/Telegram **só** aparece
no aviso se a pessoa ligar "Mostrar o texto das mensagens" (o aviso aparece na tela bloqueada). No gatilho de e-mail, o
aviso mostra só o título da tarefa e a classificação, nunca o texto do e-mail.

## Como a pessoa liga

1. vertal.dev → foto do perfil → **Notificações no celular** (ou direto em `/profile#notificacoes`).
2. **Ligar neste aparelho** → o navegador pergunta "Permitir notificações?" → **Permitir**.
3. **Mandar um aviso de teste** para conferir.
4. Escolha quais avisos quer (lembretes, tarefas, mensagens, builds).

Se o navegador já bloqueou: no Chrome do Android, toque no cadeado ao lado do endereço → Permissões → Notificações →
Permitir.

## Ligar (administrador)

Na tabela `public.vertal_flags` (o projeto está no limite de 100 chaves do Supabase):

```sql
insert into public.vertal_flags (name, value) values
  ('VERTAL_WEB_PUSH', 'on'),
  ('VERTAL_WEB_PUSH_USER_IDS', '<uuid da conta>')   -- vários separados por vírgula; '*' = todos
on conflict (name) do update set value = excluded.value;
```

Desligar: `update public.vertal_flags set value = 'off' where name = 'VERTAL_WEB_PUSH';` (as funções leem a tabela a
cada 30 s). Com a flag desligada a tela some e nenhum aviso sai; os aparelhos gravados ficam e voltam a receber quando
ligar de novo.

## Chave VAPID

Sem chave nova: o servidor **deriva** a chave VAPID (HKDF-SHA256 com rótulo próprio, `vapid-p256-v1`) da
`CONNECTOR_ENC_KEY` que o projeto já tem. A chave privada nunca sai do servidor; a pública vai para o navegador.

Se um dia houver vaga nas chaves do Supabase e quiser uma chave própria, crie as duas (valem primeiro):
`VERTAL_WEB_PUSH_VAPID_PRIVATE_KEY` (o "d" da chave P-256, base64url) e `VERTAL_WEB_PUSH_VAPID_PUBLIC_KEY` (65 bytes,
base64url). Opcional: `VERTAL_WEB_PUSH_VAPID_SUBJECT` (padrão `mailto:contato@vertal.dev`).

Se a `CONNECTOR_ENC_KEY` (ou a chave própria) mudar, a chave pública muda: cada aparelho assina de novo sozinho na
próxima vez que a pessoa abrir o Perfil; até lá, os envios para a chave antiga falham e, depois de 5 falhas, o aparelho
sai da lista.

## Peças

- `supabase/functions/_shared/webPush/core.ts` — lógica pura: flag, preferências, assinatura, mensagem, derivação da
  chave, cifra RFC 8291 (aes128gcm) e JWT VAPID RFC 8292 (ES256), com WebCrypto e sem biblioteca.
- `supabase/functions/_shared/webPush/server.ts` — `notifyUser(admin, userId, mensagem)` e `notifyInbound(...)`.
  Nunca lançam; sem flag, tipo desligado ou nenhum aparelho, não fazem nada. Apagam aparelhos que o serviço de push diz
  que acabaram (404/410) ou que falharam 5 vezes. Cada envio entra em `push_deliveries` (`kind = web_<tipo>`; sem o
  texto de mensagem de cliente).
- `supabase/functions/web-push` — `status`, `subscribe`, `unsubscribe`, `settings`, `test` (JWT obrigatório; declarada
  em `supabase/config.toml` para a integração do Supabase criá-la).
- `supabase/migrations/20261225010000_web_push.sql` — `web_push_subscriptions` (aparelhos, até 10 por conta) e
  `web_push_settings` (preferências). RLS: o navegador só lê e apaga o que é dele; gravar só pela função.
- `public/push-sw.js` — carregado pelo service worker do site (`vite.config.ts` → `workbox.importScripts`): mostra o
  aviso e, no toque, abre um caminho **dentro** do vertal.dev.
- `src/lib/webPush/client.ts` + `src/components/push/PushNotificationsCard.tsx` — tela no Perfil; linha no menu do
  perfil do layout novo (`ProfileSheet.tsx`). As duas só aparecem quando o servidor libera a conta.
- Testes: `src/lib/webPush/core.test.ts`.

## Ainda não faz

- Alarme do Vertal Clock com o site fechado (o despertador roda no navegador; precisaria agendar no servidor).
- Push no app nativo de Android (FCM).
- Aviso quando uma resposta comum do Vertal Chat termina (o chat responde na hora, com a tela aberta).

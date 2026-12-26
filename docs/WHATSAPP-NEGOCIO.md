# WhatsApp Business do cliente no Vertal Chat (WHATSAPP_NEGOCIO)

Pedido de 24/12/2026: o Vertal Chat usar o WhatsApp Business do cliente e fazer automações com ele.

## Por que não pelo WhatsApp Web

Vídeos mostram robôs que entram no WhatsApp Web pelo navegador (whatsapp-web.js, Baileys, extensões, QR Code).
Os termos do WhatsApp proíbem clientes não oficiais e automação; o número é banido, às vezes em horas.
O Vertal Dev é usado por muitos clientes, então esse risco cairia em todos. Por isso o Vertal usa só a
**WhatsApp Business Cloud API oficial da Meta**. O Vertal Chat recebe a regra de nunca automatizar o WhatsApp Web.

O mesmo vale para o X: postar sozinho só pela API oficial (docs/POSTS-AUTOMATICOS-REDES.md), nunca por script no site.

## O que o Vertal Chat faz

| O quê | Como | Desde |
|---|---|---|
| Mandar texto livre pelo número do cliente | `fluxos` → app `whatsapp-cloud`, ação `sendText` (aprovação no cartão) | antes deste PR |
| Mandar template aprovado (para quem não escreveu nas últimas 24 h) | ação `sendTemplate`; lista com a busca `listTemplates` | antes deste PR |
| **Ler o que os clientes mandam** | webhook do número do cliente → caixa do Vertal Chat (`channel_inbox`) | este PR |
| **Responder dentro de 24 h pela caixa** | `channel_send` (aprovação no cartão); janela contada só no número do cliente | este PR |
| Dizer o que falta (token, webhook) e recusar WhatsApp Web | regra no creative-router quando a conversa fala de WhatsApp | este PR |

O webhook só guarda as mensagens. Quem responde é o Vertal Chat, com o "sim" do cliente em cada envio.
Resposta automática sem aprovação fica para uma próxima etapa (com limite diário e custo claro).

## Como ligar (servidor)

1. Aplicar a migration `20261224060000_whatsapp_negocio.sql` (só aditiva: tabela nova + coluna `owner_user_id` anulável).
2. Segredos das edge functions:
   - `VERTAL_WHATSAPP_NEGOCIO=on`
   - `VERTAL_WHATSAPP_NEGOCIO_USER_IDS=<uuid>` (vírgulas; `*` = todos). Vazio = ninguém.
   - `CONNECTOR_ENC_KEY` já existe (criptografa o App Secret e deriva o token de verificação).
3. Desligar: apagar `VERTAL_WHATSAPP_NEGOCIO` (tudo volta a ser como antes, inclusive a caixa do operador).

Sem a flag, `channel-send`, `channel-inbox` e o chat fazem exatamente o que faziam.

## O que o cliente faz na Meta

1. **Conta Meta Business** (business.facebook.com) com os dados da empresa.
2. **App na Meta for Developers** (developers.facebook.com → Meus apps → Criar app → tipo Empresa) e adicionar o produto **WhatsApp**.
3. **Número**: em WhatsApp → Configuração da API, adicionar o número da empresa e verificar por SMS ou ligação.
   O número não pode estar ativo no aplicativo WhatsApp comum ao mesmo tempo (é preciso apagar a conta do app nele,
   ou usar um número novo). Dá para testar antes com o número de teste da Meta.
4. **Token permanente**: Configurações do negócio → Usuários do sistema → criar usuário do sistema (Admin) → gerar token
   com `whatsapp_business_messaging` e `whatsapp_business_management`, dando acesso ao app e à conta do WhatsApp.
5. **Forma de pagamento** na conta do WhatsApp (Gerenciador do WhatsApp → Faturamento). Sem ela, a Meta para de entregar.
6. No Vertal: **Conectores → WhatsApp** → token, ID do número (Phone number ID) e ID da conta (WABA) → Testar → Salvar.
7. Na mesma tela: **Receber mensagens no Vertal Chat** → ID do número + **App Secret** (Configurações do app → Básico).
   O Vertal mostra o **endereço do webhook** e o **token de verificação**.
8. Na Meta: WhatsApp → Configuração → Webhook → Editar → colar os dois → Verificar e salvar → assinar o campo `messages`.

## Custos (da Meta, pagos pelo cliente)

A Meta cobra por mensagem entregue, pela categoria e pelo país de quem recebe. Mensagem que o cliente manda é grátis.
Desde 01/10/2026 mensagens de atendimento passam a ser cobradas depois das 1.000 grátis por número por mês.
Referência para o Brasil (tabela de terceiros, outubro de 2026): marketing ≈ R$ 0,32; utilidade, autenticação e
atendimento ≈ R$ 0,035. Confirmar sempre na tabela oficial: https://developers.facebook.com/docs/whatsapp/pricing

## Regra da Meta para IA

Desde 15/01/2026 a Meta proíbe assistentes de IA de uso geral na API do WhatsApp. Atendimento de uma empresa aos
próprios clientes (o caso aqui) continua permitido. Não usar este recurso para oferecer "um ChatGPT no WhatsApp".

## Código

- `supabase/functions/_shared/whatsappNegocio/core.ts` — puro: flag, token de verificação, filtro por número, regra do chat.
- `supabase/functions/_shared/whatsappNegocio/store.ts` — tabela `whatsapp_negocio_hooks` (App Secret criptografado).
- `supabase/functions/_shared/whatsappNegocio/edge.ts` — quem chama, envio pelo motor (`sendText`), regra de prontidão.
- `supabase/functions/whatsapp-negocio` — status/salvar/remover (tela Conectores).
- `supabase/functions/whatsapp-negocio-webhook` — webhook da Meta (`verify_jwt = false`).
- `supabase/functions/channel-send`, `channel-inbox` — caixa e resposta do próprio número com a flag.
- `src/components/connectors/WhatsAppReceivePanel.tsx` — seção da tela.
- Testes: `src/lib/whatsappNegocio/*.test.ts(x)`.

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

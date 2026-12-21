# Gmail no ecossistema Vertal

Um conector Gmail só (o do Vertal Dev: tabela `gmail_accounts` + funções `gmail-*`) atende o Vertal Chat,
o Picucho, a LOUCA e o MABUX. O usuário conecta o Gmail uma vez em **vertal.dev → Conectores → Gmail**
e todos os apps usam a mesma conta, com a sessão Vertal do usuário. Nenhum OAuth novo.

## Funções (Supabase `sccizjlpwezsgaxkclot`)

| Função | Para quê |
|---|---|
| `gmail-oauth-start` / `gmail-oauth-callback` / `gmail-disconnect` | Conectar e desconectar a conta (só em vertal.dev). |
| `gmail-list-messages` | Buscar (sintaxe do Gmail, `from`, `subject`, paginação). **Novo:** `labels:true` (rótulos) e `waitCode` (esperar o e-mail de confirmação). |
| `gmail-get-thread` | Conversa inteira (texto, HTML, anexos) e leitura de anexo de texto. |
| `gmail-send-message` | Enviar, responder (`threadId` + `inReplyTo`), encaminhar (`forwardOf`) e rascunho (`mode:"draft"`). |
| `gmail-modify-message` | Lido/não lido, arquivar, caixa de entrada, estrela, importante, rótulos (cria o que falta), lixeira e tirar da lixeira. |

Conta do usuário: `GET /rest/v1/gmail_accounts?select=id,email` com a sessão dele (RLS).
Sem `chatCharge` as funções são grátis (caixa nos apps). O Vertal Chat manda `chatCharge` (2 créditos por ação).

### `waitCode` (cadastro em site, "assim como o Hark faz")

```json
{ "accountId": "…", "waitCode": { "domain": "github.com", "from": "opcional", "subject": "opcional",
  "kind": "code|link|any", "timeoutSec": 40, "sinceMs": 1766300000000 } }
```

A função busca `after:<sinceMs> (from:dominio OR "dominio")`, lê os e-mails novos a cada 4 s até `timeoutSec`
(máx. 45 s) e devolve `{found, code, link, from, subject, threadId, messageId}`. Extração em
`_shared/gmailEcosystem.ts` (código 4–8 dígitos ou alfanumérico perto de "código/code/verificação";
link de confirmar/verificar/ativar, sem descadastro nem redes sociais).

## Flags (dentro do `VERTAL_GPU_CONFIG`; o segredo avulso vence)

- `VERTAL_GMAIL_ECOSYSTEM_ENABLED` — `"true"` liga. Sem a chave, nada muda para ninguém.
- `VERTAL_GMAIL_ECOSYSTEM_EMAILS` — vazio = contas do Laércio (kuboprotocol@, borgessument@, brazilverde@gmail.com
  e kuboprotocol+*@gmail.com). `"*"` = todos (só com decisão dele).

Ligado, para a allowlist:
1. Vertal Chat: ações do Gmail **sem cobrança** (o `chatCharge` é ignorado).
2. `labels` e `waitCode` respondem; fora da allowlist → `403 gmail_ecosystem_off`.
3. Vertal Chat: ferramentas `gmail_labels` e `gmail_wait_code`.
4. Vertal Navigator: quando o site pede **código por e-mail**, o cartão de código procura no Gmail conectado
   (até 40 s) e envia sozinho; mostra "Código lido do seu Gmail (remetente) e enviado". Link de confirmação:
   o chat usa `gmail_wait_code` (kind link) e abre a URL no navigator.

Rollback: `VERTAL_GMAIL_ECOSYSTEM_ENABLED` → `"false"` (ou tirar a chave).

## Segurança

- Enviar, lixeira e ações em lote: o app pede confirmação explícita do usuário antes (Vertal Chat: diálogo
  de aprovação; Picucho/LOUCA/MABUX: botão de confirmar na tela e "sim" no chat do agente).
- "Apagar" = lixeira (o Gmail apaga de vez depois de 30 dias). Apagar de vez exigiria o escopo total
  `https://mail.google.com/` (decisão pendente do Laércio).
- App OAuth do Google (VertalAPI, projeto parabolic-eon-462823-g2): em produção, não verificado, limite de
  100 usuários. Abrir para o público exige verificação do Google + avaliação de segurança CASA (escopos restritos).

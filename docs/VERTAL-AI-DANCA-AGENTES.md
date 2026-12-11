# Vertal AI · Dança e Cinema nos agentes (VERTAL_DANCE_CHAT)

Pedido do Laércio (11/12/2026 19:54): "Implante melhorias e avance na tecnologia no Vertal AI e espalhe para os agentes nossos".

## O que entrou

### 1. Motor pausado = erro claro (todas as rotas Modal da API)
Quando o Modal recusa por limite de gasto / workspace desativado (`modal-http: workspace … is disabled`, `… spend limit`),
a API Vertal AI responde **503** com:

```json
{"error":{"code":"engine_temporarily_unavailable","type":"api_error","charged":false,"retryable":true,
  "message":"O motor de vídeo de dança está temporariamente indisponível. Nada foi cobrado. Tente novamente mais tarde."}}
```

`Retry-After: 3600`. Mensagem em pt quando o cliente manda `Accept-Language: pt…`, senão em inglês.
Vale para vídeo (ai/cover), **dança**, **cinema**, música, canto (`/v1/sing`) e voz. A recusa acontece antes de qualquer
cobrança, então nada é cobrado nem fica reservado. Código: `supabase/functions/_shared/vertalCodeAi/enginePaused.ts`.

### 2. Ferramentas `dance` e `cinema` no Vertal Chat (agentes do Vertal Dev)
- O usuário pede ("faça um vídeo meu dançando com esta foto") → o agente pede a **foto** (pelo +), o **consentimento
  explícito** ("Responda 'autorizo'"), coreografia (pop/festa/celebração/mix), música e formato (9:16 ou 1:1) → chama a API.
- Trava do servidor (`guardVertalDanceActions`): sem "autorizo" escrito pelo usuário nas últimas mensagens a ação não sai;
  pedidos com **menores**, **celebridades/figuras públicas** ou **conteúdo sexual** são recusados. O motor ainda modera a
  foto (Qwen2.5-VL: menores, figuras públicas, nudez).
- Todo vídeo sai com a logo Vertal Company + selo **"Gerado por IA"**.
- Caminho: `creative-video {mode:"agent_dance"|"agent_cinema"}` → `handleAgentVideo` (mesmos `createDance`/`createCinema`
  da API, "chave virtual" por usuário) → motor Modal. **Sem cobrança** por este caminho (preço da dança não aprovado).
- Flag: `VERTAL_DANCE_CHAT_ENABLED` (=false desliga) e `VERTAL_DANCE_CHAT_USER_IDS` (vazio = só a conta do Laércio
  5441b397…; "*" = todos — decisão dele). Também lidas de dentro do `VERTAL_GPU_CONFIG`.

## Contrato para os outros agentes (A Louca, Picucho, MABUX, apps do Vibe Code)
Cada app chama a API com a PRÓPRIA chave (features.dance já ligado em LOUCA 07a9f3d4, Picucho f398a315, MABUX 092e96f3,
MūskAI ef936d7f):

```
POST https://<vertal-ai-api>/v1/videos/generations
Authorization: Bearer vtl_ai_…   Accept-Language: pt-BR
{"mode":"dance","image_url":"https://…foto…","consent":true,"choreo":"mix","aspect":"9:16","duration_seconds":8,
 "music":{"prompt":"pop animado"},"end_user":"app:<id do usuário>"}
→ 202 {"id":"dnc_…","status":"processing","poll":"/v1/videos/dnc_…"}
GET /v1/videos/dnc_… → {"status":"processing"|"completed"|"failed","video_url":…,"poster_url":…}
```

Regras que o agente do app TEM que seguir (copiar de `supabase/functions/_shared/vertalDance/danceChat.ts`:
`vertalDanceToolPrompt`, `consentInText`, `danceBlockedReason`, `guardVertalDanceActions`):
1. só chama com foto + `consent:true` depois que o usuário escreveu que autoriza;
2. recusa menores, celebridades/figuras públicas e conteúdo sexual;
3. mostra o selo "Gerado por IA" junto do vídeo;
4. trata `engine_temporarily_unavailable` mostrando a mensagem (nada cobrado).

Duração: o motor encaixa no último segmento cheio quando a sobra é ≤1 s (5 s → 4,8 s; 10 s → 9,3 s), metade do custo.

## Testes
`src/test/vertal-dance-chat.test.ts`, `src/lib/vertalCodeAi/__tests__/enginePaused.test.ts`,
`infra/vertal-gpu-modal/test_dance_helpers.py`.

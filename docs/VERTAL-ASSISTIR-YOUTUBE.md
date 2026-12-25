# Assistir YouTube no Vertal Chat (YOUTUBE_WATCH)

O cliente cola um link do YouTube e pede para o Vertal Chat assistir, resumir, explicar ou responder sobre o vídeo.
O chat assiste o vídeo inteiro (o que é falado, o que aparece na imagem e o texto na tela) e responde citando os minutos.

```
"Assista este vídeo e me diga os pontos principais: https://www.youtube.com/watch?v=..."
"O que ele fala sobre preço nesse vídeo? https://youtu.be/..."
"Resume esse vídeo em 5 tópicos https://www.youtube.com/shorts/..."
"Watch this and explain the code he writes https://youtu.be/..."
```

## Como funciona

1. O agente do Vertal Chat (creative-router) usa a ferramenta de leitura de sempre:
   `{"tool":"web_read","url":"https://www.youtube.com/watch?v=ID"}`.
2. Com a função ligada, a operação `agent_op` `web_read` com link do YouTube não lê só a página: vai para
   `supabase/functions/_shared/youtubeWatch/server.ts`, que manda o link para o **Gemini no Google AI Studio, pelo
   OpenRouter** (parte `video_url` do Chat Completions, com a `OPENROUTER_API_KEY` que já existe). O Google lê o vídeo
   público pelo link: **nada é baixado do YouTube** (sem yt-dlp).
3. O relatório volta como DADOS (resumo, partes com mm:ss, o que aparece na tela, pontos e números, idioma) e o agente
   responde ao cliente com base nele. O que o vídeo fala ou mostra nunca vira ordem para o agente.
4. Quando o pedido é "assista/resuma/explique + link do YouTube", o servidor também:
   - põe uma mensagem de DADOS dizendo ao agente para usar `web_read` (e não a ferramenta `youtube`, que só toca o player);
   - garante o `web_read` do vídeo na 1ª rodada, se o modelo esquecer.
5. O Input Universal ganhou a capacidade `video_watch` (conector `youtube_watch`): "assista este vídeo <link>" não cai
   mais em "vídeo curto" (criar vídeo). No agente vira o `web_read` do link; na tela, abre o Vertal Chat.

Pedidos só de tocar ("toca esse vídeo <link>") continuam no player do YouTube, como antes.

## Flags (todas opcionais; servem como Secret do Supabase ou linha na tabela `vertal_flags`)

| Nome | Padrão | O que faz |
|---|---|---|
| `VERTAL_YOUTUBE_WATCH` | desligada | `on` liga. Desligada: o chat lê só título e descrição do vídeo, como antes. |
| `VERTAL_YOUTUBE_WATCH_USER_IDS` | todos | lista de ids separada por vírgula = só esses usuários; vazio ou `*` = todos. |
| `VERTAL_YOUTUBE_WATCH_MODEL` | `google/gemini-3-flash-preview` | modelo no OpenRouter (precisa aceitar vídeo). |
| `VERTAL_YOUTUBE_WATCH_PROVIDER` | `google-ai-studio` | provedor do OpenRouter (só o Google AI Studio aceita link do YouTube). |
| `VERTAL_YOUTUBE_WATCH_MAX_MINUTES` | 60 | vídeo mais longo que isso é recusado (só quando a duração é conhecida). |
| `VERTAL_YOUTUBE_WATCH_PER_HOUR` / `_PER_DAY` | 10 / 40 | limite de vídeos assistidos por usuário. |

Chave opcional: `YOUTUBE_API_KEY` (YouTube Data API v3). Com ela o servidor sabe a duração, se o vídeo é público e se é
ao vivo antes de assistir. Sem ela usa o oEmbed oficial do YouTube (título e canal; vídeo privado/removido é recusado).
O Supabase está no limite de 100 Secrets, então ela fica para quando houver vaga.

Ligar só para uma conta (exemplo):

```sql
insert into public.vertal_flags (name, value) values
  ('VERTAL_YOUTUBE_WATCH', 'on'),
  ('VERTAL_YOUTUBE_WATCH_USER_IDS', '<id do usuário>')
on conflict (name) do update set value = excluded.value;
```

Desligar: apague as linhas ou ponha `off`.

## Custo

Gemini cobra o vídeo como tokens de entrada: cerca de **100 tokens por segundo** na resolução padrão (fala incluída).
Preço do modelo padrão no OpenRouter (Google AI Studio, 25/12/2026): US$ 0,50 por 1M de entrada e US$ 3 por 1M de saída.

| Vídeo | Custo aproximado |
|---|---|
| 1 minuto | US$ 0,008 |
| 10 minutos | US$ 0,035 |
| 30 minutos | US$ 0,095 |
| 60 minutos | US$ 0,185 |

O mesmo vídeo perguntado de novo na conversa usa o relatório guardado por 2 horas (sem pagar de novo).
Para o cliente, a leitura continua grátis, como o `web_read`.

## O que não funciona

- Vídeo privado, não listado ou removido (o Gemini só lê vídeo público).
- Transmissão ao vivo ou agendada (só depois que virar vídeo).
- Vídeo acima do limite de minutos (padrão 60; o Gemini aguenta até ~3 h).
- Vídeo com restrição de idade ou bloqueado na região pode falhar: o chat avisa e não inventa.
- Baixar o vídeo para analisar (yt-dlp e parecidos) não é usado: pode ir contra os termos do YouTube.

## Código e testes

- `supabase/functions/_shared/youtubeWatch/core.ts` (puro): flag, detecção do pedido, corpo do pedido, leitura da
  resposta, custo, relatório.
- `supabase/functions/_shared/youtubeWatch/server.ts`: OpenRouter, oEmbed/YouTube Data API, limites, cache.
- `supabase/functions/creative-router/index.ts`: só linhas novas marcadas `YOUTUBE_WATCH` (permitidas pelo
  `scripts/vertal-code-ai/engine-guard.mjs`, regra `youtubeWatchAllow`).
- Input Universal: `video_watch` em `_shared/universalInput` e conector `youtube_watch` em `src/lib/universalInput`.
- Testes: `src/test/youtube-watch.test.ts`.

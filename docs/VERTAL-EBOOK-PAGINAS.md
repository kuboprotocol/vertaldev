# E-book por páginas no Vertal Chat (EBOOK_PAGES)

## O problema (26/12/2026)

Ao pedir um e-book, o Vertal Chat dizia que ia criar, depois dava erro e acabava criando um documento do Vertal Office, curto ("cortado").

Causa, vista nos registros do Supabase: toda chamada do `creative-ebook` terminava em **504 com 150 s**. A função escrevia o livro inteiro numa requisição só (esboço + capítulos + capa) e passava do limite de tempo das Edge Functions. O chat recebia o erro e o agente trocava a ferramenta `ebook` pela `document` (Office). Além disso, quando o Supabase corta a função, a devolução automática de créditos não roda, e a função também aceitava texto cortado pelo limite de tokens como se estivesse pronto.

## Como ficou

- Com a flag ligada, o chat manda `{"tool":"ebook","topic":"...","pages":190}` com o número de páginas que o usuário pediu.
- O `creative-ebook` cria um trabalho na tabela `ebook_jobs`, cobra e responde na hora com o `job_id`.
- O livro é escrito em **etapas de ~100 s** (abaixo dos 150 s). Cada etapa escreve até 6 partes ao mesmo tempo e chama a próxima etapa numa requisição nova, assinada (HMAC com a chave de serviço).
- O chat consulta o andamento (`{"action":"status","job_id":...}`) a cada 6 s e mostra "Escrevendo o ebook: 40% (20 de 39 partes)". Se uma etapa morrer, a consulta seguinte chama outra.
- Se a pessoa fechar o chat, o livro termina do mesmo jeito e fica salvo na biblioteca (`creative_assets`).
- Se falhar de vez, os créditos são devolvidos e o chat diz isso, sem trocar por Office.

### Número de páginas

- 1 página = **250 palavras** (a mesma conta do cartão "N páginas aprox." do chat).
- O livro é dividido em capítulos (até 20, o máximo do editor) e cada capítulo em partes de até ~1.250 palavras.
- No fim: se faltar texto, entram seções extras nos capítulos mais curtos; se sobrar, saem parágrafos do meio das partes mais longas. Alvo: palavras ÷ 250, arredondado, igual às páginas pedidas.
- Num PDF ou Kindle o número de páginas muda com a fonte e o tamanho da página.

### Preço

- **1 crédito a cada 10 páginas**, arredondando para cima: 190 páginas = 19 créditos, 195 = 20, 300 = 30.
- Contas de administrador não são cobradas (regra de sempre do `deductCredits`).

## Flags (Supabase → Secrets, ou linhas na tabela `vertal_flags`)

| Nome | Padrão | O que faz |
|---|---|---|
| `VERTAL_EBOOK_PAGES` | desligada | `on` liga o e-book por páginas |
| `VERTAL_EBOOK_PAGES_USER_IDS` | todos | lista de ids separada por vírgula, ou `*` |
| `VERTAL_EBOOK_PAGES_PER_CREDIT` | 10 | páginas por crédito |
| `VERTAL_EBOOK_PAGES_MAX` | 500 | máximo de páginas |
| `VERTAL_EBOOK_PAGES_DEFAULT` | 30 | páginas quando o pedido não diz |

Desligada: o chat e o `creative-ebook` funcionam exatamente como antes.

## Arquivos

- `supabase/functions/_shared/ebookPages/core.ts`: regras e contas (testadas).
- `supabase/functions/_shared/ebookPages/job.ts`: banco, IA e etapas.
- `supabase/functions/creative-ebook/index.ts`: ações `step` e `status` e o desvio para o modo por páginas.
- `supabase/functions/_shared/ebookAi.ts`: `ebookChatEx` (prazo por tentativa e aviso de texto cortado).
- `supabase/migrations/20261226090000_ebook_jobs.sql`: tabelas `ebook_jobs` e `ebook_job_parts`, função `ebook_job_claim`.
- `src/lib/ebookPages/client.ts`: lado do chat (começa e acompanha).
- Motor (só linhas novas marcadas `EBOOK_PAGES`): `creative-router/index.ts`, `_shared/chatAgent.ts`, `src/lib/chatAgent/runAction.ts`.
- Testes: `src/test/ebook-pages.test.ts`.

## Tempo

Cerca de 1 etapa (~100 s) a cada 6 partes. 30 páginas ≈ 3 a 5 min; 190 páginas ≈ 10 a 15 min; 300 páginas ≈ 15 a 20 min (estimativa, depende da velocidade da IA).

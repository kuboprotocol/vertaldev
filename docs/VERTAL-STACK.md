# Stack pela necessidade (VERTAL_STACK, 10/12/2026)

Regra única para o Vertal Chat e o Vibe Code (`supabase/functions/_shared/vertalStack.ts`):

- Página estática, landing page, site institucional, portfólio ou app de uma tela → **HTML, CSS e JavaScript** (`index.html`, `styles.css`, `script.js`, sem build).
- Login, banco de dados ou várias telas → **Vite + React + TypeScript**.
- Stack pedida pelo usuário vence: React/Vite → React; HTML puro/vanilla → HTML; Next, Vue, Svelte e outras → a regra não se mete.
- Só projeto novo. Projeto com arquivos, app do chat como base, Game Kit e Chain Studio seguem como antes.

Vibe Code: a regra entra como mensagem de sistema separada, o plano rápido usa 2–6 arquivos HTML/CSS/JS (marcador `vertal:stack/html` na lista de excluídos) e a resposta termina com uma linha curta em pt/en/es, ex.: "Stack: HTML, CSS e JavaScript (página estática, leve e sem build)."

Vertal Chat: quando a conversa pede site/app (`wantsStackRule`, ctx `stackRule` no creative-router), a mesma regra entra no prompt e decide entre `{"tool":"app"}` (HTML) e `{"tool":"vibe_code"}` (Vite + React). Sem pedido de site/app, o prompt do chat fica igual (orçamento de 26 mil caracteres).

Interruptor (só Vibe Code): `VERTAL_VIBE_STACK=false` (secret avulso ou chave no `VERTAL_GPU_CONFIG`).

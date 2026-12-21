# Vertal Webmail (Gmail client-side) — vertal.dev/webmail

Página do Gmail que roda **inteira no navegador do usuário**: o token vem do Google Identity Services (modelo de token,
~1 h, sem refresh token) e todas as chamadas vão direto do navegador para `gmail.googleapis.com`.
Nenhum e-mail, cabeçalho, anexo ou token passa pelo Worker, edge functions, Supabase ou logs da Vertal.

- Arquivos: `public/webmail/index.html` e `public/webmail/privacy/index.html` (gerados; não editar à mão).
  Fonte e build: GitMoon (apps LOUCA/Picucho/MABUX, pasta `webmail/`) → `node webmail/build.mjs` → `dist/vertal/webmail/**`.
- Cliente OAuth **separado**: projeto Google Cloud `vertal-webmail` (nº 839265143702), cliente web
  `839265143702-sdqoafnbv8l4gc1pn66dlb31nltv86tv.apps.googleusercontent.com`, só origens JS (vertal.dev, louca.vertal.dev,
  picucho.vertal.dev, mabux.kuboprotocol.workers.dev), sem redirect URI e sem segredo em uso. Escopo: `gmail.modify`.
  O conector do servidor (cliente VertalAPI, projeto parabolic-eon-462823-g2) continua separado e não muda.
- Aberto para todos (decisão do Laércio, 2026-12-21). Até o Google verificar o app: tela "app não verificado" e limite de 100 contas.
- Por que client-side: a avaliação de segurança anual (CASA) só é exigida quando dados de escopo restrito são guardados
  ou transmitidos por servidores (Google, restricted scope verification, 2026-11-18).
- O mesmo arquivo roda no LOUCA, Picucho e MABUX em `/webmail` (servido pelo Worker de cada app, mesma página).
- Segurança da página: CSP própria (só `accounts.google.com/gsi` e `gmail.googleapis.com`), corpo HTML do e-mail em iframe
  `sandbox` sem scripts e com imagens externas bloqueadas até o usuário pedir; enviar, lixeira e ações em vários e-mails
  pedem confirmação; "Código de cadastro" usa a mesma lógica do `waitCode` (`_shared/gmailEcosystem.ts`), no navegador.
- PWA: `/webmail` está no `navigateFallbackDenylist` (src/config/staticSeoPages.ts).

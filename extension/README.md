# Vertal Chat · extensão (Chrome/Edge/Brave MV3; Firefox experimental)

Documentação completa: [`docs/VERTAL-CHAT-EXTENSION.md`](../docs/VERTAL-CHAT-EXTENSION.md).

```bash
node extension/scripts/build.mjs        # extension/dist/{chrome,firefox} + extension/release/*.zip
npx vitest run --config extension/vitest.config.ts
npx playwright test -c extension/playwright.config.ts
```

Instalar sem loja: descompacte `release/vertal-chat-extension-chrome-<versão>.zip`, abra `chrome://extensions`, ligue o
Modo do desenvolvedor e use "Carregar sem compactação". A versão fica em `version.json`.

Estrutura: `src/sidepanel` (painel), `src/background.ts` (pareamento), `src/content/connect.ts` (ponte com
`vertal.dev/extension/connect`), `src/content/agent.ts` (lê/age na página, injetado sob demanda), `src/lib` (sessão, API,
permissões, laço do agente, trade). Regras de segurança compartilhadas com o servidor:
`supabase/functions/_shared/vertalChatExtension/safety.ts`.

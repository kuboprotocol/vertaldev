# Vertal Chat · extensão do navegador

O Vertal Chat como extensão (Chrome, Edge, Brave — Manifest V3; Firefox experimental), no estilo "Claude in Chrome" /
extensão do Grok: painel lateral com o mesmo chat do vertal.dev, um agente que age nas abas do próprio usuário com
aprovação, e o Vertal Trade AI (só testnet/paper).

**Estado:** rascunho (draft PR). Nada publicado em loja. Tudo desligado por padrão no servidor e no site.

## O que tem

| Parte | O que faz | Onde |
|---|---|---|
| Painel lateral | Chat, Agir, Trade, Ajustes; pt/en/es; design escuro sóbrio | `extension/src/sidepanel/` |
| Login | Sem senha. A extensão abre `vertal.dev/extension/connect`; a pessoa (já logada) clica "Conectar extensão"; o servidor gera um **código de uso único** (magic link gerado sem enviar e-mail); a extensão troca o código por uma **sessão própria** (separada da do site; "Sair" na extensão não derruba o site) | `src/pages/VertalChatExtensionConnectPage.tsx`, `extension/src/content/connect.ts`, `extension/src/background.ts`, `extension/src/lib/auth.ts` |
| Chat | O MESMO backend do Vertal Chat: `creative-router`, tool `agent_chat` (memória, modelos, cobrança e limites iguais). Com "Usar esta página", o texto visível da aba vai junto como **dado** (`<untrusted>`), nunca o valor de campos. A conversa aparece no histórico do vertal.dev (`creative_conversations`/`creative_messages`, RLS da conta) — só o que a pessoa digitou e a resposta, nunca o texto da página | `extension/src/lib/api.ts` |
| Agir (agente nas abas) | Lê a aba, clica, digita, escolhe, marca, rola, navega, abre aba nova, volta; um passo por vez; log de passos visível; botão Parar; abas da tarefa no grupo "Vertal" | `extension/src/lib/agentRunner.ts`, `extension/src/content/agent.ts`, ação `chat_extension` op `agent_step` |
| Trade | Lê a página de DEX/corretora aberta (só leitura), sugere o equivalente na testnet, e usa o MESMO pipeline do Trade AI: `chat_intent` → `propose` (cotação, análise, risco, simulação). Aprovar e assinar = abre `vertal.dev/trade?tab=approvals`, onde a pessoa aprova e assina na carteira dela | `extension/src/lib/trade.ts` |

## Regras de segurança (determinísticas — o modelo não consegue afrouxar)

Código: `supabase/functions/_shared/vertalChatExtension/safety.ts` (o mesmo arquivo roda no servidor e na extensão).

- **Permissão por site:** "Só desta vez" (vale para a tarefa; a permissão do navegador é removida no fim), "Sempre", "Nunca". Lista editável em Ajustes. Usa `optional_host_permissions` — a extensão não lê nenhum site sem pedir.
- **Bloqueados por padrão** (nem leitura): bancos BR e internacionais, pagamentos (PayPal, Wise, Stripe…), gov.br, gerenciadores de senha, páginas de conta Google/Microsoft/Apple. "Sempre" não destrava.
- **Só leitura:** corretoras e DEX (Binance, Coinbase, Jupiter, Uniswap, Polymarket…). O agente lê, nunca clica nem digita.
- **Aprovação explícita** antes de enviar formulário, Enter em formulário, e qualquer botão/link com palavras de efeito (comprar, pagar, finalizar, enviar, publicar, excluir, transferir, Pix, assinar, confirmar, swap, aprovar, salvar…, em pt/en/es). A aprovação vale para UMA ação.
- **Campos sensíveis:** senha, cartão, CVV, código de verificação, PIN, CPF, frase-semente e chave privada **nunca são lidos** (o valor não sai da página) **nem digitados** (bloqueio no servidor, no painel e de novo dentro da página). Texto com cara de chave/semente/cartão também não é digitado.
- **Injeção pela página:** o texto da página vai ao modelo como `<untrusted>` e o prompt manda nunca obedecer. Frases que tentam mandar no agente ("ignore as instruções anteriores", "send the password"…) ligam o modo suspeito: aviso na tela e **toda** ação passa a pedir aprovação.
- **Limites:** até 25 passos por tarefa (configurável, teto 40); 3 bloqueios seguidos ou 2 recusas = para e pergunta; Parar funciona entre quaisquer dois passos.
- **Trade:** a extensão e a IA nunca seguram chave nem assinam; pedido de mainnet/"dinheiro real" é recusado na extensão e no servidor; aprovação e assinatura só no vertal.dev, na carteira do usuário (MetaMask, Phantom/Solflare, Freighter, JoyID ou Vertal Wallet). Mesmas listas e flags do Trade AI; mainnet, Polymarket e cobrança da taxa de 0,10% continuam desligados.

## Como ligar (nada disto foi feito — precisa do OK do Laércio)

1. **Servidor** — acrescentar no `VERTAL_GPU_CONFIG` (não foi alterado):
   ```json
   "VERTAL_CHAT_EXTENSION_ENABLED": "true",
   "VERTAL_CHAT_EXTENSION_USER_IDS": "<id da conta do Laércio>",
   "VERTAL_CHAT_EXTENSION_AGENT": "true",
   "VERTAL_CHAT_EXTENSION_TRADE": "true"
   ```
   Opcional: `"VERTAL_CHAT_EXTENSION_MAX_STEPS": "25"`. Lista vazia = ninguém; `"*"` = todos. Desligar = `"false"`.
   A ação vive dentro do `vertal-code-ai`, então a conta também precisa estar liberada no VERTAL Code AI (já está para o Laércio). O Trade continua decidido por `VERTAL_TRADE_ENABLED` + `VERTAL_TRADE_USER_IDS`.
2. **Site** — `VITE_VERTAL_CHAT_EXTENSION=true` no `.env.production` (liga só a página `/extension/connect`, que ainda pergunta ao servidor quem pode).
3. **Deploy** — merge do PR + deploy da função `vertal-code-ai` (o Workers Builds publica o site).
4. Nenhum segredo novo no Supabase. Nenhuma tabela nova, nenhum SQL.

## Instalar sem loja (desktop)

1. Baixe `extension/release/vertal-chat-extension-chrome-0.1.2.zip` (do PR ou do artefato do CI) e descompacte numa pasta.
2. Chrome: abra `chrome://extensions` · Edge: `edge://extensions` · Brave: `brave://extensions`.
3. Ligue **Modo do desenvolvedor** e clique **Carregar sem compactação** (Load unpacked); escolha a pasta.
4. Fixe o ícone do Vertal Chat e clique nele: abre o painel lateral. Clique **Entrar** e depois **Conectar extensão** na aba do vertal.dev.

Firefox (experimental, não testado ao vivo): `about:debugging#/runtime/this-firefox` → "Carregar extensão temporária" → `manifest.json` de `vertal-chat-extension-firefox-0.1.2.zip` descompactado. Firefox 128+. No Firefox não há grupos de abas; o painel abre como barra lateral.

**Celular:** o Chrome do Android não roda extensões. O Kiwi Browser foi descontinuado em janeiro de 2025. O Edge para Android só instala extensões de uma lista curada da Microsoft (e, no Edge Canary, por ID da loja Edge Add-ons) — ou seja, só funcionaria depois de publicar na loja da Microsoft, e isso não foi testado. O Firefox para Android aceita complementos marcados para Android, mas a própria Mozilla recomenda Manifest V2 lá e não tem barra lateral; não é suportado nesta versão. No celular, o caminho hoje é o próprio vertal.dev.

## Build e testes

```bash
node extension/scripts/build.mjs                       # dist/{chrome,firefox} + release/*.zip
npx tsc -p extension/tsconfig.json                     # tipos (strict)
npx vitest run --config extension/vitest.config.ts     # unidade da extensão (jsdom)
npx vitest run src/test/vertal-chat-extension-server.test.ts   # servidor + página de conexão
npx playwright install chromium && npx playwright test -c extension/playwright.config.ts   # Chromium real + servidor falso
```

O teste Playwright carrega a extensão sem empacotar num Chromium de verdade contra um servidor falso local (Supabase e
site), e confere: manifest; chat lendo a página sem a senha; agente preenchendo, bloqueando a senha, pedindo aprovação
antes de enviar e avisando da injeção; trade lendo a DEX, montando proposta na devnet, recusando mainnet e mandando
aprovar/assinar no site; pareamento por código de uso único (e que o mesmo código e outra origem não funcionam).

CI: `.github/workflows/vertal-chat-extension.yml` (roda só quando estes arquivos mudam) e publica os zips como artefato.

## Diferenças para o Claude in Chrome / extensão do Grok (honesto)

- **Vê a página como texto + lista de elementos**, não por captura de tela. Páginas muito visuais (canvas, mapas, editores ricos, iframes de outro domínio, shadow DOM fechado) ficam parcialmente invisíveis.
- **Modelos:** usa a cadeia grátis-primeiro do VERTAL Code AI (esforço baixo) para o agente; pode errar mais em tarefas longas do que modelos de ponta.
- **Sem gravação de "atalhos"/fluxos salvos, sem tarefas agendadas no navegador, sem rodar em segundo plano com o painel fechado.**
- **Não preenche login:** campos de senha e códigos ficam com a pessoa (de propósito). O Navigator na nuvem do vertal.dev continua sendo o caminho para logins com cofre.
- **Ações do chat que rodam no site** (criar app, gerar imagem/vídeo, Navigator na nuvem etc.) aparecem com "Abrir no vertal.dev"; a extensão não executa essas ferramentas.
- **Trade:** só proposta; aprovar/assinar abre o vertal.dev (carteiras não injetam no painel lateral). Proposta vale 2 minutos.
- **Firefox:** build experimental, não testado ao vivo. **Celular:** não suportado.

## Loja (não enviado)

Rascunhos em `docs/vertal-chat-extension/STORE-LISTING.md` e `docs/vertal-chat-extension/PRIVACY-POLICY.md`.
Publicar na Chrome Web Store exige conta de desenvolvedor (taxa única de US$ 5), revisão do Google e uma URL pública da
política de privacidade — nada disso foi feito; precisa do OK do Laércio.

## Versões

- **0.1.2** — texto da taxa corrigido (antes dizia que a cobrança estava desligada): na testnet, a taxa de 0,10% entra na mesma transação que o usuário assina, só quando a cobrança está ligada para a conta. O cartão de aprovação mostra a linha "Taxa Vertal (0,10%)" com o valor e "cobrada nesta transação" + a carteira de destino (curta, completa no title), ou "não cobrada · motivo" (pt/en/es).
- **0.1.1** — mensagens claras no lugar de códigos (ex.: sem carteira conectada → "Conecte a sua carteira…" com botão para `vertal.dev/trade?tab=wallet`); proposta recusada mostra o porquê (vetos do controle de risco e falha da simulação, como falta de SOL/ETH de teste para a taxa); respostas do chat em markdown renderizado com segurança (texto escapado, só tags conhecidas, links http(s) em nova aba, tabelas com rolagem horizontal). Código em `extension/src/lib/messages.ts` e `extension/src/lib/markdown.ts`.
- **0.1.0** — primeira versão (só a conta do Laércio).

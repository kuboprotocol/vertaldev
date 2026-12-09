# Vertal Agent Kit

Pedido do Laércio (09/12/2026): "Que o Vibe Code e o chat do Vertal Dev consigam criar agentes de IA como o Picucho com
facilidade usando as nossas ferramentas."

## O que a pessoa vê

- **Vertal Chat** (`/creative/chat`): escrever "crie um agente que…" (ou "quero um agente…", "create an agent…") abre a
  janela **Criar agente** com os cartões já preenchidos. Também há o botão **Criar agente** no topo.
- **Vibe Code** (`/vibe-code`): botão **Criar agente** na barra de cima abre a mesma janela. (O campo do Vibe Code em si
  continua igual: pedir um agente lá ainda gera um app comum. Ver "Decisões abertas".)
- **/agentes**: lista dos agentes da conta (Rodar agora, Abrir app, Editar no Vibe Code) e o mesmo fluxo de criação.
  O app publicado aponta para `/agentes?agent=<id>`.

Fluxo (poucos passos):
1. O que o agente faz (texto livre ou um modelo pronto: Assistente pessoal como o Picucho, Vigia de preço, Resumo de
   notícias, Caçador de clientes).
2. Cartões com a opção **recomendada** marcada: nome/objetivo, campos que ele precisa (ex.: produto, preço-alvo),
   ferramentas Vertal, quando roda, o que pode fazer sozinho.
3. **Criar agente** → app + `agent.json` num **projeto novo** do Vibe Code → **GitMoon** (commit explícito pelo
   `gitmoon-sync`) → **Vertal.app Pages** → **vigília** no Agendador. Depois: Rodar agora.

## Ferramentas (só Vertal)

| Cartão | O que faz na rodada |
|---|---|
| Busca e leitura na web | `web_search`/`web_read` do Agendador, com fonte |
| Navegador Vertal | sites com login (login seguro do Navigator) |
| Conectores do Vertal Fluxos | só leitura dos apps conectados; mudar pede aprovação |
| Vertal AI | resumo/decisão (cadeia do VERTAL Code AI) |
| Voz Vertal | resumo curto para ouvir no Vertal Chat |
| Vertal Imagem | descreve a imagem para o Vertal Imagem |
| Agent Pay (com aprovação) | só prepara; paga depois do Aprovar (limites do Agent Pay). Só aparece se o pedido falar em comprar/pagar |

Sempre incluídos: app no GitMoon, página no Vertal.app, entrada com a conta Vertal (Vertal ID) para Rodar agora.

## Servidor

Ação `agent_kit` da edge function `vertal-code-ai` (sem função nova, sem segredo novo, sem migração):
`status | plan | create | list | publish`. Código em `supabase/functions/_shared/agentKit/` (`core.ts` puro, `handler.ts`
com dependências injetadas). Reaproveita do Picucho: `parseJsonLoose` (servidor) e as regras de vigília
(`send_to: []`, `allow_app_actions: false`) no cliente.

- **Registro sem tabela nova**: o app guardado é o registro. O `index.html` traz o `agent.json` embutido
  (`<script type="application/json" id="vertal-agent">`); `list` lê os projetos `Agente · …` da conta.
- **Projeto sempre novo** (o id nasce no servidor; nunca reaproveita o projeto aberto no navegador).
- **GitMoon**: espera o gatilho `projects_gitmoon_sync` terminar (até ~12 s, evita dois repositórios) e chama o
  `gitmoon-sync` com a sessão do dono; `agent.json` e `README.md` entram via `vibe_project_files`.
- **Vertal.app Pages**: UM site por conta (`agentes-<id8>`), uma pasta por agente; cada publicação manda todos os agentes
  da conta (o Pages troca o site inteiro de forma atômica). URL: `https://vertal.app/_pages/agentes-<id8>/<slug>/`.
- **Vigília**: criada pelo navegador no Agendador (`Agente · <nome>`), prompt com as ferramentas permitidas e a regra de
  aprovação. "Só quando eu pedir" = vigília pausada (Rodar agora funciona).
- Modelo do rascunho: cadeia `code` (esforço baixo) + `livre` de reserva, sem a LLM pequena da VM. Sem modelo, o rascunho
  sai do modelo pronto mais provável. **Não cobra créditos.**

## Interruptores

| Onde | Chave | Efeito |
|---|---|---|
| `VERTAL_GPU_CONFIG` | `VERTAL_AGENT_KIT_ENABLED` | `"true"` liga a ação (ausente = 404) |
| `VERTAL_GPU_CONFIG` | `VERTAL_AGENT_KIT_USER_IDS` | quem usa; vazio = ninguém; `"*"` = todos (decisão dele) |
| `VERTAL_GPU_CONFIG` | `VERTAL_AGENT_KIT_PAGES_KEY` | chave `vt_` do Vertal.app Pages (sem ela: cria e guarda, não publica) |
| `VERTAL_GPU_CONFIG` | `VERTAL_AGENT_KIT_PAGES_URL` | base do Pages (padrão `https://vertal.app`) |
| `.env.production` | `VITE_VERTAL_AGENT_KIT` | rota `/agentes`, botão e atalho do chat (a tela ainda pede liberação do servidor) |

Desligar sem deploy: `VERTAL_AGENT_KIT_ENABLED` = `"false"`.

## Arquivos compartilhados tocados (só linhas novas, marcadas "VERTAL Code AI · Agent Kit")

- `src/App.tsx`: 1 import, 1 lazy, 1 rota.
- `src/components/vertal-chat/VertalChat.tsx`: 2 imports, 1 linha no envio (`agentKitIntercept`), `<AgentKitSlot>`.
- `src/components/vibe-code/VibeTopBar.tsx`: 1 import, `<AgentKitSlot from="vibe">`.
- `supabase/functions/vertal-code-ai/index.ts`: imports + bloco `action === "agent_kit"` antes do fluxo de projeto.
- `.env.production`: `VITE_VERTAL_AGENT_KIT`.

Testes: `src/test/agent-kit-core.test.ts`, `src/test/agent-kit-front.test.tsx` + `engine-guard`.

## Decisões abertas (dele)

- Abrir para todos (`"*"`).
- Preço por agente (proposta com pricing v2, ver PR).
- Chave do Pages: hoje uma chave `vt_` da conta dele no Vertal.app; para todos, cada conta precisa publicar no próprio
  Vertal.app (Vertal ID) e o limite de 20 sites por dono pesa.
- Detectar "crie um agente" dentro do campo do Vibe Code (precisa de exceção no engine-guard).

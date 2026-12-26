# Catálogo de skills (VERTAL_SKILLS_CATALOG)

Pedido do Laércio (19/12/2026): as melhores Agent Skills (formato Claude: pasta com `SKILL.md`) no Vertal Chat e no Vibe Code.

## De onde vem
- Repositório GitMoon **kuboprotocol/vertal-skills** (público): 5000 skills reais de repositórios abertos (MIT/Apache-2.0), com origem, autor, licença e commit por skill (`index.json`, `NOTICE.md`, `licenses/`).
- Espelho só-leitura para os apps: `https://vertal-skills.kuboprotocol.workers.dev` (Worker grátis + D1 `vertal-skills`): `/index-lite.json` (5000), `/index-top1000.json`, `/skills/<namespace>/<nome>/SKILL.md`.

## Como entra no chat
- `_shared/skillsCatalog/core.ts` (puro, testado em `src/test/skills-catalog.test.ts`) + `server.ts` (rede, cache por instância: índice 30 min, corpos em LRU).
- Por mensagem: BM25 sobre nome + descrição + tags (com sinônimos pt→en), no máximo **3** skills, nota mínima; conversa vaga ("oi") → nada.
- A skill entra como **mensagem de referência separada** (nunca no system, nunca como ferramenta), cortada (~5.000 caracteres por skill, ~11.000 no total).
- Vertal Chat (`creative-router`): antes do histórico, como as skills do Notebook. Vibe Code (`vibe-code-agent`): antes do pedido, como os guias de design.

## Nomes e precedência (sem conflito com o MCP da Vertal)
- Skill: `skill.<namespace>.<nome>`. MCP da Vertal: `vertal.*`. Ferramentas internas: sem prefixo.
- Precedência: ferramenta interna > `vertal.*` > `skill.*`. No chat, skills de mídia (música, voz, vídeo, imagem) ficam de fora: isso é das ferramentas internas.
- `requires_tools` ausente no app → o texto manda explicar/entregar o código e dizer que não executou (nunca prometer).

## Desligar
`VERTAL_SKILLS_CATALOG=off` (ou `false`/`0`) nas variáveis das edge functions → prompt idêntico ao de antes. Outras chaves: `VERTAL_SKILLS_CATALOG_BASE` (outro espelho https), `VERTAL_SKILLS_CATALOG_TIER=top1000`.
Sem preço novo, sem cobrança, sem tabela nova.

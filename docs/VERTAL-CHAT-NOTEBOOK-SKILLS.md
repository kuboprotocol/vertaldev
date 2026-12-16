# Vertal Chat ↔ Vertal Notebook · Skills

Marcador no código: `NOTEBOOK_SKILLS`. Pedido do Laércio em 16/12/2026.

## O que muda para o usuário

Antes, o Vertal Chat só **abria** o painel do Notebook e pedia para a pessoa colocar o conteúdo lá.
Agora o chat tem acesso ao Notebook e grava sozinho, sem perguntar:

1. **Grava no Notebook.** Todo documento, planilha, apresentação, e-mail ou e-book que o chat cria (ou edita) vai
   para o caderno **"Vertal Chat"** do Notebook da própria pessoa. Editar o mesmo item atualiza a mesma nota.
2. **Vira skill.** Do mesmo conteúdo sai uma *skill*: título, resumo, corpo e tags, já sem dados pessoais. Ela fica
   no caderno **"Skills do Vertal"** e numa lista local do navegador.
3. **Avisa no chat.** Aparece o aviso "…foi salvo no seu Notebook" dizendo que virou uma skill (e se ela também
   ajuda outros usuários).
4. **Aprende com as skills.** Em cada pedido, o chat recebe as skills que combinam com o que a pessoa pediu:
   - as **dela** (do Notebook dela, enviadas pelo navegador);
   - as **da comunidade** (versões anônimas que outros usuários compartilharam).

Nada disso cobra créditos.

## Sem prejuízo para o usuário: como os dados confidenciais ficam de fora

| Camada | O que acontece | Onde |
| --- | --- | --- |
| Nota do Notebook | Conteúdo completo, só no navegador da própria pessoa (IndexedDB), como todo o Notebook. | `src/lib/notebook/chatBridge.ts` |
| Skill pessoal | Passa pela limpeza: e-mail, telefone, CPF/CNPJ, cartão, chave de API, senha, token, link, CEP, IP, @perfil, números de conta, campos rotulados (nome, endereço, cliente, empresa, salário…), nome depois de saudação ou de "Sr./Dra.", assinatura de e-mail e linhas que tentam dar ordens à IA. | `anonymizeSkillText` em `supabase/functions/_shared/notebookSkills/core.ts` |
| Skill compartilhada | Só o **esqueleto**: títulos, tópicos e a 1ª frase de cada parágrafo, cortados; sem tabelas, sem linhas que tiveram algo removido e sem prováveis nomes próprios. Documento com mais de 6 trechos removidos **não é compartilhado** (fica só com a pessoa). Se ainda sobrar sinal de dado pessoal, também não sai. | `sharedSkillFrom` |
| Servidor | Monta e limpa a skill **de novo** (o navegador não é confiável). A tabela não guarda id do usuário, e-mail nem o documento original: só a skill anônima e um HMAC de quem contribuiu (não dá para voltar ao id), usado só para "apagar as minhas". | `supabase/functions/_shared/notebookSkills/server.ts` |
| Uso no chat | As skills entram como **mensagem de DADOS**, separada, nunca no prompt de sistema. Linhas com cara de ordem à IA são descartadas antes. O modelo é instruído a nunca dizer que a skill veio de outra pessoa. | `skillsDataMessage` |

A pessoa controla tudo dentro dos cadernos "Vertal Chat" e "Skills do Vertal" (logo abaixo do título do caderno):

- **Salvar sozinho o que o Vertal Chat cria** (liga/desliga a gravação automática);
- **Ajudar outros usuários com as minhas skills** (liga/desliga o compartilhamento);
- **Apagar as skills que já compartilhei**.

As duas chaves começam ligadas, como foi pedido.

## Configuração

Servidor (Supabase → Edge Functions → Secrets):

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `VERTAL_NOTEBOOK_SKILLS_ENABLED` | ligado | `0`/`off` desliga tudo no servidor. |
| `VERTAL_NOTEBOOK_SKILLS_USER_IDS` | só o dono | Ids separados por vírgula; `*` libera para todos. Fora da lista: a rota responde 404 e o chat não lê nada. |
| `VERTAL_NOTEBOOK_SKILLS_REVIEW` | desligado | `1` = skills compartilhadas entram como `pending` e só valem depois de mudar para `approved` no banco. |
| `VERTAL_NOTEBOOK_SKILLS_PEPPER` | service role key | Segredo do HMAC de quem contribuiu. |

Navegador (build): `VITE_VERTAL_NOTEBOOK_SKILLS=0` desliga a gravação automática e as skills para todo mundo.
Sem a variável, fica ligado. Sem o servidor liberado, a pessoa continua tendo o Notebook e as skills **dela**;
só o compartilhamento e as skills da comunidade ficam de fora.

Banco: migration `supabase/migrations/20261216120000_vertal_notebook_skills.sql` (tabela
`public.vertal_notebook_skills`, só `service_role`, RLS ligado, busca por texto em `search`).

## Rota

`creative-router`, `tool: "notebook_skills"`, grátis, 20 pedidos por minuto:

```json
{ "tool": "notebook_skills", "notebook_skills": { "op": "status" } }
{ "tool": "notebook_skills", "notebook_skills": { "op": "share", "skills": [{ "title": "…", "content": "…", "kind": "doc" }] } }
{ "tool": "notebook_skills", "notebook_skills": { "op": "forget_mine" } }
```

No `agent_chat`, o navegador manda `agent.context.notebook_skills` (até 5 skills da própria pessoa que combinam com o
pedido). O servidor limpa de novo, soma as da comunidade e põe tudo numa mensagem de DADOS antes do histórico.

## Arquivos

- `supabase/functions/_shared/notebookSkills/core.ts`: limpeza, skill, versão compartilhada, ranking e mensagem de DADOS (puro).
- `supabase/functions/_shared/notebookSkills/server.ts`: rota e busca no banco.
- `supabase/functions/creative-router/index.ts`: 5 linhas novas marcadas `NOTEBOOK_SKILLS` (permitidas no
  `scripts/vertal-code-ai/engine-guard.mjs` por `notebookSkillsAllow`; nenhuma linha existente mudou).
- `src/lib/notebook/chatBridge.ts`: o que o chat criou → notas dos cadernos "Vertal Chat" e "Skills do Vertal".
- `src/lib/notebook/chatSync.ts`: grava, guarda as skills locais, compartilha e avisa.
- `src/lib/notebook/liveWorkspace.ts`: com a tela do Notebook aberta, a gravação passa pelo estado dela (a tela não
  sobrescreve o que o chat salvou).
- `src/hooks/useVertalChat.ts`: chama a gravação a cada artefato e manda as skills no contexto.
- `src/components/notebook/NotebookChatSkillsSettings.tsx`: as chaves, mostradas em `NotebookWorkspace.tsx` nos dois cadernos.
- Testes: `src/test/notebook-skills.test.ts` e `src/test/notebook-skills-engine.test.ts`.

## Limites conhecidos

- A limpeza é por padrões. Ela pega contatos, documentos e chaves com segurança, mas um nome próprio solto numa frase
  (sem saudação, rótulo ou tratamento) pode escapar na skill **pessoal**. Na compartilhada, prováveis nomes
  (duas palavras com maiúscula fora do começo da frase) saem junto com a linha. Para revisão humana antes de
  compartilhar, ligue `VERTAL_NOTEBOOK_SKILLS_REVIEW=1`.
- Imagens, vídeos, músicas e apps não viram nota nem skill (só o que é texto).
- O Notebook continua no navegador: em outro aparelho, a pessoa vê as skills da comunidade, mas não as dela.

# Input Universal do Painel Criativo

> O usuário pede. A Vertal entende. Os agentes planejam. Os conectores executam. A Vertal entrega.

O Painel Criativo (`/creative`) ganhou, no topo, um **Input Universal**: um único campo onde o cliente escreve (ou fala) o
que quer, anexa referências e recebe tudo pronto na mesma tela. Ele não precisa saber qual ferramenta, modelo ou
provedor existe por trás. Todas as ferramentas antigas continuam no mesmo lugar, logo abaixo (nada foi retirado).

Marcador no código: `UNIVERSAL_INPUT`.

## Arquitetura

```
INPUT UNIVERSAL → INTERPRETAÇÃO → ORQUESTRADOR → AGENTES → CONECTORES → EXECUÇÃO → RESULTADO
UniversalInput     interpret.ts     orchestrator   agents.ts  connectors.ts executors.ts  mesma tela
```

| Camada | Arquivo | O que faz |
|---|---|---|
| Input Universal | `src/components/universal/UniversalInput.tsx` | Texto, imagens, arquivos, áudio, vídeo e voz (reconhecimento de voz do navegador). Mostra o plano com a estimativa de créditos antes de criar, o progresso e a entrega. pt, en e es. |
| Interpretação | `src/lib/universalInput/interpret.ts` | Lê o pedido (pt/en/es) e os anexos e devolve capacidades, quantidades e opções ("três imagens", "story premium", "instrumental"). Roda no navegador, sem custo. |
| Agentes | `src/lib/universalInput/agents.ts` | Criativo (coordena), Marketing, Design, Imagem, Vídeo, Áudio, Conteúdo e Produção. Em campanha, o Agente de Marketing faz o briefing primeiro e todos recebem o mesmo contexto. |
| Orquestrador | `src/lib/universalInput/orchestrator.ts` | Executa o plano, passa o contexto compartilhado, tenta a alternativa quando um conector falha, para de cobrar quando faltam créditos e informa o progresso. |
| Conectores | `src/lib/universalInput/connectors.ts` | Catálogo padronizado. Cada conector tem uma visão do cliente (nome e descrição) e uma visão administrativa (função, provedores, Secrets). |
| Execução | `src/lib/universalInput/executors.ts` | Adaptadores que chamam as **mesmas funções** que o painel já usava, com o mesmo corpo, créditos e histórico. |
| Histórico e ajustes | `src/lib/universalInput/store.ts` | Histórico no navegador e na tabela `vertal_universal_runs`; ajustes da equipe em `vertal_universal_settings`. |
| Área administrativa | `src/pages/AdminUniversalConnectorsPage.tsx` (`/admin/conectores`, só admin) | Estado de cada conector, função, provedores, nomes dos Secrets, liga/desliga, prioridade, agentes, execuções, falhas e créditos. |

## Conectores

Conectados (executam ou abrem a ferramenta existente):

| Capacidade | Conector (nome para o cliente) | Como entrega | Alternativa |
|---|---|---|---|
| Texto | Conector de Conteúdo | executa | — |
| Imagem | Conector de Imagem | executa | Conector de Imagem (reserva) |
| Arte de divulgação | Conector de Design | executa | Conector de Design (reserva) |
| Identidade visual | Conector de Identidade Visual | executa | — |
| Campanha (briefing) | Conector de Marketing | executa | Conector de Marketing (reserva) |
| Música | Conector de Áudio | executa (aguarda ficar pronta) | — |
| Vídeo curto | Conector de Vídeo Curto | executa: **roteiro + capa** (como a ferramenta Shorts já fazia) | — |
| eBook | Conector de eBook | executa | — |
| Vídeo com IA | Conector de Vídeo com IA | abre o Video Studio (só se o servidor confirmar) | — |
| Vídeo com fotos | Conector de Vídeo com Fotos | abre o Video Studio | — |
| Apresentação | Conector de Apresentações | abre os slides do Design Premium | — |
| Edição de imagem | Conector de Edição | abre o editor com a imagem anexada | — |
| Documento | Conector de Documentos | abre o Vertal Office (documento anexado já entra aberto) | — |
| Planilha | Conector de Planilhas | abre o gerador de planilhas | — |
| Avatar | Conector de Avatar | abre o Avatar (só se o servidor confirmar) | — |
| Cortes | Conector de Cortes | abre o Vertal Clips | — |
| Download | Conector de Download | abre o Universal Downloader | — |
| Pesquisa | Conector de Pesquisa | abre o Vertal Notebook | — |
| Relógio | Conector de Relógio | abre o Vertal Clock | — |
| Site e app | Conector de Sites e Apps | abre o construtor (`/builder`) | — |

Pendentes de conexão (aparecem como "Ainda não conectado", nunca executam e nunca cobram):

- **Código avulso** (o Gerador de Código estava "em desenvolvimento").
- **Desenho técnico com IA** (a função `cad-generate` não está publicada).
- **Protótipos de telas** (o editor existe no código, mas não tem rota no painel atual).
- **Transcrição de áudio** (a função `transcribe-audio` não está publicada).

O antigo "Gerador de Imagens" do componente `CreativePanel` (sem rota) **não** virou conector: sem chave no navegador ele
devolvia uma imagem de exemplo, e o Input Universal não usa demonstração no lugar de integração real.

### Verificação no servidor

Antes de mostrar como conectados, o Input Universal pergunta ao servidor, sem custo:

- `creative-music` → `action: "config"` (música disponível?)
- `creative-video` → `action: "capabilities"` (vídeo com IA e avatar disponíveis?)

Se a pergunta falhar, a capacidade fica pendente: melhor "ainda não conectado" do que erro na hora.

## Regras para o cliente

- A tela do cliente mostra só capacidades, progresso e resultados. Funções, modelos, provedores e chaves ficam na visão
  administrativa (há teste que garante isso).
- O plano aparece **antes** de qualquer cobrança, com a estimativa em créditos; nada é criado até o cliente tocar em
  **Criar**. Créditos insuficientes desabilitam o botão.
- Sem crédito no meio da execução, o orquestrador não tenta outro conector nem cobra as peças seguintes.
- Erros aparecem em frases simples ("Esta parte não pôde ser criada agora. Se algum crédito foi usado, ele é devolvido.").
  O histórico do cliente guarda só o código do erro; o detalhe técnico vai para o console.
- Anexos não saem do navegador para o histórico: só nome e tipo entram no plano.

## Área administrativa (`/admin/conectores`)

- Estado de cada conector (conectado, verificando, pendente, desligado), função, provedores e **nomes** dos Secrets.
- Ligar/desligar conector e agente; prioridade (ordem das alternativas). Vale para os próximos pedidos.
- Agentes do servidor já cadastrados (`agent_registry`), reaproveitados pelos conectores.
- Execuções recentes de todos os clientes, sucessos e falhas por conector e créditos cobrados.

**Secrets**: valores nunca passam pela tela nem pelo código. A equipe cria e troca no painel do Supabase (projeto
kubovibe → Edge Functions → Secrets).

### Como ligar uma tecnologia nova

1. Acrescente o conector em `connectors.ts` (nome para o cliente, capacidade, agente, prioridade e a parte `admin`).
2. Se ele executa sozinho, escreva o adaptador em `executors.ts`.
3. Crie os Secrets no painel do Supabase.

A tela do cliente não muda: a capacidade aparece sozinha no Input Universal.

## Banco de dados

Migração `supabase/migrations/20261217230000_vertal_universal_input.sql` (só tabelas novas):

- `vertal_universal_runs`: um registro por pedido (pedido, idioma, plano, resultados, créditos). RLS: cada cliente lê e
  grava só os próprios; admin lê todos.
- `vertal_universal_settings`: ajustes da equipe (conector/agente ligado, prioridade). RLS: logado lê; só admin grava.

Sem a migração, o Input Universal funciona do mesmo jeito: histórico no navegador e todos os conectores no padrão.

## Interruptor

Ligado por padrão. `VITE_VERTAL_UNIVERSAL_INPUT=false` esconde o Input Universal e o Painel Criativo volta a ser
exatamente o de antes.

## Engine guard

O `App.tsx` ganhou só duas linhas novas marcadas `UNIVERSAL_INPUT` (import preguiçoso da área administrativa e a rota
`/admin/conectores`). A regra `universalInputAllow` em `scripts/vertal-code-ai/engine-guard.mjs` aceita só essas linhas.
Nenhum arquivo do motor (creative-router, creative-design, chatAgent) mudou.

## Testes

- `src/test/universal-input-core.test.ts`: interpretação (pt/en/es, quantidades, anexos), plano dos agentes, pendentes,
  ajustes da área administrativa, fallback, sem crédito, adaptadores, verificações e histórico.
- `src/test/universal-input-ui.test.tsx`: tela sem tecnologia exposta, plano antes de cobrar, entrega na mesma tela,
  abertura das ferramentas existentes, estatísticas da área administrativa.
- `src/test/universal-input-engine.test.ts`: engine guard do `App.tsx`.

## Próximas etapas

- Ferramentas abertas pelo Input Universal lerem o pedido já preenchido (hoje o pedido vai copiado para a área de
  transferência).
- Interpretação com IA no servidor para pedidos ambíguos (hoje é por regras, grátis e previsível).
- Ligar os conectores pendentes quando as funções forem publicadas.

## Etapa 2: ferramenta do agente da Vertal AI (Vertal Chat + Vibe Code)

O agente do Vertal Chat e do Vibe Code agora consulta o Input Universal antes de responder. Detalhes em
[VERTAL-INPUT-UNIVERSAL-AGENTE.md](./VERTAL-INPUT-UNIVERSAL-AGENTE.md).

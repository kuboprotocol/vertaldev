# Vigia de Mesas (IA)

Subpágina do Painel Criativo em `/creative/vigia-mesas`. A câmera que o restaurante já tem (celular, webcam,
arquivo de vídeo ou câmera IP) vigia as mesas, tudo dentro do navegador.

Ideia de origem: short do Fabiano Carvalho, "A câmera de IA que vigia as mesas do seu restaurante".

## O que faz

- **Mesas**: o dono desenha retângulos ou polígonos sobre a imagem, dá nome e marca uma área de entrada/fila.
  Fica salvo no `localStorage` do navegador, por conta (`vertal.vigiaMesas.v1:<user_id>`). Sem migração.
- **Cores**: verde = livre; vermelho = cliente sentado, com cronômetro; amarelo = vagou e falta limpar.
- **Alertas** (tela + bipe + notificação do navegador, se permitida): cliente sentado há 5 min sem garçom
  (ajustável) e mesa vaga há 3 min sem limpeza (ajustável). Registro de eventos na lateral.
- **Fila**: pessoas na área de entrada e a mesa que deve vagar primeiro
  (`estadia média − tempo já sentado + limpeza média`; sem histórico usa os padrões dos Ajustes).
- **Relatório**: por dia da semana e hora — chegadas por dia, mesas ocupadas em média e **garçons sugeridos**
  = `arredondar para cima(mesas ocupadas em média ÷ mesas por garçom)`, mínimo 1 em hora com movimento
  (mesas por garçom = 4, ajustável). Mais estadia média, tempo até o 1º atendimento e tempo de limpeza.
  CSV no padrão do Excel brasileiro (`;`, vírgula decimal, BOM).
- **Demonstração**: salão simulado com 6 mesas (1 s = 30 s), sem câmera e sem modelo. O histórico da
  demonstração fica só na memória e não se mistura com o do salão.
- **Vertal Chat**: `/creative/vigia-mesas?chat=1` abre o mesmo Vertal Chat com o preset "Vigia de Mesas".
  A sugestão manda o pedido completo do app como mensagem normal do usuário (`VIGIA_MESAS_APP_BRIEF`).
  Nada muda no motor, nos prompts nem no roteamento.

## Detecção (100% no aparelho)

MediaPipe Tasks Vision `1.3.0` + EfficientDet-Lite0 (Apache-2.0), carregados do CDN na primeira vez que uma
câmera liga (~20 MB, depois em cache). 4 quadros por segundo. Nenhum quadro, imagem ou rosto é enviado
ou guardado: só horários e contagens.

Heurísticas (o dono corrige com os botões **Atendido**, **Limpa** e **Liberar**):

- Cliente = pessoa **sentada** (caixa larga) dentro da mesa por 10 s. Pessoa **em pé** sozinha (garçom limpando)
  não ocupa a mesa. Falhas curtas do detector (até 3 s) não zeram a chegada.
- Garçom = pessoa **em pé** (altura/largura em pixels ≥ 1,6) por 3 s numa mesa ocupada, depois de 45 s de
  acomodação. É uma estimativa: câmera muito de cima confunde em pé e sentado.
- Saída = 30 s sem ninguém sentado (a estadia termina no instante em que saíram).
- Limpa = a câmera viu louça/comida (copo, garrafa, taça, tigela, talheres, comida do COCO) e depois deixou de
  ver por 15 s. Se nunca viu louça, espera o toque "Limpa". Se um cliente senta depois que a louça sumiu,
  a limpeza conta no instante em que sumiu.
- Câmera IP: só funciona se a câmera liberar CORS (o navegador não deixa ler a imagem de outro site sem isso).
  O endereço não é salvo (pode ter senha).

## LGPD

Processamento local, sem imagem e sem rosto; aviso na página lembrando que o restaurante precisa de um aviso
visível de câmera no salão.

## Flag (padrão: desligada)

| Variável (build do front) | Efeito |
|---|---|
| `VITE_VERTAL_VIGIA_MESAS=true` | Liga a rota, o cartão no Painel Criativo e o preset do chat. Desligada: a rota volta para `/creative` e nada aparece. |
| `VITE_VERTAL_VIGIA_MESAS_USER_IDS` | Quem vê (uuid separados por vírgula). **Vazio = só a conta do Laércio** (`5441b397-7be8-44fc-87e8-8057fdb79a0e`). `"*"` = todos (decisão dele). |

Ligar só para o Laércio: `VITE_VERTAL_VIGIA_MESAS=true` no ambiente de build (ex.: `.env.production`), sem
mexer na lista, e publicar. Desligar: tirar a variável ou `false`. Não há parte no servidor.

## Arquivos

- `src/lib/vigiaMesas/` — `engine.ts` (estados, cronômetros, alertas, fila), `report.ts` (relatório + CSV),
  `geometry.ts`, `storage.ts`, `demo.ts`, `detector.ts` (MediaPipe pelo CDN), `flags.ts`, `i18n.ts`.
- `src/components/vigia-mesas/` — palco, desenho das mesas, painéis, hook e o cartão do Painel Criativo.
- `src/pages/creative/VigiaMesasPage.tsx` — página e preset do Vertal Chat.
- Testes: `src/test/vigia-mesas.test.ts` (motor, alertas, fila, relatório, CSV, flag, armazenamento, demo)
  e `src/test/vigia-mesas-ui.test.tsx` (portão, cartão, preset, demonstração na tela).

Arquivos compartilhados tocados (só linhas novas): `src/App.tsx` (1 import lazy + 1 rota),
`src/pages/CreativePage.tsx` (1 import + `<VigiaMesasPromo />`, que não desenha nada com a flag desligada),
`THIRD_PARTY_NOTICES.md`.

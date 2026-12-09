# KYC/AML — desenho do fluxo (RASCUNHO PARA ADVOGADO)

> **RASCUNHO PARA ADVOGADO.** Desenho de produto, não implementado. Nenhum dado de identidade é coletado hoje.
> A pergunta central para o jurídico é a 1: se um software **não custodial** que monta a transação e cobra 0,10% é
> "prestadora de serviços de ativos virtuais" no sentido da Lei 14.478/2022 e das Resoluções BCB 519/520/521.

## 1. Perguntas que decidem o desenho

1. O Vertal Trade AI (carteira do próprio usuário, a Vertal nunca toca no dinheiro nem nas chaves, cobra taxa por
   operação) precisa de autorização do Banco Central? Se sim, em qual modalidade? Se não, quais obrigações restam?
2. A taxa de 0,10% muda a resposta (intermediação remunerada)? E se a taxa fosse cobrada só fora do Brasil?
3. Há dever de KYC/AML para software não custodial? Se não houver dever legal, vale fazer por política de risco?
4. Quais jurisdições bloquear desde o dia 1 (hoje: Polymarket fora do Brasil/EUA; lista de sanções)?
5. Guarda de registros: prazo (a Lei 9.613/1998 fala em 5 anos para quem é obrigado), forma e quem guarda (Vertal ou fornecedor).

## 2. Quando o KYC entraria (proposta)

| Nível | Pode fazer | Exige |
|---|---|---|
| 0 — hoje | testnet e conta simulada | só conta Vertal (e-mail) |
| 1 — mainnet, valores baixos | operações até um teto diário (a definir com o jurídico) | nome, CPF, data de nascimento, país de residência, aceite dos termos e do aviso de risco, triagem de sanções/PEP |
| 2 — mainnet, valores maiores | teto maior | documento com foto + prova de vida (liveness) por fornecedor, comprovante de endereço |
| Bloqueado | nada em mainnet | país restrito, sanção, documento inválido, risco alto na carteira |

Teto, valores e o que conta como "valores baixos" são decisão do jurídico; o código já tem limites por usuário (Fase 5)
que só podem apertar os globais.

## 3. Fluxo (mainnet, quando existir)

1. Usuário pede para ligar a mainnet → tela de termos + aviso de risco (versões numeradas; aceite guardado com data/hora e versão).
2. Coleta mínima (nível 1) → validação de CPF (dígitos + situação cadastral via fornecedor) → triagem de sanções (ONU,
   OFAC, UE, listas nacionais) e PEP → resultado: aprovado / revisão manual / recusado.
3. Triagem da carteira conectada (análise on-chain por fornecedor: ligação com mixers, sanções, golpes conhecidos).
   Repetir a cada nova carteira e periodicamente.
4. Monitoramento de operações: regras simples (fracionamento logo abaixo do teto, muitas carteiras novas, padrão
   circular, contrapartes de alto risco) → alerta para revisão humana. **Nada de bloqueio automático de fundos**: a
   Vertal não custodia; o efeito possível é recusar montar novas propostas.
5. Comunicação ao COAF, se o jurídico confirmar o dever (prazos e formato a confirmar).
6. Recusa sempre com motivo genérico ao usuário (sem expor a regra), canal de contestação e revisão humana.

## 4. Dados — o mínimo possível (LGPD)

- A Vertal guarda: id do usuário, nível, resultado e data da verificação, id do processo no fornecedor, versão dos
  termos aceitos. **Não** guarda foto de documento nem selfie (ficam no fornecedor, sob contrato de operador).
- Base legal a confirmar: cumprimento de obrigação legal (se houver) ou legítimo interesse/prevenção à fraude.
- Prazo de guarda, direito de acesso/correção/eliminação e encarregado (DPO): a definir.
- Transferência internacional: se o fornecedor for de fora, cláusulas da ANPD.

## 5. Fornecedores (não escolhidos)

Critérios: cobertura de CPF e documentos brasileiros, liveness, sanções/PEP, análise on-chain das redes do produto
(Solana, Base, Stellar, Boba, Nervos, Shibarium), API sem guardar imagem na Vertal, preço por verificação, contrato LGPD.
A escolha é do Laércio depois do parecer.

## 6. Fora do escopo deste rascunho

Custódia, conversão para reais (on/off-ramp), cartões, empréstimos, alavancagem e derivativos — o produto não faz nada
disso e o código recusa pedidos assim.

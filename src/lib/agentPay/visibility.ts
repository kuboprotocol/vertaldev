// Vertal Agent Pay — regras de tela da fase 1 (puras, testadas em src/test/vertal-agent-pay.test.ts).

/**
 * Qual pedido o Vertal Chat mostra agora: o cartão pertence ao turno que o abriu. Quando o cliente manda outra mensagem
 * (ex.: pede um rascunho do Instagram), o cartão some — ele não fica pendurado embaixo de respostas sem relação.
 * `anchors` guarda, por pedido, quantas mensagens do cliente havia quando ele apareceu pela 1ª vez.
 */
export function agentPayChatVisible(open: { key: string } | null, userTurns: number | undefined, anchors: Map<string, number>): boolean {
  if (!open) return false;
  if (typeof userTurns !== 'number') return true;
  if (!anchors.has(open.key)) anchors.set(open.key, userTurns);
  return anchors.get(open.key) === userTurns;
}

/** Fase 1 só aceita chave publicável de TESTE (pk_test_). Qualquer outra (pk_live_) é ignorada. */
export function testPublishableKey(key: unknown): string | null {
  return typeof key === 'string' && /^pk_test_/.test(key) ? key : null;
}

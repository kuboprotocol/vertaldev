// Vertal Trade AI · Fase 3 · PRONTIDÃO PARA MAINNET — só código de checagem, atrás de VERTAL_TRADE_MAINNET (DESLIGADO).
//
// Nada aqui libera mainnet. A execução em mainnet NÃO está implementada nesta fase (MAINNET_EXECUTION_IMPLEMENTED =
// false): mesmo com o flag ligado e todos os itens marcados, o handler continua respondendo 403 "mainnet_blocked".
// Os itens só podem ser marcados por quem administra o VERTAL_GPU_CONFIG (VERTAL_TRADE_LEGAL_OK_<ID>="true"), depois
// do parecer escrito do jurídico. O checklist completo, com o que o jurídico precisa aprovar, está em
// docs/VERTAL-TRADE-AI.md §16.

import { truthy, type TradeEnv } from "./config.ts";

export const MAINNET_EXECUTION_IMPLEMENTED = false as const;

export interface ReadinessItem {
  id: string;
  area: "legal" | "regulatory" | "tax" | "security" | "operations";
  /** Base normativa (para o jurídico conferir). */
  basis: string;
  /** O que precisa estar aprovado/feito. */
  requirement: string;
}

export const MAINNET_CHECKLIST: ReadinessItem[] = [
  { id: "VASP_CLASSIFICATION", area: "legal", basis: "Lei 14.478/2022 (marco dos ativos virtuais), art. 5º", requirement: "Parecer: a Vertal (carteira não custodial + agentes + taxa de 0,10%) é ou não 'prestadora de serviços de ativos virtuais' (intermediação/negociação)." },
  { id: "BCB_AUTHORIZATION", area: "regulatory", basis: "Resoluções BCB 519/2025 (autorização das SPSAVs), 520/2025 (constituição e funcionamento) e 521/2025 (câmbio e capitais internacionais)", requirement: "Se for prestadora: autorização do Banco Central (ou enquadramento fora do regime), capital mínimo, governança, prazos de adequação." },
  { id: "CVM_SIGNALS", area: "regulatory", basis: "Lei 6.385/1976; Resolução CVM 19/2021 (consultor) e CVM 20/2021 (analista); Parecer de Orientação CVM 40/2022 (criptoativos)", requirement: "Sinais/análises dos agentes: não constituir recomendação de investimento individualizada nem análise de valores mobiliários sem registro; textos e avisos aprovados." },
  { id: "AML_KYC", area: "regulatory", basis: "Lei 9.613/1998 (lavagem de dinheiro) e Res. BCB 520/2025; Lei 14.478/2022 art. 12", requirement: "Política de PLD/FT, KYC proporcional, monitoramento de transações e comunicação ao COAF quando aplicável." },
  { id: "CONSUMER_TERMS", area: "legal", basis: "CDC (Lei 8.078/1990); Marco Civil (Lei 12.965/2014)", requirement: "Termos de uso e aviso de risco (perda total possível, sem promessa de retorno), cobrança da taxa clara antes de cada operação." },
  { id: "LGPD", area: "legal", basis: "Lei 13.709/2018 (LGPD)", requirement: "Base legal e RIPD para endereços de carteira, histórico de operações e logs de segurança; retenção definida." },
  { id: "TAX", area: "tax", basis: "IN RFB 1.888/2019 (declaração de operações com criptoativos) e enquadramento fiscal do MEI/empresa", requirement: "Obrigações acessórias da Vertal e do usuário; regime tributário compatível com a receita da taxa (o MEI pode não comportar)." },
  { id: "SECURITY_AUDIT", area: "security", basis: "Boas práticas (OWASP ASVS; auditoria de smart contract se houver contrato próprio)", requirement: "Auditoria externa do pipeline de aprovação/assinatura, teste de intrusão, revisão dos adaptadores mainnet e plano de resposta a incidentes." },
  { id: "OPS_LIMITS", area: "operations", basis: "Política interna", requirement: "Limites de mainnet por usuário, kill switch testado, monitoramento 24×7 e procedimento de suspensão." },
];

export interface ReadinessReport {
  mainnetFlag: boolean;
  executionImplemented: false;
  executionAllowed: false;
  items: Array<ReadinessItem & { approved: boolean }>;
  approvedCount: number;
  total: number;
}

export function mainnetReadiness(env: TradeEnv): ReadinessReport {
  const items = MAINNET_CHECKLIST.map((i) => ({ ...i, approved: truthy(env[`VERTAL_TRADE_LEGAL_OK_${i.id}`]) }));
  return {
    mainnetFlag: truthy(env.VERTAL_TRADE_MAINNET),
    executionImplemented: MAINNET_EXECUTION_IMPLEMENTED,
    // Sempre falso nesta fase, mesmo com tudo marcado: liberar exige outra fase de código + revisão.
    executionAllowed: false,
    items,
    approvedCount: items.filter((i) => i.approved).length,
    total: items.length,
  };
}

/**
 * DNS no Vertal Code (Vibe Code / vibe-code-agent e VERTAL Code AI). PURO, testável.
 *
 * Fluxo da confirmação no Vibe Code (sem migração): quando o Vertal.app pede confirmação, o agente grava um
 * passo {kind:"dns", status:"pending", detail: resumo, dnsPending: selo} na mensagem da IA (coluna `steps` de
 * vibe_messages, que já existe) e pergunta "Responda **sim**". No pedido seguinte do cliente, o servidor acha
 * esse passo na última mensagem da IA: se a mensagem nova for um "sim" explícito, aplica com o token; qualquer
 * outra resposta descarta (nada muda). O modelo nunca vê o selo nem o token.
 */
import { DNS_CODE_ACTION_LINE, DNS_CODE_RULE, parseDnsCall, type DnsCall } from "./core.ts";
import { repairAgentJson } from "../chatOrchestrator.ts";

/** Chamadas de DNS por pedido do Vibe Code (leitura + criação), para o loop não martelar o servidor. */
export const MAX_DNS_CALLS_PER_REQUEST = 6;

export interface StoredRow {
  role?: unknown;
  steps?: unknown;
}

/**
 * Selo pendente na última mensagem da IA (linhas em qualquer ordem cronológica; `newestFirst` diz qual).
 * Só a ÚLTIMA mensagem da IA conta: se o cliente já respondeu outra coisa e a IA respondeu, o pendente caducou.
 */
export function findPendingDns(rows: StoredRow[] | null | undefined, newestFirst = true): { pending: string; summary: string } | null {
  const list = [...(rows ?? [])];
  if (!newestFirst) list.reverse();
  const lastAssistant = list.find((r) => r?.role === "assistant");
  if (!lastAssistant || !Array.isArray(lastAssistant.steps)) return null;
  for (let i = lastAssistant.steps.length - 1; i >= 0; i--) {
    const st = lastAssistant.steps[i] as Record<string, unknown> | null;
    if (st && st.kind === "dns" && st.status === "pending" && typeof st.dnsPending === "string") {
      return { pending: st.dnsPending, summary: typeof st.detail === "string" ? st.detail : "" };
    }
  }
  return null;
}

/** Bloco do prompt do Vibe Code (só com a flag ligada para a conta e a conversa falando de DNS/domínio). */
export function dnsCodePromptBlock(): string {
  return `\n\nDNS do domínio do cliente (ação extra no array "actions"): ${DNS_CODE_ACTION_LINE}\n${DNS_CODE_RULE}`;
}

/** Texto para o cliente quando a mudança precisa de confirmação. */
export function dnsConfirmQuestion(summary: string): string {
  return `${summary.trim()} Responda **sim** para eu aplicar (qualquer outra resposta cancela; nada muda até lá).`;
}

/**
 * Ações {"type":"dns","name":…,"args":…} da resposta crua do modelo. O parser do motor (vibeAgentCore) não muda:
 * ele ignora o tipo desconhecido e aqui lemos só as ações de DNS, já validadas (sem confirmationToken).
 */
export function parseDnsActionsFromRaw(raw: string): DnsCall[] {
  const fixed = repairAgentJson(raw ?? "");
  const list = fixed && Array.isArray((fixed.value as { actions?: unknown }).actions) ? (fixed.value as { actions: unknown[] }).actions : [];
  return list
    .filter((a): a is Record<string, unknown> => !!a && typeof a === "object" && (a as { type?: unknown }).type === "dns")
    .map((a) => parseDnsCall({ name: a.name, args: a.args }))
    .filter((c): c is DnsCall => !!c)
    .slice(0, MAX_DNS_CALLS_PER_REQUEST);
}

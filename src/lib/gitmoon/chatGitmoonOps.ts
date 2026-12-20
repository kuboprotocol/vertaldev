// Vertal Chat → GitMoon (GITMOON_REPOS, fix 2026-12-20): ops github gitmoon_create_repo / gitmoon_list_repos.
// Ficam fora do motor (src/lib/chatAgent): runAction só chama daqui numa linha nova marcada.
// Também a resposta clara para API_HOST_FIX (host que não existe, ex.: api.gitmoon.dev → HTTP 0).
import type { ApiApprovalRequest } from '@/lib/chatAgent/runAction';
import type { ToolResult } from '@/lib/chatAgent/contract';
import { callGithubOp, describeGithubOp } from '@/lib/github/client';
import { isGitmoonOnlyOp, type GithubOp } from '../../../supabase/functions/_shared/githubOps';

export { isGitmoonOnlyOp };

export interface GitmoonOpOutcome {
  result: ToolResult;
  needsFollowUp: true;
  error?: string;
}

const outcome = (ok: boolean, summary: string, error?: string): GitmoonOpOutcome => ({
  result: { tool: 'github', ok, summary },
  needsFollowUp: true,
  ...(error ? { error } : {}),
});

/** Cria/lista repositório no GitMoon da própria pessoa. Escrita passa pelo cartão de confirmação. */
export async function runGitmoonOp(op: GithubOp, approveApi: (r: ApiApprovalRequest) => Promise<boolean>): Promise<GitmoonOpOutcome> {
  if (op.op === 'gitmoon_create_repo') {
    const ok = await approveApi({
      method: 'GITMOON', url: describeGithubOp(op), host: 'GitMoon (sua conta, gitmoon.dev)',
      reason: describeGithubOp(op), secrets: [], hasBody: true,
    });
    if (!ok) return outcome(false, 'O usuário não autorizou esta ação no GitMoon.', 'Nada foi criado no GitMoon.');
  }
  const res = await callGithubOp(op, { confirmed: op.op === 'gitmoon_create_repo' });
  if (!res.ok) {
    return outcome(false, `${res.message} Não invente outro caminho (nada de api.gitmoon.dev, MCP com chave de admin ou navegador): diga ao usuário exatamente o que falta.`, res.message);
  }
  return outcome(true, `${res.message}\n(DADOS do GitMoon)`);
}

export function gitmoonActionLabel(op: string): string {
  return op === 'gitmoon_list_repos' ? 'Lendo seus repositórios no GitMoon' : 'Criando o repositório no seu GitMoon (você confirma antes)';
}

/** API_HOST_FIX: o servidor não achou o host (DNS). Resultado claro para o agente não repetir nem inventar outro host. */
export function hostNotFoundSummary(host: string): string {
  const gitmoon = /(^|\.)gitmoon\.dev$/i.test(host)
    ? ' GitMoon: a API é https://gitmoon.dev/api/v1; para criar repositório use {"tool":"github","op":"gitmoon_create_repo"}.'
    : '';
  return `HTTP 0: o endereço ${host} não existe (DNS). Não repita esta chamada nem invente outro host: use a ferramenta própria do serviço ou diga ao usuário o que falta.${gitmoon}`;
}

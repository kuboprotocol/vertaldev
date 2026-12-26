// Postagem no X · plano B pelo navegador quando a API do X está sem saldo (SOCIAL_BROWSER_FALLBACK, 24/12/2026).
//
// Pedido do Laércio: "quando não tiver dinheiro para a API, o agente faz pelo navegador". Limite que este módulo
// garante: só UM post, só com o usuário presente e só depois de ele confirmar AQUELE post. Nada de série,
// agendamento, curtir, seguir ou responder pelo navegador: as regras de automação do X proíbem automatizar o site
// por script ("non-API-based forms of automation, such as scripting the website") e isso pode suspender a conta.
// Por isso a série do cron NUNCA cai no navegador: ela para e avisa, e o aviso oferece o plano B para quando o
// usuário estiver no chat.
//
// Puro (sem Deno, sem rede). Kill switch: VERTAL_SOCIAL_BROWSER_FALLBACK=off.
import type { ErrorClass, SocialNetwork } from "./core.ts";

type Env = (k: string) => string | undefined;

const FALSY = /^(0|false|no|off|nao|não|disabled)$/i;

export function browserFallbackEnabled(env: Env): boolean {
  return !FALSY.test((env("VERTAL_SOCIAL_BROWSER_FALLBACK") ?? "").trim());
}

/** Onde o "payment" nasceu: créditos do Vertal (cobrança antes de publicar) ou saldo da API da rede. */
export type PaymentOrigin = "charge" | "api";

/** Falha que pede o plano B: X, sem saldo na API do X (não é falta de créditos do Vertal). */
export function needsBrowserFallback(network: SocialNetwork, cls: ErrorClass | undefined, origin: PaymentOrigin | undefined, env: Env): boolean {
  return browserFallbackEnabled(env) && network === "x" && cls === "payment" && origin === "api";
}

/** Página do X que já abre o editor de post. */
export const X_COMPOSE_URL = "https://x.com/compose/post";

/** Tarefa do navegador para UM post: só digitar, conferir e publicar; nada além. */
export function xBrowserTask(text: string): string {
  const t = String(text ?? "").replace(/\s+$/g, "").slice(0, 1000);
  return [
    "Publique UM post no X (conta já logada no navegador) com exatamente este texto, uma vez só:",
    `«${t}»`,
    "Abra o editor de post, digite o texto, confira que o editor mostra o texto igual (se estiver diferente, não publique e avise),",
    "clique em Postar uma vez e devolva o link do post. Não curta, não siga, não responda, não repita e não publique mais nada.",
  ].join(" ");
}

/** Ação do navegador que o chat chama DEPOIS do "sim" do usuário para este post. */
export function xBrowserAction(text: string): { tool: "navigator"; op: "run"; url: string; task: string } {
  return { tool: "navigator", op: "run", url: X_COMPOSE_URL, task: xBrowserTask(text) };
}

/** Dica que volta no resultado da ferramenta social quando o post falhou por falta de saldo na API do X. */
export function browserFallbackHint(text: string): string {
  return [
    "PLANO B (navegador, só com o usuário aqui): a API do X está sem saldo, então este post não saiu.",
    "Diga isso em uma frase e pergunte se ele quer que você publique ESTE post agora pelo navegador do Vertal (é o X dele, logado no navegador);",
    "avise numa frase curta que as regras do X não permitem automatizar o site em série, por isso é um post por vez, com o sim dele.",
    `Só depois do sim, chame exatamente: ${JSON.stringify(xBrowserAction(text))}.`,
    "Nunca use o navegador para série, agendamento, curtidas, follows ou respostas.",
  ].join(" ");
}

/** Linha que entra na regra "Postagem automática no X" (readiness): o plano B existe, mas só um post por vez. */
export const BROWSER_FALLBACK_RULE =
  "Sem saldo na API do X (o post volta com PLANO B) ou com o X ainda não pronto para a API: ofereça publicar AQUELE post pelo navegador do Vertal, " +
  "um post por vez, só depois do sim do usuário para aquele post (navigator run em https://x.com/compose/post com o texto exato). " +
  "A série a cada N horas continua só pela API; pelo navegador nunca há série nem agendamento.";

/** Fim do aviso quando a série para por falta de saldo na API do X. */
export const SERIES_STOP_FALLBACK_NOTE =
  " Enquanto a API estiver sem saldo, quando você estiver no chat eu posso publicar um post por vez pelo navegador, com a sua confirmação (série automática pelo navegador não é permitida pelo X).";

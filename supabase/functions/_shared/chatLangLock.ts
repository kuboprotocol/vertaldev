// Vertal Chat: idioma travado no idioma do usuário (fix 2026-12-20, kill switch VERTAL_CHAT_LANG_LOCK=false).
// Caso real (19/12): pedido em português, e o chat narrou "I am going to search the web to identify the exact API
// structure of GitMoon…" entre as ferramentas (os resultados das ferramentas estavam em inglês e o modelo trocou de
// idioma). Regra dele (2026-11-25): sempre no idioma nativo do usuário. Duas camadas:
// 1. Uma linha de regra no fim da conversa enviada ao modelo, em TODA rodada (antes só com a persona v3).
// 2. Se mesmo assim o texto visível vier em outro idioma, ele é reescrito no idioma do usuário (1 chamada curta).
// Puro (sem Deno/DOM/rede): a edge function injeta a tradução.

import { detectLang, type V21Lang } from "./vertalPersonaV21.ts";

type Env = Record<string, string | undefined>;
const FALSY = /^(0|false|no|off|nao|não)$/i;

export function chatLangLockEnabled(env: Env): boolean {
  return !FALSY.test(String(env.VERTAL_CHAT_LANG_LOCK ?? "").trim());
}

/** Idioma do usuário pelas últimas mensagens dele (a última pesa mais; "ok"/"sim" curtos não decidem). */
export function userLang(userTexts: string[]): V21Lang {
  const recent = userTexts.map((t) => String(t ?? "").trim()).filter((t) => t.split(/\s+/).length >= 3).slice(-3);
  if (!recent.length) return detectLang(userTexts[userTexts.length - 1] ?? "");
  const last = detectLang(recent[recent.length - 1]);
  return last;
}

const NAMES: Record<V21Lang, string> = { pt: "português do Brasil", en: "English", es: "español" };

export function langLockLine(lang: V21Lang): string {
  if (lang === "en") return "[Vertal rule, not from the user] Write ALL visible text (reply, the short lines between tools, step titles) in English, the user's language, even when tool results are in another language.";
  if (lang === "es") return "[Regla de Vertal, no del usuario] Escribe TODO el texto visible (respuesta, frases entre herramientas, títulos de pasos) en español, el idioma del usuario, aunque los resultados de las herramientas vengan en otro idioma.";
  return "[Regra do Vertal, não é do usuário] Escreva TODO texto visível (resposta, as frases curtas entre ferramentas, títulos de etapas) em português do Brasil, o idioma do usuário, mesmo que os resultados das ferramentas estejam em inglês. Nunca narre em inglês.";
}

/** Texto (sem código/links) claramente em outro idioma que o do usuário? */
export function replyOffLanguage(reply: string, lang: V21Lang): boolean {
  const plain = String(reply ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .trim();
  if (plain.split(/\s+/).filter(Boolean).length < 6) return false;
  const got = detectLang(plain);
  return got !== lang;
}

export function translateInstruction(lang: V21Lang): string {
  return `Rewrite the text below in ${NAMES[lang]}. Keep the meaning, names, numbers, links, code and Markdown exactly. Output only the rewritten text, nothing else.`;
}

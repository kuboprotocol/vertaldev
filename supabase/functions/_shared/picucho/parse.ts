// Picucho · leitura das respostas dos modelos (pura, testável; roda no Deno e no Vitest).

export interface PicuchoScreen { name: string; html: string }
export interface PicuchoDesign { style: string; screens: PicuchoScreen[] }

const FENCE = /```[a-zA-Z]*\s*\n?|```/g;
export const stripFences = (s: string) => (s ?? "").replace(FENCE, "").trim();

/** Remove o que não pode rodar numa tela de design: scripts, handlers on*, javascript:, iframes, links externos. */
export function sanitizeScreenHtml(html: string): string {
  return (html ?? "")
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script[^>]*\/?>/gi, "")
    .replace(/<(iframe|object|embed|frame|frameset|base|meta|link)\b[^>]*>(?:[\s\S]*?<\/\1\s*>)?/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src|action|formaction)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .replace(/<style[\s\S]*?<\/style\s*>/gi, "")
    .trim();
}

/** CSS sem @import/url externos (o canvas roda sem rede). */
export function sanitizeCss(css: string): string {
  return (css ?? "")
    .replace(/<\/?style[^>]*>/gi, "")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\(\s*(['"]?)\s*(https?:|\/\/|javascript:)[^)]*\)/gi, "none")
    .replace(/expression\s*\(/gi, "(")
    .trim()
    .slice(0, 40_000);
}

const MARKER = /^\s*=+\s*(STYLE|SCREEN\s*:\s*(.+?))\s*=+\s*$/gim;

/** "=== STYLE === … === SCREEN: Nome === …" → {style, screens}. Sem marcadores: usa <style> + o resto como 1 tela. */
export function parseDesign(raw: string, maxScreens = 6): PicuchoDesign | null {
  const text = stripFences(raw);
  if (!text) return null;
  const marks: Array<{ kind: "style" | "screen"; name: string; start: number; end: number }> = [];
  for (const m of text.matchAll(MARKER)) {
    const isStyle = /^STYLE$/i.test(m[1].trim());
    marks.push({ kind: isStyle ? "style" : "screen", name: isStyle ? "" : (m[2] ?? "").trim(), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  let style = "";
  const screens: PicuchoScreen[] = [];
  if (marks.length) {
    marks.forEach((mk, i) => {
      const body = text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : text.length).trim();
      if (mk.kind === "style") style += `\n${body}`;
      else {
        // CSS que o modelo deixou dentro da tela vai para o STYLE (o sistema de design fica num lugar só).
        for (const s of body.matchAll(/<style[^>]*>([\s\S]*?)<\/style\s*>/gi)) style += `\n${s[1]}`;
        const html = sanitizeScreenHtml(body);
        if (html.includes("<")) screens.push({ name: uniqueName(mk.name || `Tela ${screens.length + 1}`, screens), html });
      }
    });
  } else {
    if (!/<[a-z]/i.test(text)) return null;
    for (const s of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style\s*>/gi)) style += `\n${s[1]}`;
    const body = /<body[^>]*>([\s\S]*?)<\/body\s*>/i.exec(text)?.[1] ?? text.replace(/<head[\s\S]*?<\/head\s*>/i, "").replace(/<\/?(html|!doctype)[^>]*>/gi, "");
    const html = sanitizeScreenHtml(body);
    if (html.includes("<")) screens.push({ name: "Tela 1", html });
  }
  if (!screens.length) return null;
  return { style: sanitizeCss(style), screens: screens.slice(0, maxScreens) };
}

function uniqueName(name: string, list: PicuchoScreen[]): string {
  const base = name.replace(/\s+/g, " ").slice(0, 60);
  let n = base;
  let i = 2;
  while (list.some((s) => s.name === n)) n = `${base} ${i++}`;
  return n;
}

/** Resposta de "editar elemento": o primeiro elemento HTML completo, limpo. */
export function parseElement(raw: string): string | null {
  const text = stripFences(raw);
  const a = text.indexOf("<");
  const b = text.lastIndexOf(">");
  if (a < 0 || b <= a) return null;
  const html = sanitizeScreenHtml(text.slice(a, b + 1));
  return html.startsWith("<") ? html : null;
}

/** Space: documento HTML completo (scripts permitidos: roda em iframe sandbox sem mesma origem). */
export function parseSpaceDoc(raw: string): string | null {
  const text = stripFences(raw);
  const i = text.search(/<!doctype html|<html[\s>]/i);
  if (i < 0) return /<body|<main|<div/i.test(text) ? `<!doctype html><html><head><meta charset="utf-8"></head><body>${text}</body></html>` : null;
  const end = text.toLowerCase().lastIndexOf("</html>");
  return (end > i ? text.slice(i, end + 7) : text.slice(i)).replace(/<(iframe|object|embed|base)\b[^>]*>(?:[\s\S]*?<\/\1\s*>)?/gi, "");
}

/** JSON do modelo: tolera cercas, texto antes/depois e vírgula sobrando. */
export function parseJsonLoose(raw: string): Record<string, unknown> | null {
  const text = stripFences(raw);
  const tries = [text];
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    for (const cand of [t, t.replace(/,\s*([}\]])/g, "$1")]) {
      try {
        const v = JSON.parse(cand);
        if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
      } catch { /* tenta a próxima */ }
    }
  }
  return null;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export interface PicuchoQuestion { q: string; options: string[]; recommended: number }
export interface PicuchoPlan {
  kind: "vigilia" | "space" | "design" | "studio" | "swarm" | "answer";
  title: string;
  when: string;
  prompt: string;
  reply: string;
  questions: PicuchoQuestion[];
}

export function normalizePlan(v: Record<string, unknown> | null, fallbackPrompt: string): PicuchoPlan {
  const kinds = ["vigilia", "space", "design", "studio", "swarm", "answer"] as const;
  const kind = kinds.includes(v?.kind as never) ? (v!.kind as PicuchoPlan["kind"]) : "answer";
  const questions = (Array.isArray(v?.questions) ? v!.questions : [])
    .map((q) => {
      const o = (q ?? {}) as Record<string, unknown>;
      const options = (Array.isArray(o.options) ? o.options : []).map((x) => str(x, 80)).filter(Boolean).slice(0, 4);
      const rec = Number(o.recommended);
      return { q: str(o.q, 200), options, recommended: Number.isInteger(rec) && rec >= 0 && rec < options.length ? rec : 0 };
    })
    .filter((q) => q.q && q.options.length >= 2)
    .slice(0, 2);
  return {
    kind,
    title: str(v?.title, 80) || fallbackPrompt.slice(0, 60),
    when: kind === "vigilia" ? str(v?.when, 120) || "todo dia às 8h" : "",
    prompt: str(v?.prompt, 2000) || fallbackPrompt.slice(0, 2000),
    reply: str(v?.reply, 1600),
    questions,
  };
}

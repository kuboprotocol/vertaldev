// Vibe Code · resposta não promete "na próxima volta" o que já entregou (VIBE_HEALTH, 10/12/2026).
//
// Visto no teste do Laércio ("quero que o Vibe Code funcione direito assim como o chat"): o agente já tinha preparado
// 15–17 arquivos, mas a resposta começava com o plano do modelo no futuro e pedindo confirmação:
//   "Primeiro o plano dos arquivos; na próxima volta entrego o código completo."
//   "Próximo passo: você conecta o Supabase e eu gero os arquivos."
//   "... pronto para você rodar. Confirma esse foco?"
// A pessoa lê que nada foi feito e responde "continue"/"sim" à toa (mais uma volta e mais créditos).
//
// Regra: quando ESTA rodada preparou ou gravou arquivos, tira dos parágrafos de resumo (os que vêm antes da lista
// "Preparei/Commitei N arquivo(s)") só as frases que prometem entregar código/arquivos numa próxima volta e a
// pergunta de confirmação solta no fim do resumo. Perguntas de verdade ("Antes de seguir, preciso saber: …") e os
// requisitos ficam. Sem arquivos nesta rodada → texto igual. Nunca devolve vazio. Módulo puro.

const FILE_LIST = /^(?:Preparei|Commitei|I prepared|I committed|Preparé|Hice commit)(?=\s)/i;

/** Frase que promete entregar o código/arquivos depois (pt, en, es). */
const FUTURE_DELIVERY: RegExp[] = [
  /\bprimeiro\s+o\s+plano\b/i,
  /\b(?:na|numa|no|num)\s+pr[óo]xim[ao]\s+(?:volta|rodada|etapa|resposta|mensagem|passo|turno)\b.*\b(?:entreg\w*|ger[oa]\w*|cri[oa]\w*|mand\w*|envi\w*|escrev\w*|mont\w*|c[óo]digo|arquivos?)\b/i,
  /\bpr[óo]ximo\s+passo\s*:.*\b(?:eu\s+)?(?:ger[oa]\w*|cri[oa]\w*|entreg\w*|mont\w*|escrev\w*)\b.*\b(?:arquivos?|c[óo]digo|app|aplicativo)\b/i,
  /\b(?:in|on)\s+the\s+next\s+(?:turn|round|step|reply|message)\b.*\b(?:deliver|generate|write|send|create|build)\w*\b/i,
  /\bnext\s+step\s*:.*\bI(?:'ll| will)\s+(?:generate|write|create|build|deliver)\b.*\b(?:files?|code|app)\b/i,
  /\bfirst\s+the\s+(?:file\s+)?plan\b/i,
  /\ben\s+la\s+pr[óo]xima\s+(?:vuelta|ronda|respuesta|etapa)\b.*\b(?:entreg\w*|gener\w*|escrib\w*|cre[oa]\w*|c[óo]digo|archivos?)\b/i,
  /\bprimero\s+el\s+plan\b/i,
];

/** Pedido de confirmação solto no fim do resumo, depois de já ter feito. */
const TRAILING_CONFIRM =
  /^(?:Confirma\b[^?]{0,60}|Posso\s+(?:seguir|continuar|prosseguir)\b[^?]{0,40}|Pode\s+ser|Tudo\s+bem|Combinado|Confirm\b[^?]{0,60}|Shall\s+I\s+(?:proceed|continue|go\s+ahead)\b[^?]{0,40}|Sound\s+good|¿?Confirmas?\b[^?]{0,60}|¿?Puedo\s+(?:seguir|continuar)\b[^?]{0,40})\?$/i;

function sentences(p: string): string[] {
  return p.split(/(?<=[.!?;])\s+/).filter((s) => s.trim());
}

function cleanSummary(p: string): string {
  const kept = sentences(p).filter((s) => !FUTURE_DELIVERY.some((re) => re.test(s)));
  while (kept.length && TRAILING_CONFIRM.test(kept[kept.length - 1].trim())) kept.pop();
  let out = kept.join(" ").trim();
  // "Vou fazer X; " sobrando no fim vira ponto final.
  out = out.replace(/[;,:]\s*$/, ".");
  return out;
}

export function vibeReplyTense(reply: string, opts: { filesReady: boolean }): string {
  try {
    const text = String(reply ?? "");
    if (!opts?.filesReady || !text.trim()) return text;
    const paras = text.split(/\n\n/);
    const listAt = paras.findIndex((p) => FILE_LIST.test(p.trim()));
    if (listAt <= 0) return text; // sem resumo antes da lista (ou sem lista) → igual
    const out: string[] = [];
    paras.forEach((p, i) => {
      if (i >= listAt) return void out.push(p);
      const c = cleanSummary(p);
      if (c) out.push(c);
    });
    const joined = out.join("\n\n");
    return joined.trim() ? joined : text;
  } catch {
    return reply;
  }
}

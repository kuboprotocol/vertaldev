// Vertal Game Kit 3D v2.1 (2026-12-09) · VIBE_GAME_KIT completeness
//
// O agente às vezes promete reescrever arquivos (ex.: "rewrite all of src/game/ … chapters part1..part6") e entrega só
// parte deles porque a resposta acabou. Esta função lista o que foi pedido/prometido e ainda NÃO veio, para o loop pedir
// só o que falta (uma volta extra). Pura e sem rede: só texto do pedido/notas + caminhos.
import { isGameKitEnginePath } from "./index.ts";
import { GAME_ASSETS_PATH } from "./assets.ts";

const FILE_RE = /\b((?:src|app|pages|components|lib|public)\/[\w./-]+\.(?:tsx?|jsx?|css|html|json|md))\b/g;
const RANGE_RE = /\b([a-z][\w-]*?)(\d{1,2})\s*(?:\.{2,3}|…|–|—|-|to|a|até)\s*(?:\1)?(\d{1,2})\b/gi;
const DIR_RE = /\b(?:rewrite|re-write|redo|remake|regenerate|reescrev\w*|refa[çz]\w*|recri\w*)\b[^.\n]{0,40}?\b(?:all|every|todo|toda|todos|tudo)\b[^.\n]{0,12}?((?:src|app)\/[\w/-]+\/)/gi;

const norm = (p: string) => p.replace(/^\.?\//, "");

/** Arquivos pedidos/prometidos (no texto) que não estão em `proposed`. Nunca motor nem assets gerados. Máx. 12. */
export function missingPromisedFiles(input: { texts: string[]; proposed: Iterable<string>; tree: string[] }): string[] {
  const tree = input.tree.map(norm);
  const have = new Set([...input.proposed].map(norm));
  const want = new Set<string>();
  for (const text of input.texts) {
    if (!text) continue;
    for (const m of text.matchAll(FILE_RE)) want.add(norm(m[1]));
    for (const m of text.matchAll(DIR_RE)) { const dir = norm(m[1]); for (const p of tree) if (p.startsWith(dir)) want.add(p); }
    for (const m of text.matchAll(RANGE_RE)) {
      const stem = m[1].toLowerCase(), a = Number(m[2]), b = Number(m[3]);
      if (!(b > a) || b - a > 20) continue;
      for (const p of tree) {
        const base = p.split("/").pop()!.toLowerCase(); const mm = base.match(/^(.*?)(\d{1,2})\.(?:tsx?|jsx?)$/);
        if (mm && mm[1] === stem && Number(mm[2]) >= a && Number(mm[2]) <= b) want.add(p);
      }
    }
  }
  return [...want].filter((p) => !have.has(p) && !isGameKitEnginePath(p) && p !== GAME_ASSETS_PATH && (tree.includes(p) || /^src\/game\//.test(p))).sort().slice(0, 12);
}

/** Mensagem para a volta extra: só os que faltam, completos. */
export function completenessNudge(missing: string[]): string {
  return `Você planejou/foi pedido para entregar estes arquivos e eles ainda NÃO vieram: ${missing.join(", ")}.\n` +
    `Devolva agora cada um deles COMPLETO em edit_file (sem repetir os que já entregou), mantendo o que já foi entregue coerente (mesmos ids, spots e diálogos), com "final": true.`;
}

// O que mostrar do resultado de um agente do hub /agents (AgentDetailPage): o texto legível (Chat agent: output.text /
// output.reply …) e as imagens (Image Editor: output.image_url …). Aceita a resposta inteira do agent-route
// ({ ok, job_id, output }) ou só o `output` gravado em agent_jobs.

export interface AgentOutputView {
  text: string | null;
  images: string[];
}

type Obj = Record<string, unknown>;

const TEXT_KEYS = ['text', 'reply', 'content', 'markdown', 'answer', 'result', 'summary', 'message'] as const;
const IMAGE_KEYS = ['image_url', 'imageUrl', 'image', 'url', 'output_url', 'thumbnail_url'] as const;
const IMAGE_LIST_KEYS = ['images', 'image_urls', 'imageUrls', 'variations', 'results'] as const;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Link de imagem seguro para <img>: https/http com extensão de imagem ou de um storage conhecido, ou data:image. */
export function isImageUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(s)) return true;
  if (!/^https?:\/\//i.test(s)) return false;
  return /\.(png|jpe?g|webp|gif|avif)(\?|#|$)/i.test(s) || /\/storage\/v1\/object\/(public|sign)\//.test(s) || /\/(public-assets|creative-assets)\//.test(s);
}

function outputOf(data: unknown): Obj | null {
  if (!isObj(data)) return null;
  if (isObj(data.output)) return data.output;
  return data;
}

export function agentOutputView(data: unknown): AgentOutputView {
  const out = outputOf(data);
  if (!out) return { text: typeof data === 'string' && data.trim() ? data : null, images: [] };
  let text: string | null = null;
  for (const k of TEXT_KEYS) {
    const v = out[k];
    if (typeof v === 'string' && v.trim() && !isImageUrl(v)) { text = v; break; }
  }
  const images: string[] = [];
  const add = (v: unknown) => {
    const u = isObj(v) ? (v.url ?? v.image_url ?? v.imageUrl) : v;
    if (isImageUrl(u) && !images.includes(u)) images.push(u);
  };
  for (const k of IMAGE_KEYS) add(out[k]);
  for (const k of IMAGE_LIST_KEYS) if (Array.isArray(out[k])) (out[k] as unknown[]).slice(0, 12).forEach(add);
  return { text, images };
}

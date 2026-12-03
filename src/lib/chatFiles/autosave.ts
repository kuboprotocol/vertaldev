// Vertal Chat · Arquivos — o que o chat CRIA também fica guardado e pesquisável (source = chat_generated).
// Documento, planilha, apresentação, e-mail, ebook, app (HTML), Canvas e respostas de API viram um arquivo de texto
// no mesmo bucket; imagens e designs entram com a descrição/prompt. Edição do mesmo artefato (mesmo id) substitui
// a versão anterior. Falhas aqui nunca afetam a conversa.
import { artifactSourceText, type Artifact } from '@/lib/chatAgent/artifacts';
import { supabase } from '@/integrations/supabase/client';
import { cachedChatFilesConfig, registerChatFile } from './client';
import { CHAT_FILES_BUCKET_NAME, generatedFileStoragePath } from './paths';

interface GeneratedFile {
  name: string;
  mime: string;
  body: string;
  text: string;
}

const slug = (s: string) => (s || 'arquivo').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'arquivo';

/** Artefato → arquivo guardável (null = não guardamos esse tipo). */
export function generatedFileFor(a: Artifact): GeneratedFile | null {
  const title = slug(a.title);
  switch (a.kind) {
    case 'doc':
    case 'slides':
    case 'ebook': {
      const text = artifactSourceText(a);
      return text.trim() ? { name: `${title}.md`, mime: 'text/markdown', body: text, text } : null;
    }
    case 'sheet': {
      const text = artifactSourceText(a).split('\n').map((l) => l.split(' | ').map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
      return text.trim() ? { name: `${title}.csv`, mime: 'text/csv', body: text, text } : null;
    }
    case 'email': {
      const text = artifactSourceText(a);
      return { name: `${title}.txt`, mime: 'text/plain', body: text, text };
    }
    case 'app':
      return a.html.trim() ? { name: `${title}.html`, mime: 'text/html', body: a.html, text: `${a.prompt}\n\n${a.html}` } : null;
    case 'canvas': {
      const body = JSON.stringify(a.spec, null, 2);
      const text = [a.spec.name, ...a.spec.elements.map((e) => ('text' in e ? e.text : '')).filter(Boolean)].join('\n');
      return { name: `${title}.json`, mime: 'application/json', body, text: text || body };
    }
    case 'api':
      return a.body.trim() ? { name: `${title}.txt`, mime: 'text/plain', body: a.body, text: a.body } : null;
    case 'image':
    case 'design': {
      const text = `${a.kind === 'image' ? 'Imagem' : 'Design'} criado pelo chat: ${a.title}\nPedido: ${a.prompt}`;
      return { name: `${title}.txt`, mime: 'text/plain', body: text, text };
    }
    default:
      return null;
  }
}

export async function autosaveChatArtifacts(userId: string, conversationId: string | null, artifacts: Artifact[]): Promise<number> {
  if (!cachedChatFilesConfig()?.enabled || !artifacts.length) return 0;
  let saved = 0;
  for (const a of artifacts.slice(0, 8)) {
    const g = generatedFileFor(a);
    if (!g) continue;
    try {
      const path = generatedFileStoragePath(userId, conversationId, a.id, g.name);
      const blob = new Blob([g.body], { type: g.mime });
      const { error } = await supabase.storage.from(CHAT_FILES_BUCKET_NAME).upload(path, blob, { contentType: g.mime, upsert: true });
      if (error) continue;
      await registerChatFile({ path, name: g.name, size: blob.size, mime: g.mime, conversation_id: conversationId, source: 'chat_generated', artifact_id: a.id, text: g.text, meta: { artifact_kind: a.kind } });
      saved += 1;
    } catch { /* nunca atrapalha a conversa */ }
  }
  return saved;
}

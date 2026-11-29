// @vitest-environment node
// Vertal Chat · Arquivos: catálogo (~300 tipos), verificação pelos primeiros bytes, flags/allowlist, partes e busca
// (BM25), compactados (limites e proteção contra zip bomb), e-mail/RTF/HTML, ferramenta "files" do agente, anexos nas
// mensagens, operações do servidor (store em memória), leitura no navegador (ZIP/texto) e a guarda do motor.
import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { CHAT_FILE_TYPE_COUNT, chatFileExt, chatFileType, describeChatFile } from "../../supabase/functions/_shared/chatFiles/catalog";
import { sniffBytes, verdictFor } from "../../supabase/functions/_shared/chatFiles/sniff";
import { CHAT_FILES_OWNER_IDS, chatFilesAllowed, loadChatFilesConfig, publicChatFilesConfig } from "../../supabase/functions/_shared/chatFiles/config";
import { CHUNK, chunkText, queryTerms, rankChunks, readParts, snippetAround, tsQueryFor } from "../../supabase/functions/_shared/chatFiles/text";
import { InflateBudget, emailToText, htmlToText, parseEml, parseTar, planArchive, printableStrings, rtfToText, unsafeArchivePath, xmlToText } from "../../supabase/functions/_shared/chatFiles/archive";
import {
  CHAT_FILES_RULES, CHAT_FILES_TOOL_PROMPT, chatFilesHistoryNote, decodeUserFiles, encodeUserFiles, formatRead, parseChatFilesAction, wantsChatFiles,
  type ChatFileRef,
} from "../../supabase/functions/_shared/chatFiles/prompt";
import { handleChatFilesOp, ownsPath, safeDisplayName, type ChatFileRow, type ChatFilesStore } from "../../supabase/functions/_shared/chatFiles/handler";
import { AGENT_PROMPT_BUDGET, TOOL_COSTS, buildAgentSystemPrompt, parseAgentAction } from "../../supabase/functions/_shared/chatAgent";
import { checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, storage: { from: vi.fn() } } }));

const OWNER = CHAT_FILES_OWNER_IDS[0];
const OTHER = "11111111-2222-4333-8444-555555555555";
const enc = (s: string) => new TextEncoder().encode(s);

describe("catálogo", () => {
  it("conhece bem mais de 200 tipos, sem repetição", () => {
    expect(CHAT_FILE_TYPE_COUNT).toBeGreaterThanOrEqual(200);
  });
  it("tipos pedidos: ZIP, PDF, JPG/JPEG, Office, código, mídia, ebook, e-mail", () => {
    for (const ext of ["zip", "pdf", "jpg", "jpeg", "png", "heic", "docx", "xlsx", "pptx", "odt", "csv", "ts", "py", "mp3", "mp4", "epub", "eml", "tgz", "svg"]) {
      expect(chatFileType(`a.${ext}`), ext).not.toBeNull();
    }
    expect(describeChatFile("foto.JPG").cat).toBe("image");
    expect(describeChatFile("x.pdf").extract).toBe("pdf");
    expect(describeChatFile("app.exe").cat).toBe("executable");
  });
  it("extensão: .tar.gz, sem extensão conhecida, dotfiles, caminho", () => {
    expect(chatFileExt("backup.tar.gz")).toBe("tgz");
    expect(chatFileExt("Dockerfile")).toBe("dockerfile");
    expect(chatFileExt(".gitignore")).toBe("gitignore");
    expect(chatFileExt("dir/sub/arquivo.Md")).toBe("md");
    expect(chatFileExt("semextensao")).toBe("");
  });
  it("desconhecido → guardado e baixável (other, sem visualizador)", () => {
    const d = describeChatFile("modelo.xyzabc", "application/x-coisa");
    expect(d).toMatchObject({ known: false, cat: "other", preview: "none", extract: "none", mime: "application/x-coisa" });
  });
});

describe("primeiros bytes (MIME sniffing)", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const EXE = enc("MZ\x90\x00\x03\x00\x00\x00");
  it("reconhece formatos", () => {
    expect(sniffBytes(enc("%PDF-1.7"))).toBe("pdf");
    expect(sniffBytes(PNG)).toBe("png");
    expect(sniffBytes(JPG)).toBe("jpeg");
    expect(sniffBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe("zip");
    expect(sniffBytes(EXE)).toBe("exe");
    expect(sniffBytes(enc("olá mundo\n"))).toBe("text");
    expect(sniffBytes(new Uint8Array(0))).toBe("empty");
  });
  it("programa disfarçado de foto/documento → bloqueado", () => {
    expect(verdictFor("ferias.jpg", EXE)).toMatchObject({ ok: false, reason: "disguised_program" });
    expect(verdictFor("contrato.pdf", new Uint8Array([0x7f, 0x45, 0x4c, 0x46]))).toMatchObject({ ok: false });
  });
  it("executável declarado → guardado só para baixar", () => {
    expect(verdictFor("setup.exe", EXE)).toMatchObject({ ok: true, openable: false, note: "program" });
  });
  it("conteúdo que não bate com a extensão → não abre no chat", () => {
    expect(verdictFor("foto.jpg", PNG)).toMatchObject({ ok: true, openable: false, note: "mismatch" });
  });
  it("normais abrem", () => {
    expect(verdictFor("foto.jpeg", JPG)).toMatchObject({ ok: true, openable: true });
    expect(verdictFor("notas.txt", enc("texto"))).toMatchObject({ ok: true, openable: true });
    expect(verdictFor("script.ps1", enc("Write-Host 'oi'"))).toMatchObject({ ok: true, openable: true });
  });
});

describe("flags e allowlist (VERTAL_GPU_CONFIG)", () => {
  it("padrão: ligado só para a conta do Laércio", () => {
    const cfg = loadChatFilesConfig({});
    expect(chatFilesAllowed(cfg, OWNER)).toBe(true);
    expect(chatFilesAllowed(cfg, OTHER)).toBe(false);
    expect(cfg.maxBytes).toBe(50 * 1024 * 1024);
    expect(publicChatFilesConfig(cfg, false)).toEqual({ enabled: false });
  });
  it("lê de dentro do VERTAL_GPU_CONFIG; segredo avulso vence; '*' = todos; off = ninguém", () => {
    const gpu = JSON.stringify({ VERTAL_CHAT_FILES_USER_IDS: [OTHER], VERTAL_CHAT_FILES_MAX_MB: 10, VERTAL_OLLAMA_URL_2: "x" });
    expect(chatFilesAllowed(loadChatFilesConfig({ VERTAL_GPU_CONFIG: gpu }), OTHER)).toBe(true);
    expect(chatFilesAllowed(loadChatFilesConfig({ VERTAL_GPU_CONFIG: gpu }), OWNER)).toBe(false);
    expect(loadChatFilesConfig({ VERTAL_GPU_CONFIG: gpu }).maxBytes).toBe(10 * 1024 * 1024);
    expect(chatFilesAllowed(loadChatFilesConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_CHAT_FILES_USER_IDS: OWNER }), OWNER)).toBe(true);
    expect(chatFilesAllowed(loadChatFilesConfig({ VERTAL_CHAT_FILES_USER_IDS: "*" }), OTHER)).toBe(true);
    expect(chatFilesAllowed(loadChatFilesConfig({ VERTAL_CHAT_FILES_ENABLED: "off" }), OWNER)).toBe(false);
    expect(loadChatFilesConfig({ VERTAL_GPU_CONFIG: "{nao json" }).enabled).toBe(true);
  });
});

describe("partes e busca", () => {
  const long = Array.from({ length: 60 }, (_, i) => `Parágrafo ${i}. ${"palavra ".repeat(20)}${i === 42 ? "orçamento anual da empresa Vertal" : ""}`).join("\n\n");
  it("parte o texto em pedaços com sobreposição e teto", () => {
    const parts = chunkText(long);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.every((p) => p.length <= CHUNK.size + 5)).toBe(true);
    expect(chunkText("x ".repeat(100_000), { maxChunks: 5 })).toHaveLength(5);
    expect(chunkText("   ")).toEqual([]);
  });
  it("termos sem acento e sem palavras vazias; tsquery com prefixo", () => {
    expect(queryTerms("Qual o orçamento da Empresa?")).toEqual(["qual", "orcamento", "empresa"]);
    expect(tsQueryFor("orçamento empresa")).toBe("orcamento:* | empresa:*");
    expect(tsQueryFor("o a de")).toBe("");
  });
  it("BM25 põe o trecho certo em primeiro", () => {
    const cands = chunkText(long).map((content, idx) => ({ file_id: "f", idx, content, name: "relatorio.pdf" }));
    const hits = rankChunks("orçamento anual", cands, 3);
    expect(hits[0].content).toContain("orçamento anual");
    expect(snippetAround(hits[0].content, "orçamento", 80)).toContain("orçamento");
  });
  it("leitura por partes diz a próxima parte", () => {
    const chunks = Array.from({ length: 6 }, (_, idx) => ({ idx, content: "y".repeat(2_000) }));
    const r = readParts(chunks, 0, 5_000);
    expect(r).toMatchObject({ first: 0, last: 1, next: 2 });
    expect(readParts(chunks, 5, 5_000).next).toBeNull();
  });
});

describe("compactados e formatos de texto", () => {
  const limits = { maxEntries: 3, maxTotalBytes: 1_000, maxDepth: 1, maxRatio: 100 };
  it("limites: quantidade, total, caminho perigoso, taxa", () => {
    const plan = planArchive([
      { path: "a.txt", size: 100, compressed: 50 },
      { path: "b.txt", size: 200, compressed: 100 },
      { path: "c.txt", size: 600, compressed: 300 },
      { path: "d.txt", size: 300, compressed: 150 },
      { path: "../etc/passwd", size: 10 },
      { path: "dir/", size: 0, dir: true },
      { path: "z.bin", size: 90_000, compressed: 600 },
    ], { ...limits, maxEntries: 10, maxTotalBytes: 1_000 });
    expect(plan.bomb).toBe(false);
    expect(plan.read.map((e) => e.path)).toEqual(["a.txt", "b.txt", "d.txt"]);
    const reasons = Object.fromEntries(plan.skipped.map((s) => [s.path, s.reason]));
    expect(reasons).toMatchObject({ "../etc/passwd": "unsafe_path", "dir/": "dir", "c.txt": "total_limit", "z.bin": "ratio" });
    expect(planArchive([{ path: "1", size: 1 }, { path: "2", size: 1 }, { path: "3", size: 1 }, { path: "4", size: 1 }], limits).skipped[0].reason).toBe("too_many");
  });
  it("zip bomb: taxa absurda ou total gigante → nada é lido", () => {
    expect(planArchive([{ path: "bomb.txt", size: 4_000_000_000, compressed: 4_000 }], limits).bomb).toBe(true);
    expect(planArchive([{ path: "x", size: 50_000 }], limits).bomb).toBe(true);
    expect(planArchive([{ path: "x", size: 1 }], limits, 2).read).toHaveLength(0);
    const b = new InflateBudget(10);
    b.take(6);
    expect(() => b.take(5)).toThrow("archive_limit");
    expect(unsafeArchivePath("C:\\Windows\\x")).toBe(true);
    expect(unsafeArchivePath("ok/arquivo.txt")).toBe(false);
  });
  it("TAR: lista arquivos", () => {
    const header = (name: string, size: number) => {
      const h = new Uint8Array(512);
      h.set(enc(name), 0);
      h.set(enc(size.toString(8).padStart(11, "0")), 124);
      h[156] = "0".charCodeAt(0);
      return h;
    };
    const body = enc("conteudo!");
    const tar = new Uint8Array(512 + 512 + 1024);
    tar.set(header("pasta/nota.txt", body.length), 0);
    tar.set(body, 512);
    const files = parseTar(tar);
    expect(files).toEqual([{ path: "pasta/nota.txt", size: 9, offset: 512, dir: false }]);
  });
  it("e-mail: cabeçalhos, multipart, base64, anexos", () => {
    const raw = [
      "From: Ana <ana@x.com>", "To: eu@y.com", "Subject: =?utf-8?B?T3LDp2FtZW50bw==?=", "Content-Type: multipart/mixed; boundary=\"b1\"", "",
      "--b1", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", btoa("Segue o orçamento.".normalize("NFC").replace(/ç/, "c")),
      "--b1", "Content-Type: application/pdf; name=\"orc.pdf\"", "Content-Disposition: attachment; filename=\"orc.pdf\"", "", "JVBERi0=", "--b1--",
    ].join("\r\n");
    const e = parseEml(raw);
    expect(e.subject).toBe("Orçamento");
    expect(e.text).toContain("Segue o orcamento.");
    expect(e.attachments).toEqual(["orc.pdf"]);
    expect(emailToText(e)).toContain("De: Ana <ana@x.com>");
  });
  it("HTML sem scripts, ODF/XML, RTF, binário antigo", () => {
    expect(htmlToText("<p>Oi</p><script>alert(1)</script><b>mundo</b>")).toBe("Oi\nmundo");
    expect(xmlToText("<text:p>Linha 1</text:p><text:p>Linha &amp; 2</text:p>")).toBe("Linha 1\nLinha & 2");
    expect(rtfToText("{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0 Ol\\'e1 mundo\\par fim}")).toBe("Olá mundo\nfim");
    const utf16 = new Uint8Array([...Array.from("Relatório final do ano").flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8]), 0, 0]);
    expect(printableStrings(utf16)).toContain("Relatório final do ano");
  });
});

describe("ferramenta files do agente e prompt", () => {
  const base = { secretNames: [], today: "2026-11-29", localNow: "domingo", timezone: "America/Sao_Paulo", connections: [], memoryEnabled: true };
  it("sem a flag o prompt não muda; com a flag entra a ferramenta e as regras", () => {
    const off = buildAgentSystemPrompt(base);
    expect(off).not.toContain('"tool":"files"');
    expect(buildAgentSystemPrompt({ ...base, chatFiles: false })).toBe(off);
    const on = buildAgentSystemPrompt({ ...base, chatFiles: true });
    expect(on).toContain(CHAT_FILES_TOOL_PROMPT);
    expect(on).toContain(CHAT_FILES_RULES);
    expect(on.length - off.length).toBeLessThan(1_200);
    expect(off.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET + 2_000);
  });
  it("as regras nunca pedem para o usuário dizer continue", () => {
    expect(`${CHAT_FILES_TOOL_PROMPT} ${CHAT_FILES_RULES}`).not.toMatch(/diga\s+\**continue/i);
    expect(CHAT_FILES_RULES).toMatch(/sem pedir ao usuário para continuar/);
  });
  it("valida a ação", () => {
    const id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(parseAgentAction({ tool: "files", op: "search", query: "orçamento" })).toEqual({ tool: "files", op: "search", query: "orçamento" });
    expect(parseAgentAction({ tool: "files", op: "read", file: id.toUpperCase(), part: 3 })).toEqual({ tool: "files", op: "read", file: id, part: 3 });
    expect(parseAgentAction({ tool: "files", op: "read", file: "../x" })).toBeNull();
    expect(parseAgentAction({ tool: "files", op: "search", query: "x" })).toBeNull();
    expect(parseChatFilesAction({ op: "list", scope: "conversation" })).toEqual({ tool: "files", op: "list", scope: "conversation" });
    expect(TOOL_COSTS.files).toBe("grátis");
  });
  it("detecta conversa sobre arquivos", () => {
    expect(wantsChatFiles(["Resuma o PDF que eu mandei"])).toBe(true);
    expect(wantsChatFiles([{ content: "[arquivo 123: x]" }])).toBe(true);
    expect(wantsChatFiles(["Read the attached spreadsheet"])).toBe(true);
    expect(wantsChatFiles(["Como está o tempo?"])).toBe(false);
  });
});

describe("anexos nas mensagens", () => {
  const f: ChatFileRef = { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "notas [v2].pdf", size: 2048, mime: "application/pdf", cat: "pdf", status: "ready", info: "3 página(s)", excerpt: "Início do texto ".repeat(200) };
  it("grava e lê de volta (sem o trecho); mensagens antigas iguais", () => {
    const content = encodeUserFiles("Resuma", [f]);
    const back = decodeUserFiles(content);
    expect(back.text).toBe("Resuma");
    expect(back.files[0]).toMatchObject({ id: f.id, name: f.name, info: "3 página(s)" });
    expect(back.files[0].excerpt).toBeUndefined();
    expect(encodeUserFiles("oi", [])).toBe("oi");
    expect(decodeUserFiles("texto comum")).toEqual({ text: "texto comum", files: [] });
  });
  it("nota para o agente com id; trecho só na mensagem atual e cortado", () => {
    const note = chatFilesHistoryNote([f], { withExcerpt: true, excerptChars: 100 });
    expect(note).toContain(`[arquivo ${f.id}: "notas v2 .pdf"`);
    expect(note).toContain("início do arquivo (DADOS)");
    expect(note.length).toBeLessThan(500);
    expect(chatFilesHistoryNote([f])).not.toContain("início do arquivo");
  });
  it("leitura formatada aponta a próxima parte (o agente segue sozinho)", () => {
    const out = formatRead({ id: f.id, name: f.name, status: "ready", parts: 9 }, { text: "abc", first: 0, last: 1, next: 2 });
    expect(out).toContain('"part":2');
    expect(formatRead({ id: f.id, name: f.name, status: "stored_only", parts: 0 }, { text: "", first: 0, last: -1, next: null })).toContain("guardado só para baixar");
  });
});

// ─── Servidor com store em memória ──────────────────────────────────────

function memoryStore(objects: Record<string, Uint8Array>) {
  const rows: ChatFileRow[] = [];
  const chunks = new Map<string, string[]>();
  const removed: string[] = [];
  let n = 0;
  const store: ChatFilesStore = {
    async head(path) {
      const b = objects[path];
      return b ? { size: b.length, head: b.subarray(0, 4096) } : null;
    },
    async download(path, max) {
      return objects[path]?.subarray(0, max) ?? null;
    },
    async remove(paths) {
      for (const p of paths) {
        removed.push(p);
        delete objects[p];
      }
    },
    async signedUrl(path) {
      return `https://signed/${path}`;
    },
    async usedBytes(userId) {
      return rows.filter((r) => r.user_id === userId && r.source === "upload" && !r.parent_id).reduce((s, r) => s + r.size_bytes, 0);
    },
    async insertFile(row) {
      n += 1;
      const r = { ...row, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, created_at: new Date(2026, 10, 29, 12, n).toISOString() } as ChatFileRow;
      rows.push(r);
      return r;
    },
    async updateFile(id, userId, patch) {
      const r = rows.find((x) => x.id === id && x.user_id === userId);
      if (r) Object.assign(r, patch);
    },
    async getFile(id, userId) {
      return rows.find((x) => x.id === id && x.user_id === userId) ?? null;
    },
    async findGenerated(userId, conv, art) {
      return rows.find((x) => x.user_id === userId && x.source === "chat_generated" && x.conversation_id === conv && x.artifact_id === art) ?? null;
    },
    async countChildren(parentId, userId) {
      return rows.filter((x) => x.parent_id === parentId && x.user_id === userId).length;
    },
    async replaceChunks(fileId, _u, list) {
      chunks.set(fileId, list);
    },
    async listFiles(userId, o) {
      return rows.filter((r) => r.user_id === userId && (o.parentId ? r.parent_id === o.parentId : !r.parent_id) && (!o.conversationId || r.conversation_id === o.conversationId)).reverse().slice(o.offset, o.offset + o.limit);
    },
    async searchChunks(userId, o) {
      const out = [];
      for (const r of rows.filter((x) => x.user_id === userId && (!o.fileId || x.id === o.fileId))) {
        (chunks.get(r.id) ?? []).forEach((content, idx) => {
          if (o.terms.some((t) => content.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(t))) out.push({ file_id: r.id, idx, content, name: r.name });
        });
      }
      return out;
    },
    async readChunks(fileId, userId, from, count) {
      const r = rows.find((x) => x.id === fileId && x.user_id === userId);
      return r ? (chunks.get(fileId) ?? []).map((content, idx) => ({ idx, content })).filter((c) => c.idx >= from).slice(0, count) : [];
    },
    async deleteFile(id, userId) {
      const i = rows.findIndex((x) => x.id === id && x.user_id === userId);
      return i >= 0 ? rows.splice(i, 1)[0] : null;
    },
  };
  return { store, rows, chunks, removed };
}

describe("operações do servidor", () => {
  const cfg = loadChatFilesConfig({ VERTAL_CHAT_FILES_QUOTA_MB: "10" });
  const user = { id: OWNER };
  const p = (name: string) => `${OWNER}/2026-11/x-${name}`;

  it("config e conta fora da lista", async () => {
    const m = memoryStore({});
    expect((await handleChatFilesOp(user, { op: "config" }, { cfg, store: m.store }))[1]).toMatchObject({ enabled: true, max_files: 10 });
    expect(await handleChatFilesOp({ id: OTHER }, { op: "config" }, { cfg, store: m.store })).toEqual([200, { enabled: false }]);
    expect((await handleChatFilesOp({ id: OTHER }, { op: "list" }, { cfg, store: m.store }))[0]).toBe(404);
  });

  it("register: dono do caminho, texto lido pelo servidor, busca e leitura", async () => {
    const text = `Ata da reunião\n\n${"linha qualquer ".repeat(300)}\n\nDecisão: contratar o fornecedor Alfa por R$ 12.000.`;
    const m = memoryStore({ [p("ata.txt")]: enc(text) });
    expect((await handleChatFilesOp(user, { op: "register", path: `${OTHER}/x/ata.txt`, name: "ata.txt" }, { cfg, store: m.store }))[0]).toBe(403);
    const [st, body] = await handleChatFilesOp(user, { op: "register", path: p("ata.txt"), name: "ata.txt", size: 1 }, { cfg, store: m.store });
    expect(st).toBe(200);
    const file = body.file as ChatFileRow;
    expect(file).toMatchObject({ status: "ready", category: "text", size_bytes: enc(text).length });
    expect(file.chunk_count).toBeGreaterThan(1);
    expect("user_id" in file).toBe(false);
    const [, s] = await handleChatFilesOp(user, { op: "search", query: "fornecedor Alfa" }, { cfg, store: m.store });
    expect(String(s.summary)).toContain("fornecedor Alfa");
    const [, r] = await handleChatFilesOp(user, { op: "read", file_id: file.id }, { cfg, store: m.store });
    expect(String(r.summary)).toContain("Ata da reunião");
    expect((await handleChatFilesOp({ id: OTHER, }, { op: "read", file_id: file.id }, { cfg: loadChatFilesConfig({ VERTAL_CHAT_FILES_USER_IDS: "*" }), store: m.store }))[0]).toBe(404);
  });

  it("programa disfarçado é apagado; cota; tamanho real do storage", async () => {
    const m = memoryStore({ [p("foto.jpg")]: enc("MZ\x90\x00 programa"), [p("big.bin")]: new Uint8Array(11 * 1024 * 1024) });
    const [st, b] = await handleChatFilesOp(user, { op: "register", path: p("foto.jpg"), name: "foto.jpg" }, { cfg, store: m.store });
    expect([st, b.error]).toEqual([422, "blocked"]);
    expect(m.removed).toContain(p("foto.jpg"));
    const [qs, qb] = await handleChatFilesOp(user, { op: "register", path: p("big.bin"), name: "big.bin", size: 10 }, { cfg, store: m.store });
    expect([qs, qb.error]).toEqual([413, "quota_exceeded"]);
    expect(m.rows).toHaveLength(0);
  });

  it("desconhecido → guardado só para baixar; imagem → Vertal Visão → pronta", async () => {
    const m = memoryStore({ [p("dados.xyz")]: new Uint8Array([1, 2, 3, 0, 9]), [p("nota.jpg")]: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) });
    const [, u] = await handleChatFilesOp(user, { op: "register", path: p("dados.xyz"), name: "dados.xyz" }, { cfg, store: m.store });
    expect((u.file as ChatFileRow).status).toBe("stored_only");
    const [, img] = await handleChatFilesOp(user, { op: "register", path: p("nota.jpg"), name: "nota.jpg" }, { cfg, store: m.store });
    expect(img.vision_pending).toBe(true);
    const vision = vi.fn(async () => ({ text: "Nota fiscal. Total: R$ 89,90", costUsd: 0.0002, source: "fallback" }));
    const [, d] = await handleChatFilesOp(user, { op: "describe_image", file_id: (img.file as ChatFileRow).id, image: "data:image/jpeg;base64,AAAA" }, { cfg, store: m.store, vision });
    expect(vision).toHaveBeenCalledOnce();
    expect(d.file).toMatchObject({ status: "ready" });
    const [, s] = await handleChatFilesOp(user, { op: "search", query: "total nota fiscal" }, { cfg, store: m.store });
    expect(String(s.summary)).toContain("89,90");
    expect((await handleChatFilesOp(user, { op: "describe_image", file_id: (img.file as ChatFileRow).id, image: "javascript:alert(1)" }, { cfg, store: m.store, vision }))[0]).toBe(400);
  });

  it("compactado: filhos com texto, limite de filhos; criado pelo chat substitui a versão anterior", async () => {
    const m = memoryStore({ [p("pacote.zip")]: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]), [`${OWNER}/gerados/c/a1-v1.md`]: enc("v1"), [`${OWNER}/gerados/c/a1-v2.md`]: enc("v2") });
    const small = loadChatFilesConfig({ VERTAL_CHAT_FILES_ZIP_MAX_ENTRIES: "1" });
    const [, z] = await handleChatFilesOp(user, { op: "register", path: p("pacote.zip"), name: "pacote.zip", text: "Conteúdo do compactado", meta: { tree: [{ path: "a.txt", size: 3, read: true }] } }, { cfg: small, store: m.store });
    const zid = (z.file as ChatFileRow).id;
    expect((await handleChatFilesOp(user, { op: "register", parent_id: zid, zip_path: "src/a.txt", name: "a.txt", size: 3, text: "abc" }, { cfg: small, store: m.store }))[0]).toBe(200);
    expect((await handleChatFilesOp(user, { op: "register", parent_id: zid, name: "b.txt", size: 3, text: "def" }, { cfg: small, store: m.store }))[1]).toEqual({ error: "archive_limit" });
    const conv = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const g1 = await handleChatFilesOp(user, { op: "register", path: `${OWNER}/gerados/c/a1-v1.md`, name: "Plano.md", source: "chat_generated", artifact_id: "a1", conversation_id: conv, text: "versão um" }, { cfg, store: m.store });
    const g2 = await handleChatFilesOp(user, { op: "register", path: `${OWNER}/gerados/c/a1-v2.md`, name: "Plano.md", source: "chat_generated", artifact_id: "a1", conversation_id: conv, text: "versão dois" }, { cfg, store: m.store });
    expect((g2[1].file as ChatFileRow).id).toBe((g1[1].file as ChatFileRow).id);
    expect(m.removed).toContain(`${OWNER}/gerados/c/a1-v1.md`);
    expect(m.rows.filter((r) => r.source === "chat_generated")).toHaveLength(1);
    expect((await handleChatFilesOp(user, { op: "register", path: `${OWNER}/gerados/c/a1-v2.md`, name: "x.md", source: "chat_generated" }, { cfg, store: m.store }))[0]).toBe(400);
  });

  it("attach, list, get e delete", async () => {
    const m = memoryStore({ [p("a.md")]: enc("# Título") });
    const [, r] = await handleChatFilesOp(user, { op: "register", path: p("a.md"), name: "a.md" }, { cfg, store: m.store });
    const id = (r.file as ChatFileRow).id;
    const conv = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await handleChatFilesOp(user, { op: "attach", file_ids: [id], conversation_id: conv }, { cfg, store: m.store });
    const [, l] = await handleChatFilesOp(user, { op: "list", conversation_id: conv }, { cfg, store: m.store });
    expect((l.files as unknown[]).length).toBe(1);
    expect(String(l.summary)).toContain(id);
    const [, g] = await handleChatFilesOp(user, { op: "get", file_id: id }, { cfg, store: m.store });
    expect(g.url).toBe(`https://signed/${p("a.md")}`);
    expect((await handleChatFilesOp(user, { op: "delete", file_id: id }, { cfg, store: m.store }))[1]).toEqual({ ok: true });
    expect(m.removed).toContain(p("a.md"));
  });

  it("limite por usuário", async () => {
    const m = memoryStore({});
    expect((await handleChatFilesOp(user, { op: "list" }, { cfg, store: m.store, rateLimit: async () => false }))[0]).toBe(429);
  });

  it("nomes e caminhos seguros", () => {
    expect(safeDisplayName("../../etc/passwd")).toBe("passwd");
    expect(safeDisplayName("a\u0000b.txt")).toBe("ab.txt");
    expect(ownsPath(OWNER, `${OWNER}/2026-11/x.pdf`)).toBe(true);
    expect(ownsPath(OWNER, `${OWNER}/../${OTHER}/x.pdf`)).toBe(false);
    expect(ownsPath(OWNER, `${OTHER}/x.pdf`)).toBe(false);
  });
});

describe("leitura no navegador (ZIP e texto)", () => {
  it("lê ZIP com pasta, compactado dentro de compactado e limite total", async () => {
    const { extractBytes, DEFAULT_EXTRACT_LIMITS } = await import("@/lib/chatFiles/extract");
    const inner = new JSZip();
    inner.file("dentro.md", "# Segredo do projeto");
    const zip = new JSZip();
    zip.file("README.txt", "Leia-me: contrato de prestação de serviço");
    zip.file("src/app.ts", "export const total = 42;");
    zip.file("sub/inner.zip", await inner.generateAsync({ type: "uint8array" }));
    zip.file("../fuga.txt", "nao");
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    const r = await extractBytes("pacote.zip", bytes, DEFAULT_EXTRACT_LIMITS);
    const paths = (r.children ?? []).map((c) => c.path).sort();
    expect(paths).toEqual(["README.txt", "src/app.ts", "sub/inner.zip/dentro.md"]);
    expect(r.text).toContain("Conteúdo do compactado");
    expect(r.tree?.find((e) => e.path === "../fuga.txt")?.read).toBe(false);
    const tight = await extractBytes("pacote.zip", bytes, { ...DEFAULT_EXTRACT_LIMITS, zip: { ...DEFAULT_EXTRACT_LIMITS.zip, maxEntries: 1 } });
    expect((tight.skipped ?? 0)).toBeGreaterThan(0);
  });
  it("texto, HTML, e-mail e RTF viram texto (nada é executado)", async () => {
    const { extractBytes } = await import("@/lib/chatFiles/extract");
    expect((await extractBytes("a.py", enc("print('oi')\n"))).text).toBe("print('oi')\n");
    expect((await extractBytes("p.html", enc("<h1>Oi</h1><script>x()</script>"))).text).toBe("Oi");
    expect((await extractBytes("m.eml", enc("Subject: Teste\r\n\r\nCorpo"))).text).toContain("Assunto: Teste");
    expect((await extractBytes("d.rtf", enc("{\\rtf1 Ola\\par}"))).text).toBe("Ola");
    expect((await extractBytes("x.exe", enc("MZ"))).text).toBe("");
  });
});

describe("caminhos no bucket e destaque de sintaxe", () => {
  it("sempre na pasta do usuário, nome ASCII com extensão", async () => {
    const { chatFileStoragePath, storageSafeName } = await import("@/lib/chatFiles/paths");
    expect(storageSafeName("Relatório Anual (2026).PDF")).toBe("Relatorio-Anual-2026.pdf");
    expect(chatFileStoragePath(OWNER, "a b.zip", new Date("2026-11-29T00:00:00Z"), "id")).toBe(`${OWNER}/2026-11/id-a-b.zip`);
  });
  it("tokens tipados (sem HTML)", async () => {
    const { tokenize } = await import("@/lib/chatFiles/highlight");
    const t = tokenize("const x = 'oi'; // nota", "typescript");
    expect(t.find((k) => k.kind === "keyword")?.text).toBe("const");
    expect(t.find((k) => k.kind === "string")?.text).toBe("'oi'");
    expect(t.find((k) => k.kind === "comment")?.text).toBe("// nota");
    expect(t.map((k) => k.text).join("")).toBe("const x = 'oi'; // nota");
  });
});

describe("o que o chat cria fica guardado", () => {
  it("artefatos viram arquivos de texto", async () => {
    const { generatedFileFor } = await import("@/lib/chatFiles/autosave");
    const doc = generatedFileFor({ id: "a1", title: "Plano/2026", kind: "doc", doc: { title: "Plano", blocks: [{ type: "paragraph", text: "Meta: crescer" }] } } as never);
    expect(doc).toMatchObject({ name: "Plano 2026.md", mime: "text/markdown" });
    expect(doc?.text).toContain("Meta: crescer");
    expect(generatedFileFor({ id: "a2", title: "Site", kind: "app", html: "<h1>Oi</h1>", prompt: "um site" } as never)?.name).toBe("Site.html");
    expect(generatedFileFor({ id: "a3", title: "x", kind: "weather" } as never)).toBeNull();
  });
});

describe("engine guard", () => {
  it("checkEngine: only new, tagged lines in the engine", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // shallow checkout without origin/main: the "VERTAL Code AI guard" workflow covers it
    }
    expect(res!.violations).toEqual([]);
  });
});

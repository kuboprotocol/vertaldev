// @vitest-environment node
// Vibe Code · Arquivos ("+" do compositor do Vibe Code): flags/allowlist, pedido, intenção (importar / usar no app),
// importação de ZIP (caminhos seguros, raiz comum, node_modules/.env/lockfile/build de fora), leitura dos anexos
// (@anexos/… só leitura), mensagem de DADOS, servidor com banco/storage falsos, op "config" e a guarda do motor.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { loadVibeFilesConfig, VIBE_FILES_OWNER_IDS, vibeFilesAllowed } from "../../supabase/functions/_shared/vibeFiles/config";
import {
  anexoPath, cleanImportPath, commonRoot, isAnexoPath, joinChunks, parseVibeFilesRequest, planImport, VIBE_ANEXO_PREFIX,
  VIBE_FILES_RULES, vibeFilesPromptBlock, wantsAssets, wantsImport,
} from "../../supabase/functions/_shared/vibeFiles/core";
import {
  VIBE_FILES_OFF, vibeFilesDropVirtual, vibeFilesForRequest, vibeFilesMessages, vibeFilesPatchStore, vibeFilesSeedImport,
} from "../../supabase/functions/_shared/vibeFiles/server";
import { loadChatFilesConfig } from "../../supabase/functions/_shared/chatFiles/config";
import { handleChatFilesOp, type ChatFilesStore } from "../../supabase/functions/_shared/chatFiles/handler";
import { chunkText } from "../../supabase/functions/_shared/chatFiles/text";
import { readArchiveTexts, zipFolder } from "../lib/vibeFiles/archive";
import { checkEngine, VIBE_FILES_FLAGGED, VIBE_FILES_LINE } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const OWNER = VIBE_FILES_OWNER_IDS[0];
const OTHER = "11111111-2222-4333-8444-555555555555";
const ROOT = path.resolve(__dirname, "../..");
const ID1 = "aaaaaaaa-1111-4111-8111-111111111111";
const ID2 = "bbbbbbbb-2222-4222-8222-222222222222";
const ID3 = "cccccccc-3333-4333-8333-333333333333";
const ID4 = "dddddddd-4444-4444-8444-444444444444";

describe("flags (VERTAL_VIBE_FILES_* + VERTAL_CHAT_FILES_*)", () => {
  it("padrão: só a conta do Laércio", () => {
    const cfg = loadVibeFilesConfig({});
    expect(vibeFilesAllowed(cfg, OWNER)).toBe(true);
    expect(vibeFilesAllowed(cfg, OTHER)).toBe(false);
    expect(vibeFilesAllowed(cfg, null)).toBe(false);
  });
  it("off desliga para todos, sem deploy", () => {
    expect(vibeFilesAllowed(loadVibeFilesConfig({ VERTAL_VIBE_FILES_ENABLED: "off" }), OWNER)).toBe(false);
    expect(vibeFilesAllowed(loadVibeFilesConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FILES_ENABLED: "false" }) }), OWNER)).toBe(false);
  });
  it("precisa também dos arquivos do chat liberados para a conta", () => {
    expect(vibeFilesAllowed(loadVibeFilesConfig({ VERTAL_CHAT_FILES_ENABLED: "off" }), OWNER)).toBe(false);
    const both = loadVibeFilesConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FILES_USER_IDS: `${OWNER},${OTHER}` }) });
    expect(vibeFilesAllowed(both, OTHER)).toBe(false); // chat files ainda só para o dono
    const open = loadVibeFilesConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FILES_USER_IDS: "*", VERTAL_CHAT_FILES_USER_IDS: "*" }) });
    expect(vibeFilesAllowed(open, OTHER)).toBe(true);
  });
  it("segredo avulso vence a chave do VERTAL_GPU_CONFIG; assets podem ser desligados", () => {
    const cfg = loadVibeFilesConfig({ VERTAL_VIBE_FILES_ENABLED: "true", VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FILES_ENABLED: "off", VERTAL_VIBE_FILES_ASSETS: "off" }) });
    expect(cfg.enabled).toBe(true);
    expect(cfg.assets).toBe(false);
  });
});

describe("pedido (body.vibeFiles)", () => {
  it("só uuids, sem repetidos, teto de 20; lixo vira vazio", () => {
    expect(parseVibeFilesRequest(null).ids).toEqual([]);
    expect(parseVibeFilesRequest("x").ids).toEqual([]);
    const r = parseVibeFilesRequest({ ids: [ID1, ID1.toUpperCase(), "nope", 3, ID2] });
    expect(r.ids).toEqual([ID1, ID2]);
    const many = Array.from({ length: 30 }, (_, i) => `aaaaaaaa-1111-4111-8111-${String(i).padStart(12, "0")}`);
    expect(parseVibeFilesRequest({ ids: many }).ids).toHaveLength(20);
  });
  it("arquivos de compactado só para ids do pedido, com teto por arquivo", () => {
    const r = parseVibeFilesRequest({
      ids: [ID1],
      archives: [
        { id: ID1, files: [{ path: "a.ts", content: "x".repeat(300_000) }, { path: "", content: "y" }, { path: "b.ts", content: "" }] },
        { id: ID2, files: [{ path: "c.ts", content: "z" }] },
      ],
    });
    expect(r.archives.get(ID1)).toHaveLength(1);
    expect(r.archives.get(ID1)![0].content.length).toBe(200_000);
    expect(r.archives.has(ID2)).toBe(false);
  });
});

describe("intenção do pedido", () => {
  it("importar", () => {
    for (const p of ["Importe este projeto do ZIP e continue a partir dele.", "extrai o zip e sobe pro projeto", "use este projeto como base", "continue o código da pasta", "unzip and import"]) expect(wantsImport(p), p).toBe(true);
    for (const p of ["Use esta imagem no app.", "mude a cor do botão", "o que tem nesse pdf?"]) expect(wantsImport(p), p).toBe(false);
  });
  it("usar no app (URL pública)", () => {
    for (const p of ["Use esta imagem no app.", "coloca essa foto como fundo do hero", "adicione o logo no header", "toca essa música no app", "put this image as the background", "usa o mp3 anexado"]) expect(wantsAssets(p), p).toBe(true);
    for (const p of ["leia o pdf e me resuma", "corrija o bug do login", "faça igual a este print"]) expect(wantsAssets(p), p).toBe(false);
  });
});

describe("importação de compactado", () => {
  it("caminhos perigosos e internos ficam de fora", () => {
    expect(cleanImportPath("src/App.tsx")).toBe("src/App.tsx");
    expect(cleanImportPath("./src\\a.ts")).toBe("src/a.ts");
    for (const p of ["../x", "/etc/passwd", "a/../b", "node_modules/x/index.js", ".git/config", ".env", "app/.env.local", "id_rsa", ".github/workflows/ci.yml", "C:/x"]) expect(cleanImportPath(p), p).toBeNull();
  });
  it("tira a pasta raiz comum, pula build/lockfile/binário e marca projeto", () => {
    expect(commonRoot(["meu-app/a", "meu-app/b/c"])).toBe("meu-app/");
    expect(commonRoot(["a", "b/c"])).toBe("");
    const plan = planImport([
      { path: "meu-app/package.json", content: "{}" },
      { path: "meu-app/src/App.tsx", content: "export default 1" },
      { path: "meu-app/dist/index.js", content: "x" },
      { path: "meu-app/package-lock.json", content: "{}" },
      { path: "meu-app/node_modules/a.js", content: "x" },
      { path: "meu-app/bin.dat", content: "a\u0000b" },
    ]);
    expect(plan.root).toBe("meu-app/");
    expect(plan.files.map((f) => f.path)).toEqual(["package.json", "src/App.tsx"]);
    expect(plan.looksLikeProject).toBe(true);
    expect(plan.skipped.map((s) => s.reason).sort()).toEqual(["binary", "build", "lockfile", "unsafe"]);
  });
  it("respeita o teto de arquivos e de caracteres", () => {
    const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.ts`, content: "x".repeat(100) }));
    expect(planImport(files, { maxFiles: 3 }).files).toHaveLength(3);
    expect(planImport(files, { maxChars: 250 }).files).toHaveLength(2);
  });
});

describe("leitura dos anexos", () => {
  it("junta as partes do índice de volta (sobreposição removida)", () => {
    const text = Array.from({ length: 400 }, (_, i) => `linha ${i} do arquivo com algum conteúdo.`).join("\n");
    const joined = joinChunks(chunkText(text));
    expect(joined.length).toBeGreaterThan(text.length * 0.97);
    expect(joined.length).toBeLessThan(text.length * 1.03);
    expect(joined).toContain("linha 399 do arquivo");
  });
  it("caminhos @anexos/ únicos e seguros", () => {
    const taken = new Set<string>();
    expect(anexoPath("logo.png", taken)).toBe(`${VIBE_ANEXO_PREFIX}logo.png`);
    expect(anexoPath("logo.png", taken)).toBe(`${VIBE_ANEXO_PREFIX}2-logo.png`);
    expect(anexoPath("../../x y.ts", taken)).toBe(`${VIBE_ANEXO_PREFIX}x-y.ts`);
    expect(isAnexoPath("@anexos/a")).toBe(true);
    expect(isAnexoPath("src/a")).toBe(false);
  });
  it("mensagem de DADOS: caminho, URL, importados, regras e orçamento", () => {
    const block = vibeFilesPromptBlock([
      { id: ID1, name: "logo.png", cat: "image", size: 2048, status: "ready", excerpt: "Logo roxo", assetUrl: "https://x.supabase.co/storage/v1/object/public/public-assets/u/vibe-files/1/logo.png" },
      { id: ID2, name: "app.zip", cat: "archive", size: 9000, status: "ready", virtualPath: "@anexos/app.zip", imported: ["package.json", "src/App.tsx"], tree: ["package.json"] },
      { id: ID3, name: "notas.md", cat: "text", size: 100, status: "ready", virtualPath: "@anexos/notas.md", excerpt: "x".repeat(50_000) },
    ]);
    expect(block).toContain("ANEXOS DESTE PEDIDO (3)");
    expect(block).toContain("URL pública para usar no app: https://x.supabase.co/");
    expect(block).toContain("IMPORTADO para o projeto como proposta: 2 arquivo(s)");
    expect(block).toContain('read_file "@anexos/notas.md"');
    expect(block).toContain(VIBE_FILES_RULES);
    expect(block.length).toBeLessThan(26_000);
    expect(vibeFilesPromptBlock([])).toBe("");
  });
});

// ─── Servidor com banco e storage falsos ───────────────────────────────

interface FakeRow {
  id: string; user_id: string; parent_id: string | null; name: string; ext: string; mime: string; category: string; size_bytes: number;
  storage_path: string | null; status: string; meta: Record<string, unknown>; text_chars: number; chunk_count: number; excerpt: string | null;
}

function fakeAdmin(rows: FakeRow[], chunks: Record<string, string[]>) {
  const uploads: Array<{ bucket: string; path: string; type?: string }> = [];
  const signed: string[] = [];
  const query = (table: string) => {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    let lim = 1000;
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
      in: (k: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[k])), q),
      order: () => q,
      limit: (n: number) => ((lim = n), q),
      then: (res: (v: unknown) => void) => {
        const src: Array<Record<string, unknown>> = table === "vertal_chat_files"
          ? (rows as unknown as Array<Record<string, unknown>>)
          : Object.entries(chunks).flatMap(([fid, cs]) => cs.map((content, idx) => ({ file_id: fid, user_id: rows.find((r) => r.id === fid)?.user_id, idx, content })));
        res({ data: src.filter((r) => filters.every((f) => f(r))).slice(0, lim), error: null });
      },
    };
    return q;
  };
  const admin = {
    from: query,
    storage: {
      from: (bucket: string) => ({
        download: async (p: string) => ({ data: new Blob([`bytes:${p}`]), error: null }),
        upload: async (p: string, _b: Blob, o: { contentType?: string }) => (uploads.push({ bucket, path: p, type: o?.contentType }), { error: null }),
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.test/${bucket}/${p}` } }),
        createSignedUrl: async (p: string, s: number) => (signed.push(`${bucket}:${p}:${s}`), { data: { signedUrl: `https://signed.test/${bucket}/${p}` } }),
      }),
    },
  };
  return { admin, uploads, signed };
}

const row = (p: Partial<FakeRow> & { id: string; name: string; category: string }): FakeRow => ({
  user_id: OWNER, parent_id: null, ext: p.name.split(".").pop() ?? "", mime: "application/octet-stream", size_bytes: 1000,
  storage_path: `${OWNER}/2026/${p.name}`, status: "ready", meta: {}, text_chars: 0, chunk_count: 0, excerpt: null, ...p,
});

describe("servidor (vibeFilesForRequest e pontos no motor)", () => {
  const rows = [
    row({ id: ID1, name: "logo.png", category: "image", mime: "image/png", chunk_count: 1 }),
    row({ id: ID2, name: "site.zip", category: "archive", mime: "application/zip", meta: { tree: [{ path: "site/index.html", read: true }, { path: "site/img/a.png", read: true }] } }),
    row({ id: ID3, name: "musica.mp3", category: "audio", mime: "audio/mpeg", meta: { seconds: 75 } }),
    row({ id: ID4, name: "spec.md", category: "text", mime: "text/markdown", chunk_count: 1 }),
    row({ id: OTHER, name: "alheio.txt", category: "text", user_id: OTHER }),
  ];
  const chunks = { [ID1]: ["[Descrição da imagem pela Vertal Visão]\nLogo roxo com a palavra Vertal"], [ID4]: ["# Especificação\nBotão verde no topo."] };
  const raw = { ids: [ID1, ID2, ID3, ID4, OTHER], archives: [{ id: ID2, files: [{ path: "site/index.html", content: "<!doctype html><h1>Oi</h1>" }, { path: "site/package.json", content: "{\"name\":\"site\"}" }] }] };

  it("conta fora da lista ou pedido sem anexos → off, sem tocar no banco", async () => {
    const { admin } = fakeAdmin(rows, chunks);
    expect(await vibeFilesForRequest(admin, {}, { userId: OTHER, prompt: "x", raw, treeLength: 3 })).toBe(VIBE_FILES_OFF);
    expect(await vibeFilesForRequest(null, {}, { userId: OWNER, prompt: "x", raw: undefined, treeLength: 3 })).toBe(VIBE_FILES_OFF);
    expect(vibeFilesMessages(VIBE_FILES_OFF)).toEqual([]);
  });

  it("pedido de importar + usar no app: importa o ZIP, publica a imagem, link assinado para o MP3, texto vira @anexos", async () => {
    const { admin, uploads, signed } = fakeAdmin(rows, chunks);
    const steps: Array<Record<string, unknown>> = [];
    const st = await vibeFilesForRequest(admin, {}, { userId: OWNER, prompt: "Importe o projeto do zip e use a imagem como logo e a música no app", raw, treeLength: 5, send: (e) => steps.push(e) });
    expect(st.enabled).toBe(true);
    expect(st.items.map((i) => i.name)).toEqual(["logo.png", "site.zip", "musica.mp3", "spec.md"]); // o de outra conta nunca entra
    const logo = st.items[0];
    expect(logo.excerpt).toContain("Logo roxo");
    expect(logo.assetUrl).toBe(`https://cdn.test/public-assets/${OWNER}/vibe-files/${ID1}/logo.png`);
    expect(uploads).toEqual([{ bucket: "public-assets", path: `${OWNER}/vibe-files/${ID1}/logo.png`, type: "image/png" }]);
    expect(st.items[2].assetUrl).toContain("https://signed.test/chat-files/");
    expect(signed[0]).toContain(`:${365 * 24 * 3600}`);
    expect(st.items[2].info).toBe("1:15");
    expect(st.imports.map((f) => f.path).sort()).toEqual(["index.html", "package.json"]);
    expect(st.virtual.get("@anexos/site.zip/site/index.html")).toContain("<h1>Oi</h1>");
    expect(st.virtual.get("@anexos/spec.md")).toContain("Botão verde");
    expect(steps[0]).toMatchObject({ kind: "memory", title: "Usando 4 anexo(s)" });
    const [msg] = vibeFilesMessages(st);
    expect(msg.role).toBe("user");
    expect(msg.content).toContain("IMPORTADO para o projeto");

    const proposed = new Map<string, { content: string; reason?: string }>([["index.html", { content: "do agente" }]]);
    expect(vibeFilesSeedImport(st, proposed)).toBe(2);
    expect(proposed.get("index.html")!.content).toBe("do agente"); // não sobrescreve o que já foi proposto
    expect(proposed.get("package.json")!.reason).toBe("importado do anexo");

    const store = { read: async (p: string) => ({ content: `real:${p}`, sha: "s" }) };
    const tree = ["README.md", "index.html"];
    vibeFilesPatchStore(store, st, tree);
    expect(tree).toEqual(["README.md", "index.html", "package.json"]);
    expect(await store.read("package.json")).toEqual({ content: "{\"name\":\"site\"}", sha: undefined });
    expect(await store.read("@anexos/spec.md")).toMatchObject({ content: expect.stringContaining("Especificação"), sha: "anexo" });
    expect(await store.read("@anexos/nada")).toEqual({ content: "", sha: undefined });
    expect(await store.read("src/App.tsx")).toEqual({ content: "real:src/App.tsx", sha: "s" });

    proposed.set("@anexos/spec.md", { content: "x" });
    vibeFilesDropVirtual(proposed);
    expect([...proposed.keys()].some((k) => k.startsWith("@anexos/"))).toBe(false);
  });

  it("sem pedido de importar/usar: projeto existente não importa e nada é publicado", async () => {
    const { admin, uploads, signed } = fakeAdmin(rows, chunks);
    const st = await vibeFilesForRequest(admin, {}, { userId: OWNER, prompt: "me explica o que tem nesses arquivos", raw, treeLength: 5 });
    expect(st.imports).toEqual([]);
    expect(uploads).toEqual([]);
    expect(signed).toEqual([]);
    expect(st.items.every((i) => !i.assetUrl)).toBe(true);
  });

  it("projeto vazio + ZIP com cara de projeto importa sozinho; flag de assets off só descreve", async () => {
    const { admin, uploads } = fakeAdmin(rows, chunks);
    const st = await vibeFilesForRequest(admin, { VERTAL_VIBE_FILES_ASSETS: "off" }, { userId: OWNER, prompt: "coloca a imagem no app", raw, treeLength: 0 });
    expect(st.imports.length).toBe(2);
    expect(uploads).toEqual([]);
  });

  it("anexo bloqueado não é lido nem publicado", async () => {
    const { admin } = fakeAdmin([row({ id: ID1, name: "foto.jpg", category: "image", status: "blocked" })], {});
    const st = await vibeFilesForRequest(admin, {}, { userId: OWNER, prompt: "use a foto no app", raw: { ids: [ID1] }, treeLength: 1 });
    expect(st.items[0].note).toContain("bloqueado");
    expect(st.items[0].assetUrl).toBeUndefined();
  });
});

describe("op config do chat_files", () => {
  const store = {} as ChatFilesStore;
  it("vibe:true só para conta liberada nos dois", async () => {
    const cfg = loadChatFilesConfig({});
    const [, on] = await handleChatFilesOp({ id: OWNER }, { op: "config" }, { cfg, store, vibeAllowed: (u) => vibeFilesAllowed(loadVibeFilesConfig({}), u) });
    expect(on).toMatchObject({ enabled: true, vibe: true });
    const [, off] = await handleChatFilesOp({ id: OTHER }, { op: "config" }, { cfg, store, vibeAllowed: () => true });
    expect(off).toEqual({ enabled: false });
    const [, noVibe] = await handleChatFilesOp({ id: OWNER }, { op: "config" }, { cfg, store });
    expect(noVibe).not.toHaveProperty("vibe");
  });
});

describe("navegador: texto original de dentro do ZIP e pasta → ZIP", () => {
  it("readArchiveTexts guarda o HTML como está e pula node_modules/imagens/.env", async () => {
    const zip = new JSZip();
    zip.file("app/index.html", "<!doctype html><title>x</title>");
    zip.file("app/src/main.ts", "console.log(1)\n\n\n\nfim");
    zip.file("app/node_modules/x/i.js", "x");
    zip.file("app/img/a.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]));
    zip.file("app/.env", "SECRET=1");
    const blob = new Blob([await zip.generateAsync({ type: "uint8array" })]);
    const files = await readArchiveTexts(blob, "app.zip");
    expect(files.map((f) => f.path)).toEqual(["app/index.html", "app/src/main.ts"]);
    expect(files[0].content).toBe("<!doctype html><title>x</title>");
    expect(files[1].content).toBe("console.log(1)\n\n\n\nfim");
  });
  it("zipFolder: pasta escolhida vira <pasta>.zip sem dependências nem segredos", async () => {
    const mk = (rel: string, body: string) => {
      const f = new File([body], rel.split("/").pop()!);
      Object.defineProperty(f, "webkitRelativePath", { value: rel });
      return f;
    };
    const z = await zipFolder([mk("loja/package.json", "{}"), mk("loja/src/a.ts", "1"), mk("loja/node_modules/b.js", "2"), mk("loja/.env", "K=1"), mk("loja/dist/x.js", "3")]);
    expect(z).not.toBeNull();
    expect(z!.file.name).toBe("loja.zip");
    expect(z!.added).toBe(2);
    expect(z!.skipped).toBe(3);
    const back = await JSZip.loadAsync(await z!.file.arrayBuffer());
    expect(Object.keys(back.files).filter((k) => !back.files[k].dir).sort()).toEqual(["loja/package.json", "loja/src/a.ts"]);
  });
});

describe("engine guard (vibe-code-agent + VibeCodeAgentChat)", () => {
  it("lista fechada", () => {
    expect(VIBE_FILES_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts", "src/components/vibe-code/VibeCodeAgentChat.tsx"]);
  });
  it("o motor ganha exatamente as 7 linhas do recurso", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VIBE_FILES_LINE.test(l));
    expect(touched).toHaveLength(7);
    expect(touched.every((l) => l.includes("VIBE_FILES"))).toBe(true);
  });
  it("o chat do Vibe Code ganha exatamente as 6 linhas do recurso", () => {
    const src = readFileSync(path.join(ROOT, "src/components/vibe-code/VibeCodeAgentChat.tsx"), "utf8");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VIBE_FILES_LINE.test(l));
    expect(touched).toHaveLength(6);
  });
  it("a guarda conhece a lista e libera só linhas do recurso", () => {
    expect(typeof checkEngine).toBe("function"); // a verificação completa roda no job engine-unchanged (precisa do origin/main)
  });
});

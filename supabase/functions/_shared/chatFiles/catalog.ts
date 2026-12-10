// Vertal Chat · Arquivos — catálogo ÚNICO dos tipos aceitos no botão "+" → "Enviar arquivos".
//
// Módulo puro (sem Deno, sem DOM): o front (src/lib/chatFiles) e a edge function creative-router
// usam a mesma lista, e o Vitest testa exatamente o que roda em produção.
//
// Cada extensão diz:
//   cat      → categoria (texto na tela e regras de segurança)
//   mime     → tipo padrão (quando o navegador não informa)
//   preview  → como o chat abre o arquivo (visualizador)
//   extract  → como o texto é lido para a IA consultar depois
//   lang     → linguagem para o destaque de sintaxe (código)
//
// Tipo fora da lista → guardado e baixável, com aviso claro (status "stored_only").
// Executáveis → guardados só para baixar; nunca abertos, nunca executados.

export type ChatFileCategory =
  | "pdf" | "document" | "spreadsheet" | "presentation" | "text" | "code" | "data"
  | "image" | "audio" | "video" | "archive" | "ebook" | "email" | "font" | "design" | "model3d"
  | "executable" | "other";

export type ChatFilePreview =
  | "pdf" | "image" | "svg" | "text" | "code" | "markdown" | "csv" | "sheet" | "office" | "html"
  | "audio" | "video" | "archive" | "email" | "font" | "none";

export type ChatFileExtract =
  | "pdf" | "office" | "odf" | "rtf" | "sheet" | "text" | "html" | "zip" | "tar" | "gzip" | "epub" | "eml"
  | "vision" | "media" | "strings" | "none";

export interface ChatFileType {
  ext: string;
  cat: ChatFileCategory;
  mime: string;
  preview: ChatFilePreview;
  extract: ChatFileExtract;
  lang?: string;
}

type Row = [exts: string, cat: ChatFileCategory, mime: string, preview: ChatFilePreview, extract: ChatFileExtract, lang?: string];

// Uma linha por família. Extensões separadas por espaço compartilham a mesma regra.
const ROWS: Row[] = [
  // PDF e documentos
  ["pdf", "pdf", "application/pdf", "pdf", "pdf"],
  ["docx docm dotx", "document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "office", "office"],
  ["doc dot", "document", "application/msword", "none", "strings"],
  ["odt ott", "document", "application/vnd.oasis.opendocument.text", "office", "odf"],
  ["rtf", "document", "application/rtf", "text", "rtf"],
  ["pages", "document", "application/vnd.apple.pages", "none", "none"],
  ["wpd wps", "document", "application/octet-stream", "none", "strings"],
  // Catálogo v2 (2026-12-09): mais documentos guardados/lidos como texto bruto quando der.
  ["hwp hwpx xps oxps odg fodt", "document", "application/octet-stream", "none", "strings"],
  ["abw zabw", "document", "application/x-abiword", "text", "text"],
  // Planilhas
  ["xlsx xlsm xltx xlsb", "spreadsheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "sheet", "sheet"],
  ["xls xlt", "spreadsheet", "application/vnd.ms-excel", "sheet", "sheet"],
  ["ods ots", "spreadsheet", "application/vnd.oasis.opendocument.spreadsheet", "sheet", "sheet"],
  ["csv", "spreadsheet", "text/csv", "csv", "sheet"],
  ["tsv tab", "spreadsheet", "text/tab-separated-values", "csv", "sheet"],
  ["numbers", "spreadsheet", "application/vnd.apple.numbers", "none", "none"],
  // Apresentações
  ["pptx pptm potx ppsx", "presentation", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "office", "office"],
  ["ppt pps pot", "presentation", "application/vnd.ms-powerpoint", "none", "strings"],
  ["odp otp", "presentation", "application/vnd.oasis.opendocument.presentation", "office", "odf"],
  ["key", "presentation", "application/vnd.apple.keynote", "none", "none"],
  // Texto
  ["txt text log nfo", "text", "text/plain", "text", "text"],
  ["md markdown mdx rst adoc org", "text", "text/markdown", "markdown", "text"],
  ["tex latex bib", "text", "application/x-tex", "code", "text", "latex"],
  ["srt vtt sub ass", "text", "text/plain", "text", "text"],
  // Web
  ["html htm xhtml", "code", "text/html", "html", "html", "html"],
  ["css scss sass less styl", "code", "text/css", "code", "text", "css"],
  // Dados
  ["json jsonc json5 geojson ipynb har", "data", "application/json", "code", "text", "json"],
  ["ndjson jsonl", "data", "application/x-ndjson", "code", "text", "json"],
  ["xml xsd xsl xslt rss atom plist kml gpx wsdl", "data", "application/xml", "code", "text", "xml"],
  ["yaml yml", "data", "application/yaml", "code", "text", "yaml"],
  ["toml ini cfg conf env properties editorconfig", "data", "text/plain", "code", "text", "ini"],
  ["sql psql", "data", "application/sql", "code", "text", "sql"],
  ["graphql gql proto prisma", "data", "text/plain", "code", "text", "graphql"],
  ["ics vcf", "data", "text/plain", "text", "text"],
  ["sdp m3u m3u8 pls cue", "data", "text/plain", "text", "text"],
  ["dbf sav dta sas7bdat rdata rds npy npz h5 hdf5 nc mat orc", "data", "application/octet-stream", "none", "none"],
  ["sqlite db mdb accdb parquet avro feather", "data", "application/octet-stream", "none", "none"],
  // Código
  ["js mjs cjs jsx", "code", "text/javascript", "code", "text", "javascript"],
  ["ts mts cts tsx", "code", "text/typescript", "code", "text", "typescript"],
  ["vue svelte astro", "code", "text/plain", "code", "text", "html"],
  ["py pyw pyi", "code", "text/x-python", "code", "text", "python"],
  ["rb erb rake gemspec", "code", "text/x-ruby", "code", "text", "ruby"],
  ["php phtml", "code", "text/x-php", "code", "text", "php"],
  ["java kt kts groovy gradle scala sc", "code", "text/x-java", "code", "text", "java"],
  ["c h", "code", "text/x-c", "code", "text", "c"],
  ["cpp cc cxx hpp hh hxx ino", "code", "text/x-c++", "code", "text", "cpp"],
  ["cs csx fs fsx vb", "code", "text/plain", "code", "text", "csharp"],
  ["go", "code", "text/x-go", "code", "text", "go"],
  ["rs", "code", "text/x-rust", "code", "text", "rust"],
  ["swift m mm", "code", "text/plain", "code", "text", "swift"],
  ["dart", "code", "text/plain", "code", "text", "dart"],
  ["lua r jl pl pm ex exs erl hrl clj cljs elm hs ml nim zig v sol cob f90 pas", "code", "text/plain", "code", "text", "generic"],
  ["sh bash zsh fish ps1 psm1 bat cmd", "code", "text/x-shellscript", "code", "text", "shell"],
  ["dockerfile makefile mk cmake tf hcl nix", "code", "text/plain", "code", "text", "shell"],
  ["gitignore gitattributes dockerignore npmrc nvmrc lock", "code", "text/plain", "code", "text", "ini"],
  ["diff patch", "code", "text/x-diff", "code", "text", "diff"],
  ["coffee cr d ada adb ads f for f77 f95 asm s vhdl sv svh tcl awk rkt scm lisp el purs re res gleam hx gd wgsl glsl hlsl frag vert cu metal pyx", "code", "text/plain", "code", "text", "generic"],
  // Imagens
  ["jpg jpeg jpe jfif", "image", "image/jpeg", "image", "vision"],
  ["png apng", "image", "image/png", "image", "vision"],
  ["gif", "image", "image/gif", "image", "vision"],
  ["webp", "image", "image/webp", "image", "vision"],
  ["avif", "image", "image/avif", "image", "vision"],
  ["bmp dib", "image", "image/bmp", "image", "vision"],
  ["ico cur", "image", "image/x-icon", "image", "vision"],
  ["svg", "image", "image/svg+xml", "svg", "vision"],
  ["heic heif", "image", "image/heic", "image", "vision"],
  ["tif tiff", "image", "image/tiff", "image", "vision"],
  ["raw cr2 nef arw dng orf rw2 cr3 crw raf pef srw x3f 3fr mrw nrw kdc dcr erf mef mos rwl sr2 srf iiq", "image", "application/octet-stream", "none", "none"],
  ["jxl jp2 j2k jpf qoi pcx tga ppm pgm pbm pnm exr hdr dds", "image", "application/octet-stream", "none", "none"],
  // Design e 3D/CAD
  ["psd psb ai eps sketch fig xd indd cdr afdesign", "design", "application/octet-stream", "none", "none"],
  ["xcf kra ora procreate afphoto afpub cpt pdn idml vsd vsdx", "design", "application/octet-stream", "none", "none"],
  ["dwg dxf stl obj fbx 3mf blend step stp iges", "model3d", "application/octet-stream", "none", "none"],
  ["gltf", "model3d", "model/gltf+json", "code", "text", "json"],
  ["glb", "model3d", "model/gltf-binary", "none", "none"],
  ["ply dae usdz usd 3ds max c4d ma mb skp abc x3d wrl ifc vox", "model3d", "application/octet-stream", "none", "none"],
  // Áudio
  ["mp3", "audio", "audio/mpeg", "audio", "media"],
  ["wav wave", "audio", "audio/wav", "audio", "media"],
  ["m4a aac", "audio", "audio/mp4", "audio", "media"],
  ["ogg oga opus", "audio", "audio/ogg", "audio", "media"],
  ["flac", "audio", "audio/flac", "audio", "media"],
  ["weba", "audio", "audio/webm", "audio", "media"],
  ["aiff aif mid midi amr wma", "audio", "application/octet-stream", "none", "media"],
  ["ape wv mka ac3 dts caf au snd ra spx mpga", "audio", "application/octet-stream", "none", "media"],
  // Vídeo
  ["mp4 m4v", "video", "video/mp4", "video", "media"],
  ["mov qt", "video", "video/quicktime", "video", "media"],
  ["webm", "video", "video/webm", "video", "media"],
  ["mkv", "video", "video/x-matroska", "video", "media"],
  ["ogv", "video", "video/ogg", "video", "media"],
  ["avi wmv flv 3gp 3g2 mpg mpeg m2ts", "video", "application/octet-stream", "none", "media"],
  ["vob mxf rm rmvb asf divx f4v", "video", "application/octet-stream", "none", "media"],
  // Compactados
  ["zip", "archive", "application/zip", "archive", "zip"],
  ["tar", "archive", "application/x-tar", "archive", "tar"],
  ["gz tgz", "archive", "application/gzip", "archive", "gzip"],
  ["7z rar bz2 tbz2 xz txz zst lz cab iso dmg", "archive", "application/octet-stream", "none", "none"],
  ["lzh lha arj z lz4 lzma tlz wim cpio", "archive", "application/octet-stream", "none", "none"],
  // Ebooks
  ["epub", "ebook", "application/epub+zip", "archive", "epub"],
  ["mobi azw azw3 fb2 djvu cbz cbr", "ebook", "application/octet-stream", "none", "none"],
  ["lit pdb ibooks cb7 kfx", "ebook", "application/octet-stream", "none", "none"],
  // E-mail
  ["eml mbox", "email", "message/rfc822", "email", "eml"],
  ["msg", "email", "application/vnd.ms-outlook", "none", "strings"],
  // Fontes
  ["ttf otf woff woff2", "font", "font/ttf", "font", "none"],
  ["eot ttc dfont pfb pfm fon", "font", "application/octet-stream", "none", "none"],
  // Executáveis e pacotes: guardados só para baixar.
  ["exe msi dll com scr apk aab ipa deb rpm jar app bin elf so dylib", "executable", "application/octet-stream", "none", "none"],
];

/** Mapa ext → tipo. Construído uma vez. */
export const CHAT_FILE_TYPES: ReadonlyMap<string, ChatFileType> = (() => {
  const map = new Map<string, ChatFileType>();
  for (const [exts, cat, mime, preview, extract, lang] of ROWS) {
    for (const ext of exts.split(/\s+/).filter(Boolean)) {
      if (map.has(ext)) throw new Error(`chatFiles catalog: extensão repetida ${ext}`);
      map.set(ext, { ext, cat, mime, preview, extract, ...(lang ? { lang } : {}) });
    }
  }
  return map;
})();

/** Quantos tipos o catálogo conhece (relatório e testes). */
export const CHAT_FILE_TYPE_COUNT = CHAT_FILE_TYPES.size;

/** Nomes de arquivo sem extensão que são tipos conhecidos (Dockerfile, Makefile…). */
const BARE_NAMES: Record<string, string> = { dockerfile: "dockerfile", makefile: "makefile", gemfile: "rb", rakefile: "rake", procfile: "ini", license: "txt", readme: "txt" };

/** Extensão em minúsculas ("" quando não tem). ".tar.gz" vira "tgz". */
export function chatFileExt(name: string): string {
  const base = (String(name ?? "").split(/[\\/]/).pop() ?? "").trim().toLowerCase();
  if (/\.tar\.gz$/.test(base)) return "tgz";
  if (BARE_NAMES[base]) return BARE_NAMES[base];
  const i = base.lastIndexOf(".");
  if (i < 0) return "";
  if (i === 0) return base.slice(1); // .gitignore, .env
  return base.slice(i + 1);
}

/** Tipo conhecido ou null (desconhecido = guardado e baixável). */
export function chatFileType(name: string): ChatFileType | null {
  return CHAT_FILE_TYPES.get(chatFileExt(name)) ?? null;
}

export const CHAT_FILE_CATEGORY_LABEL: Record<"pt" | "en" | "es", Record<ChatFileCategory, string>> = {
  pt: {
    pdf: "PDF", document: "Documento", spreadsheet: "Planilha", presentation: "Apresentação", text: "Texto", code: "Código",
    data: "Dados", image: "Imagem", audio: "Áudio", video: "Vídeo", archive: "Compactado", ebook: "Ebook", email: "E-mail",
    font: "Fonte", design: "Design", model3d: "3D/CAD", executable: "Programa", other: "Arquivo",
  },
  en: {
    pdf: "PDF", document: "Document", spreadsheet: "Spreadsheet", presentation: "Presentation", text: "Text", code: "Code",
    data: "Data", image: "Image", audio: "Audio", video: "Video", archive: "Archive", ebook: "Ebook", email: "Email",
    font: "Font", design: "Design", model3d: "3D/CAD", executable: "Program", other: "File",
  },
  es: {
    pdf: "PDF", document: "Documento", spreadsheet: "Hoja de cálculo", presentation: "Presentación", text: "Texto", code: "Código",
    data: "Datos", image: "Imagen", audio: "Audio", video: "Video", archive: "Comprimido", ebook: "Ebook", email: "Correo",
    font: "Fuente", design: "Diseño", model3d: "3D/CAD", executable: "Programa", other: "Archivo",
  },
};

/** Resumo do tipo para guardar no banco. */
export function describeChatFile(name: string, browserMime?: string | null): { ext: string; cat: ChatFileCategory; mime: string; preview: ChatFilePreview; extract: ChatFileExtract; known: boolean; lang?: string } {
  const ext = chatFileExt(name);
  const t = CHAT_FILE_TYPES.get(ext);
  if (!t) {
    const m = typeof browserMime === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(browserMime) ? browserMime.toLowerCase() : "application/octet-stream";
    return { ext, cat: "other", mime: m, preview: "none", extract: "none", known: false };
  }
  return { ext, cat: t.cat, mime: t.mime, preview: t.preview, extract: t.extract, known: true, ...(t.lang ? { lang: t.lang } : {}) };
}

/** Formatos que a API de transcrição aceita (o resto fica só guardado). */
export const TRANSCRIBE_EXTS = new Set(["mp3", "mpga", "mpeg", "mpg", "mp4", "m4a", "m4v", "wav", "wave", "ogg", "oga", "opus", "flac", "webm", "weba"]);
export function isTranscribable(name: string): boolean {
  const t = describeChatFile(name);
  return (t.cat === "audio" || t.cat === "video") && TRANSCRIBE_EXTS.has(t.ext);
}

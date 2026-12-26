// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL_EDITOR no MCP: pedir o "Opus" da Vertal de dentro do Claude/ChatGPT (ou qualquer cliente MCP).
// Ferramentas: video_edit (escrita), video_edit_status, video_recipes (leitura), video_recipe_save,
// video_recipe_from_reference (escrita). Mesma lista de contas do Vertal Chat (VERTAL_AUTOCUT_USER_IDS; vazio = só a
// conta do Laércio). Cobrança DESLIGADA. Lógica em _shared/vertalEditor/service.ts.
import { createClient } from "npm:@supabase/supabase-js@2";
import { vertalAutocutAllowed } from "../_shared/vertalAutocut/autocutChat.ts";
import { cleanRecipe } from "../_shared/vertalEditor/editor.ts";
import { editorEnv, jobStatus, listRecipes, saveRecipe, submitAnalyze, submitEdit } from "../_shared/vertalEditor/service.ts";

function admin(): any {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function gate(userId: string): Promise<any> {
  const db = admin();
  if (!vertalAutocutAllowed(await editorEnv(db), userId)) throw new Error("O Vertal AI Editor ainda não está liberado para esta conta.");
  return db;
}

function unwrap(r: { status: number; body: Record<string, unknown> }) {
  const e = r.body.error as { code?: string; message?: string } | undefined;
  if (e) throw new Error(`${e.code}: ${e.message ?? ""}`.trim());
  return r.body;
}

const RECIPE_SCHEMA = {
  type: "object",
  description: "Estilo do vídeo. Tudo opcional; o que faltar usa o padrão.",
  properties: {
    format: { type: "string", enum: ["9:16", "1:1", "16:9", "4:5", "original"] },
    captions: { type: "object", properties: { style: { type: "string", enum: ["pop", "karaoke", "box", "minimal", "none"] }, position: { type: "string", enum: ["bottom", "middle"] } } },
    hook: { type: "object", properties: { enabled: { type: "boolean" }, template: { type: "string", enum: ["pergunta", "alerta", "numero", "segredo", "lista"] }, text: { type: "string" } } },
    numbers: { type: "boolean", description: "Números falados viram gráfico animado" },
    broll: { type: "object", properties: { enabled: { type: "boolean" }, max: { type: "integer", minimum: 0, maximum: 4 } } },
    pace: { type: "string", enum: ["rapido", "normal", "calmo"] },
    color: { type: "string", enum: ["vivo", "natural", "cinema"] },
    cleanup: { type: "object", properties: { fillers: { type: "boolean" }, pauses: { type: "boolean" }, breaths: { type: "boolean" } } },
    variants: { type: "integer", minimum: 1, maximum: 3, description: "1 a 3 versões para teste A/B/C" },
  },
};

export const EDITOR_TOOLS = [
  {
    name: "video_edit",
    title: "Editar vídeo falado (Vertal AI Editor)",
    description: "Edita um vídeo bruto de celular (link https): limpa vícios, pausas e respirações, legenda com estilo, gancho nos primeiros segundos, números falados viram gráfico, B-roll, formatos 9:16/1:1/16:9 e até 3 variantes. Devolve um id; acompanhe com video_edit_status (2 a 5 min).",
    scope: "write" as const,
    inputSchema: {
      type: "object",
      properties: {
        video_url: { type: "string", description: "Link https do vídeo bruto (até 400 MB, 15 min)" },
        recipe: RECIPE_SCHEMA,
        recipe_name: { type: "string", description: "Nome de uma receita salva para aplicar" },
        save_as: { type: "string", description: "Salvar este estilo como receita com este nome" },
        title: { type: "string" }, context: { type: "string", description: "Quem fala e nomes certos (marcas, produto)" },
      },
      required: ["video_url"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async (args: Record<string, any>, ctx: { userId: string }) => {
      const db = await gate(ctx.userId);
      return unwrap(await submitEdit(db, { owner: ctx.userId, keyId: "mcp" }, args));
    },
  },
  {
    name: "video_edit_status",
    title: "Status da edição de vídeo",
    description: "Acompanha um trabalho do Vertal AI Editor (id ved_…). Pronto = links das variantes (7 dias) ou a receita medida.",
    scope: "read" as const,
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (args: Record<string, any>, ctx: { userId: string }) => unwrap(await jobStatus(await gate(ctx.userId), ctx.userId, String(args.id ?? ""))),
  },
  {
    name: "video_recipes",
    title: "Receitas de estilo de vídeo",
    description: "Lista as receitas (estilos de vídeo) salvas pelo usuário.",
    scope: "read" as const,
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (_args: Record<string, any>, ctx: { userId: string }) => unwrap(await listRecipes(await gate(ctx.userId), ctx.userId, "")),
  },
  {
    name: "video_recipe_save",
    title: "Salvar receita de estilo de vídeo",
    description: "Salva (ou atualiza) um estilo de vídeo com um nome, para aplicar em todo vídeo novo.",
    scope: "write" as const,
    inputSchema: { type: "object", properties: { name: { type: "string" }, recipe: RECIPE_SCHEMA }, required: ["name", "recipe"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (args: Record<string, any>, ctx: { userId: string }) =>
      unwrap(await saveRecipe(await gate(ctx.userId), ctx.userId, "", String(args.name ?? ""), cleanRecipe(args.recipe), "manual")),
  },
  {
    name: "video_recipe_from_reference",
    title: "Copiar estilo de um vídeo de referência",
    description: "Analisa um vídeo de referência (ritmo, cortes, legenda, gancho, formato, cor) e salva como receita com o nome dado. Devolve um id para video_edit_status.",
    scope: "write" as const,
    inputSchema: { type: "object", properties: { name: { type: "string" }, video_url: { type: "string" } }, required: ["name", "video_url"] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async (args: Record<string, any>, ctx: { userId: string }) =>
      unwrap(await submitAnalyze(await gate(ctx.userId), { owner: ctx.userId, keyId: "mcp" }, args)),
  },
];

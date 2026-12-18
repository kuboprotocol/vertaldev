// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL AI API · EDITOR DE VÍDEO (marca branca, o "Opus" da Vertal). Rotas (Authorization: Bearer vtl_ai_…):
//
//   POST   /v1/video-edits/uploads                  → {video_path, upload_url (PUT, 2 h)} para mandar o vídeo bruto
//   POST   /v1/video-edits                          {video_url|video_path, recipe?|campos soltos, recipe_name?, save_as?,
//                                                    variants? (1–3), title?, highlight?, context?, hook_text?, broll_urls?,
//                                                    language?, end_user?} → 202 {id, status:"processing", variants}
//   GET    /v1/video-edits/{id}                     → status; pronto = variants[{label, video_url (7 dias), duration, hook,
//                                                    captions, numbers, broll, …}] + timings + cost_usd + preço proposto
//   GET    /v1/video-edits/recipes                  → receitas salvas (por end_user)
//   POST   /v1/video-edits/recipes                  {name, recipe} → salva/atualiza
//   DELETE /v1/video-edits/recipes/{name}
//   POST   /v1/video-edits/recipes/from-reference   {name, video_url|video_path} → 202 {id}; GET /v1/video-edits/{id}
//                                                    devolve a receita medida e já a salva com esse nome
//
// Liga por chave: vertal_ai_api_keys.features {"video_edit": true} (ou VERTAL_EDITOR_API_KEY_IDS no VERTAL_GPU_CONFIG);
// VERTAL_EDITOR_API_ENABLED=false desliga tudo. Cobrança DESLIGADA (price.charged=false). Regras: _shared/vertalEditor/.
import { authKey, fail, json } from "./voice.ts";
import { editorApiEnabledFor, cleanEndUserId, cleanRecipe } from "../_shared/vertalEditor/editor.ts";
import {
  createUpload, deleteRecipe, jobStatus, listRecipes, saveRecipe, submitAnalyze, submitEdit, type SvcResult,
} from "../_shared/vertalEditor/service.ts";

type Route =
  | { r: "upload" } | { r: "create" } | { r: "job"; id: string } | { r: "recipes" } | { r: "recipe_save" }
  | { r: "recipe_delete"; name: string } | { r: "from_reference" };

/** Casa a rota do editor; "not_editor" = não é deste módulo; null = método errado. */
export function matchEditorRoute(method: string, path: string): Route | null | "not_editor" {
  const m = /\/v1\/video-edits(\/.*)?$/.exec(path);
  if (!m) return "not_editor";
  const rest = (m[1] ?? "").replace(/\/+$/, "");
  if (rest === "") return method === "POST" ? { r: "create" } : null;
  if (rest === "/uploads") return method === "POST" ? { r: "upload" } : null;
  if (rest === "/recipes") return method === "GET" ? { r: "recipes" } : method === "POST" ? { r: "recipe_save" } : null;
  if (rest === "/recipes/from-reference") return method === "POST" ? { r: "from_reference" } : null;
  const rn = /^\/recipes\/([^/]{1,120})$/.exec(rest);
  if (rn) return method === "DELETE" ? { r: "recipe_delete", name: decodeURIComponent(rn[1]) } : null;
  const j = /^\/(ved_[A-Za-z0-9_.-]{20,1600})$/.exec(rest);
  if (j) return method === "GET" ? { r: "job", id: j[1] } : null;
  return "not_editor";
}

const out = (r: SvcResult) => json(r.status, r.body);

export async function handleEditorApi(req: Request, admin: any, path: string): Promise<Response | null> {
  const route = matchEditorRoute(req.method, path);
  if (route === "not_editor") return null;
  if (route === null) return fail(405, "method_not_allowed", "Method not allowed for this route.");
  const k = await authKey(req, admin);
  if (k instanceof Response) return k;
  const { data: feat } = await admin.from("vertal_ai_api_keys").select("features").eq("id", k.row.id).maybeSingle()
    .then((r: any) => r, () => ({ data: null }));
  if (!editorApiEnabledFor(Deno.env.toObject(), { id: k.row.id, features: feat?.features })) {
    return fail(404, "video_edit_disabled", "The video editor is not enabled for this key yet.");
  }
  const owner = k.row.owner_id;
  const url = new URL(req.url);
  const body = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
  const endUser = cleanEndUserId(body.end_user ?? url.searchParams.get("end_user") ?? "");
  switch (route.r) {
    case "upload": return out(await createUpload(admin, owner, endUser));
    case "create": return out(await submitEdit(admin, { owner, keyId: k.row.id }, body));
    case "job": return out(await jobStatus(admin, owner, route.id));
    case "recipes": return out(await listRecipes(admin, owner, endUser));
    case "recipe_save": return out(await saveRecipe(admin, owner, endUser, String(body.name ?? ""), cleanRecipe(body.recipe ?? body), "manual"));
    case "recipe_delete": return out(await deleteRecipe(admin, owner, endUser, route.name));
    case "from_reference": return out(await submitAnalyze(admin, { owner, keyId: k.row.id }, body));
  }
}

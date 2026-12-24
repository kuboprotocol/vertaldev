// NEGOCIO_AUTOMACOES · regra do Vertal Chat com o estado real das automações (só com a flag ligada para a conta).
// Arquivo leve de propósito: o creative-router importa só isto, não o resto das automações.
import { channelAdminClient } from "../virtualChat/adminClient.ts";
import { AUTOMACOES_TABLE, automacoesAllowed, automacoesChatRule, BOOKINGS_TABLE, TELEGRAM_TABLE } from "./core.ts";
import { flagEnvReady } from "../vertalFlags/db.ts"; // VERTAL_FLAGS

type MetaState = "connected" | "pending" | "missing";

function stateOf(rows: Array<{ app_key: string; status: string | null }>, app: string): MetaState {
  const mine = rows.filter((r) => r.app_key === app);
  if (mine.some((r) => r.status === "connected")) return "connected";
  return mine.length ? "pending" : "missing";
}

/** Erro ou flag desligada → null (o prompt fica como antes). */
export async function automacoesChatRuleEdge(user: { id: string }): Promise<string | null> {
  if (!automacoesAllowed(await flagEnvReady(), user.id)) return null;
  try {
    const admin = channelAdminClient();
    const [{ data: s }, { data: bot }, { count }, { data: conns }] = await Promise.all([
      admin.from(AUTOMACOES_TABLE).select("auto_reply,booking,sheet_spreadsheet_id").eq("user_id", user.id).maybeSingle(),
      admin.from(TELEGRAM_TABLE).select("user_id").eq("user_id", user.id).maybeSingle(),
      admin.from(BOOKINGS_TABLE).select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "pending"),
      admin.from("fluxos_connections").select("app_key,status").eq("user_id", user.id).in("app_key", ["instagram", "facebook"]),
    ]);
    const rows = (conns ?? []) as Array<{ app_key: string; status: string | null }>;
    return automacoesChatRule({
      autoReply: !!s?.auto_reply, sheet: !!s?.sheet_spreadsheet_id, booking: !!s?.booking, telegram: !!bot,
      pendingBookings: count ?? 0, instagram: stateOf(rows, "instagram"), facebook: stateOf(rows, "facebook"),
    });
  } catch (e) {
    console.warn("[automacoes] regra do chat falhou:", e instanceof Error ? e.message : "unknown");
    return null;
  }
}

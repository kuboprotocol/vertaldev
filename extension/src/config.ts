// Endereços públicos (a chave "publishable" do Supabase é pública por natureza; nada secreto vive na extensão).
// O build pode trocar estes valores (VERTAL_EXT_SUPABASE_URL / VERTAL_EXT_SUPABASE_KEY / VERTAL_EXT_SITE).
declare const __VERTAL_SUPABASE_URL__: string;
declare const __VERTAL_SUPABASE_KEY__: string;
declare const __VERTAL_SITE__: string;
declare const __VERTAL_EXT_VERSION__: string;
declare const __VERTAL_CONNECT_ORIGINS__: string[];

export const SUPABASE_URL: string = typeof __VERTAL_SUPABASE_URL__ !== "undefined" ? __VERTAL_SUPABASE_URL__ : "https://sccizjlpwezsgaxkclot.supabase.co";
export const SUPABASE_KEY: string = typeof __VERTAL_SUPABASE_KEY__ !== "undefined" ? __VERTAL_SUPABASE_KEY__ : "sb_publishable_8n6OQz5s_ht_yibdyVMPlg_lyHIWHc1";
export const SITE: string = typeof __VERTAL_SITE__ !== "undefined" ? __VERTAL_SITE__ : "https://vertal.dev";
export const EXT_VERSION: string = typeof __VERTAL_EXT_VERSION__ !== "undefined" ? __VERTAL_EXT_VERSION__ : "0.1.1";

export const CONNECT_PATH = "/extension/connect";
/** Origens onde a página de conexão pode falar com a extensão (o build de teste acrescenta o servidor local). */
export const CONNECT_ORIGINS: string[] = typeof __VERTAL_CONNECT_ORIGINS__ !== "undefined" ? __VERTAL_CONNECT_ORIGINS__ : ["https://vertal.dev", "https://www.vertal.dev"];

export function isConnectPage(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return CONNECT_ORIGINS.includes(u.origin) && u.pathname === CONNECT_PATH;
  } catch {
    return false;
  }
}
export const TRADE_APPROVALS_PATH = "/trade?tab=approvals";
export const FUNCTIONS = {
  chat: `${SUPABASE_URL}/functions/v1/creative-router`,
  vca: `${SUPABASE_URL}/functions/v1/vertal-code-ai`,
} as const;

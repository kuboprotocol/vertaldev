// Conector SniperPay: acesso a dados (edge functions). A lógica pura está em ./sniperpay.ts.
//
// Onde a chave do Dev fica: api_credentials (connector_slug "sniperpay", cifrada, salva pelo
// campo mascarado de Conectores → SniperPay) e um ESPELHO no Cofre (kubo_secrets,
// SNIPERPAY_API_KEY + SNIPERPAY_BASE_URL), que é de onde o servidor do app gerado lê.
// Nunca loga nem devolve o valor. Flag desligada → nada aqui toca no banco.
import { decryptSecret, encryptSecret } from "./connectorCrypto.ts";
import { maskSecret } from "./kuboSecretsCore.ts";
import { audit } from "./kuboSecrets.ts";
import {
  SNIPERPAY_LABEL,
  SNIPERPAY_PATHS,
  SNIPERPAY_SECRET_API_KEY,
  SNIPERPAY_SECRET_BASE_URL,
  SNIPERPAY_SLUG,
  SNIPERPAY_VAULT_GROUP,
  detectBrazilMarket,
  explicitlyAsksOtherPayment,
  loadSniperPayConfig,
  resolveSniperPayState,
  sniperpayAllowed,
  sniperpayChatBlock,
  sniperpayModeFromHint,
  type SniperPayConfig,
  type SniperPayState,
} from "./sniperpay.ts";

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Admin = any;

async function putVault(admin: Admin, ownerId: string, envKey: string, name: string, description: string, value: string): Promise<void> {
  const enc = await encryptSecret(value);
  const now = new Date().toISOString();
  const { data: prev } = await admin.from("kubo_secrets").select("id").eq("owner_id", ownerId).eq("env_key", envKey).maybeSingle();
  const row = {
    name: name.slice(0, 80),
    group_name: SNIPERPAY_VAULT_GROUP,
    description: description.slice(0, 300),
    bound_to: SNIPERPAY_SLUG,
    ciphertext: enc.ciphertext,
    iv: enc.iv,
    tag: enc.tag,
    masked_hint: maskSecret(value),
    rotated_at: now,
    updated_at: now,
  };
  const res = prev?.id
    ? await admin.from("kubo_secrets").update(row).eq("id", prev.id).select("id").single()
    : await admin.from("kubo_secrets").insert({ owner_id: ownerId, env_key: envKey, ...row }).select("id").single();
  if (res.error || !res.data) throw new Error("vault_write_failed");
  await audit(admin, { secretId: res.data.id, ownerId, actorId: ownerId, action: prev?.id ? "rotate" : "create", envKey, meta: { source: "sniperpay_connector" } });
}

/** Grava a chave do Dev (e a base URL) no Cofre, de onde o servidor do app lê. Trocar teste→produção = gravar a chave nova. */
export async function mirrorSniperPayKeyToVault(admin: Admin, ownerId: string, apiKey: string, cfg: Pick<SniperPayConfig, "baseUrl">): Promise<void> {
  await putVault(admin, ownerId, SNIPERPAY_SECRET_API_KEY, `${SNIPERPAY_LABEL} · chave`, "Sua chave SniperPay (Pix e boleto). sp_test_ = Modo teste, sp_live_ = produção. Troque em Conectores → SniperPay.", apiKey);
  await putVault(admin, ownerId, SNIPERPAY_SECRET_BASE_URL, `${SNIPERPAY_LABEL} · URL`, "Base URL da API SniperPay.", cfg.baseUrl);
}

/** Chave do Dev em api_credentials (decifrada só aqui) ou null. */
export async function loadSniperPayKey(admin: Admin, userId: string): Promise<string | null> {
  const { data } = await admin.from("api_credentials").select("ciphertext, iv, tag").eq("user_id", userId).eq("connector_slug", SNIPERPAY_SLUG).maybeSingle();
  if (!data?.ciphertext) return null;
  try {
    return await decryptSecret({ ciphertext: data.ciphertext, iv: data.iv, tag: data.tag });
  } catch {
    return null;
  }
}

async function keyInfo(admin: Admin, userId: string): Promise<{ hasKey: boolean; testKey: boolean | null }> {
  const { data: cred } = await admin.from("api_credentials").select("masked_hint").eq("user_id", userId).eq("connector_slug", SNIPERPAY_SLUG).maybeSingle();
  if (!cred) return { hasKey: false, testKey: null };
  const mode = sniperpayModeFromHint(cred.masked_hint);
  return { hasKey: true, testKey: mode === null ? null : mode === "test" };
}

/**
 * Estado do conector para um pedido do Vibe Code. Flag off/conta fora → {mode:"off"} sem banco.
 * Com a chave em api_credentials e sem espelho no Cofre (salva antes da flag), cria o espelho.
 */
export async function sniperpayForRequest(
  admin: Admin,
  env: Env,
  input: { userId: string | null; prompt: string; tree?: string[] },
): Promise<{ cfg: SniperPayConfig; state: SniperPayState }> {
  const cfg = loadSniperPayConfig(env);
  if (!sniperpayAllowed(cfg, input.userId)) return { cfg, state: { mode: "off" } };
  const userId = input.userId as string;
  const { hasKey, testKey } = await keyInfo(admin, userId);
  const alreadyInApp = (input.tree ?? []).some((p) => p.replace(/^\.?\//, "") === SNIPERPAY_PATHS.client);
  const state = resolveSniperPayState({ cfg, userId, prompt: input.prompt, hasKey, testKey, alreadyInApp });
  if (state.mode === "active") {
    const { data: sec } = await admin.from("kubo_secrets").select("id").eq("owner_id", userId).eq("env_key", SNIPERPAY_SECRET_API_KEY).maybeSingle();
    if (!sec?.id) {
      const key = await loadSniperPayKey(admin, userId);
      if (key) await mirrorSniperPayKeyToVault(admin, userId, key, cfg).catch((e) => console.warn("[sniperpay] espelho no Cofre falhou:", e instanceof Error ? e.message : "erro"));
    }
  }
  return { cfg, state };
}

/** Bloco do Vertal Chat: só com a flag para a conta E a conversa sendo de app brasileiro com pagamento. */
export async function sniperpayChatBlockFor(admin: Admin, env: Env, userId: string | null, userTexts: string[]): Promise<string> {
  const cfg = loadSniperPayConfig(env);
  if (!sniperpayAllowed(cfg, userId)) return "";
  const text = userTexts.slice(-6).join("\n");
  if (explicitlyAsksOtherPayment(text)) return "";
  const m = detectBrazilMarket(text);
  if (!(m.br && m.payments && /\b(app|aplicativo|site|sistema|plataforma|loja|lojinha|saas|store|shop|e-?commerce|checkout|cobran[çc]a)\b/i.test(text))) return "";
  const { hasKey, testKey } = await keyInfo(admin, userId as string);
  return sniperpayChatBlock(resolveSniperPayState({ cfg, userId, prompt: text, hasKey, testKey }), cfg);
}

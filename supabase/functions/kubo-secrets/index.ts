// Edge function `kubo-secrets`: painel secreto do Vertal Dev.
//   POST { action: "list" }
//   POST { action: "create", name, env_key, value, group_name?, description?, bound_to? }
//   POST { action: "rotate", id, value }                       (troca o valor; só o dono)
//   POST { action: "update", id, name?, env_key?, group_name?, description?, bound_to? }
//   POST { action: "delete", id }                              (só o dono)
//   POST { action: "reveal", id }                              (dono, ou convidado com can_reveal)
//   POST { action: "grant", id, email, can_reveal? }           (só o dono)
//   POST { action: "revoke", id, grantee_id }                  (só o dono)
//   POST { action: "audit", id?, limit? }                      (só o dono)
// Canal interno do Vertal Navigator (header x-navigator-token, só o Worker):
//   POST { id, user_id, host, session_id }           → valor para fill_secret (nunca semente *_TOTP)
//   POST { op: "totp", id, user_id, host, session_id } → { code, expiresIn } (2FA; a semente não sai)
//   POST { op: "llm_key" }                            → chave do OpenRouter do Navigator
// Orquestrador (antes era a função kubo-secrets-orchestrator; juntado aqui porque
// o plano do Supabase limita o número de funções). Nunca devolve valores:
//   POST { action: "targets" }
//   POST { action: "plan", target?: slug, env_keys?: string[] }
//   POST { action: "overview" }
//   POST { action: "public_env", keys: ["VITE_…"] } → { env } só de variáveis públicas (Preview do Vibe Code)
// PROVISIONING (flag VERTAL_PROVISIONING_*; padrão só a conta do Laércio; docs/PROVISIONING-ACTIONS.md):
//   POST { action: "provision_catalog" }                       → ações liberadas + o que falta no Cofre (só nomes)
//   POST { action: "provision_prepare", params }              → texto do cartão + token assinado (nada executa)
//   POST { action: "provision_execute", params, token }       → executa com o token do cartão; segredo novo vai pro Cofre
// Autenticação: JWT do usuário logado (getUser). Acesso aos dados: service role,
// com as regras de dono e convidado aplicadas aqui. Nenhum cliente lê as tabelas.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, sanitizeError } from "../_shared/cors.ts";
import { safeErrorMessage } from "../_shared/logRedact.ts";
import { encryptSecret, decryptSecret } from "../_shared/connectorCrypto.ts";
import {
  ENV_KEY_RE,
  findTarget,
  maskSecret,
  normalizeEnvKey,
  ORCHESTRATION_TARGETS,
  parseSecretFields,
  type PlanEntry,
  planReadiness,
  type PlanStatus,
  REVEAL_WINDOW_LIMIT,
  revealWindowStartIso,
  summarizePlan,
  validateValue,
} from "../_shared/kuboSecretsCore.ts";
import { audit, listVisibleSecrets, resolveEnvForRun, SECRET_COLUMNS, type SecretRowRecord } from "../_shared/kuboSecrets.ts";
import { PUBLIC_ENV_RE } from "../_shared/vibeContinuity.ts";
import { isTotpSecretName, parseTotpSeed, totpNow } from "../_shared/totp.ts";
import { secretMatchesHost } from "../_shared/navigatorCore.ts";
import { provisionCatalog, provisionCheck, provisionExecute, provisionPrepare, type ProvisionDeps } from "../_shared/provisioning/server.ts"; // PROVISIONING

/**
 * Valor do segredo: do corpo (padrão) ou, com value_from_header:true, do cabeçalho X-Kubo-Secret-Value.
 * O cabeçalho serve a ferramentas que injetam o valor na rede (cofre de credenciais do dono), para o
 * valor nunca passar por arquivo, log ou chat. Mesmas regras do corpo: só create/rotate do próprio dono.
 */
function secretValueFrom(req: Request, body: Body): unknown {
  if ((body as Record<string, unknown>).value_from_header === true) return req.headers.get("x-kubo-secret-value") ?? undefined;
  return body.value;
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

const fail = (message: string, status = 400) => json({ error: message }, status);

type Body = Record<string, unknown>;

async function loadSecret(admin: SupabaseClient, id: unknown) {
  if (typeof id !== "string" || !id) return { row: null as SecretRowRecord | null, error: "id obrigatório" };
  const { data, error } = await admin.from("kubo_secrets").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return { row: (data as SecretRowRecord | null) ?? null, error: null };
}

async function grantOf(admin: SupabaseClient, secretId: string, userId: string) {
  const { data, error } = await admin
    .from("kubo_secret_grants")
    .select("can_reveal")
    .eq("secret_id", secretId)
    .eq("grantee_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { can_reveal: boolean } | null;
}

/** O conector existe para este usuário? Só consulta: cofre e conectores não se misturam. */
async function connectorConnected(admin: SupabaseClient, userId: string, slug: string): Promise<boolean> {
  const { count, error } = await admin
    .from("api_credentials")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("connector_slug", slug);
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

function warningsFor(entries: PlanEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (e.status === "missing") out.push(`${e.env_key}: falta cadastrar ou receber acesso`);
    else if (e.stale) out.push(`${e.env_key}: não é trocado há muito tempo`);
  }
  return out;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  // Vertal Navigator: o Worker pede o valor para digitar direto no navegador (fill_secret).
  // Autenticado por token interno compartilhado; o valor nunca vai ao modelo nem ao cliente.
  const navToken = req.headers.get("x-navigator-token");
  if (navToken !== null) {
    const expected = Deno.env.get("NAVIGATOR_INTERNAL_TOKEN") ?? "";
    if (expected.length < 32 || !timingSafeEqualStr(navToken, expected)) return fail("unauthorized", 401);
    try {
      const nb = (await req.json()) as { op?: unknown; id?: unknown; user_id?: unknown; host?: unknown; session_id?: unknown };
      if (nb.op === "llm_key") {
        const k = Deno.env.get("NAVIGATOR_OPENROUTER_KEY") ?? "";
        return k ? json({ value: k }) : fail("not_configured", 503);
      }
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const uid = String(nb.user_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(uid)) return fail("user_id inválido");
      const { row, error: idErr } = await loadSecret(admin, nb.id);
      if (idErr) return fail(idErr);
      if (!row) return fail("Segredo não encontrado", 404);
      if (row.owner_id !== uid && !(await grantOf(admin, row.id, uid))) return fail("Segredo não encontrado", 404);
      // Fase 2: 2FA por TOTP. A semente (env_key *_TOTP) nunca sai daqui: só o código de agora,
      // e só para o site a que o segredo está vinculado.
      if (nb.op === "totp") {
        if (!isTotpSecretName(row.env_key)) return fail("Não é um segredo TOTP", 400);
        const host = String(nb.host ?? "");
        if (!secretMatchesHost((row as unknown as { bound_to?: string | null }).bound_to ?? null, host)) return fail("Segredo não vinculado a este site", 403);
        const seed = await decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag });
        const params = parseTotpSeed(seed);
        if (!params) return fail("Semente TOTP inválida", 422);
        const { code, expiresIn } = await totpNow(params);
        await audit(admin, {
          secretId: row.id, ownerId: row.owner_id, actorId: uid, action: "inject", envKey: row.env_key,
          meta: { target: "navigator", kind: "totp", host: host.slice(0, 200), session_id: String(nb.session_id ?? "").slice(0, 40) },
        });
        return json({ code, expiresIn });
      }
      if (nb.op !== undefined) return fail("op inválida", 400);
      if (isTotpSecretName(row.env_key)) return fail("Semente TOTP não é entregue; use op totp", 403);
      const value = await decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag });
      await audit(admin, { secretId: row.id, ownerId: row.owner_id, actorId: uid, action: "inject", envKey: row.env_key });
      return json({ value });
    } catch (e) {
      return fail(e instanceof Error ? e.message.slice(0, 120) : "erro", 500);
    }
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return fail("missing auth", 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  try {
    const userDb = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await userDb.auth.getUser();
    if (userErr || !userData.user) return fail("invalid token", 401);
    const userId = userData.user.id;

    let body: Body;
    try {
      body = (await req.json()) as Body;
    } catch {
      return fail("JSON inválido");
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const action = String(body.action ?? "");

    switch (action) {
      case "list": {
        const { data: owned, error: ownedErr } = await admin
          .from("kubo_secrets")
          .select(SECRET_COLUMNS)
          .eq("owner_id", userId)
          .order("group_name")
          .order("name");
        if (ownedErr) throw new Error(ownedErr.message);
        const ownedRows = (owned ?? []) as Array<Record<string, unknown>>;
        const ownedIds = ownedRows.map((r) => r.id as string);

        // Concessões dos segredos que são meus, com e-mail só para o dono.
        const grantsBysecret = new Map<string, Array<{ grantee_id: string; email: string | null; can_reveal: boolean }>>();
        if (ownedIds.length > 0) {
          const { data: grants, error: gErr } = await admin
            .from("kubo_secret_grants")
            .select("secret_id,grantee_id,can_reveal")
            .in("secret_id", ownedIds);
          if (gErr) throw new Error(gErr.message);
          const emailCache = new Map<string, string | null>();
          for (const g of grants ?? []) {
            if (!emailCache.has(g.grantee_id)) {
              const { data: u } = await admin.auth.admin.getUserById(g.grantee_id);
              emailCache.set(g.grantee_id, u?.user?.email ?? null);
            }
            const list = grantsBysecret.get(g.secret_id) ?? [];
            list.push({ grantee_id: g.grantee_id, email: emailCache.get(g.grantee_id) ?? null, can_reveal: g.can_reveal });
            grantsBysecret.set(g.secret_id, list);
          }
        }

        // Segredos de terceiros que foram concedidos a mim.
        const { data: myGrants, error: mgErr } = await admin
          .from("kubo_secret_grants")
          .select("secret_id,can_reveal")
          .eq("grantee_id", userId);
        if (mgErr) throw new Error(mgErr.message);
        const grantedMap = new Map((myGrants ?? []).map((g) => [g.secret_id as string, g.can_reveal as boolean]));
        let granted: Array<Record<string, unknown>> = [];
        if (grantedMap.size > 0) {
          const { data, error } = await admin
            .from("kubo_secrets")
            .select(SECRET_COLUMNS)
            .in("id", [...grantedMap.keys()]);
          if (error) throw new Error(error.message);
          granted = (data ?? []) as Array<Record<string, unknown>>;
        }

        const secrets = [
          ...ownedRows.map((r) => ({
            ...r,
            role: "owner" as const,
            can_reveal: true,
            grants: grantsBysecret.get(r.id as string) ?? [],
          })),
          ...granted.map((r) => ({
            ...r,
            role: "grant" as const,
            can_reveal: grantedMap.get(r.id as string) === true,
            grants: [],
          })),
        ];
        return json({ secrets });
      }

      case "create": {
        const parsed = parseSecretFields(body, { partial: false });
        if (!parsed.ok) return fail(parsed.error);
        const value = validateValue(secretValueFrom(req, body));
        if (!value.ok) return fail(value.error);

        const enc = await encryptSecret(value.data);
        const { data, error } = await admin
          .from("kubo_secrets")
          .insert({
            owner_id: userId,
            name: parsed.data.name,
            env_key: parsed.data.env_key,
            group_name: parsed.data.group_name ?? "geral",
            description: parsed.data.description ?? null,
            bound_to: parsed.data.bound_to ?? null,
            ciphertext: enc.ciphertext,
            iv: enc.iv,
            tag: enc.tag,
            masked_hint: maskSecret(value.data),
          })
          .select(SECRET_COLUMNS)
          .single();
        if (error) {
          if (error.code === "23505") {
            return fail("Você já tem um segredo com essa variável. Edite o existente ou escolha outro nome.", 409);
          }
          throw new Error(error.message);
        }
        await audit(admin, {
          secretId: data.id as string,
          ownerId: userId,
          actorId: userId,
          action: "create",
          envKey: parsed.data.env_key,
        });
        return json({ secret: data });
      }

      case "rotate": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);
        if (row.owner_id !== userId) return fail("Só o dono pode trocar o valor", 403);
        const value = validateValue(secretValueFrom(req, body));
        if (!value.ok) return fail(value.error);

        const enc = await encryptSecret(value.data);
        const now = new Date().toISOString();
        const { error } = await admin
          .from("kubo_secrets")
          .update({
            ciphertext: enc.ciphertext,
            iv: enc.iv,
            tag: enc.tag,
            masked_hint: maskSecret(value.data),
            rotated_at: now,
            updated_at: now,
          })
          .eq("id", row.id);
        if (error) throw new Error(error.message);
        await audit(admin, { secretId: row.id, ownerId: userId, actorId: userId, action: "rotate", envKey: row.env_key });
        return json({ ok: true, masked_hint: maskSecret(value.data) });
      }

      case "update": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);
        if (row.owner_id !== userId) return fail("Só o dono pode editar", 403);

        const parsed = parseSecretFields(body, { partial: true });
        if (!parsed.ok) return fail(parsed.error);
        const changes = parsed.data;
        if (Object.keys(changes).length === 0) return fail("Nada para atualizar");

        const { data, error } = await admin
          .from("kubo_secrets")
          .update({ ...changes, updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .select(SECRET_COLUMNS)
          .single();
        if (error) {
          if (error.code === "23505") return fail("Já existe um segredo com essa variável na sua conta", 409);
          throw new Error(error.message);
        }
        await audit(admin, {
          secretId: row.id,
          ownerId: userId,
          actorId: userId,
          action: "update",
          envKey: data.env_key as string,
          meta: { fields: Object.keys(changes) },
        });
        return json({ secret: data });
      }

      case "delete": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);
        if (row.owner_id !== userId) return fail("Só o dono pode excluir", 403);

        // Auditoria antes do delete: a linha sem FK sobrevive ao segredo.
        await audit(admin, { secretId: row.id, ownerId: userId, actorId: userId, action: "delete", envKey: row.env_key });
        const { error } = await admin.from("kubo_secrets").delete().eq("id", row.id);
        if (error) throw new Error(error.message);
        return json({ ok: true });
      }

      case "reveal": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);

        const isOwner = row.owner_id === userId;
        if (!isOwner) {
          const grant = await grantOf(admin, row.id, userId);
          if (!grant) return fail("Segredo não encontrado", 404);
          if (!grant.can_reveal) return fail("Você pode usar este segredo, mas não ver o valor", 403);
        }

        // Limite de revelações por usuário: protege contra quem tiver a sessão roubada.
        const { count, error: cErr } = await admin
          .from("kubo_secret_audit")
          .select("id", { count: "exact", head: true })
          .eq("actor_id", userId)
          .eq("action", "reveal")
          .gte("created_at", revealWindowStartIso(new Date()));
        if (cErr) throw new Error(cErr.message);
        if ((count ?? 0) >= REVEAL_WINDOW_LIMIT) {
          return fail("Muitas revelações em pouco tempo. Aguarde alguns minutos.", 429);
        }

        const value = await decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, tag: row.tag });
        await audit(admin, {
          secretId: row.id,
          ownerId: row.owner_id,
          actorId: userId,
          action: "reveal",
          envKey: row.env_key,
        });
        return json({ value, env_key: row.env_key });
      }

      case "grant": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);
        if (row.owner_id !== userId) return fail("Só o dono pode conceder acesso", 403);

        const email = String(body.email ?? "").trim().toLowerCase();
        if (!email || !email.includes("@")) return fail("Informe o e-mail da conta");

        const { data: granteeId, error: findErr } = await admin.rpc("kubo_find_user_id_by_email", { _email: email });
        if (findErr) throw new Error(findErr.message);
        if (!granteeId) return fail("Nenhuma conta com esse e-mail", 404);
        if (granteeId === userId) return fail("Você já é o dono deste segredo");

        const canReveal = body.can_reveal === true;
        const { error } = await admin
          .from("kubo_secret_grants")
          .upsert(
            { secret_id: row.id, grantee_id: granteeId as string, can_reveal: canReveal },
            { onConflict: "secret_id,grantee_id" },
          );
        if (error) throw new Error(error.message);
        await audit(admin, {
          secretId: row.id,
          ownerId: userId,
          actorId: userId,
          action: "grant",
          envKey: row.env_key,
          meta: { grantee_id: granteeId, can_reveal: canReveal },
        });
        return json({ ok: true });
      }

      case "revoke": {
        const { row, error: idErr } = await loadSecret(admin, body.id);
        if (idErr) return fail(idErr);
        if (!row) return fail("Segredo não encontrado", 404);
        if (row.owner_id !== userId) return fail("Só o dono pode revogar acesso", 403);
        const granteeId = String(body.grantee_id ?? "");
        if (!granteeId) return fail("grantee_id obrigatório");

        const { error } = await admin
          .from("kubo_secret_grants")
          .delete()
          .eq("secret_id", row.id)
          .eq("grantee_id", granteeId);
        if (error) throw new Error(error.message);
        await audit(admin, {
          secretId: row.id,
          ownerId: userId,
          actorId: userId,
          action: "revoke",
          envKey: row.env_key,
          meta: { grantee_id: granteeId },
        });
        return json({ ok: true });
      }

      case "audit": {
        const limit = Math.min(Math.max(Number(body.limit) || 100, 1), 200);
        let query = admin
          .from("kubo_secret_audit")
          .select("id,secret_id,env_key,action,actor_id,meta,created_at")
          .eq("owner_id", userId)
          .order("created_at", { ascending: false })
          .limit(limit);
        if (typeof body.id === "string" && body.id) query = query.eq("secret_id", body.id);
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return json({ entries: data ?? [] });
      }

      // ── Orquestrador ────────────────────────────────────────────────────
      // Preview do Vibe Code (VIBE_PREVIEW_ENV, 2026-12-07): valores de variáveis PÚBLICAS do app (VITE_*, NEXT_PUBLIC_*…)
      // que o usuário guardou no Cofre. Nome fora desses prefixos nunca sai daqui (segredo de servidor fica no servidor).
      case "public_env": {
        const keys = Array.isArray(body.keys) ? [...new Set((body.keys as unknown[]).map((k) => String(k)).filter((k) => PUBLIC_ENV_RE.test(k)))].slice(0, 50) : [];
        if (!keys.length) return json({ env: {}, missing: [] });
        const resolved = await resolveEnvForRun(admin, userId, keys, { target: "vibe-preview" });
        const env = Object.fromEntries(Object.entries(resolved.env).filter(([k]) => PUBLIC_ENV_RE.test(k)));
        return json({ env, missing: resolved.missing });
      }

      case "targets": {
        return json({ targets: ORCHESTRATION_TARGETS });
      }

      case "plan": {
        let label: string;
        let requiredKeys: string[];
        let connectorSlug: string | null = null;

        if (typeof body.target === "string" && body.target) {
          const target = findTarget(body.target);
          if (!target) return fail("Destino desconhecido");
          label = target.label;
          requiredKeys = target.env_keys;
          connectorSlug = target.connector_slug;
        } else if (Array.isArray(body.env_keys) && body.env_keys.length > 0) {
          if (body.env_keys.length > 50) return fail("No máximo 50 variáveis por plano");
          label = "Plano personalizado";
          requiredKeys = body.env_keys.map((k) => normalizeEnvKey(k));
          const bad = requiredKeys.find((k) => !ENV_KEY_RE.test(k));
          if (bad) return fail(`Nome de variável inválido: ${bad}`);
        } else {
          return fail("Informe um destino ou uma lista de variáveis");
        }

        const visible = await listVisibleSecrets(admin, userId);
        const entries = planReadiness(requiredKeys, visible, new Date());
        const status: PlanStatus = summarizePlan(entries);
        const connector = connectorSlug
          ? { slug: connectorSlug, connected: await connectorConnected(admin, userId, connectorSlug) }
          : null;

        return json({
          target: typeof body.target === "string" ? body.target : null,
          label,
          status,
          ready: status === "ready",
          entries,
          connector,
          warnings: warningsFor(entries),
        });
      }

      case "overview": {
        const now = new Date();
        const visible = await listVisibleSecrets(admin, userId);
        const targets = [];
        for (const target of ORCHESTRATION_TARGETS) {
          const entries = planReadiness(target.env_keys, visible, now);
          const status = summarizePlan(entries);
          targets.push({
            slug: target.slug,
            label: target.label,
            description: target.description,
            status,
            ready_count: entries.filter((e) => e.status === "ready").length,
            total: entries.length,
            warnings: warningsFor(entries),
            connector: target.connector_slug
              ? { slug: target.connector_slug, connected: await connectorConnected(admin, userId, target.connector_slug) }
              : null,
          });
        }
        return json({
          secrets_total: visible.length,
          owned: visible.filter((v) => v.role === "owner").length,
          shared_with_me: visible.filter((v) => v.role === "grant").length,
          targets,
          needs_attention: targets.filter((t) => t.status !== "ready").length,
          checked_at: now.toISOString(),
        });
      }

      // PROVISIONING: fora da flag/allowlist responde 404 not_enabled (nada muda para as outras ações).
      case "provision_catalog":
      case "provision_check":
      case "provision_prepare":
      case "provision_execute": {
        const deps: ProvisionDeps = {
          admin, userId, env: Deno.env.toObject(), fetch: (u, i) => fetch(u, i),
          cipher: { encrypt: encryptSecret, decrypt: decryptSecret },
          signingSecret: Deno.env.get("CONNECTOR_ENC_KEY") ?? "", mask: maskSecret,
          providerEnv: Deno.env.get("GITMOON_API_V1_URL") ? { gitmoonApiUrl: Deno.env.get("GITMOON_API_V1_URL") } : undefined,
        };
        const out = action === "provision_catalog" ? await provisionCatalog(deps)
          : action === "provision_check" ? await provisionCheck(deps)
          : action === "provision_prepare" ? await provisionPrepare(deps, body.params)
          : await provisionExecute(deps, { params: body.params, token: body.token });
        return json(out.body, out.status);
      }

      default:
        return fail("ação desconhecida");
    }
  } catch (e) {
    console.error("[kubo-secrets] error:", safeErrorMessage(e));
    return json({ error: sanitizeError(e) }, 500);
  }
});

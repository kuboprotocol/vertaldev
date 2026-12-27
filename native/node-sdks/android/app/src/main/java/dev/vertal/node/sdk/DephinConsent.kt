package dev.vertal.node.sdk

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.security.SecureRandom

/** Armazenamento chave/valor (SharedPreferences no app; mapa nos testes). */
interface KeyValue {
    fun getString(key: String): String?
    fun putString(key: String, value: String?)
}

/** HTTP mínimo: devolve o corpo da resposta 2xx, ou null (erro, sem rede, não-2xx). */
fun interface DephinHttp {
    fun request(method: String, url: String, jsonBody: String?): String?
}

/**
 * Aceite único do Dephin no Vertal Node (Android), espelho de native/node-sdks/electron/dephin-consent.js.
 * Gateway = vertal-ai-grid (gateway/src/consent, migração 0008), rotas /v1/share-consent:
 *   GET  /partners           versão da lista, text_version, scope, text{pt,es,en:{label,detail}}
 *   POST /                   {app, source:"app", action, subject, lang, text_version, partners_version, linked_ref?}
 *   GET  /status?subject=    {granted, needs_reconsent, partners_version, text_version, scope, recorded_at}
 * O registro é só de inserção (aceite e revogação viram linhas novas). Este aparelho grava com um id
 * aleatório (vd_...), nunca o deviceId nem dado pessoal.
 *
 * [grantedText] devolve o texto EXATO do aceite registrado (rótulo + "\n" + explicação do SHARE_TEXT
 * na versão e idioma gravados), conferido no /status. É o texto que vai para a EarnFM (storeConsent).
 */
class DephinConsent(
    gatewayUrl: String,
    private val kv: KeyValue,
    private val lang: String,
    private val http: DephinHttp,
    newSubject: () -> String = ::randomSubject,
) {
    private val base = gatewayUrl.trim().trimEnd('/')

    init {
        require(HTTPS.matches(base)) { "[vertal-node] dephin: VERTAL_DEPHIN_GATEWAY_URL precisa ser https" }
        require(lang == "pt" || lang == "es" || lang == "en") { "lang" }
    }

    val subject: String = kv.getString(K_SUBJECT)?.takeIf { SUBJECT.matches(it) }
        ?: newSubject().also { kv.putString(K_SUBJECT, it) }

    data class Partners(val version: String, val textVersion: String, val scope: String, val texts: Map<String, Pair<String, String>>)

    fun partners(): Partners? {
        val o = get("/v1/share-consent/partners") ?: return null
        val version = o.optString("version")
        val tv = o.optString("text_version")
        val scope = o.optString("scope")
        if (version.isEmpty() || tv.isEmpty() || scope.isEmpty()) return null
        val texts = mutableMapOf<String, Pair<String, String>>()
        o.optJSONObject("text")?.let { t ->
            for (l in listOf("pt", "es", "en")) {
                val e = t.optJSONObject(l) ?: continue
                val label = e.optString("label")
                val detail = e.optString("detail")
                if (label.isNotEmpty() && detail.isNotEmpty()) texts[l] = label to detail
            }
        }
        kv.putString(K_KNOWN_SCOPE, scope)
        return Partners(version, tv, scope, texts)
    }

    /** Aceite local valendo para o escopo conhecido (sem rede). */
    fun granted(): Boolean =
        kv.getString(K_ACTION) == "grant" && covers(kv.getString(K_SCOPE), kv.getString(K_KNOWN_SCOPE) ?: kv.getString(K_SCOPE))

    /** Grava o aceite do app no gateway (depois do toque visível). true só se o gateway registrou. */
    fun recordGrant(linkedRef: String? = null): Boolean {
        val p = partners() ?: return false
        val body = JSONObject()
            .put("app", APP).put("source", "app").put("subject", subject).put("lang", lang)
            .put("action", "grant").put("text_version", p.textVersion).put("partners_version", p.version)
        if (linkedRef != null && REF.matches(linkedRef)) body.put("linked_ref", linkedRef)
        val r = post(body) ?: return false
        val ref = r.optString("ref")
        if (ref.isEmpty()) return false
        kv.putString(K_ACTION, "grant")
        kv.putString(K_SCOPE, p.scope)
        kv.putString(K_PARTNERS_VERSION, p.version)
        kv.putString(K_TEXT_VERSION, p.textVersion)
        kv.putString(K_LANG, lang)
        kv.putString(K_REF, ref)
        kv.putString(K_REVOKE_PENDING, null)
        return true
    }

    /** Revoga na hora (local) e registra no gateway; sem rede, fica marcado para reenviar. */
    fun revoke(): Boolean {
        kv.putString(K_ACTION, "revoke")
        kv.putString(K_REVOKE_PENDING, "1")
        val ok = postRevoke()
        if (ok) kv.putString(K_REVOKE_PENDING, null)
        return ok
    }

    fun flushPendingRevoke() {
        if (kv.getString(K_REVOKE_PENDING) == "1" && postRevoke()) kv.putString(K_REVOKE_PENDING, null)
    }

    fun status(): JSONObject? {
        val o = get("/v1/share-consent/status?subject=${URLEncoder.encode(subject, "UTF-8")}") ?: return null
        return if (o.has("granted")) o else null
    }

    /** Texto exato do aceite registrado no gateway, ou null (sem aceite valendo, versão trocada, sem rede). */
    fun grantedText(): ConsentGrant? {
        if (!granted()) return null
        val tv = kv.getString(K_TEXT_VERSION) ?: return null
        val l = kv.getString(K_LANG) ?: return null
        val st = status() ?: return null
        if (!st.optBoolean("granted", false) || st.optBoolean("needs_reconsent", true)) {
            markRevoked()
            return null
        }
        if (st.optString("text_version") != tv) return null
        val p = partners() ?: return null
        if (p.textVersion != tv) return null
        val (label, detail) = p.texts[l] ?: return null
        return ConsentGrant(
            text = "$label\n$detail",
            metadata = mapOf(
                "consent" to "dephin",
                "dephin_ref" to kv.getString(K_REF),
                "dephin_text_version" to tv,
                "dephin_partners_version" to (st.optString("partners_version").ifEmpty { kv.getString(K_PARTNERS_VERSION) }),
                "dephin_lang" to l,
            ),
        )
    }

    /** true quando havia aceite aqui e o gateway diz que não vale mais. Sem rede: false, nada muda. */
    fun checkRevoked(): Boolean {
        if (kv.getString(K_ACTION) != "grant") return false
        val st = status() ?: return false
        if (st.optBoolean("granted", false) && !st.optBoolean("needs_reconsent", true)) return false
        markRevoked()
        return true
    }

    private fun markRevoked() {
        kv.putString(K_ACTION, "revoke")
        kv.putString(K_REVOKE_PENDING, null)
    }

    private fun postRevoke(): Boolean {
        val body = JSONObject()
            .put("app", APP).put("source", "app").put("subject", subject).put("lang", lang)
            .put("action", "revoke").put("text_version", "").put("partners_version", "")
        return post(body)?.optString("ref")?.isNotEmpty() == true
    }

    private fun get(path: String): JSONObject? =
        runCatching { http.request("GET", "$base$path", null)?.let { JSONObject(it) } }.getOrNull()

    private fun post(body: JSONObject): JSONObject? =
        runCatching { http.request("POST", "$base/v1/share-consent", body.toString())?.let { JSONObject(it) } }.getOrNull()

    companion object {
        const val APP = "vertalnode"
        private val HTTPS = Regex("^https://[^/\\s]+(/\\S*)?$")
        val SUBJECT = Regex("^vd_[0-9a-f]{36}$")
        val REF = Regex("^vc_[A-Za-z0-9_-]{20,40}$")
        const val K_SUBJECT = "dephin.subject"
        const val K_ACTION = "dephin.action"
        const val K_SCOPE = "dephin.scope"
        const val K_KNOWN_SCOPE = "dephin.known_scope"
        const val K_PARTNERS_VERSION = "dephin.partners_version"
        const val K_TEXT_VERSION = "dephin.text_version"
        const val K_LANG = "dephin.lang"
        const val K_REF = "dephin.ref"
        const val K_REVOKE_PENDING = "dephin.revoke_pending"

        fun gatewayLang(language: String): String = when (language.lowercase()) {
            "pt" -> "pt"
            "es" -> "es"
            else -> "en"
        }

        /** Mesma regra do gateway (needsReconsent): o aceite cobre tudo o que é compartilhado hoje? */
        fun covers(accepted: String?, current: String?): Boolean {
            if (accepted.isNullOrEmpty()) return false
            val had = accepted.split(',').filter { it.isNotEmpty() }.toSet()
            return (current ?: "").split(',').filter { it.isNotEmpty() }.all { it in had }
        }

        fun randomSubject(): String {
            val b = ByteArray(18).also { SecureRandom().nextBytes(it) }
            return "vd_" + b.joinToString("") { "%02x".format(it) }
        }

        /** HTTP real (OkHttp), com tempo-limite curto. Chamar fora da thread principal. */
        fun okHttp(client: OkHttpClient = OkHttpClient.Builder().callTimeout(8, TimeUnit.SECONDS).build()): DephinHttp =
            DephinHttp { method, url, json ->
                val builder = Request.Builder().url(url)
                if (method == "POST") builder.post((json ?: "{}").toRequestBody("application/json".toMediaType()))
                runCatching {
                    client.newCall(builder.build()).execute().use { res -> if (res.isSuccessful) res.body?.string() else null }
                }.getOrNull()
            }
    }
}

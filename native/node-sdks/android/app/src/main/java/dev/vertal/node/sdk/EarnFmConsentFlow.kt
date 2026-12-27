package dev.vertal.node.sdk

/**
 * API mínima do FleetSdk (EarnFM) usada no registro do consentimento. O adapter real (flavor earnfm)
 * embrulha `com.fleet.FleetSdk`; os testes usam um SDK falso. JVM puro: roda nos testes do CI.
 *
 * Guia oficial (sdk-docs.earn.fm, Android e Consent API) e suporte EarnFM (chamado 2647, 2026-12-27):
 *   storeConsent(consentText, consentTextHash, action, metadata): boolean
 *   chamar depois de initialize() e ANTES de startSdk(); texto OU hash (o outro null); "grant" ao
 *   aceitar, "revoke" ao recusar ou desligar; só iniciar quando devolver true.
 */
interface FleetApi {
    fun initialize(): Boolean
    /** false quando o SDK carregado não tem storeConsent (versão antiga): nada pode iniciar. */
    val hasStoreConsent: Boolean
    fun storeConsent(consentText: String?, consentTextHash: String?, action: String, metadata: String?): Boolean
    fun startSdk(): Boolean
    fun stopSdk(): Boolean
}

/** Texto exato do aceite que vai na EarnFM, com metadata (sem dado pessoal). */
data class ConsentGrant(val text: String, val metadata: Map<String, String?> = emptyMap())

/**
 * Ordem garantida: initialize() → storeConsent(texto, null, "grant", metadata) == true → startSdk().
 * Sem aceite (grant null), sem storeConsent no SDK ou sem registro: startSdk() não é chamado.
 * Chamar sempre fora da thread principal.
 */
class EarnFmConsentFlow(private val sdk: FleetApi, private val log: (String) -> Unit = {}) {
    enum class Result(val code: String?) {
        STARTED(null),
        NOT_INITIALIZED("earnfm_not_initialized"),
        STORE_CONSENT_MISSING("earnfm_store_consent_missing"),
        NO_CONSENT("dephin_consent_missing"),
        CONSENT_NOT_RECORDED("earnfm_consent_not_recorded"),
        START_FAILED("earnfm_start_failed"),
    }

    @Volatile var initialized: Boolean = false
        private set

    /** Último texto aceito e registrado (vai também no revoke). */
    @Volatile var lastSentText: String? = null
        private set

    val hasStoreConsent: Boolean get() = sdk.hasStoreConsent

    fun initialize(): Boolean {
        initialized = runCatching { sdk.initialize() }.getOrDefault(false)
        if (initialized && !sdk.hasStoreConsent) log(MISSING_MESSAGE)
        return initialized
    }

    fun grantAndStart(grant: ConsentGrant?): Result {
        if (!initialized) return Result.NOT_INITIALIZED
        if (!sdk.hasStoreConsent) {
            log(MISSING_MESSAGE)
            return Result.STORE_CONSENT_MISSING
        }
        if (grant == null || grant.text.isEmpty()) return Result.NO_CONSENT
        if (!store(grant.text, ACTION_GRANT, grant.metadata)) return Result.CONSENT_NOT_RECORDED
        lastSentText = grant.text
        return if (runCatching { sdk.startSdk() }.getOrDefault(false)) Result.STARTED else Result.START_FAILED
    }

    /** Registra uma decisão sem iniciar nada (ex.: recusa no diálogo, grant sem o Dephin). */
    fun record(text: String?, action: String, metadata: Map<String, String?>): Boolean =
        initialized && store(text, action, metadata)

    /** Pausar: só para (o consentimento continua registrado). */
    fun stopOnly(): Boolean = runCatching { sdk.stopSdk() }.getOrDefault(false)

    /** Desligar: para na hora e manda "revoke" com o último texto aceito (ou o texto padrão). */
    fun revokeAndStop(metadata: Map<String, String?>, fallbackText: String?): Boolean {
        runCatching { sdk.stopSdk() }
        if (!initialized) return false
        return store(lastSentText ?: fallbackText, ACTION_REVOKE, metadata)
    }

    private fun store(text: String?, action: String, metadata: Map<String, String?>): Boolean {
        if (!sdk.hasStoreConsent) return false
        return runCatching { sdk.storeConsent(text, null, action, metadataJson(metadata)) }
            .onFailure { log("earnfm storeConsent($action) falhou: ${it.javaClass.simpleName}") }
            .getOrDefault(false)
    }

    companion object {
        const val ACTION_GRANT = "grant"
        const val ACTION_REVOKE = "revoke"
        const val STORE_CONSENT_MISSING_CODE = "earnfm_store_consent_missing"
        const val MISSING_MESSAGE =
            "[vertal-node] earnfm: o SDK carregado não tem storeConsent() ($STORE_CONSENT_MISSING_CODE); compartilhamento não iniciado"

        /** JSON plano de strings (sem depender de org.json, que nos testes JVM é só stub). */
        fun metadataJson(m: Map<String, String?>): String =
            m.entries.joinToString(prefix = "{", postfix = "}", separator = ",") { (k, v) ->
                "${quote(k)}:${if (v == null) "null" else quote(v)}"
            }

        private fun quote(s: String): String {
            val b = StringBuilder("\"")
            for (c in s) {
                when {
                    c == '"' -> b.append("\\\"")
                    c == '\\' -> b.append("\\\\")
                    c == '\n' -> b.append("\\n")
                    c == '\r' -> b.append("\\r")
                    c == '\t' -> b.append("\\t")
                    c < ' ' -> b.append(String.format("\\u%04x", c.code))
                    else -> b.append(c)
                }
            }
            return b.append('"').toString()
        }
    }
}

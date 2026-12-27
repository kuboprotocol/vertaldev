package dev.vertal.node.sdk

import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.fleet.FleetSdk
import org.json.JSONObject
import java.lang.reflect.Method
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Adapter EarnFM (Fleetshare SDK) para Android — flavor `earnfm`.
 * DESLIGADO até a conta de fornecedor da EarnFM passar na verificação de identidade (KYC/KYB) e o
 * contrato ser assinado no Supplier Portal: o NodeSdkFactory deste flavor só cria este adapter com
 * NODE_SDK_EARNFM_APPROVED=1. Sem registro de consentimento na EarnFM, o servidor dela recusa o aparelho.
 *
 * Feito a partir do guia oficial (https://sdk-docs.earn.fm/integration-guides/android/ e
 * /get-started/consent-api/, lidos em 2026-12-24 e 2026-12-27):
 *   - SDK: sdkfleet-release.aar em app/libs/earnfm/ (scripts/fetch-sdk.sh earnfm android; não commitado);
 *     `import com.fleet.FleetSdk`; minSdk 19; permissões INTERNET e ACCESS_NETWORK_STATE;
 *   - FleetSdk(apiKey, deviceName, showLogs, baseDir = filesDir) ;
 *     initialize() / storeConsent(consentText, consentTextHash, action, metadata) / startSdk() / stopSdk(),
 *     todos `boolean`, e SEMPRE fora da thread principal (aqui: um executor de thread única).
 *
 * Registro do consentimento (suporte EarnFM, chamado 2647, 2026-12-27: aparelhos recusados porque
 * "no user consent is on record"): em CADA início, initialize() → storeConsent(texto exato, null,
 * "grant", metadata) == true → startSdk() (EarnFmConsentFlow); "revoke" ao recusar ou desligar.
 *   - com o aceite único do Dephin ([dephinGatewayUrl] != null): o diálogo deste app é o toque visível,
 *     o aceite vai para o gateway do Dephin e o texto que vai na EarnFM é o do aceite registrado lá
 *     (DephinConsent.grantedText). Sem aceite valendo no gateway, startSdk() não é chamado. Revogado
 *     no gateway → syncConsent() (heartbeat) manda revoke e para;
 *   - sem o Dephin: o texto exato do diálogo (assets/earnfm-consent.json).
 *   - storeConsent é procurado por reflexão: se o .aar carregado não tiver o método, nada inicia e o
 *     diagnóstico mostra "earnfm_store_consent_missing".
 */
class EarnFmNodeSdk(
    private val showLogs: Boolean = false,
    private val dephinGatewayUrl: String? = null,
) : NodeSdk {
    override val id = "earnfm"
    override val vendor = "EarnFM"
    override val enabled = true

    private val io: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "vertal-earnfm") }
    private val main = Handler(Looper.getMainLooper())
    private lateinit var prefs: SharedPreferences
    private lateinit var text: EarnFmConsentText
    private var flow: EarnFmConsentFlow? = null
    private var dephin: DephinConsent? = null
    private var uid: String = ""

    @Volatile private var initialized = false
    @Volatile private var running = false
    @Volatile private var failure: Throwable? = null

    override val lastError: Throwable? get() = failure
    override val diagnostic: String? get() = failure?.message

    override fun init(app: Application, apiKey: String, uid: String) {
        if (flow != null) return
        this.uid = uid
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        text = EarnFmConsentText.load(app)
        // deviceName = id pseudônimo do dispositivo Vertal (sem dado pessoal); baseDir = pasta privada do app.
        val f = EarnFmConsentFlow(FleetSdkApi(FleetSdk(apiKey, uid, showLogs, app.filesDir.absolutePath))) { Log.e(TAG, it) }
        flow = f
        dephin = dephinGatewayUrl?.takeIf { it.isNotBlank() }?.let { url ->
            runCatching {
                DephinConsent(url, PrefsKeyValue(prefs), DephinConsent.gatewayLang(Locale.getDefault().language), DephinConsent.okHttp())
            }.onFailure { failure = it }.getOrNull()
        }
        io.execute {
            initialized = f.initialize()
            if (!initialized) {
                if (failure == null) failure = IllegalStateException("earnfm_initialize_failed")
                return@execute
            }
            if (!f.hasStoreConsent) failure = IllegalStateException(EarnFmConsentFlow.STORE_CONSENT_MISSING_CODE)
            runCatching { dephin?.flushPendingRevoke() }
            if (prefs.getBoolean(KEY_REVOKE_PENDING, false)) {
                // Opt-out feito sem rede: reenvia o revoke.
                if (f.record(prefs.getString(KEY_SENT_TEXT, null) ?: text.full, EarnFmConsentFlow.ACTION_REVOKE, metadata())) {
                    prefs.edit().putBoolean(KEY_REVOKE_PENDING, false).apply()
                }
            }
        }
    }

    /** Aceitou ESTE texto (texto novo = pedir de novo) e, com o Dephin, o aceite do Dephin vale. */
    override val isOptedIn: Boolean
        get() = ::prefs.isInitialized &&
            prefs.getString(KEY_STATUS, null) == STATUS_GRANTED &&
            prefs.getString(KEY_HASH, null) == text.hash &&
            (dephinGatewayUrl.isNullOrBlank() || dephin?.granted() == true)

    override val consentDeclined: Boolean
        get() = ::prefs.isInitialized && prefs.getString(KEY_STATUS, null).let { it == STATUS_DECLINED || it == STATUS_REVOKED }

    override val isRunning: Boolean get() = running

    override fun requestConsent(activity: Activity?, onConsentResult: (Boolean) -> Unit) =
        requestConsent(activity, false, onConsentResult)

    /**
     * A tela é do app, então reabre sempre que o usuário toca em Ativar (`force` não muda nada aqui).
     * Com o Dephin: a tela mostra o texto do gateway (título, texto, parceiros, "Aceitar e ativar" / "Agora não"),
     * UM toque, sem tela da EarnFM depois. Sem o Dephin: o texto de assets/earnfm-consent.json.
     */
    override fun requestConsent(activity: Activity?, force: Boolean, onConsentResult: (Boolean) -> Unit) {
        if (isOptedIn) return onConsentResult(true)
        if (activity == null || activity.isFinishing) return onConsentResult(false)
        val d = dephin
        if (d != null) {
            io.execute {
                val p = runCatching { d.partners() }.getOrNull()
                val sc = p?.let { d.screen(it) }
                if (p == null || sc == null) {
                    failure = IllegalStateException(if (p == null) "dephin_gateway_unreachable" else "dephin_text_missing")
                    main.post { onConsentResult(false) }
                    return@execute
                }
                val partnersLine = if (p.partnerNames.isEmpty()) "" else
                    "\n\n" + (if (Locale.getDefault().language == "pt") "Parceiros" else "Partners") + ":\n" +
                        p.partnerNames.joinToString("\n") { "• $it" }
                activity.runOnUiThread {
                    if (activity.isFinishing) return@runOnUiThread onConsentResult(false)
                    AlertDialog.Builder(activity)
                        .setTitle(sc.label)
                        .setMessage(sc.detail + partnersLine)
                        .setCancelable(false)
                        .setPositiveButton(sc.accept) { _, _ -> decide(true, onConsentResult) }
                        .setNegativeButton(sc.later) { _, _ ->
                            io.execute { runCatching { d.dismiss(p.textVersion) } }
                            decide(false, onConsentResult, sc.full)
                        }
                        .show()
                }
            }
            return
        }
        activity.runOnUiThread {
            AlertDialog.Builder(activity)
                .setTitle(text.title)
                .setMessage(text.body.joinToString("\n\n"))
                .setCancelable(false)
                .setPositiveButton(text.accept) { _, _ -> decide(true, onConsentResult) }
                .setNegativeButton(text.decline) { _, _ -> decide(false, onConsentResult) }
                .show()
        }
    }

    private fun decide(accepted: Boolean, onConsentResult: (Boolean) -> Unit, shownText: String = text.full) {
        io.execute {
            val f = flow
            val d = dephin
            val ok = when {
                !accepted -> {
                    f?.record(shownText, EarnFmConsentFlow.ACTION_REVOKE, metadata())
                    false
                }
                f == null || !initialized -> false
                !f.hasStoreConsent -> false
                // Com o Dephin: o toque grava o aceite no gateway; o grant na EarnFM vai no start(),
                // com o texto registrado lá.
                d != null -> runCatching { d.recordGrant() }.getOrDefault(false)
                dephinGatewayUrl.isNullOrBlank() -> f.record(text.full, EarnFmConsentFlow.ACTION_GRANT, metadata())
                else -> false
            }
            val status = when {
                accepted && ok -> STATUS_GRANTED
                accepted -> null // não registrou: não marca como aceito
                else -> STATUS_DECLINED
            }
            if (status != null) saveStatus(status)
            if (accepted && !ok) {
                failure = IllegalStateException(
                    when {
                        f != null && initialized && !f.hasStoreConsent -> EarnFmConsentFlow.STORE_CONSENT_MISSING_CODE
                        !dephinGatewayUrl.isNullOrBlank() -> "dephin_consent_unrecorded"
                        else -> "earnfm_consent_not_recorded"
                    },
                )
            }
            main.post { onConsentResult(accepted && ok) }
        }
    }

    private fun metadata(): Map<String, String?> = mapOf(
        "vertal_device" to uid,
        "consent_version" to text.version,
        "lang" to text.lang,
    )

    private fun saveStatus(status: String) {
        prefs.edit()
            .putString(KEY_STATUS, status)
            .putString(KEY_HASH, text.hash)
            .putString(KEY_VERSION, text.version)
            .putLong(KEY_AT, System.currentTimeMillis())
            .apply()
    }

    /** initialize() (no init) → storeConsent(texto exato, "grant") == true → startSdk(). */
    override fun start() {
        check(isOptedIn) { "sem consentimento: não é permitido iniciar" }
        val f = checkNotNull(flow) { "earnfm: chame init() antes" }
        io.execute {
            val d = dephin
            val grant = if (d != null) {
                runCatching { d.grantedText() }.getOrNull()?.let { it.copy(metadata = metadata() + it.metadata) }
            } else if (dephinGatewayUrl.isNullOrBlank()) {
                ConsentGrant(text.full, metadata())
            } else {
                null
            }
            val r = f.grantAndStart(grant)
            running = r == EarnFmConsentFlow.Result.STARTED
            if (running) {
                failure = null
                prefs.edit().putString(KEY_SENT_TEXT, f.lastSentText).apply()
            } else {
                failure = IllegalStateException(r.code ?: "earnfm_start_failed")
                Log.w(TAG, "earnfm não iniciou: ${r.code}")
            }
        }
    }

    override fun stop() {
        val f = flow ?: return
        running = false
        io.execute { runCatching { f.stopOnly() } }
    }

    override fun optOut() {
        val f = flow ?: return
        running = false
        saveStatus(STATUS_REVOKED)
        prefs.edit().putBoolean(KEY_REVOKE_PENDING, true).apply()
        io.execute {
            if (f.revokeAndStop(metadata(), prefs.getString(KEY_SENT_TEXT, null) ?: text.full)) {
                prefs.edit().putBoolean(KEY_REVOKE_PENDING, false).apply()
            }
            runCatching { dephin?.revoke() }
        }
    }

    /** Tela sozinha na primeira abertura (só com o Dephin; regra em DephinConsent.shouldAskOnOpen). */
    override fun shouldAskOnOpen(): Boolean {
        val d = dephin ?: return false
        return !isOptedIn && runCatching { d.shouldAskOnOpen() }.getOrDefault(false)
    }

    /** Aceite do Dephin revogado no gateway (site, texto ou escopo novo): revoke na EarnFM e para. */
    override fun syncConsent() {
        val d = dephin ?: return
        if (!::prefs.isInitialized || prefs.getString(KEY_STATUS, null) != STATUS_GRANTED) return
        if (!runCatching { d.checkRevoked() }.getOrDefault(false)) return
        runCatching { d.partners() } // guarda a versão nova do texto: a tela volta na próxima abertura
        val f = flow ?: return
        running = false
        saveStatus(STATUS_REVOKED)
        prefs.edit().putBoolean(KEY_REVOKE_PENDING, true).apply()
        io.execute {
            if (f.revokeAndStop(metadata(), prefs.getString(KEY_SENT_TEXT, null) ?: text.full)) {
                prefs.edit().putBoolean(KEY_REVOKE_PENDING, false).apply()
            }
        }
    }

    /** FleetSdk real, com storeConsent achado por reflexão (o .aar pode ser de antes da API). */
    private class FleetSdkApi(private val s: FleetSdk) : FleetApi {
        private val store: Method? = s.javaClass.methods.firstOrNull { it.name == "storeConsent" && it.parameterTypes.size == 4 }
        override val hasStoreConsent: Boolean get() = store != null
        override fun initialize(): Boolean = s.initialize()
        override fun startSdk(): Boolean = s.startSdk()
        override fun stopSdk(): Boolean = s.stopSdk()
        override fun storeConsent(consentText: String?, consentTextHash: String?, action: String, metadata: String?): Boolean {
            val m = store ?: return false
            val meta: Any? = when (m.parameterTypes[3]) {
                JSONObject::class.java -> metadata?.let { JSONObject(it) }
                else -> metadata
            }
            return m.invoke(s, consentText, consentTextHash, action, meta) as? Boolean == true
        }
    }

    private class PrefsKeyValue(private val p: SharedPreferences) : KeyValue {
        override fun getString(key: String): String? = p.getString(key, null)
        override fun putString(key: String, value: String?) {
            p.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
        }
    }

    companion object {
        private const val TAG = "VertalNode"
        private const val PREFS = "vertal_node_earnfm"
        private const val KEY_STATUS = "consent_status"
        private const val KEY_HASH = "consent_hash"
        private const val KEY_VERSION = "consent_version"
        private const val KEY_AT = "consent_at"
        private const val KEY_REVOKE_PENDING = "revoke_pending"
        private const val KEY_SENT_TEXT = "consent_sent_text"
        private const val STATUS_GRANTED = "granted"
        private const val STATUS_DECLINED = "declined"
        private const val STATUS_REVOKED = "revoked"
    }
}

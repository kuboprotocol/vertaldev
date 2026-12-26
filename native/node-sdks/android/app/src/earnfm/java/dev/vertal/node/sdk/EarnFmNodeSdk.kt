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
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Adapter EarnFM (Fleetshare SDK) para Android — flavor `earnfm`.
 * DESLIGADO até a conta de fornecedor da EarnFM passar na verificação de identidade (KYC/KYB) e o
 * contrato ser assinado no Supplier Portal: o NodeSdkFactory deste flavor só cria este adapter com
 * NODE_SDK_EARNFM_APPROVED=1. Sem registro de consentimento na EarnFM, o servidor dela recusa o aparelho.
 *
 * Feito a partir do guia oficial (https://sdk-docs.earn.fm/integration-guides/android/ e
 * /get-started/consent-api/, lidos em 2026-12-24):
 *   - SDK: sdkfleet-release.aar em app/libs/earnfm/ (scripts/fetch-sdk.sh earnfm android; não commitado);
 *     `import com.fleet.FleetSdk`; minSdk 19; permissões INTERNET e ACCESS_NETWORK_STATE;
 *   - FleetSdk(apiKey, deviceName, showLogs, baseDir = filesDir) ;
 *     initialize() / storeConsent(texto, hash, "grant"|"revoke", metadataJson) / startSdk() / stopSdk(),
 *     todos `boolean`, e SEMPRE fora da thread principal (aqui: um executor de thread única);
 *   - ordem: initialize() → tela de consentimento → storeConsent(...) → startSdk(); recusa e opt-out
 *     mandam "revoke"; texto OU hash (o outro null).
 * A EarnFM não tem tela de consentimento no SDK: este adapter mostra a do app (AlertDialog com o texto
 * de assets/earnfm-consent.json, que nomeia a EarnFM e a TeraShift GmbH) e só aceita com toque.
 */
class EarnFmNodeSdk(private val showLogs: Boolean = false) : NodeSdk {
    override val id = "earnfm"
    override val vendor = "EarnFM"
    override val enabled = true

    private val io: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "vertal-earnfm") }
    private val main = Handler(Looper.getMainLooper())
    private lateinit var prefs: SharedPreferences
    private lateinit var text: EarnFmConsentText
    private var sdk: FleetSdk? = null
    private var uid: String = ""

    @Volatile private var initialized = false
    @Volatile private var running = false
    @Volatile private var failure: Throwable? = null

    override val lastError: Throwable? get() = failure
    override val diagnostic: String? get() = failure?.message

    override fun init(app: Application, apiKey: String, uid: String) {
        if (sdk != null) return
        this.uid = uid
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        text = EarnFmConsentText.load(app)
        // deviceName = id pseudônimo do dispositivo Vertal (sem dado pessoal); baseDir = pasta privada do app.
        val s = FleetSdk(apiKey, uid, showLogs, app.filesDir.absolutePath)
        sdk = s
        io.execute {
            initialized = runCatching { s.initialize() }.onFailure { failure = it }.getOrDefault(false)
            if (!initialized && failure == null) failure = IllegalStateException("earnfm_initialize_failed")
            if (initialized && prefs.getBoolean(KEY_REVOKE_PENDING, false)) {
                // Opt-out feito sem rede: reenvia o revoke.
                if (store("revoke")) prefs.edit().putBoolean(KEY_REVOKE_PENDING, false).apply()
            }
        }
    }

    /** Aceitou ESTE texto (texto novo = pedir de novo). */
    override val isOptedIn: Boolean
        get() = ::prefs.isInitialized &&
            prefs.getString(KEY_STATUS, null) == STATUS_GRANTED &&
            prefs.getString(KEY_HASH, null) == text.hash

    override val consentDeclined: Boolean
        get() = ::prefs.isInitialized && prefs.getString(KEY_STATUS, null).let { it == STATUS_DECLINED || it == STATUS_REVOKED }

    override val isRunning: Boolean get() = running

    override fun requestConsent(activity: Activity?, onConsentResult: (Boolean) -> Unit) =
        requestConsent(activity, false, onConsentResult)

    /** A tela é do app, então reabre sempre que o usuário toca em Ativar (`force` não muda nada aqui). */
    override fun requestConsent(activity: Activity?, force: Boolean, onConsentResult: (Boolean) -> Unit) {
        if (isOptedIn) return onConsentResult(true)
        if (activity == null || activity.isFinishing) return onConsentResult(false)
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

    private fun decide(accepted: Boolean, onConsentResult: (Boolean) -> Unit) {
        io.execute {
            val ok = initialized && store(if (accepted) "grant" else "revoke")
            val status = when {
                accepted && ok -> STATUS_GRANTED
                accepted -> null // não registrou na EarnFM: não marca como aceito
                else -> STATUS_DECLINED
            }
            if (status != null) saveStatus(status)
            if (accepted && !ok) failure = IllegalStateException("earnfm_consent_not_recorded")
            main.post { onConsentResult(accepted && ok) }
        }
    }

    /** Envia a decisão com o texto exato mostrado. Chamar só no executor. */
    private fun store(action: String): Boolean {
        val s = sdk ?: return false
        val metadata = JSONObject()
            .put("vertal_device", uid)
            .put("consent_version", text.version)
            .put("lang", text.lang)
            .toString()
        return runCatching { s.storeConsent(text.full, null, action, metadata) }
            .onFailure { Log.w(TAG, "earnfm storeConsent($action) falhou", it) }
            .getOrDefault(false)
    }

    private fun saveStatus(status: String) {
        prefs.edit()
            .putString(KEY_STATUS, status)
            .putString(KEY_HASH, text.hash)
            .putString(KEY_VERSION, text.version)
            .putLong(KEY_AT, System.currentTimeMillis())
            .apply()
    }

    override fun start() {
        check(isOptedIn) { "sem consentimento: não é permitido iniciar" }
        val s = checkNotNull(sdk) { "earnfm: chame init() antes" }
        io.execute {
            if (!initialized) return@execute
            running = runCatching { s.startSdk() }.onFailure { failure = it }.getOrDefault(false)
            if (running) failure = null
        }
    }

    override fun stop() {
        val s = sdk ?: return
        running = false
        io.execute { runCatching { s.stopSdk() } }
    }

    override fun optOut() {
        val s = sdk ?: return
        running = false
        saveStatus(STATUS_REVOKED)
        prefs.edit().putBoolean(KEY_REVOKE_PENDING, true).apply()
        io.execute {
            runCatching { s.stopSdk() }
            if (initialized && store("revoke")) prefs.edit().putBoolean(KEY_REVOKE_PENDING, false).apply()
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
        private const val STATUS_GRANTED = "granted"
        private const val STATUS_DECLINED = "declined"
        private const val STATUS_REVOKED = "revoked"
    }
}

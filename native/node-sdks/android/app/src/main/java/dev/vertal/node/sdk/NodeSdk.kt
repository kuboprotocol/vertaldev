package dev.vertal.node.sdk

import android.app.Activity
import android.app.Application

/**
 * Interface comum dos SDKs de compartilhamento de banda do Vertal Node (Android).
 *
 * Só UM provedor entra em cada APK: o flavor de build escolhe (cashraven, padrão | honeygain | bright | earnfm), via
 * `-PNODE_SDK_PROVIDER` ou `NODE_SDK_PROVIDER`. Assim dois SDKs nunca disputam a mesma conexão
 * e não há conflito de exclusividade com os parceiros. Cada flavor fornece `NodeSdkFactory.create()`
 * em `src/<flavor>/java/dev/vertal/node/sdk/`.
 *
 * Regras comuns: consentimento primeiro (tela DO SDK, que nomeia o fornecedor), opt-out sempre
 * visível, nunca abrir o consentimento sem clique do usuário.
 */
interface NodeSdk {
    /** "honeygain", "cashraven", ... — vai no heartbeat (`provider`). */
    val id: String
    /** Nome do fornecedor; a UI do app usa a marca Vertal, o fornecedor aparece no consentimento do SDK. */
    val vendor: String
    /** false = stub aguardando aprovação do parceiro, ou build sem chave. */
    val enabled: Boolean

    /** Chamar no Application.onCreate. `uid` = id pseudônimo do dispositivo Vertal (sem dado pessoal). */
    fun init(app: Application, apiKey: String, uid: String)

    /**
     * Abre a tela de consentimento do SDK. É assíncrono: o resultado chega em [onConsentResult]
     * (quando o SDK avisa) e é relido em [isOptedIn] no onResume da Activity.
     */
    fun requestConsent(activity: Activity?, onConsentResult: (Boolean) -> Unit = {})

    /**
     * Igual a [requestConsent], mas com `force = true` a tela do parceiro aparece DE NOVO mesmo que o
     * usuário já tenha recusado ou feito opt-out antes. Usado só no toque em ATIVAR (pedido explícito
     * do usuário). Sem isso, o Cash Raven devolve "recusado" na hora, sem mostrar nada, e o app fica
     * travado para sempre depois de um "Recusar" ou "Desativar". Padrão: ignora `force`.
     */
    fun requestConsent(activity: Activity?, force: Boolean, onConsentResult: (Boolean) -> Unit) =
        requestConsent(activity, onConsentResult)

    /** O SDK guardou uma decisão de "não" (Recusar na tela do parceiro ou opt-out). Padrão: false. */
    val consentDeclined: Boolean get() = false

    /**
     * Código técnico para a linha de status (nunca dado pessoal), ex.:
     * "auth_rejected:unknown_key", "serving:quota_exceeded". null = nada a relatar.
     */
    val diagnostic: String? get() = null

    val isOptedIn: Boolean
    val isRunning: Boolean
    val lastError: Throwable? get() = null

    /** Só depois de isOptedIn == true. */
    fun start()
    fun stop()
    /** Retira o consentimento e para na hora. */
    fun optOut()

    /**
     * Retomar depois de reiniciar o aparelho (só se o SDK suportar). O SDK reconfere o consentimento
     * no boot e só religa se estava compartilhando quando o aparelho desligou. Padrão: não faz nada.
     */
    fun setStartOnBoot(context: android.content.Context, enabled: Boolean) = Unit

    /**
     * Confere o consentimento fora do app (ex.: aceite do Dephin revogado no site). Chamado no
     * heartbeat, fora da thread principal. Revogado → manda o revoke ao parceiro e para. Padrão: nada.
     */
    fun syncConsent() = Unit

    /**
     * A tela do aceite deve abrir sozinha agora (primeira abertura, sem decisão para o texto atual)? Só o fluxo
     * do aceite único do Dephin responde true; o resto nunca abre consentimento sem clique. Padrão: false.
     */
    fun shouldAskOnOpen(): Boolean = false
}

/** Provedores conhecidos, com a URL da doc. `enabled = false` = aguardando aprovação do parceiro. */
enum class NodeSdkProvider(val id: String, val enabled: Boolean, val docsUrl: String) {
    // Aguardando aprovação do Honeygain: código intacto, fora do padrão (religar por config).
    HONEYGAIN("honeygain", false, "https://developers.honeygain.com/docs/"),
    CASHRAVEN("cashraven", true, "https://cashraven.io/docs"),
    // TODO(pawns): aguardando aprovação do parceiro.
    PAWNS("pawns", false, "https://business.pawns.app/sdk"),
    // Adapter pronto (flavor `bright`), desligado até a Bright aprovar (status Implementation).
    BRIGHT("bright", false, "https://docs.bright-sdk.com/integration-guides/android-sdk"),
    // TODO(infatica): aguardando aprovação do parceiro.
    INFATICA("infatica", false, "https://infatica-sdk.io"),
    // Adapter pronto (flavor `earnfm`), desligado até a verificação de identidade e o contrato na EarnFM.
    EARNFM("earnfm", false, "https://sdk-docs.earn.fm/integration-guides/android/"),
}

package dev.vertal.node.sdk

import dev.vertal.node.BuildConfig

/**
 * Flavor `earnfm`: este APK só contém o SDK da EarnFM (Fleetshare). DESLIGADO até a conta de
 * fornecedor da EarnFM passar na verificação de identidade e o contrato ser assinado: só cria o
 * adapter real com -PNODE_SDK_EARNFM_APPROVED=1.
 */
object NodeSdkFactory {
    const val PROVIDER = "earnfm"

    fun create(debug: Boolean): NodeSdk =
        if (BuildConfig.NODE_SDK_EARNFM_APPROVED) {
            EarnFmNodeSdk(showLogs = debug)
        } else {
            DisabledNodeSdk(PROVIDER, "EarnFM", "awaiting_partner_approval")
        }

    /** Este SDK não roda em processo separado. */
    fun isSdkServiceProcess(): Boolean = false
}

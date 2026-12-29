package dev.vertal.node.sdk

import dev.vertal.node.BuildConfig

/**
 * Flavor `earnfm`: este APK só contém o SDK da EarnFM (Fleetshare). DESLIGADO até a conta de
 * fornecedor da EarnFM passar na verificação de identidade e o contrato ser assinado: só cria o
 * adapter real com -PNODE_SDK_EARNFM_APPROVED=1. Com -PNODE_SDK_REQUIRE_DEPHIN_CONSENT=1 e
 * -PVERTAL_DEPHIN_GATEWAY_URL=https://... o parceiro só inicia com o aceite do Dephin no gateway.
 */
object NodeSdkFactory {
    const val PROVIDER = "earnfm"

    fun create(debug: Boolean): NodeSdk = when {
        !BuildConfig.NODE_SDK_EARNFM_APPROVED -> DisabledNodeSdk(PROVIDER, "EarnFM", "awaiting_partner_approval")
        // Aceite único do Dephin exigido (-PNODE_SDK_REQUIRE_DEPHIN_CONSENT=1) sem a URL do gateway: não liga.
        BuildConfig.NODE_SDK_REQUIRE_DEPHIN_CONSENT && BuildConfig.VERTAL_DEPHIN_GATEWAY_URL.isBlank() ->
            DisabledNodeSdk(PROVIDER, "EarnFM", "dephin_gateway_missing")
        else -> EarnFmNodeSdk(
            showLogs = debug,
            dephinGatewayUrl = BuildConfig.VERTAL_DEPHIN_GATEWAY_URL.takeIf { BuildConfig.NODE_SDK_REQUIRE_DEPHIN_CONSENT },
        )
    }

    /** Este SDK não roda em processo separado. */
    fun isSdkServiceProcess(): Boolean = false
}

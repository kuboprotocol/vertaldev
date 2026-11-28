package dev.vertal.node

/**
 * Texto de status e rótulo do botão principal da tela do Vertal Node. Kotlin puro (sem Android),
 * para ser testado na JVM (ActivationStatusTest). Cada motivo de "não dá pra ativar" tem um texto
 * próprio que diz o que fazer — nada de mensagem genérica.
 */
data class ActivationInput(
    val sdkEnabled: Boolean,
    /** Motivo do SDK desligado: "api_key_missing" | "sdk_init_failed" | outro. */
    val unavailableReason: String? = null,
    val activating: Boolean = false,
    val optedIn: Boolean = false,
    val running: Boolean = false,
    val pausedByUser: Boolean = false,
    /** O usuário tocou "Recusar" na tela do parceiro ou fez opt-out (decisão gravada no SDK). */
    val consentDeclined: Boolean = false,
    /** Ex.: "auth_rejected:unknown_key", "serving:quota_exceeded". */
    val diagnostic: String? = null,
    /** O Android recusou iniciar o serviço em primeiro plano (mensagem da exceção). */
    val startError: String? = null,
)

data class ActivationView(
    val status: String,
    val activateLabel: String,
    val activateEnabled: Boolean,
    /** Mostrar a dica "marque a caixa para liberar Aceitar" (antes de a tela do parceiro abrir). */
    val showConsentHint: Boolean,
)

object ActivationStatus {
    const val LABEL_ACTIVATE = "ATIVAR"
    const val LABEL_ACTIVE = "ATIVO ✓"
    const val LABEL_RESUME = "RETOMAR"

    fun view(i: ActivationInput): ActivationView {
        if (!i.sdkEnabled) {
            val text = when (i.unavailableReason) {
                "api_key_missing" -> "Chave não configurada — este build não tem a chave do SDK. Baixe a versão mais recente."
                "sdk_init_failed" -> "O SDK do parceiro não iniciou neste aparelho. Baixe a versão mais recente e tente de novo."
                else -> "Indisponível nesta versão."
            }
            return ActivationView(text, LABEL_ACTIVATE, activateEnabled = false, showConsentHint = false)
        }
        val auth = i.diagnostic?.takeIf { it.startsWith("auth_rejected") }
        if (auth != null) {
            val code = auth.substringAfter(':', "")
            val why = when (code) {
                "unknown_key" -> "a chave do app não foi reconhecida"
                "key_disabled" -> "a chave do app está desativada no painel do parceiro"
                "device_cap" -> "o limite de aparelhos do app foi atingido"
                "app_identity" -> "o ID do app não confere com o cadastrado no parceiro"
                "not_consented" -> "o parceiro não recebeu o seu consentimento — toque em ATIVAR de novo"
                else -> "o servidor do parceiro recusou este app ($code)"
            }
            // not_consented se resolve tocando de novo; os outros são configuração do nosso lado.
            val retry = code == "not_consented"
            return ActivationView(
                if (retry) "Não ativou: $why." else "Não ativou: $why. Não é problema do seu aparelho.",
                LABEL_ACTIVATE,
                activateEnabled = retry && !i.activating,
                showConsentHint = false,
            )
        }
        if (i.activating) return ActivationView("Ativando… confirme na tela do parceiro.", LABEL_ACTIVATE, false, showConsentHint = true)
        if (i.startError != null) {
            return ActivationView(
                "O Android não deixou ligar o serviço agora (${i.startError}). Deixe o app aberto e toque em ATIVAR de novo.",
                LABEL_ACTIVATE, activateEnabled = true, showConsentHint = false,
            )
        }
        if (!i.optedIn) {
            val text = if (i.consentDeclined) {
                "Desativado. Toque em ATIVAR para ver a tela do parceiro de novo e aceitar."
            } else {
                "Desligado — nada está sendo compartilhado. Toque em ATIVAR."
            }
            return ActivationView(text, LABEL_ACTIVATE, activateEnabled = true, showConsentHint = true)
        }
        if (i.running) {
            val serving = i.diagnostic?.takeIf { it.startsWith("serving:") }?.substringAfter(':')
            val text = when (serving) {
                null, "" -> "Compartilhando agora. Você pode pausar ou desativar quando quiser."
                "quota_exceeded" -> "Ligado. O limite de uso de hoje foi atingido; volta sozinho."
                "device_busy" -> "Ligado. Em espera enquanto o aparelho está em uso."
                "device_hot" -> "Ligado. Em espera até o aparelho esfriar."
                else -> "Ligado, aguardando a rede do parceiro ($serving)."
            }
            return ActivationView(text, LABEL_ACTIVE, activateEnabled = false, showConsentHint = false)
        }
        return if (i.pausedByUser) {
            ActivationView("Pausado por você. Toque em RETOMAR para voltar a compartilhar.", LABEL_RESUME, true, false)
        } else {
            ActivationView("Ligando…", LABEL_ACTIVATE, activateEnabled = true, showConsentHint = false)
        }
    }
}

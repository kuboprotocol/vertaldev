package dev.vertal.node

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ActivationStatusTest {
    private fun v(i: ActivationInput) = ActivationStatus.view(i)

    @Test fun recusouOuDesativouAntesAindaPodeAtivar() {
        // O bug "travado": depois de Recusar/Desativar o botão tem que continuar ativo e explicar.
        val r = v(ActivationInput(sdkEnabled = true, consentDeclined = true))
        assertTrue(r.activateEnabled)
        assertEquals("ATIVAR", r.activateLabel)
        assertTrue(r.status.contains("tela do parceiro de novo"))
        assertTrue(r.showConsentHint)
    }

    @Test fun primeiraVez() {
        val r = v(ActivationInput(sdkEnabled = true))
        assertTrue(r.activateEnabled)
        assertTrue(r.status.startsWith("Desligado"))
    }

    @Test fun semChaveOuSdkFalhou() {
        assertFalse(v(ActivationInput(false, "api_key_missing")).activateEnabled)
        assertTrue(v(ActivationInput(false, "api_key_missing")).status.startsWith("Chave não configurada"))
        assertTrue(v(ActivationInput(false, "sdk_init_failed")).status.startsWith("O SDK do parceiro não iniciou"))
        assertEquals("Indisponível nesta versão.", v(ActivationInput(false, "x")).status)
    }

    @Test fun chaveRecusadaPeloParceiroMostraOMotivo() {
        val r = v(ActivationInput(sdkEnabled = true, optedIn = true, diagnostic = "auth_rejected:unknown_key"))
        assertFalse(r.activateEnabled)
        assertTrue(r.status.contains("chave do app não foi reconhecida"))
        assertTrue(v(ActivationInput(true, diagnostic = "auth_rejected:app_identity")).status.contains("ID do app"))
        assertTrue(v(ActivationInput(true, diagnostic = "auth_rejected:device_cap")).status.contains("limite de aparelhos"))
        assertTrue(v(ActivationInput(true, diagnostic = "auth_rejected:not_consented")).activateEnabled)
        assertTrue(v(ActivationInput(true, diagnostic = "auth_rejected:zzz")).status.contains("(zzz)"))
    }

    @Test fun ativandoTravaOBotao() {
        val r = v(ActivationInput(sdkEnabled = true, activating = true))
        assertFalse(r.activateEnabled)
        assertTrue(r.showConsentHint)
    }

    @Test fun androidRecusouOServico() {
        val r = v(ActivationInput(sdkEnabled = true, optedIn = true, startError = "ForegroundServiceStartNotAllowedException"))
        assertTrue(r.activateEnabled)
        assertTrue(r.status.contains("ForegroundServiceStartNotAllowedException"))
    }

    @Test fun compartilhandoPausadoEEsperando() {
        val on = v(ActivationInput(sdkEnabled = true, optedIn = true, running = true))
        assertEquals("ATIVO ✓", on.activateLabel)
        assertFalse(on.activateEnabled)
        assertTrue(on.status.startsWith("Compartilhando agora"))
        assertTrue(v(ActivationInput(true, optedIn = true, running = true, diagnostic = "serving:device_hot")).status.contains("esfriar"))
        val paused = v(ActivationInput(sdkEnabled = true, optedIn = true, pausedByUser = true))
        assertEquals("RETOMAR", paused.activateLabel)
        assertTrue(paused.activateEnabled)
    }
}

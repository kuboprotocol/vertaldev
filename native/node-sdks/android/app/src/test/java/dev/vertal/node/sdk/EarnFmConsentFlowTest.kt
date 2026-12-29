package dev.vertal.node.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** SDK falso da EarnFM: registra a ordem das chamadas. */
private class FakeFleet(
    var initOk: Boolean = true,
    var storeOk: Boolean = true,
    override val hasStoreConsent: Boolean = true,
    var storeThrows: Boolean = false,
) : FleetApi {
    val calls = mutableListOf<String>()
    val stored = mutableListOf<List<String?>>()
    override fun initialize(): Boolean { calls += "initialize"; return initOk }
    override fun storeConsent(consentText: String?, consentTextHash: String?, action: String, metadata: String?): Boolean {
        calls += "storeConsent:$action"
        stored += listOf(consentText, consentTextHash, action, metadata)
        if (storeThrows) throw IllegalStateException("rede")
        return storeOk
    }
    override fun startSdk(): Boolean { calls += "startSdk"; return true }
    override fun stopSdk(): Boolean { calls += "stopSdk"; return true }
}

class EarnFmConsentFlowTest {
    private val dephinText = "Compartilhar minha internet com o Dephin e parceiros (opcional)\nParte da internet..."

    @Test fun ordemInitializeGrantStart() {
        val sdk = FakeFleet()
        val flow = EarnFmConsentFlow(sdk)
        assertTrue(flow.initialize())
        val r = flow.grantAndStart(ConsentGrant(dephinText, mapOf("vertal_device" to "andr-1", "consent" to "dephin")))
        assertEquals(EarnFmConsentFlow.Result.STARTED, r)
        assertEquals(listOf("initialize", "storeConsent:grant", "startSdk"), sdk.calls)
        assertEquals(dephinText, sdk.stored[0][0])
        assertNull(sdk.stored[0][1]) // texto OU hash: o hash vai null
        assertEquals("{\"vertal_device\":\"andr-1\",\"consent\":\"dephin\"}", sdk.stored[0][3])
        assertEquals(dephinText, flow.lastSentText)
    }

    @Test fun semAceiteNaoChamaStoreNemStart() {
        val sdk = FakeFleet()
        val flow = EarnFmConsentFlow(sdk).also { it.initialize() }
        assertEquals(EarnFmConsentFlow.Result.NO_CONSENT, flow.grantAndStart(null))
        assertEquals(EarnFmConsentFlow.Result.NO_CONSENT, flow.grantAndStart(ConsentGrant("")))
        assertEquals(listOf("initialize"), sdk.calls)
    }

    @Test fun grantNaoRegistradoNaoInicia() {
        for (sdk in listOf(FakeFleet(storeOk = false), FakeFleet(storeThrows = true))) {
            val flow = EarnFmConsentFlow(sdk).also { it.initialize() }
            assertEquals(EarnFmConsentFlow.Result.CONSENT_NOT_RECORDED, flow.grantAndStart(ConsentGrant(dephinText)))
            assertFalse(sdk.calls.contains("startSdk"))
            assertNull(flow.lastSentText)
        }
    }

    @Test fun sdkSemStoreConsentNuncaInicia() {
        val sdk = FakeFleet(hasStoreConsent = false)
        val logs = mutableListOf<String>()
        val flow = EarnFmConsentFlow(sdk) { logs += it }
        flow.initialize()
        val r = flow.grantAndStart(ConsentGrant(dephinText))
        assertEquals(EarnFmConsentFlow.Result.STORE_CONSENT_MISSING, r)
        assertEquals("earnfm_store_consent_missing", r.code)
        assertEquals(listOf("initialize"), sdk.calls)
        assertTrue(logs.any { it.contains("earnfm_store_consent_missing") })
        assertFalse(flow.record(dephinText, "revoke", emptyMap()))
    }

    @Test fun antesDoInitializeNadaAcontece() {
        val sdk = FakeFleet()
        val flow = EarnFmConsentFlow(sdk)
        assertEquals(EarnFmConsentFlow.Result.NOT_INITIALIZED, flow.grantAndStart(ConsentGrant(dephinText)))
        assertTrue(sdk.calls.isEmpty())
        val failed = FakeFleet(initOk = false)
        val f2 = EarnFmConsentFlow(failed)
        assertFalse(f2.initialize())
        assertEquals(EarnFmConsentFlow.Result.NOT_INITIALIZED, f2.grantAndStart(ConsentGrant(dephinText)))
    }

    @Test fun revokeParaEMandaOMesmoTexto() {
        val sdk = FakeFleet()
        val flow = EarnFmConsentFlow(sdk).also { it.initialize() }
        flow.grantAndStart(ConsentGrant(dephinText))
        assertTrue(flow.revokeAndStop(mapOf("vertal_device" to "andr-1"), "texto padrão"))
        assertEquals(listOf("initialize", "storeConsent:grant", "startSdk", "stopSdk", "storeConsent:revoke"), sdk.calls)
        assertEquals(dephinText, sdk.stored.last()[0])
        // Sem grant antes: usa o texto padrão.
        val other = FakeFleet()
        EarnFmConsentFlow(other).also { it.initialize() }.revokeAndStop(emptyMap(), "texto padrão")
        assertEquals("texto padrão", other.stored.last()[0])
    }

    @Test fun metadataJsonEscapa() {
        assertEquals("{\"a\":\"x\\\"y\\n\",\"b\":null}", EarnFmConsentFlow.metadataJson(mapOf("a" to "x\"y\n", "b" to null)))
    }
}

package dev.vertal.node.sdk

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class MapKv : KeyValue {
    val data = mutableMapOf<String, String>()
    override fun getString(key: String): String? = data[key]
    override fun putString(key: String, value: String?) { if (value == null) data.remove(key) else data[key] = value }
}

/** Gateway falso do Dephin (rotas de vertal-ai-grid gateway/src/consent). */
private class FakeGateway {
    var online = true
    var textVersionNow = "2026-12-25"
    var last: JSONObject? = null
    val posts = mutableListOf<JSONObject>()
    val http = DephinHttp { method, url, body ->
        if (!online) return@DephinHttp null
        val path = url.removePrefix(GW)
        when {
            path == "/v1/share-consent/partners" -> JSONObject()
                .put("version", "2026-12-25").put("text_version", textVersionNow).put("scope", "bandwidth")
                .put("text", JSONObject()
                    .put("pt", JSONObject().put("label", LABEL).put("detail", DETAIL).put("partners", "Ver parceiros"))
                    .put("en", JSONObject().put("label", "Share my internet with Dephin and partners (optional)").put("detail", "Part of...")))
                .toString()
            path.startsWith("/v1/share-consent/status?subject=vd_") -> {
                val l = last
                val granted = l != null && l.getString("action") == "grant"
                JSONObject().put("granted", granted).put("needs_reconsent", !granted)
                    .put("partners_version", if (l != null) "2026-12-25" else JSONObject.NULL)
                    .put("text_version", l?.getString("text_version") ?: JSONObject.NULL)
                    .toString()
            }
            path == "/v1/share-consent" && method == "POST" -> {
                val b = JSONObject(body!!)
                posts += b
                last = b
                JSONObject().put("ref", "vc_" + posts.size.toString().padStart(24, 'r')).put("action", b.getString("action")).toString()
            }
            else -> null
        }
    }

    companion object {
        const val GW = "https://gw.example"
        const val LABEL = "Compartilhar minha internet com o Dephin e parceiros (opcional)"
        const val DETAIL = "Parte da internet que você não usa passa a ser usada por empresas parceiras."
    }
}

class DephinConsentTest {
    private fun consent(gw: FakeGateway, kv: MapKv = MapKv()) =
        DephinConsent(FakeGateway.GW, kv, "pt", gw.http) { "vd_" + "a".repeat(36) }

    @Test fun soHttps() {
        val r = runCatching { DephinConsent("http://gw.example", MapKv(), "pt", FakeGateway().http) }
        assertTrue(r.isFailure)
    }

    @Test fun aceiteGravadoDevolveOTextoExatoDoGateway() {
        val gw = FakeGateway()
        val d = consent(gw)
        assertNull(d.grantedText()) // sem aceite
        assertTrue(d.recordGrant())
        val body = gw.posts.single()
        assertEquals("vertalnode", body.getString("app"))
        assertEquals("app", body.getString("source"))
        assertEquals("grant", body.getString("action"))
        assertEquals("pt", body.getString("lang"))
        assertEquals("2026-12-25", body.getString("text_version"))
        val g = d.grantedText()
        assertNotNull(g)
        assertEquals("${FakeGateway.LABEL}\n${FakeGateway.DETAIL}", g!!.text)
        assertEquals("dephin", g.metadata["consent"])
        assertEquals("2026-12-25", g.metadata["dephin_text_version"])
        assertEquals("pt", g.metadata["dephin_lang"])
    }

    @Test fun revogadoNoGatewayNaoDaTextoEMarcaRevogado() {
        val gw = FakeGateway()
        val d = consent(gw)
        d.recordGrant()
        gw.last = JSONObject().put("action", "revoke").put("text_version", "")
        assertTrue(d.checkRevoked())
        assertFalse(d.granted())
        assertNull(d.grantedText())
    }

    @Test fun versaoDoTextoTrocadaOuSemRedeNaoDaTexto() {
        val gw = FakeGateway()
        val d = consent(gw)
        d.recordGrant()
        gw.textVersionNow = "2027-01-10"
        assertNull(d.grantedText())
        gw.textVersionNow = "2026-12-25"
        gw.online = false
        assertNull(d.grantedText())
        assertFalse(d.checkRevoked()) // sem rede, nada muda
        assertTrue(d.granted())
    }

    @Test fun desligarRevogaENoOfflineReenvia() {
        val gw = FakeGateway()
        val kv = MapKv()
        val d = consent(gw, kv)
        d.recordGrant()
        gw.online = false
        assertFalse(d.revoke())
        assertEquals("1", kv.data[DephinConsent.K_REVOKE_PENDING])
        gw.online = true
        d.flushPendingRevoke()
        assertNull(kv.data[DephinConsent.K_REVOKE_PENDING])
        assertEquals("revoke", gw.posts.last().getString("action"))
    }

    @Test fun telaUsaOTextoDoGatewayComBotoesDeUmToque() {
        val gw = FakeGateway()
        val d = consent(gw)
        val p = d.partners()!!
        val sc = d.screen(p)!!
        assertEquals(FakeGateway.LABEL, sc.label)
        assertEquals(FakeGateway.DETAIL, sc.detail)
        assertEquals("Aceitar e ativar", sc.accept) // gateway antigo sem botões: mesmas palavras do gateway novo
        assertEquals("Agora não", sc.later)
        assertEquals("${FakeGateway.LABEL}\n${FakeGateway.DETAIL}", sc.full)
    }

    @Test fun primeiraAberturaPerguntaUmaVez() {
        val gw = FakeGateway()
        val kv = MapKv()
        val d = consent(gw, kv)
        assertTrue(d.shouldAskOnOpen()) // nunca decidiu
        val p = d.partners()!!
        d.dismiss(p.textVersion) // "Agora não"
        assertFalse(d.shouldAskOnOpen())
        // texto novo no gateway: pergunta de novo uma vez
        gw.textVersionNow = "2027-01-10"
        d.partners()
        assertTrue(d.shouldAskOnOpen())
        // aceitou: nunca mais pergunta
        assertTrue(d.recordGrant())
        assertFalse(d.shouldAskOnOpen())
        // a pessoa desligou: não pergunta sozinho
        d.revoke()
        assertFalse(d.shouldAskOnOpen())
    }

    @Test fun revogacaoPeloGatewayPerguntaDeNovo() {
        val gw = FakeGateway()
        val d = consent(gw)
        d.recordGrant()
        gw.last = JSONObject().put("action", "revoke").put("text_version", "")
        assertTrue(d.checkRevoked())
        assertTrue(d.shouldAskOnOpen())
    }

    @Test fun escopo() {
        assertTrue(DephinConsent.covers("bandwidth", "bandwidth"))
        assertFalse(DephinConsent.covers("bandwidth", "bandwidth,storage"))
        assertFalse(DephinConsent.covers(null, "bandwidth"))
        assertEquals("pt", DephinConsent.gatewayLang("pt"))
        assertEquals("en", DephinConsent.gatewayLang("fr"))
    }
}

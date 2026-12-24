package dev.vertal.node.sdk

import android.content.Context
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

/**
 * Texto de consentimento da EarnFM, lido de assets/earnfm-consent.json (o mesmo arquivo do desktop:
 * native/node-sdks/consent/earnfm-consent.json, ligado como pasta de assets do flavor no Gradle).
 * `full` é exatamente o que a tela mostra (título, parágrafos e os dois botões) e é o que vai para a
 * EarnFM; montado igual ao desktop (adapters/earnfm.js → consentText), para o hash bater.
 */
data class EarnFmConsentText(
    val lang: String,
    val version: String,
    val title: String,
    val body: List<String>,
    val accept: String,
    val decline: String,
) {
    val full: String = "$title\n\n${body.joinToString("\n\n")}\n\n[$accept] [$decline]"
    val hash: String = MessageDigest.getInstance("SHA-256")
        .digest(full.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    companion object {
        const val ASSET = "earnfm-consent.json"

        fun pickLocale(locale: Locale = Locale.getDefault()): String =
            if (locale.language.lowercase() == "pt") "pt-BR" else "en"

        fun parse(json: String, lang: String): EarnFmConsentText {
            val root = JSONObject(json)
            val t = root.getJSONObject("texts").getJSONObject(lang)
            val body = t.getJSONArray("body").let { arr -> List(arr.length()) { arr.getString(it) } }
            return EarnFmConsentText(
                lang = lang,
                version = root.getString("version"),
                title = t.getString("title"),
                body = body,
                accept = t.getString("accept"),
                decline = t.getString("decline"),
            )
        }

        fun load(context: Context, locale: Locale = Locale.getDefault()): EarnFmConsentText {
            val json = context.assets.open(ASSET).bufferedReader(Charsets.UTF_8).use { it.readText() }
            return parse(json, pickLocale(locale))
        }
    }
}

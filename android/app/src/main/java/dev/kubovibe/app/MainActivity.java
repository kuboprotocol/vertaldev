package dev.kubovibe.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;

/**
 * App nativo do Vertal Dev (Capacitor, appId dev.kubovibe.app).
 *
 * Vertal Node embutido: com o build ligado (-PVERTAL_NODE_EMBEDDED_SDK=1), registra o plugin
 * "VertalNode" (native/node-sdks/capacitor) para o painel de recompensas ativar o compartilhamento
 * dentro do próprio app (tela de consentimento da Cash Raven + serviço com notificação fixa).
 * Desligado (padrão), o plugin nem entra no APK. Reflexão: compila nos dois casos.
 *
 * Vertal Linux: ponte "VertalLinux" (Linux Alpine via proot dentro do app) para o modo Local da tela /linux.
 * Só responde à página do próprio app; o servidor decide quem pode usar (flag VERTAL_LINUX_AGENT_*).
 */
public class MainActivity extends BridgeActivity {
    @Override
    @SuppressWarnings("unchecked")
    public void onCreate(Bundle savedInstanceState) {
        if (BuildConfig.VERTAL_NODE_EMBEDDED) {
            try {
                registerPlugin((Class<? extends Plugin>) Class.forName("dev.vertal.node.capacitor.VertalNodePlugin"));
            } catch (Throwable ignored) {
                // plugin ausente: o painel cai no fluxo do app separado
            }
        }
        super.onCreate(savedInstanceState);
        try {
            getBridge().getWebView().addJavascriptInterface(new VertalLinux(this, getBridge().getWebView()), "VertalLinux");
        } catch (Throwable ignored) {
            // sem a ponte, a tela /linux mostra só o modo Nuvem
        }
    }
}

package dev.vertal.node.capacitor;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import io.cashraven.sdk.CashRaven;
import io.cashraven.sdk.CashRavenService;
import io.cashraven.sdk.CrAuthState;
import io.cashraven.sdk.CrAuthStatus;
import java.util.UUID;

/**
 * Cliente único do Cash Raven SDK no app Capacitor (modo SDK-managed).
 * Regras: consentimento só pela tela DO SDK (nunca chamamos optIn()); opt-out sempre disponível;
 * nada inicia sem consentimento; "pausado pelo usuário" não religa sozinho.
 */
final class VertalNodeCore {
    private static final String TAG = "VertalNode";
    private static final String PREFS = "vertal_node_capacitor";
    private static final String KEY_DEVICE_ID = "device_id";
    private static final String KEY_USER_PAUSED = "user_paused";
    private static final String KEY_LIMIT_PAUSED = "limit_paused";

    /**
     * Android 15+ com targetSdk 35+ (o app Vertal Dev usa 36): serviço em primeiro plano do tipo dataSync
     * tem limite de 6 h a cada 24 h; passou disso, o sistema chama Service.onTimeout() e, se o serviço não
     * parar, o app cai. O CashRavenService (4.1.4 e 4.2.0) não trata onTimeout. Então paramos antes
     * (5 h 50 min) e marcamos "pausado pelo limite"; ao abrir o app (o limite zera quando o app vai para
     * o primeiro plano) retomamos sozinhos.
     */
    private static final long FGS_GUARD_MS = (5L * 60L + 50L) * 60L * 1000L;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Context guardContext;
    private static final Runnable GUARD = () -> {
        Context c = guardContext;
        if (c == null) return;
        prefs(c).edit().putBoolean(KEY_LIMIT_PAUSED, true).apply();
        try {
            CashRavenService.stop(c);
        } catch (Throwable t) {
            Log.w(TAG, "parada pelo limite de 6 h falhou", t);
        }
    };

    private static CashRaven client;
    private static String unavailableReason;

    private VertalNodeCore() {}

    /** Cria o cliente uma vez (ContentProvider / plugin). Nunca lança. */
    static synchronized CashRaven init(Context context) {
        if (client != null || unavailableReason != null) return client;
        Context app = context.getApplicationContext();
        String key = BuildConfig.CASHRAVEN_API_KEY;
        if (key == null || key.trim().isEmpty()) {
            unavailableReason = "api_key_missing";
            Log.w(TAG, "CASHRAVEN_API_KEY_ANDROID ausente no build: Vertal Node desligado.");
            return null;
        }
        try {
            CashRaven cr = CashRaven.createManaged(app, key.trim(), deviceId(app)); // começa OPTED-OUT
            CashRavenService.configure(cr, new CashRavenService.Config(R.drawable.ic_vertal_node_notification, launchActivity(app)));
            client = cr;
        } catch (Throwable t) {
            unavailableReason = "sdk_init_failed";
            Log.e(TAG, "init do Cash Raven SDK falhou", t);
        }
        return client;
    }

    static String unavailableReason() {
        return unavailableReason;
    }

    static String deviceId(Context context) {
        SharedPreferences p = prefs(context);
        String id = p.getString(KEY_DEVICE_ID, null);
        if (id == null) {
            id = "cap-" + UUID.randomUUID();
            p.edit().putString(KEY_DEVICE_ID, id).apply();
        }
        return id;
    }

    static boolean isPaused(Context context) {
        return prefs(context).getBoolean(KEY_USER_PAUSED, false);
    }

    static boolean isLimitPaused(Context context) {
        return prefs(context).getBoolean(KEY_LIMIT_PAUSED, false);
    }

    /** O SDK guardou um "não" (Recusar na tela do parceiro ou opt-out). */
    static boolean consentDeclined() {
        try {
            return client != null && client.hasConsentDecision() && !client.isOptedIn();
        } catch (Throwable t) {
            return false;
        }
    }

    /** "auth_rejected:<código>" quando o backend recusou a chave do app; null fora disso. */
    static String diagnostic() {
        if (client == null) return null;
        try {
            CrAuthStatus a = client.authStatus();
            return a.getState() == CrAuthState.REJECTED ? "auth_rejected:" + a.getCode() : null;
        } catch (Throwable t) {
            return null;
        }
    }

    private static void armTimeoutGuard(Context context) {
        MAIN.removeCallbacks(GUARD);
        if (Build.VERSION.SDK_INT < 35 || context.getApplicationInfo().targetSdkVersion < 35) return;
        guardContext = context.getApplicationContext();
        MAIN.postDelayed(GUARD, FGS_GUARD_MS);
    }

    private static void disarmTimeoutGuard() {
        MAIN.removeCallbacks(GUARD);
    }

    static boolean isOptedIn() {
        return client != null && client.isOptedIn();
    }

    static boolean isRunning() {
        return client != null && client.isRunning();
    }

    /** Só com consentimento. Retorna false se o Android recusar o serviço (ex.: app em segundo plano). */
    static boolean startAfterConsent(Context context) {
        if (client == null || !client.isOptedIn()) return false;
        prefs(context).edit().putBoolean(KEY_USER_PAUSED, false).putBoolean(KEY_LIMIT_PAUSED, false).apply();
        try {
            CashRavenService.start(context.getApplicationContext()); // idempotente
            client.setStartOnBoot(context.getApplicationContext(), true);
            armTimeoutGuard(context);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "start do serviço falhou", t);
            return false;
        }
    }

    /** Retoma na abertura do app se o usuário aceitou e não pausou. Nunca pede consentimento. */
    static void resumeIfConsented(Context context) {
        if (client == null || !client.isOptedIn() || isPaused(context) || client.isRunning()) return;
        try {
            prefs(context).edit().putBoolean(KEY_LIMIT_PAUSED, false).apply();
            CashRavenService.start(context.getApplicationContext());
            armTimeoutGuard(context);
        } catch (Throwable t) {
            Log.w(TAG, "retomar falhou", t);
        }
    }

    static void pause(Context context) {
        disarmTimeoutGuard();
        prefs(context).edit().putBoolean(KEY_USER_PAUSED, true).apply();
        if (client == null) return;
        try {
            CashRavenService.stop(context.getApplicationContext());
        } catch (Throwable t) {
            Log.w(TAG, "pausar falhou", t);
        }
    }

    static void optOut(Context context) {
        disarmTimeoutGuard();
        prefs(context).edit().putBoolean(KEY_USER_PAUSED, true).apply();
        if (client == null) return;
        try {
            client.setStartOnBoot(context.getApplicationContext(), false);
            client.optOut(); // retira o consentimento no SDK
            CashRavenService.stop(context.getApplicationContext());
        } catch (Throwable t) {
            Log.w(TAG, "opt-out falhou", t);
        }
    }

    static CashRaven client() {
        return client;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Tocar na notificação abre o app. */
    private static Class<? extends Activity> launchActivity(Context app) {
        try {
            Intent i = app.getPackageManager().getLaunchIntentForPackage(app.getPackageName());
            if (i != null && i.getComponent() != null) {
                return Class.forName(i.getComponent().getClassName()).asSubclass(Activity.class);
            }
        } catch (Throwable ignored) {
            // sem activity de lançamento: a notificação só não abre nada
        }
        return null;
    }
}

// Publicar jogo · Android (APK + AAB) sem Gradle e sem baixar dependências do Maven.
// Um app mínimo (uma Activity com WebView) serve o jogo de dentro do APK em https://appassets.androidplatform.net/
// (origem https: o fetch, os módulos e os serviços online do jogo funcionam como na web). Ferramentas: as do Android SDK
// que já vêm no runner do GitHub (build-tools: aapt2, d8, zipalign, apksigner; platforms/android-N/android.jar) e o JDK.
//   APK: assinado com uma chave de DEPURAÇÃO gerada na hora (instala direto no celular; não serve para a Play Store).
//   AAB: sem assinatura (o criador assina com a própria chave de upload no Play Console). Nada é enviado para a Play.
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

export const ANDROID_MIN_SDK = 24
export const ANDROID_TARGET_SDK = 34
export const BUNDLETOOL_URL = 'https://github.com/google/bundletool/releases/download/1.17.2/bundletool-all-1.17.2.jar'

/** "The Old Man with the Big Sack" → "dev.vertal.games.theoldmanwiththebigsack" (válido como package Java/Android). */
export function androidPackageName(title, id = '', kind = 'game') {
  let base = String(title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40)
  if (!base) base = 'game'
  if (!/^[a-z]/.test(base)) base = `g${base}`
  const suffix = String(id).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)
  return `dev.vertal.${kind === 'app' ? 'apps' : 'games'}.${base}${suffix ? `.g${suffix}` : ''}`
}

/** versionCode Android (inteiro crescente) a partir da versão "202612091648" → minutos desde 2020 (cabe em int32). */
export function androidVersionCode(version) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(version ?? ''))
  if (!m) return 1
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  return Math.max(1, Math.floor((t - Date.UTC(2020, 0, 1)) / 60000))
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, "\\'")

export function androidManifest({ pkg, title, versionCode, versionName, kind = 'game' }) {
  // Fase 7 (absorção): app comum do Vibe Code → gira com o aparelho, barra de status visível; jogo → paisagem em tela cheia
  const app = kind === 'app'
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${pkg}" android:versionCode="${versionCode}" android:versionName="${xml(versionName)}">
  <uses-sdk android:minSdkVersion="${ANDROID_MIN_SDK}" android:targetSdkVersion="${ANDROID_TARGET_SDK}" />
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-feature android:glEsVersion="0x00030000" android:required="false" />
  <application android:label="${xml(title)}" android:hardwareAccelerated="true" android:allowBackup="true" android:theme="${app ? '@android:style/Theme.DeviceDefault.Light.NoActionBar' : '@android:style/Theme.Black.NoTitleBar.Fullscreen'}">
    <activity android:name=".MainActivity" android:exported="true" android:screenOrientation="${app ? 'unspecified' : 'sensorLandscape'}"
      android:configChanges="orientation|screenSize|screenLayout|keyboard|keyboardHidden|navigation|uiMode|smallestScreenSize"
      android:launchMode="singleTask">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`
}

export function mainActivity(pkg, kind = 'game') {
  const app = kind === 'app'
  return `package ${pkg};

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Vertal Game Kit · Android: the game runs from the APK's assets/game/ under an https origin. */
public class MainActivity extends Activity {
  static final String HOST = "https://appassets.androidplatform.net/";
  private WebView web;

  static String mime(String p) {
    String s = p.toLowerCase();
    if (s.endsWith(".html") || s.endsWith(".htm")) return "text/html";
    if (s.endsWith(".js") || s.endsWith(".mjs")) return "text/javascript";
    if (s.endsWith(".css")) return "text/css";
    if (s.endsWith(".json") || s.endsWith(".gltf")) return "application/json";
    if (s.endsWith(".glb") || s.endsWith(".bin") || s.endsWith(".hdr")) return "application/octet-stream";
    if (s.endsWith(".png")) return "image/png";
    if (s.endsWith(".jpg") || s.endsWith(".jpeg")) return "image/jpeg";
    if (s.endsWith(".webp")) return "image/webp";
    if (s.endsWith(".svg")) return "image/svg+xml";
    if (s.endsWith(".mp3")) return "audio/mpeg";
    if (s.endsWith(".ogg")) return "audio/ogg";
    if (s.endsWith(".wav")) return "audio/wav";
    if (s.endsWith(".woff2")) return "font/woff2";
    if (s.endsWith(".md") || s.endsWith(".txt")) return "text/plain";
    return "application/octet-stream";
  }

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    ${app ? '/* app: barra de status visível, tela apaga normalmente */' : 'getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);'}
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setUserAgentString(s.getUserAgentString() + "${app ? ' VertalApp/Android' : ' VertalGameKit/Android'}");
    web.setWebChromeClient(new WebChromeClient());
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        String u = r.getUrl().toString();
        if (!u.startsWith(HOST)) return null;
        String p = r.getUrl().getPath();
        if (p == null || p.length() < 2) p = "/index.html";
        try {
          InputStream in = getAssets().open("game" + p);
          String m = mime(p);
          WebResourceResponse res = new WebResourceResponse(m, m.startsWith("text/") || m.endsWith("json") ? "utf-8" : null, in);
          Map<String, String> h = new HashMap<String, String>();
          h.put("Access-Control-Allow-Origin", "*");
          h.put("Cache-Control", "no-cache");
          res.setResponseHeaders(h);
          return res;
        } catch (Exception e) {
          return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        if (r.getUrl().toString().startsWith(HOST)) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* no browser */ }
        return true;
      }
    });
    setContentView(web);
    ${app ? '' : 'immersive();'}
    if (state != null) web.restoreState(state); else web.loadUrl(HOST + "${app ? 'index.html' : 'index.html?mobile=1'}");
  }

  private void immersive() {
    if (Build.VERSION.SDK_INT >= 19) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
      | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
      | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
  }
  @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); ${app ? '' : 'if (f) immersive();'} }
  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
${app ? `  /** Back = the app's own history (SPA routes), then leaves the app like any Android app. */
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }` : `  /** Back = the game's pause menu (Escape); the system back gesture never kills the story by accident. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape'}));window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape'}));", null);
  }`}
  @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }
}
`
}

function sh(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...(opts.env ?? {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out = (out + d).slice(-60_000) })
    p.stderr.on('data', (d) => { out = (out + d).slice(-60_000) })
    p.on('close', (code) => resolve({ code, out }))
    p.on('error', (e) => resolve({ code: -1, out: out + String(e) }))
  })
}
async function must(cmd, args, opts) {
  const r = await sh(cmd, args, opts)
  if (r.code !== 0) throw new Error(`${cmd.split('/').pop()} falhou (${r.code}): ${r.out.slice(-600)}`)
  return r.out
}
const verNum = (s) => s.split(/[^0-9]+/).filter(Boolean).map(Number)
const newest = (dirs) => dirs.sort((a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d } return 0 }).pop()

/** Acha build-tools / android.jar / JDK (env explícito primeiro; senão o SDK do runner em $ANDROID_HOME). */
export function findAndroidTools(env = process.env) {
  const home = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || '/usr/local/lib/android/sdk'
  let bt = env.VGK_ANDROID_BUILD_TOOLS
  if (!bt && existsSync(join(home, 'build-tools'))) { const v = newest(readdirSync(join(home, 'build-tools')).filter((d) => existsSync(join(home, 'build-tools', d, 'aapt2')))); if (v) bt = join(home, 'build-tools', v) }
  let jar = env.VGK_ANDROID_JAR
  if (!jar && existsSync(join(home, 'platforms'))) { const v = newest(readdirSync(join(home, 'platforms')).filter((d) => /^android-\d+$/.test(d) && existsSync(join(home, 'platforms', d, 'android.jar')))); if (v) jar = join(home, 'platforms', v, 'android.jar') }
  const java = env.VGK_JAVA_HOME || env.JAVA_HOME_17_X64 || env.JAVA_HOME || ''
  const bin = (n) => (java ? join(java, 'bin', n) : n)
  if (!bt || !jar) throw new Error('android_sdk_missing')
  return { aapt2: join(bt, 'aapt2'), d8: join(bt, 'd8'), zipalign: join(bt, 'zipalign'), apksigner: join(bt, 'apksigner'), jar, javac: bin('javac'), keytool: bin('keytool'), java: bin('java'), javaHome: java }
}

async function download(url, dest) {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`)
  await pipeline(Readable.fromWeb(r.body), createWriteStream(dest))
}

/**
 * Monta o APK (debug) e o AAB (sem assinatura) do jogo em gameDir (pasta com index.html).
 * Devolve { apk, aab|null, pkg, versionCode }. O AAB é melhor-esforço: se o bundletool falhar, sai só o APK.
 */
export async function buildAndroid({ gameDir, work, title, exe, id = '', version = '', log = () => {}, kind = 'game' }) {
  const t = findAndroidTools()
  const env = t.javaHome ? { JAVA_HOME: t.javaHome, PATH: `${join(t.javaHome, 'bin')}:${process.env.PATH}` } : {}
  const dir = join(work, 'android'); rmSync(dir, { recursive: true, force: true })
  const pkg = androidPackageName(title, id, kind), versionCode = androidVersionCode(version)
  const src = join(dir, 'src', ...pkg.split('.')); mkdirSync(src, { recursive: true })
  writeFileSync(join(dir, 'AndroidManifest.xml'), androidManifest({ pkg, title, versionCode, versionName: String(version || '1.0'), kind }))
  writeFileSync(join(src, 'MainActivity.java'), mainActivity(pkg, kind))
  const assets = join(dir, 'assets'); mkdirSync(assets, { recursive: true }); cpSync(gameDir, join(assets, 'game'), { recursive: true })
  log(`Android · ${pkg} · versionCode ${versionCode} · ${kind === 'app' ? 'app' : 'jogo'}`)
  mkdirSync(join(dir, 'classes'), { recursive: true })
  await must(t.javac, ['-nowarn', '-source', '8', '-target', '8', '-bootclasspath', t.jar, '-d', join(dir, 'classes'), join(src, 'MainActivity.java')], { env })
  const classFiles = []; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.class')) classFiles.push(p) } }; walk(join(dir, 'classes'))
  mkdirSync(join(dir, 'dex'), { recursive: true })
  await must(t.d8, ['--release', '--min-api', String(ANDROID_MIN_SDK), '--lib', t.jar, '--output', join(dir, 'dex'), ...classFiles], { env })
  const link = (out, proto) => must(t.aapt2, ['link', ...(proto ? ['--proto-format'] : []), '-o', out, '--manifest', join(dir, 'AndroidManifest.xml'), '-I', t.jar,
    '--min-sdk-version', String(ANDROID_MIN_SDK), '--target-sdk-version', String(ANDROID_TARGET_SDK), '--version-code', String(versionCode), '-A', assets, '-0', 'mp3', '-0', 'jpg', '-0', 'png', '-0', 'glb', '-0', 'hdr'], { env })
  // APK
  const base = join(dir, 'base.apk'); await link(base, false)
  await must('zip', ['-q', '-j', '-0', base, join(dir, 'dex', 'classes.dex')])
  const aligned = join(dir, 'aligned.apk'); await must(t.zipalign, ['-p', '-f', '4', base, aligned], { env })
  const ks = join(dir, 'debug.keystore')
  await must(t.keytool, ['-genkeypair', '-keystore', ks, '-storepass', 'android', '-keypass', 'android', '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Android Debug,O=Android,C=US'], { env })
  const apk = join(work, `${exe.toLowerCase()}-android-debug.apk`)
  await must(t.apksigner, ['sign', '--ks', ks, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey', '--out', apk, aligned], { env })
  await must(t.apksigner, ['verify', apk], { env })
  // AAB (sem assinatura) — melhor-esforço
  let aab = null
  try {
    const proto = join(dir, 'proto.apk'); await link(proto, true)
    const mod = join(dir, 'module'); mkdirSync(mod, { recursive: true })
    await must('unzip', ['-q', proto, '-d', mod])
    mkdirSync(join(mod, 'manifest'), { recursive: true }); mkdirSync(join(mod, 'dex'), { recursive: true })
    await must('mv', [join(mod, 'AndroidManifest.xml'), join(mod, 'manifest', 'AndroidManifest.xml')])
    cpSync(join(dir, 'dex', 'classes.dex'), join(mod, 'dex', 'classes.dex'))
    const zip = join(dir, 'base.zip'); await must('zip', ['-q', '-r', '-0', zip, '.'], { cwd: mod })
    const bt = join(dir, 'bundletool.jar'); await download(process.env.VGK_BUNDLETOOL_URL || BUNDLETOOL_URL, bt)
    const out = join(work, `${exe.toLowerCase()}-android-unsigned.aab`)
    await must(t.java, ['-jar', bt, 'build-bundle', `--modules=${zip}`, `--output=${out}`, '--overwrite'], { env })
    aab = out
  } catch (e) { log(`AAB não saiu (segue só o APK): ${String(e?.message ?? e).slice(0, 200)}`) }
  return { apk, aab, pkg, versionCode }
}

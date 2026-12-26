package dev.kubovibe.app;

import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.system.Os;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.GZIPInputStream;

/**
 * Vertal Linux · Linux no celular (modo "Local"). Ponte "VertalLinux" para a tela /linux do app Vertal Dev:
 *  - Alpine Linux (minirootfs, ~4 MB, baixado uma vez e conferido por SHA-256) dentro da pasta do app;
 *  - proot (binários do Termux, GPL-2.0, em jniLibs: libproot.so + loader) roda os comandos como "root" falso, sem root de verdade;
 *  - cada projeto tem a pasta /root/projects/&lt;id&gt; (os arquivos ficam no celular);
 *  - a rede é a do celular: alcança a internet e a rede de casa (roteador, TV), só para as coisas da própria pessoa.
 * Só responde quando a página aberta é a do próprio app (https://localhost, bundle local do Capacitor) ou vertal.dev.
 * O cérebro (agente) roda no servidor do Vertal (função vertal-linux) e cobra créditos lá. Portado do LOUCA (LoucaLinux.java, a2ea2f6).
 */
public class VertalLinux {
    static final String ROOTFS_VERSION = "alpine-3.25.0";
    private static final String[] HOSTS = { "localhost", "vertal.dev", "www.vertal.dev" };
    private static final int MAX_OUT = 24000;

    private final Context ctx;
    private final WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private volatile boolean installing = false;

    public VertalLinux(Context ctx, WebView web) {
        this.ctx = ctx.getApplicationContext();
        this.web = web;
    }

    // ── ponte ──────────────────────────────────────────────────────────────────────────────────────────────
    @JavascriptInterface
    public String version() { return "1.2"; }

    @JavascriptInterface
    public void call(final String id, final String method, final String argsJson) {
        if (id == null || !id.matches("[a-z0-9]{1,20}")) return;
        pool.execute(() -> {
            JSONObject out;
            try {
                if (!fromVertal()) throw new SecurityException("origin");
                JSONObject a = new JSONObject(argsJson == null ? "{}" : argsJson);
                switch (method) {
                    case "status": out = status(); break;
                    case "install": out = install(); break;
                    case "exec": out = exec(project(a), a.optString("cmd", ""), a.optLong("timeoutMs", 120000)); break;
                    case "write": out = write(project(a), a.optString("path"), a.optString("b64")); break;
                    case "read": out = read(project(a), a.optString("path")); break;
                    case "deleteProject": out = deleteProject(project(a)); break;
                    default: out = err("unknown_method");
                }
            } catch (SecurityException e) {
                out = err("forbidden");
            } catch (Exception e) {
                out = err(e.getClass().getSimpleName() + ": " + (e.getMessage() == null ? "" : e.getMessage()));
            }
            final String json = out.toString();
            web.post(() -> web.evaluateJavascript("window.__vertalLinux&&window.__vertalLinux(" + JSONObject.quote(id) + "," + JSONObject.quote(json) + ")", null));
        });
    }

    private boolean fromVertal() throws InterruptedException {
        final AtomicReference<String> url = new AtomicReference<>("");
        final CountDownLatch l = new CountDownLatch(1);
        web.post(() -> { try { url.set(web.getUrl()); } finally { l.countDown(); } });
        l.await(3, TimeUnit.SECONDS);
        try {
            Uri u = Uri.parse(url.get() == null ? "" : url.get());
            if (!"https".equals(u.getScheme())) return false;
            // Só na tela /linux: o app mostra prévias de apps gerados em iframes em outras telas, e a ponte
            // aparece em todos os frames; fora de /linux nenhuma página (nem iframe) consegue usar o Linux.
            String path = u.getPath() == null ? "" : u.getPath();
            if (!(path.equals("/linux") || path.startsWith("/linux/"))) return false;
            for (String h : HOSTS) if (h.equals(u.getHost())) return true;
            return false;
        } catch (Exception e) { return false; }
    }

    private static JSONObject err(String e) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false); o.put("error", e); } catch (Exception ignored) { }
        return o;
    }

    // ── pastas ─────────────────────────────────────────────────────────────────────────────────────────────
    private File base() { return new File(ctx.getFilesDir(), "linux"); }
    private File rootfs() { return new File(base(), "rootfs"); }
    private File tmp() { File t = new File(base(), "tmp"); t.mkdirs(); return t; }
    private boolean installed() { return new File(rootfs(), "bin/busybox").exists() && new File(base(), ".ok-" + ROOTFS_VERSION).exists(); }

    private String project(JSONObject a) {
        String p = a.optString("project", "");
        if (!p.matches("[0-9a-f-]{36}")) throw new IllegalArgumentException("bad_project");
        return p;
    }
    private File projectDir(String p) {
        File d = new File(rootfs(), "root/projects/" + p);
        d.mkdirs();
        return d;
    }
    private File inside(String p, String rel) throws IOException {
        if (rel == null || rel.isEmpty() || rel.startsWith("/") || rel.contains("..") || rel.length() > 300) throw new IllegalArgumentException("bad_path");
        File dir = projectDir(p).getCanonicalFile();
        File f = new File(dir, rel).getCanonicalFile();
        if (!f.getPath().startsWith(dir.getPath() + File.separator)) throw new IllegalArgumentException("bad_path");
        return f;
    }

    private static String abi() {
        String[] a = Build.SUPPORTED_ABIS;
        return a != null && a.length > 0 ? a[0] : "unknown";
    }
    private static boolean abiOk() {
        String a = abi();
        return a.startsWith("arm64") || a.startsWith("x86_64");
    }

    // ── status / instalar ──────────────────────────────────────────────────────────────────────────────────
    private JSONObject status() throws Exception {
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("installed", installed());
        o.put("abi", abi());
        o.put("supported", abiOk());
        o.put("distro", ROOTFS_VERSION);
        o.put("installing", installing);
        return o;
    }

    private synchronized JSONObject install() throws Exception {
        if (!abiOk()) return err("abi_not_supported:" + abi());
        if (installed()) return status();
        installing = true;
        try {
            boolean arm = abi().startsWith("arm64");
            String url = arm
                ? "https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64/alpine-minirootfs-3.25.0-aarch64.tar.gz"
                : "https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/x86_64/alpine-minirootfs-3.25.0-x86_64.tar.gz";
            String sha = arm
                ? "d5b86450b26f7c28fd3a9384615e5b7054d1fb16addcabd8444478598dfb7672"
                : "2ca566adec81d9e0002c2a50366c3a139236bfc9b5763165fd02809613bab568";
            File tgz = new File(ctx.getCacheDir(), "rootfs.tar.gz");
            download(url, tgz);
            if (!sha.equals(sha256(tgz))) { tgz.delete(); return err("checksum_mismatch"); }
            File r = rootfs();
            deleteTree(r);
            r.mkdirs();
            untar(tgz, r);
            tgz.delete();
            writeText(new File(r, "etc/resolv.conf"), "nameserver 1.1.1.1\nnameserver 8.8.8.8\n");
            writeText(new File(r, "etc/hosts"), "127.0.0.1 localhost\n::1 localhost\n");
            writeText(new File(r, "etc/profile.d/vertal.sh"), "export PS1='vertal:\\w\\$ '\nexport LANG=C.UTF-8\n");
            new File(r, "root/projects").mkdirs();
            new File(r, "tmp").mkdirs();
            writeText(new File(base(), ".ok-" + ROOTFS_VERSION), "ok");
            return status();
        } finally {
            installing = false;
        }
    }

    private static void download(String url, File to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        if (c.getResponseCode() != 200) throw new IOException("download_http_" + c.getResponseCode());
        try (InputStream in = new BufferedInputStream(c.getInputStream()); OutputStream out = new FileOutputStream(to)) {
            byte[] b = new byte[65536];
            int n; long total = 0;
            while ((n = in.read(b)) > 0) { out.write(b, 0, n); total += n; if (total > 64L * 1024 * 1024) throw new IOException("download_too_big"); }
        } finally { c.disconnect(); }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) > 0) md.update(b, 0, n);
        }
        StringBuilder s = new StringBuilder();
        for (byte x : md.digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    /** tar.gz simples (ustar/gnu): arquivos, pastas, links simbólicos e físicos. Recusa caminhos fora da raiz. */
    private static void untar(File tgz, File root) throws Exception {
        String rootPath = root.getCanonicalPath();
        try (InputStream in = new BufferedInputStream(new GZIPInputStream(new FileInputStream(tgz)), 65536)) {
            byte[] h = new byte[512];
            String longName = null;
            List<String[]> hardLinks = new ArrayList<>();
            while (true) {
                if (!readFully(in, h)) break;
                boolean empty = true;
                for (byte x : h) if (x != 0) { empty = false; break; }
                if (empty) break;
                String name = str(h, 0, 100);
                String prefix = str(h, 345, 155);
                if (!prefix.isEmpty()) name = prefix + "/" + name;
                if (longName != null) { name = longName; longName = null; }
                long size = octal(h, 124, 12);
                int mode = (int) octal(h, 100, 8);
                char type = (char) h[156];
                String link = str(h, 157, 100);
                if (type == 'L') { byte[] b = readBytes(in, size); longName = new String(b, StandardCharsets.UTF_8).replace("\u0000", ""); skipPad(in, size); continue; }
                while (name.startsWith("./")) name = name.substring(2);
                if (name.isEmpty()) { skip(in, size); skipPad(in, size); continue; }
                File f = new File(root, name);
                if (!f.getCanonicalPath().startsWith(rootPath) && !(type == '2')) { skip(in, size); skipPad(in, size); continue; }
                if (type == '5') { f.mkdirs(); Os.chmod(f.getPath(), mode & 07777 | 0700); }
                else if (type == '2') { if (f.getParentFile() != null) f.getParentFile().mkdirs(); f.delete(); Os.symlink(link, f.getPath()); }
                else if (type == '1') { hardLinks.add(new String[] { link, name }); }
                else if (type == '0' || type == '\u0000' || type == '7') {
                    if (f.getParentFile() != null) f.getParentFile().mkdirs();
                    try (OutputStream out = new FileOutputStream(f)) {
                        byte[] b = new byte[65536]; long left = size;
                        while (left > 0) { int n = in.read(b, 0, (int) Math.min(b.length, left)); if (n < 0) throw new IOException("tar_eof"); out.write(b, 0, n); left -= n; }
                    }
                    Os.chmod(f.getPath(), (mode & 07777) | 0600);
                    skipPad(in, size);
                    continue;
                }
                skip(in, size); skipPad(in, size);
            }
            for (String[] hl : hardLinks) {
                File src = new File(root, hl[0].replaceFirst("^\\./", "")), dst = new File(root, hl[1]);
                if (src.exists()) copy(src, dst);
            }
        }
    }
    private static boolean readFully(InputStream in, byte[] b) throws IOException {
        int off = 0;
        while (off < b.length) { int n = in.read(b, off, b.length - off); if (n < 0) return off > 0 && false; off += n; }
        return true;
    }
    private static byte[] readBytes(InputStream in, long size) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[4096]; long left = size;
        while (left > 0) { int n = in.read(b, 0, (int) Math.min(b.length, left)); if (n < 0) break; o.write(b, 0, n); left -= n; }
        return o.toByteArray();
    }
    private static void skip(InputStream in, long n) throws IOException { while (n > 0) { long s = in.skip(n); if (s <= 0) { if (in.read() < 0) break; s = 1; } n -= s; } }
    private static void skipPad(InputStream in, long size) throws IOException { long pad = (512 - (size % 512)) % 512; skip(in, pad); }
    private static String str(byte[] b, int off, int len) { int e = off; while (e < off + len && b[e] != 0) e++; return new String(b, off, e - off, StandardCharsets.UTF_8); }
    private static long octal(byte[] b, int off, int len) { String s = str(b, off, len).trim(); return s.isEmpty() ? 0 : Long.parseLong(s, 8); }
    private static void copy(File a, File b) throws IOException {
        try (InputStream in = new FileInputStream(a); OutputStream out = new FileOutputStream(b)) { byte[] x = new byte[65536]; int n; while ((n = in.read(x)) > 0) out.write(x, 0, n); }
        b.setExecutable(a.canExecute(), false);
    }
    private static void writeText(File f, String s) throws IOException {
        if (f.getParentFile() != null) f.getParentFile().mkdirs();
        try (OutputStream o = new FileOutputStream(f)) { o.write(s.getBytes(StandardCharsets.UTF_8)); }
    }
    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        try {
            // não segue links simbólicos
            if (android.system.Os.lstat(f.getPath()).st_mode / 0010000 == 012) { f.delete(); return; }
        } catch (Exception ignored) { }
        File[] k = f.listFiles();
        if (k != null) for (File c : k) deleteTree(c);
        f.delete();
    }

    // ── comandos ───────────────────────────────────────────────────────────────────────────────────────────
    private JSONObject exec(String project, String cmd, long timeoutMs) throws Exception {
        if (!installed()) return err("not_installed");
        if (cmd == null || cmd.trim().isEmpty() || cmd.length() > 8000) return err("bad_command");
        long t = Math.max(5000, Math.min(timeoutMs, 300000));
        String lib = ctx.getApplicationInfo().nativeLibraryDir;
        projectDir(project);
        List<String> args = new ArrayList<>();
        args.add(lib + "/libproot.so");
        args.add("--kill-on-exit");
        args.add("--link2symlink");
        args.add("-0");
        args.add("-r"); args.add(rootfs().getAbsolutePath());
        args.add("-b"); args.add("/dev");
        args.add("-b"); args.add("/proc");
        args.add("-b"); args.add("/sys");
        args.add("-w"); args.add("/root/projects/" + project);
        args.add("/usr/bin/env"); args.add("-i");
        args.add("HOME=/root");
        args.add("PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin");
        args.add("TERM=dumb"); args.add("LANG=C.UTF-8"); args.add("TMPDIR=/tmp");
        args.add("/bin/sh"); args.add("-lc"); args.add(cmd);
        ProcessBuilder pb = new ProcessBuilder(args);
        Map<String, String> env = pb.environment();
        env.put("PROOT_LOADER", lib + "/libproot-loader.so");
        if (new File(lib, "libproot-loader32.so").exists()) env.put("PROOT_LOADER_32", lib + "/libproot-loader32.so");
        env.put("PROOT_TMP_DIR", tmp().getAbsolutePath());
        env.put("LD_LIBRARY_PATH", lib);
        Process p = pb.start();
        p.getOutputStream().close();
        StreamReader out = new StreamReader(p.getInputStream()), errS = new StreamReader(p.getErrorStream());
        out.start(); errS.start();
        boolean done = p.waitFor(t, TimeUnit.MILLISECONDS);
        if (!done) p.destroyForcibly();
        out.join(2000); errS.join(2000);
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("code", done ? p.exitValue() : 124);
        o.put("out", out.text());
        o.put("err", errS.text() + (done ? "" : "\n[tempo esgotado: " + (t / 1000) + " s]"));
        return o;
    }

    private static final class StreamReader extends Thread {
        private final InputStream in; private final ByteArrayOutputStream buf = new ByteArrayOutputStream(); private long total = 0;
        StreamReader(InputStream in) { this.in = in; setDaemon(true); }
        @Override public void run() {
            byte[] b = new byte[8192]; int n;
            try { while ((n = in.read(b)) > 0) { total += n; if (buf.size() < MAX_OUT * 2) buf.write(b, 0, Math.min(n, MAX_OUT * 2 - buf.size())); } } catch (IOException ignored) { }
        }
        String text() {
            String s = new String(buf.toByteArray(), StandardCharsets.UTF_8);
            if (s.length() > MAX_OUT) s = s.substring(0, MAX_OUT / 2) + "\n…[cortado]…\n" + s.substring(s.length() - MAX_OUT / 2);
            return s;
        }
    }

    private JSONObject write(String project, String path, String b64) throws Exception {
        if (!installed()) return err("not_installed");
        File f = inside(project, path);
        byte[] data = Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT);
        if (data.length > 2 * 1024 * 1024) return err("too_big");
        if (f.getParentFile() != null) f.getParentFile().mkdirs();
        try (OutputStream o = new FileOutputStream(f)) { o.write(data); }
        JSONObject o = new JSONObject();
        o.put("ok", true); o.put("bytes", data.length);
        return o;
    }

    private JSONObject read(String project, String path) throws Exception {
        File f = inside(project, path);
        if (!f.isFile()) return err("not_found");
        byte[] b = readBytes(new FileInputStream(f), Math.min(f.length(), 20000));
        JSONObject o = new JSONObject();
        o.put("ok", true); o.put("text", new String(b, StandardCharsets.UTF_8));
        return o;
    }

    private JSONObject deleteProject(String project) throws Exception {
        deleteTree(new File(rootfs(), "root/projects/" + project));
        JSONObject o = new JSONObject();
        o.put("ok", true);
        return o;
    }
}

package es.ivan.tvsp;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Actualizar la app desde la propia app (web/js/datos/actualizar.js decide cuándo).
 *
 * Seguridad, en este orden; si algo no cuadra no se instala nada:
 *   1. solo se descarga de las versiones publicadas en el repositorio de la app (ORIGEN);
 *   2. la huella SHA-256 del archivo tiene que ser la que publica GitHub;
 *   3. el APK tiene que ser esta misma app, más nueva y con la misma firma;
 *   4. Android vuelve a comprobar la firma y pregunta antes de instalar.
 * Contesta en window.alActualizar(estado, valor): "bajando" (0-100), "permiso", "instalando" o "error" (texto).
 */
public final class Actualizador extends BroadcastReceiver {

    static final String ORIGEN = "https://github.com/ivannrd12/tv-series-peliculas/releases/download/";
    private static final String ACCION = "es.ivan.tvsp.ACTUALIZAR";
    private static volatile boolean trabajando;

    public Actualizador() { }

    /** ¿Es una dirección de la que se puede descargar? */
    static boolean direccionBuena(String url) {
        return url != null && url.startsWith(ORIGEN) && !url.contains("..") && url.endsWith(".apk");
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    static String huella(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[64 * 1024];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
        }
        return hex(d.digest());
    }

    static void empezar(Context ctx, String json) {
        if (trabajando) return;
        trabajando = true;
        final Context c = ctx.getApplicationContext();
        new Thread(() -> {
            try {
                JSONObject d = new JSONObject(json);
                String url = d.getString("url"), sha = d.getString("sha256").toLowerCase(java.util.Locale.ROOT);
                if (!direccionBuena(url) || !sha.matches("[0-9a-f]{64}")) throw new Exception("La descarga no es de la página oficial de la app");
                File f = new File(c.getCacheDir(), "actualizacion.apk");
                if (!f.exists() || !huella(f).equals(sha)) descargar(url, f, d.optLong("tam"));
                if (!huella(f).equals(sha)) { f.delete(); throw new Exception("El archivo ha llegado dañado. Vuelve a intentarlo"); }
                comprobar(c, f);
                if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) {
                    decir("permiso", "");
                    pedirPermiso(c);
                    return;
                }
                decir("instalando", "");
                instalar(c, f);
            } catch (Exception e) {
                Diagnostico.apuntar("Actualizar: " + e);
                decir("error", e instanceof java.io.IOException ? "Se ha cortado la descarga. ¿Hay internet?" : String.valueOf(e.getMessage()));
            } finally { trabajando = false; }
        }, "actualizar").start();
    }

    private static void descargar(String url, File f, long tam) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();       // (GitHub redirige a su almacén, siempre por https)
        h.setConnectTimeout(15_000); h.setReadTimeout(30_000);
        if (h.getResponseCode() != 200) throw new Exception("GitHub no da el archivo (" + h.getResponseCode() + ")");
        if (tam <= 0) tam = h.getContentLength();
        long hecho = 0; int antes = -1;
        try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(f)) {
            byte[] b = new byte[64 * 1024];
            for (int n; (n = in.read(b)) > 0; ) {
                out.write(b, 0, n); hecho += n;
                int p = tam > 0 ? (int) Math.min(100, hecho * 100 / tam) : 0;
                if (p != antes) { antes = p; decir("bajando", String.valueOf(p)); }
            }
        } finally { h.disconnect(); }
    }

    /** El archivo es esta app, más nueva y firmada por la misma persona. */
    private static void comprobar(Context c, File f) throws Exception {
        PackageManager pm = c.getPackageManager();
        int que = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo nueva = pm.getPackageArchiveInfo(f.getPath(), que), esta = pm.getPackageInfo(c.getPackageName(), que);
        if (nueva == null || !c.getPackageName().equals(nueva.packageName)) { f.delete(); throw new Exception("El archivo descargado no es esta app"); }
        if (nueva.versionCode <= esta.versionCode) throw new Exception("Ya tienes esta versión o una más nueva");
        Set<Signature> a = firmas(nueva), b = firmas(esta);
        // (algunos Android no saben leer la firma de un archivo suelto: entonces lo comprueba el sistema al instalar)
        if (!a.isEmpty() && !a.equals(b)) throw new Exception("Esta app se instaló con otra firma. Instala la nueva a mano una vez, desde la página de descargas");
    }

    private static Set<Signature> firmas(PackageInfo p) {
        Signature[] s = Build.VERSION.SDK_INT >= 28 ? (p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners()) : p.signatures;
        return s == null ? new HashSet<>() : new HashSet<>(Arrays.asList(s));
    }

    /** La primera vez, Android pide permitir que esta app instale (su propia actualización). */
    private static void pedirPermiso(Context c) {
        Uri u = Uri.parse("package:" + c.getPackageName());
        for (Intent i : new Intent[]{new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, u),
                new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES), new Intent(Settings.ACTION_SETTINGS)}) {
            try { c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception siguiente) { /* esa pantalla no está en este aparato */ }
        }
    }

    private static void instalar(Context c, File f) throws Exception {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        p.setSize(f.length());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);   // si Android lo permite, sin preguntar otra vez
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app.apk", 0, f.length())) {
                byte[] b = new byte[64 * 1024];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
                s.fsync(out);
            }
            Intent i = new Intent(c, Actualizador.class).setAction(ACCION);
            int marcas = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);   // Android rellena el resultado
            s.commit(PendingIntent.getBroadcast(c, 91, i, marcas).getIntentSender());
        }
    }

    /** Lo que contesta el instalador de Android. */
    @Override
    public void onReceive(Context c, Intent i) {
        if (!ACCION.equals(i.getAction())) return;
        int r = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (r == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ver = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ver != null) try { c.startActivity(ver.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception e) { r = PackageInstaller.STATUS_FAILURE; }
        }
        if (r == PackageInstaller.STATUS_SUCCESS) return;
        String m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        Diagnostico.apuntar("Actualizar: el instalador contesta " + r + " " + m);
        decir("error", r == PackageInstaller.STATUS_FAILURE_ABORTED ? "No se ha instalado: lo has cancelado"
                : r == PackageInstaller.STATUS_FAILURE_STORAGE ? "No queda sitio en el aparato para instalarla"
                : r == PackageInstaller.STATUS_FAILURE_CONFLICT || r == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ? "Android no deja instalarla encima de esta. Instálala a mano desde la página de descargas"
                : "Android no ha podido instalarla");
    }

    private static void decir(String estado, String valor) {
        MainActivity.ejecutarEnWeb("window.alActualizar && window.alActualizar(" + JSONObject.quote(estado) + "," + JSONObject.quote(valor) + ")");
    }

    /** Al abrir la app: si se acaba de actualizar, fuera el archivo descargado (o el de hace días). */
    static void limpiar(Context c) {
        File f = new File(c.getCacheDir(), "actualizacion.apk");
        if (!f.exists()) return;
        try {
            PackageInfo n = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0), e = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            if (n == null || n.versionCode <= e.versionCode || System.currentTimeMillis() - f.lastModified() > 7 * 86400_000L) f.delete();
        } catch (Exception ignorado) { f.delete(); }
    }
}

package es.ivan.tvsp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Descarga las pelis y capítulos (de una en una), en segundo plano.
 *
 *  - Notificación SILENCIOSA con el progreso (sin sonidos cada pocos segundos).
 *  - Si el servidor corta, sigue por donde iba (pide "desde el byte X") y reintenta
 *    sola, esperando un poco más cada vez. No se rinde mientras haya Wi‑Fi.
 *  - Solo con Wi‑Fi: si no hay, espera a que vuelva.
 *  - Mientras se ve algo en este móvil, se pausa: las cuentas IPTV suelen permitir
 *    una sola conexión y si no, el vídeo no podría abrirse.
 */
public class DescargaServicio extends Service {

    private static final String AGENTE = "VLC/3.0.20 LibVLC/3.0.20";
    private static final int NOTI = 2;

    private static volatile boolean pausaPorVideo, pausaPorGrabacion;
    private static volatile DescargaServicio activo;

    private volatile boolean parar;
    private volatile HttpURLConnection conexion;
    private Thread hilo;
    private SharedPreferences prefs;
    private NotificationManager nm;
    private PowerManager.WakeLock despierto;
    private WifiManager.WifiLock wifi;

    public static void arrancar(Context c) {
        Intent i = new Intent(c, DescargaServicio.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    /** El reproductor avisa: se empieza a ver algo (pausa) o se deja de ver (sigue). */
    public static void pausarPorVideo(Context c, boolean si) {
        pausaPorVideo = si;
        DescargaServicio s = activo;
        if (si && s != null) s.cortarConexion();
    }

    /** Mientras el móvil graba un programa, las descargas esperan (la cuenta solo admite una conexión). */
    public static void pausarPorGrabacion(boolean si) {
        pausaPorGrabacion = si;
        DescargaServicio s = activo;
        if (si && s != null) s.cortarConexion();
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("descargas", MODE_PRIVATE);
        nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel("descargas", "Descargas", NotificationManager.IMPORTANCE_LOW));
        despierto = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tvsp:descarga");
        wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE))
                .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "tvsp:descarga");
        activo = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = notificacion("Preparando descarga…", -1);
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTI, n);
        if (hilo == null || !hilo.isAlive()) {
            hilo = new Thread(this::trabajar, "descargas");
            hilo.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        parar = true;
        cortarConexion();
        soltarCandados();
        activo = null;
        super.onDestroy();
    }

    private void cortarConexion() {
        HttpURLConnection c = conexion;
        if (c != null) new Thread(c::disconnect).start();
    }

    // ------------------------------------------------------------------

    /** Va bajando lo que haya en cola, de una en una, hasta que no quede nada. */
    private void trabajar() {
        try {
            String clave;
            while (!parar && (clave = siguiente()) != null) bajar(clave);
        } finally {
            soltarCandados();
            stopForeground(true);
            stopSelf();
        }
    }

    private String siguiente() {
        for (String k : prefs.getAll().keySet()) {
            try {
                JSONObject d = new JSONObject(prefs.getString(k, "{}"));
                String e = d.optString("estado");
                if (!d.has("id") && (e.equals("cola") || e.equals("bajando") || e.equals("esperando"))) return k;
            } catch (Exception ignorado) { }
        }
        return null;
    }

    private void bajar(String clave) {
        int fallos = 0;
        while (!parar) {
            JSONObject d = leer(clave);
            if (d == null) return;                                    // la han cancelado
            File f = new File(d.optString("archivo"));
            String titulo = d.optString("titulo") + (d.optString("sub").isEmpty() ? "" : ", " + d.optString("sub"));

            if (pausaPorVideo || pausaPorGrabacion) {
                poner(clave, "esperando");
                aviso(titulo, pausaPorGrabacion ? "En pausa mientras se graba un programa" : "En pausa mientras ves algo", -1);
                dormir(3000); continue;
            }
            if (!hayWifi()) { poner(clave, "esperando"); aviso(titulo, "Esperando Wi‑Fi…", -1); dormir(5000); continue; }

            long hecho = f.exists() ? f.length() : 0;
            try {
                cogerCandados();
                HttpURLConnection c = abrir(Cuenta.completar(this, d.getString("url")), hecho);
                conexion = c;
                int cod = c.getResponseCode();
                long total;
                if (cod == 416 && hecho > 0) { terminar(clave, titulo, hecho); return; }   // ya estaba entera
                if (cod == 206) {
                    String rango = c.getHeaderField("Content-Range");            // "bytes 100-999/1000"
                    total = rango != null && rango.contains("/") ? Long.parseLong(rango.substring(rango.lastIndexOf('/') + 1).trim())
                            : hecho + c.getContentLengthLong();
                } else if (cod == 200) {
                    hecho = 0;                                            // el servidor no deja seguir: desde el principio
                    total = c.getContentLengthLong();
                } else throw new Exception("HTTP " + cod);

                if (total > 0 && f.getParentFile() != null && f.getParentFile().getUsableSpace() < total - hecho + 200L * 1048576) {
                    c.disconnect(); poner(clave, "error");
                    nm.notify(clave.hashCode(), base("No hay sitio para descargar", titulo + " (" + mb(total) + ")", -1).setOngoing(false).setAutoCancel(true).build());
                    return;
                }
                d.put("total", total); guardar(clave, d);
                poner(clave, "bajando");
                try (InputStream in = c.getInputStream(); RandomAccessFile out = new RandomAccessFile(f, "rw")) {
                    out.setLength(hecho);
                    out.seek(hecho);
                    byte[] buf = new byte[256 * 1024];
                    long ultimoAviso = 0, bytesAviso = hecho, horaAviso = System.currentTimeMillis();
                    int n;
                    while (!parar && !pausaPorVideo && !pausaPorGrabacion && (n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        hecho += n;
                        fallos = 0;
                        long ahora = System.currentTimeMillis();
                        if (ahora - ultimoAviso > 2000) {
                            if (leer(clave) == null) { c.disconnect(); f.delete(); return; }   // cancelada
                            double mbs = (hecho - bytesAviso) * 8 / 1e3 / Math.max(1, ahora - horaAviso);
                            bytesAviso = hecho; horaAviso = ahora; ultimoAviso = ahora;
                            progreso(clave, hecho);
                            int pct = total > 0 ? (int) (hecho * 100 / total) : -1;
                            aviso(titulo, (pct >= 0 ? pct + " %  ·  " : "") + mb(hecho) + (total > 0 ? " de " + mb(total) : "")
                                    + String.format(java.util.Locale.ROOT, "  ·  %.1f Mb/s", mbs), pct);
                        }
                    }
                }
                c.disconnect();
                progreso(clave, hecho);
                if (parar || pausaPorVideo || pausaPorGrabacion) continue;
                if (total > 0 && hecho >= total) { terminar(clave, titulo, hecho); return; }
                if (total <= 0) { terminar(clave, titulo, hecho); return; }   // sin tamaño conocido: se acabó
                throw new Exception("cortada al " + (hecho * 100 / total) + " %");
            } catch (Exception e) {
                if (parar) return;
                if (leer(clave) == null) return;
                fallos++;
                if (f.length() == 0) otroServidor(clave);
                poner(clave, "esperando");
                long espera = Math.min(60_000, 3_000L * fallos);
                aviso(titulo, "Se cortó, sigue en " + espera / 1000 + " s… (" + mb(f.length()) + ")", -1);
                if (fallos > 40) { poner(clave, "error"); aviso(titulo, "No se pudo descargar", -1); return; }
                dormir(espera);
            } finally {
                conexion = null;
            }
        }
    }

    /** Aún no ha bajado nada: la próxima vez, en otro servidor de la misma cuenta (los da datos/servidores.js). */
    private void otroServidor(String clave) {
        JSONObject d = leer(clave);
        org.json.JSONArray otras = d == null ? null : d.optJSONArray("otras");
        if (otras == null || otras.length() == 0) return;
        try {
            org.json.JSONArray l = new org.json.JSONArray();
            for (int i = 1; i < otras.length(); i++) l.put(otras.getString(i));
            l.put(d.getString("url"));
            d.put("url", otras.getString(0)); d.put("otras", l);
            guardar(clave, d);
        } catch (Exception ignorado) { }
    }

    /** Abre la descarga desde el byte "desde", como VLC y siguiendo redirecciones. */
    private HttpURLConnection abrir(String url, long desde) throws Exception {
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15_000);
            c.setReadTimeout(60_000);
            c.setRequestProperty("User-Agent", AGENTE);
            c.setRequestProperty("Accept-Encoding", "identity");
            if (desde > 0) c.setRequestProperty("Range", "bytes=" + desde + "-");
            int cod = c.getResponseCode();
            if (cod / 100 == 3 && c.getHeaderField("Location") != null) {
                url = new URL(new URL(url), c.getHeaderField("Location")).toString();
                c.disconnect();
                continue;
            }
            return c;
        }
        throw new Exception("demasiadas redirecciones");
    }

    private void terminar(String clave, String titulo, long hecho) {
        JSONObject d = leer(clave);
        if (d == null) return;
        try { d.put("estado", "lista"); d.put("hecho", hecho); d.put("total", hecho); } catch (Exception ignorado) { }
        guardar(clave, d);
        // Aviso final aparte (también silencioso), que se queda al acabar el servicio
        nm.notify(clave.hashCode(), base("✓ Descargada", titulo, -1).setOngoing(false).setAutoCancel(true).build());
    }

    // ------------------------------------------------------------------
    // Utilidades
    // ------------------------------------------------------------------

    private boolean hayWifi() {
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return nc != null && (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || nc.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET));
    }

    private void cogerCandados() {
        if (!despierto.isHeld()) despierto.acquire(6 * 3600_000L);
        if (!wifi.isHeld()) wifi.acquire();
    }

    private void soltarCandados() {
        try { if (despierto.isHeld()) despierto.release(); } catch (Exception ignorado) { }
        try { if (wifi.isHeld()) wifi.release(); } catch (Exception ignorado) { }
    }

    private JSONObject leer(String clave) {
        String s = prefs.getString(clave, null);
        try { return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }

    private synchronized void guardar(String clave, JSONObject d) {
        if (prefs.contains(clave)) prefs.edit().putString(clave, d.toString()).apply();
    }

    private void poner(String clave, String estado) {
        JSONObject d = leer(clave);
        if (d == null) return;
        try { d.put("estado", estado); } catch (Exception ignorado) { }
        guardar(clave, d);
    }

    private void progreso(String clave, long hecho) {
        JSONObject d = leer(clave);
        if (d == null) return;
        try { d.put("hecho", hecho); } catch (Exception ignorado) { }
        guardar(clave, d);
    }

    private void aviso(String titulo, String texto, int pct) {
        nm.notify(NOTI, base(titulo, texto, pct).build());
    }

    private Notification notificacion(String texto, int pct) { return base("Descargas", texto, pct).build(); }

    private Notification.Builder base(String titulo, String texto, int pct) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "descargas")
                : new Notification.Builder(this);
        PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        b.setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(titulo).setContentText(texto)
                .setOnlyAlertOnce(true)                       // sin sonidos al actualizar el progreso
                .setOngoing(true).setContentIntent(abrir);
        if (pct >= 0) b.setProgress(100, pct, false);
        return b;
    }

    private static String mb(long b) {
        return b >= 1_073_741_824L ? String.format(java.util.Locale.ROOT, "%.2f GB", b / 1073741824.0)
                : (b / 1048576) + " MB";
    }

    private static void dormir(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException ignorado) { }
    }
}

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
 *  - Solo con Wi‑Fi: si no hay, espera a que vuelva (dejando dormir al móvil mientras tanto).
 *  - Por orden: la primera que se pidió, la primera que baja. Las que se dejan en pausa, no.
 *  - Si el servidor dice que no la tiene (404…) en todas sus direcciones, no se insiste: error.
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
    private volatile String bajando;
    private volatile int ultimaOrden;
    private Thread hilo;
    private SharedPreferences prefs;
    private NotificationManager nm;
    private PowerManager.WakeLock despierto;
    private WifiManager.WifiLock wifi;

    public static void arrancar(Context c) {
        Intent i = new Intent(c, DescargaServicio.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); }
        catch (Exception noDeja) { Diagnostico.apuntar("Descargas: Android no deja empezar ahora; seguirán al abrir la app"); }
    }

    /** La han borrado o puesto en pausa: si es la que se está bajando, se suelta ya. */
    static void soltar(String clave) {
        DescargaServicio s = activo;
        if (s != null && clave.equals(s.bajando)) { s.cortarConexion(); Thread h = s.hilo; if (h != null) h.interrupt(); }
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
        ultimaOrden = startId;
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(NOTI, n);
        } catch (Exception noDeja) {                                  // (Android lo ha vuelto a arrancar solo, en segundo plano, y no lo permite: al abrir la app)
            stopSelf(); return START_NOT_STICKY;
        }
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
            // (stopSelfResult: si justo al acabar se ha pedido otra, no se para y se sigue con ella)
            do {
                String clave;
                while (!parar && (clave = siguiente()) != null) {
                    bajando = clave;
                    try { bajar(clave); } finally { bajando = null; Thread.interrupted(); }
                }
                soltarCandados();
            } while (!parar && !stopSelfResult(ultimaOrden));
        } finally {
            soltarCandados();
            stopForeground(true);
        }
    }

    private String siguiente() {
        String cual = null; long antes = Long.MAX_VALUE;
        for (String k : prefs.getAll().keySet()) {
            JSONObject d = leer(k);
            if (d == null || d.has("id") || !pendiente(d.optString("estado")) || d.optLong("t") >= antes) continue;
            cual = k; antes = d.optLong("t");
        }
        return cual;
    }
    private static boolean pendiente(String estado) { return estado.equals("cola") || estado.equals("bajando") || estado.equals("esperando"); }
    /** ¿Sigue siendo suya? (no la han borrado ni puesto en pausa) */
    private boolean sigue(String clave) { JSONObject d = leer(clave); return d != null && pendiente(d.optString("estado")); }

    private void bajar(String clave) {
        int fallos = 0, noEsta = 0;
        guardarFoto(clave);
        while (!parar) {
            JSONObject d = leer(clave);
            if (d == null || !sigue(clave)) return;                   // la han cancelado o puesto en pausa
            File f = new File(d.optString("archivo"));
            String titulo = d.optString("titulo") + (d.optString("sub").isEmpty() ? "" : ", " + d.optString("sub"));

            if (pausaPorVideo || pausaPorGrabacion) {
                poner(clave, "esperando", pausaPorGrabacion ? "grabar" : "ver");
                soltarCandados();
                aviso(titulo, pausaPorGrabacion ? "En pausa mientras se graba un programa" : "En pausa mientras ves algo", -1);
                dormir(3000); continue;
            }
            if (!hayWifi()) { poner(clave, "esperando", "wifi"); soltarCandados(); aviso(titulo, "Esperando la Wi‑Fi…", -1); dormir(5000); continue; }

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
                } else {
                    c.disconnect();
                    if (cod == 404 || cod == 410) noEsta++;                // (un 401 o 403 puede ser solo que la cuenta está ocupada: se insiste)
                    throw new Exception("HTTP " + cod);
                }
                String tipo = String.valueOf(c.getContentType()).toLowerCase(java.util.Locale.ROOT);
                if (tipo.startsWith("text/") || tipo.contains("json")) { c.disconnect(); throw new Exception("contesta una página, no un vídeo"); }

                if (total > 0 && f.getParentFile() != null && f.getParentFile().getUsableSpace() < total - hecho + 200L * 1048576) {
                    c.disconnect(); poner(clave, "error", "No queda sitio (ocupa " + mb(total) + ")");
                    nm.notify(clave.hashCode(), base("No hay sitio para descargar", titulo + " (" + mb(total) + ")", -1).setOngoing(false).setAutoCancel(true).build());
                    return;
                }
                final long entera = total;
                Descargas.cambiar(prefs, clave, x -> { x.put("total", entera); if (pendiente(x.optString("estado"))) x.put("estado", "bajando").put("motivo", ""); });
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
                            if (!sigue(clave)) { c.disconnect(); if (leer(clave) == null) f.delete(); return; }   // cancelada (o en pausa: se queda lo que hay)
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
                if (leer(clave) == null) { f.delete(); return; }
                if (!sigue(clave)) return;                              // en pausa
                if (pausaPorVideo || pausaPorGrabacion) continue;       // la hemos cortado nosotros: no es un fallo
                fallos++;
                if (f.length() == 0) otroServidor(clave);
                org.json.JSONArray otras = d.optJSONArray("otras");
                if (noEsta > 0 && noEsta >= 2 * (1 + (f.length() > 0 || otras == null ? 0 : otras.length()))) {       // dos vueltas a todas sus direcciones
                    poner(clave, "error", "El servidor no la da ahora mismo");
                    avisoFinal(clave, "No se ha podido descargar", titulo);
                    return;
                }
                poner(clave, "esperando", "corte");
                long espera = Math.min(60_000, 3_000L * fallos);
                aviso(titulo, "Se cortó, sigue en " + espera / 1000 + " s… (" + mb(f.length()) + ")", -1);
                if (fallos > 40) { poner(clave, "error", "No se ha podido descargar"); avisoFinal(clave, "No se ha podido descargar", titulo); return; }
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
        Descargas.cambiar(prefs, clave, x -> {
            org.json.JSONArray l = new org.json.JSONArray();
            for (int i = 1; i < otras.length(); i++) l.put(otras.getString(i));
            l.put(x.getString("url"));
            x.put("url", otras.getString(0)).put("otras", l);
        });
    }

    /** Su carátula, guardada con ella: sin internet también se ve. */
    private void guardarFoto(String clave) {
        JSONObject d = leer(clave);
        String url = d == null ? "" : d.optString("imagen");
        if (!url.startsWith("http") || !d.optString("foto").isEmpty() || !hayWifi()) return;
        String nombre = Integer.toHexString(clave.hashCode()) + ".jpg";
        File f = new File(Descargas.caratulas(this), nombre);
        try {
            HttpURLConnection c = abrir(url, 0);
            c.setConnectTimeout(6000); c.setReadTimeout(8000);
            if (c.getResponseCode() != 200) { c.disconnect(); return; }
            try (InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(f)) {
                byte[] b = new byte[16 * 1024]; long hecho = 0;
                for (int n; (n = in.read(b)) > 0 && hecho < 4_000_000; hecho += n) out.write(b, 0, n);
            } finally { c.disconnect(); }
            if (f.length() > 500) Descargas.cambiar(prefs, clave, x -> x.put("foto", nombre)); else f.delete();
        } catch (Exception sinFoto) { f.delete(); }
    }

    /** Cuánto dura el vídeo descargado (s), o 0 si el móvil no lo sabe leer. */
    private static long duracion(File f) {
        android.media.MediaMetadataRetriever m = new android.media.MediaMetadataRetriever();
        try { m.setDataSource(f.getPath()); return Long.parseLong(m.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)) / 1000; }
        catch (Exception | Error noSabe) { return 0; }
        finally { try { m.release(); } catch (Exception | Error ignorado) { } }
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
        File f = new File(d.optString("archivo"));
        if (hecho < 200_000) {                                          // eso no es un vídeo: un mensaje del servidor
            f.delete(); poner(clave, "error", "El servidor no la da ahora mismo"); avisoFinal(clave, "No se ha podido descargar", titulo); return;
        }
        long dur = duracion(f);
        Descargas.cambiar(prefs, clave, x -> { x.put("estado", "lista").put("motivo", "").put("hecho", hecho).put("total", hecho); if (dur > 0) x.put("dur", dur); });
        avisoFinal(clave, "Descargada", titulo);
    }

    /** Aviso final aparte (también silencioso): el del progreso desaparece al acabar el servicio. */
    private void avisoFinal(String clave, String que, String titulo) {
        nm.notify(clave.hashCode(), base(que, titulo, -1).setOngoing(false).setAutoCancel(true).build());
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

    private JSONObject leer(String clave) { return Descargas.leer(prefs, clave); }

    /** Cambia su estado (si no la han puesto en pausa mientras tanto). */
    private void poner(String clave, String estado, String motivo) {
        Descargas.cambiar(prefs, clave, d -> { if (pendiente(d.optString("estado"))) d.put("estado", estado).put("motivo", motivo); });
    }

    private void progreso(String clave, long hecho) { Descargas.cambiar(prefs, clave, d -> d.put("hecho", hecho)); }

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

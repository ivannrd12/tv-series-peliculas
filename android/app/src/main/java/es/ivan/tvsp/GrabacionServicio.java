package es.ivan.tvsp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Graba un programa del directo en el móvil (de uno en uno).
 *
 * CORTE GARANTIZADO, para no llenar la memoria:
 *   1. Se graba hasta la hora de fin de la guía + 3 minutos, y ni un segundo más:
 *      además del bucle, un temporizador corta la conexión a esa hora.
 *   2. Tope absoluto de 4 horas (aunque la guía dijera otra cosa).
 *   3. Antes de empezar se calcula cuánto ocupará (≈ 2 GB por hora) y, si no cabe, no se graba.
 *      Mientras graba, si quedan menos de 300 MB libres, se para y se guarda lo grabado.
 *   4. Si el servidor corta, se vuelve a pedir esperando cada vez más (Turno) y, a los tres minutos sin
 *      recibir nada, se para: así no se insiste contra la cuenta si otro aparato la está usando.
 * Mientras graba, las descargas esperan; si en el móvil se pone otra cosa, la grabación se para.
 */
public class GrabacionServicio extends Service {
    private static final int NOTI = 3;
    private static final long BYTES_POR_SEGUNDO = 550_000;        // ≈ 4,4 Mbps (un directo HD típico)
    private static final long LIBRE_MINIMO = 300L * 1024 * 1024;

    private static volatile GrabacionServicio activo;
    private volatile boolean parar;
    private volatile String motivoParar = "";
    private volatile Enlace conexion;                   // el canal (.ts)
    private volatile HttpURLConnection suelta;          // la petición de ahora de un canal en HLS
    private PowerManager.WakeLock despierto;
    private volatile Thread hilo;

    static void empezar(Context c, String id) {
        Intent i = new Intent(c, GrabacionServicio.class).putExtra("id", id);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    /** Parar la grabación en curso (botón, borrarla, o el usuario pone otra cosa en el móvil). */
    static void parar(Context c, String motivo) {
        GrabacionServicio s = activo;
        if (s == null) return;
        s.motivoParar = motivo;
        s.parar = true;
        s.cortar();
    }

    static boolean grabando() { return activo != null && !activo.parar; }
    /** ¿Hay una en marcha, aunque esté acabando de guardarse? */
    static boolean viva() { return activo != null; }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if ("parar".equals(intent != null ? intent.getAction() : null)) { parar(this, "parada"); return START_NOT_STICKY; }
        String id = intent != null ? intent.getStringExtra("id") : null;
        Notification n = notificacion("Preparando la grabación…", "", true);
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(NOTI, n);
        } catch (Exception noDeja) {
            if (id != null && activo == null) { Grabaciones.cambiar(this, id, "estado", "fallo"); Grabaciones.cambiar(this, id, "motivo", "Android no dejó empezar a grabar"); }
            stopSelf(); return START_NOT_STICKY;
        }
        if (id == null || activo != null) { if (activo == null) stopSelf(); return START_NOT_STICKY; }
        activo = this;
        despierto = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tvsp:grabar");
        despierto.acquire(Grabaciones.MAXIMO + Grabaciones.DESPUES + 120_000);
        hilo = new Thread(() -> grabar(id), "grabar"); hilo.start();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        parar = true;
        cortar();
        activo = null;
        if (despierto != null && despierto.isHeld()) despierto.release();
        super.onDestroy();
    }

    private void cortar() {
        Enlace c = conexion; HttpURLConnection x = suelta; Thread h = hilo;
        if (c != null) c.cerrar();
        if (x != null) new Thread(x::disconnect).start();
        if (h != null) h.interrupt();                     // (si estaba esperando para volver a pedirlo)
    }

    // ------------------------------------------------------------------

    private void grabar(String id) {
        JSONObject g = Grabaciones.buscar(this, id);
        String estadoFinal = "fallo", motivo = "";
        // Ya está grabada, o la han quitado: no hay nada que hacer (y no se toca cómo quedó)
        if (g == null || !"programada".equals(g.optString("estado"))) { activo = null; stopForeground(true); stopSelf(); return; }
        try {
            long ahora = System.currentTimeMillis();
            long hasta = Math.min(g.getLong("fin") + Grabaciones.DESPUES, ahora + Grabaciones.MAXIMO);
            String titulo = g.optString("titulo"), canal = g.optString("canal");
            File archivo = new File(g.getString("archivo"));
            //noinspection ResultOfMethodCallIgnored
            archivo.getParentFile().mkdirs();

            // ¿Cabe? (lo que dura × lo que suele ocupar un directo, más un margen)
            long necesita = (hasta - ahora) / 1000 * BYTES_POR_SEGUNDO + LIBRE_MINIMO;
            if (archivo.getParentFile().getUsableSpace() < necesita) {
                estadoFinal = "sin espacio";
                motivo = "Hacían falta unos " + (necesita >> 20) + " MB libres";
                return;
            }

            Grabaciones.cambiar(this, id, "estado", "grabando");
            DescargaServicio.pausarPorGrabacion(true);
            avisarCajas(g, "Grabando: " + canal);
            aviso(titulo, "Grabando " + canal + " hasta las " + hora(hasta) + (conDatosMoviles() ? ", con datos móviles" : ""), true);
            if (ReproductorActivity.usandoCuenta) ReproductorActivity.avisoPartido("● Empieza a grabarse «" + titulo + "». Si se corta lo que ves, es que tu cuenta solo admite una conexión.");
            // Cada minuto se le recuerda a la caja que se sigue grabando: si el móvil se apaga, lo olvida a los 3 minutos
            final android.os.Handler latido = new android.os.Handler(android.os.Looper.getMainLooper());
            latido.postDelayed(new Runnable() { @Override public void run() {
                if (activo != GrabacionServicio.this || parar) return;
                avisarCajas(g, "Grabando: " + canal);
                latido.postDelayed(this, 60_000);
            } }, 60_000);

            // Corte por hora garantizado, aunque una lectura se quedara colgada
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                if (activo == this) { motivoParar = "fin"; parar = true; cortar(); }
            }, hasta - ahora + 5_000);

            JSONArray urls = g.optJSONArray("urls");
            int fallos = 0, noes = 0, cual = 0;
            try (FileOutputStream salida = new FileOutputStream(archivo, true)) {
                byte[] buf = new byte[64 * 1024];
                while (!parar && System.currentTimeMillis() < hasta) {
                    String url = Cuenta.completar(this, urls.getString(cual % urls.length()));
                    long antes = archivo.length();
                    Exception fallo;
                    try {
                        if (Hls.esHls(url)) enHls(url, salida, buf, hasta, archivo);
                        else copiar(url, salida, buf, hasta, archivo);
                        fallo = new Exception("el servidor cerró el canal");
                    } catch (Exception e) { fallo = e; }
                    if (parar || System.currentTimeMillis() >= hasta) break;
                    if (archivo.length() - antes > 5_000_000) { fallos = 0; noes = 0; }
                    // Las mismas esperas que al ver un canal: cada vez más, y como mucho unos tres minutos sin recibir nada
                    String causa = fallo instanceof Enlace.NoDa ? ((Enlace.NoDa) fallo).causa : Turno.RED;
                    boolean no = Turno.RECHAZADA.equals(causa);
                    long ms = no && Turno.mia().reciente(0, 10_000) ? Turno.trasNo(noes++) : -1;
                    if (ms < 0) ms = Turno.trasCorte(fallos++);
                    Diagnostico.apuntar("Grabación: " + (fallo instanceof Enlace.NoDa && ((Enlace.NoDa) fallo).http > 0 ? "el servidor contesta " + ((Enlace.NoDa) fallo).http : "el servidor ha cortado o no contesta") + (ms < 0 ? "; se deja" : "; se vuelve a pedir en " + ms / 100 / 10.0 + " s"));
                    if (ms < 0) { motivoParar = "cortada"; motivo = "El servidor dejó de enviar" + (no ? " (¿otro aparato usando la cuenta?)" : ""); break; }
                    if (Turno.NO_ESTA.equals(causa) || !no && fallos > 2) cual++;                          // probar la otra dirección del canal
                    dormir(ms);
                }
            }
            long bytes = archivo.length();
            if (bytes < 1_000_000) { estadoFinal = "fallo"; if (motivo.isEmpty()) motivo = "No llegó a grabarse nada"; archivo.delete(); }
            else if (motivoParar.equals("sin espacio")) { estadoFinal = "sin espacio"; motivo = "Se paró al quedarse el móvil sin espacio"; }
            else if (motivoParar.equals("cortada") || motivoParar.equals("video")) {
                estadoFinal = "cortada";
                if (motivoParar.equals("video")) motivo = "Se paró al poner otra cosa en el móvil";
            } else if (motivoParar.equals("parada")) { estadoFinal = "lista"; motivo = "Parada a mano"; }
            else estadoFinal = "lista";
        } catch (Exception e) {
            motivo = e.getMessage() != null ? e.getMessage() : "";
        } finally {
            if (g != null && !"borrada".equals(motivoParar)) {
                Grabaciones.cambiar(this, id, "estado", estadoFinal);
                Grabaciones.cambiar(this, id, "motivo", motivo);
                aviso(g.optString("titulo"), textoFinal(estadoFinal, motivo), false);
            }
            if (g != null && !ReproductorActivity.usandoCuenta) avisarCajas(g, "");      // (si se paró para ver otra cosa, eso ya está apuntado)
            DescargaServicio.pausarPorGrabacion(false);
            activo = null;
            stopForeground(true);                                          // quita "Grabando…"; queda el aviso final
            stopSelf();
        }
    }

    /** Copia lo que llega al archivo hasta que se corte, toque parar o quede poco sitio. */
    private void copiar(String url, FileOutputStream salida, byte[] buf, long hasta, File archivo) throws Exception {
        Enlace e = conexion = new Enlace(Turno.mia(), url);
        try {
            e.abrir(url, -1, 12_000, () -> !parar);
            for (int n; !parar && (n = e.leer(buf, 0, buf.length)) > 0 && guardar(buf, n, salida, hasta, archivo); ) { }
        } finally { e.cerrar(); }
    }
    /** Devuelve false si ya es la hora. */
    private boolean guardar(byte[] buf, int n, FileOutputStream salida, long hasta, File archivo) throws Exception {
        salida.write(buf, 0, n);
        long t = System.currentTimeMillis();
        if (t - ultimoControl > 10_000) {
            ultimoControl = t;
            if (archivo.getParentFile().getUsableSpace() < LIBRE_MINIMO) { motivoParar = "sin espacio"; parar = true; }
        }
        return t < hasta;
    }
    private long ultimoControl;

    /** Una petición de un canal en HLS (la lista o un trozo), siguiendo las redirecciones. */
    private HttpURLConnection abrir(String url) throws Exception {
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", Enlace.AGENTE);
            c.setRequestProperty("Accept-Encoding", "identity");
            c.setRequestProperty("Connection", "close");
            c.setConnectTimeout(10_000);
            c.setReadTimeout(20_000);
            suelta = c;
            if (parar) { c.disconnect(); throw new InterruptedException(); }
            int cod = c.getResponseCode();
            if (cod / 100 == 3 && c.getHeaderField("Location") != null) { url = new URL(new URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
            if (cod >= 400) { c.disconnect(); throw new Enlace.NoDa(Turno.causa(cod), cod, "HTTP " + cod); }
            return c;
        }
        throw new Exception("demasiadas redirecciones");
    }
    /** Un canal en HLS son muchas peticiones seguidas (de una en una): se espera turno una vez, y al acabar se avisa de que está libre. */
    private void enHls(String url, FileOutputStream salida, byte[] buf, long hasta, File archivo) throws Exception {
        if (!Turno.mia().paso(() -> !parar)) return;
        try { grabarHls(url, salida, buf, hasta, archivo); }
        catch (Enlace.NoDa e) { Turno.mia().dicho(e.causa, url); throw e; }
        finally { suelta = null; Turno.mia().cerrando(true); Turno.mia().cerrada(); }
    }

    private String texto(HttpURLConnection c) throws Exception {
        try (InputStream in = c.getInputStream()) {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] t = new byte[8192]; int n;
            while ((n = in.read(t)) > 0 && b.size() < 2_000_000) b.write(t, 0, n);
            return b.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    /** Canal en HLS: pedir la lista, bajar los trozos nuevos en orden y pegarlos uno detrás de otro. */
    private void grabarHls(String url, FileOutputStream salida, byte[] buf, long hasta, File archivo) throws Exception {
        long ultimo = -1;
        int sinNuevos = 0;
        while (!parar && System.currentTimeMillis() < hasta) {
            HttpURLConnection c = abrir(url);
            String base = c.getURL().toString();
            Hls.Lista l = Hls.leer(texto(c), base);
            if (l.mejor != null) { url = l.mejor; continue; }
            if (l.cifrada) throw new Exception("el canal va cifrado y no se puede grabar");
            int total = l.trozos.size();
            if (total > 0 && l.trozos.get(total - 1).n < ultimo) ultimo = -1;           // el servidor ha empezado de cero
            boolean nuevos = false;
            for (int i = ultimo < 0 ? Math.max(0, total - 3) : 0; i < total && !parar && System.currentTimeMillis() < hasta; i++) {
                Hls.Trozo x = l.trozos.get(i);
                if (x.n <= ultimo) continue;
                HttpURLConnection t = abrir(x.url);
                try (InputStream in = t.getInputStream()) { for (int n; !parar && (n = in.read(buf)) > 0 && guardar(buf, n, salida, hasta, archivo); ) { } }
                finally { t.disconnect(); }
                ultimo = x.n; nuevos = true;
            }
            if (l.fin) throw new Exception("la emisión se ha cortado");
            sinNuevos = nuevos ? 0 : sinNuevos + 1;
            if (sinNuevos > 12) throw new Exception("la emisión se ha parado");
            if (!parar) dormir(Math.max(1000, l.duracion * 500L));
        }
    }

    /** ¿Se está grabando con los datos del móvil? (2 GB por hora: que se sepa) */
    private boolean conDatosMoviles() {
        android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
        android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return nc != null && nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR);
    }

    private static String textoFinal(String estado, String motivo) {
        switch (estado) {
            case "lista": return "Grabación lista" + (motivo.isEmpty() ? "" : " (" + motivo.toLowerCase() + ")");
            case "sin espacio": return "Sin espacio: " + motivo;
            case "cortada": return "Grabación cortada" + (motivo.isEmpty() ? "" : ": " + motivo);
            default: return "No se pudo grabar" + (motivo.isEmpty() ? "" : ": " + motivo);
        }
    }

    /** En las cajas de casa: "Móvil de Iván · Grabando: DAZN 1" (para que nadie corte la grabación sin saberlo). */
    private void avisarCajas(JSONObject g, String que) {
        JSONArray cajas = g.optJSONArray("cajas");
        if (cajas == null) return;
        new Thread(() -> {
            for (int i = 0; i < cajas.length(); i++) {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(cajas.getString(i) + "/viendo").openConnection();
                    c.setConnectTimeout(1500); c.setReadTimeout(1500); c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/json");
                    c.getOutputStream().write(new JSONObject().put("aparato", g.optString("aparato")).put("que", que).put("latido", true)
                            .toString().getBytes(StandardCharsets.UTF_8));
                    c.getResponseCode();
                    c.disconnect();
                } catch (Exception ignorado) { }
            }
        }).start();
    }

    private void aviso(String titulo, String texto, boolean enCurso) {
        getSystemService(NotificationManager.class).notify(enCurso ? NOTI : ("g" + titulo).hashCode(), notificacion(titulo, texto, enCurso));
    }

    private Notification notificacion(String titulo, String texto, boolean enCurso) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel("grabaciones", "Grabaciones", NotificationManager.IMPORTANCE_LOW));
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "grabaciones") : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_telon).setContentTitle(titulo).setContentText(texto)
                .setOngoing(enCurso).setOnlyAlertOnce(true)
                .setContentIntent(PendingIntent.getActivity(this, 3, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
        if (enCurso) {
            PendingIntent stop = PendingIntent.getService(this, 4, new Intent(this, GrabacionServicio.class).setAction("parar"),
                    PendingIntent.FLAG_IMMUTABLE);
            b.addAction(new Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(this, android.R.drawable.ic_media_pause), "Parar", stop).build());
        }
        return b.build();
    }

    private static String hora(long ms) {
        return new java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(new java.util.Date(ms));
    }

    private static void dormir(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignorado) { } }
}

package es.ivan.tvsp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;

/**
 * Transmitir desde el móvil a una tele sin Telón, con la pantalla apagada o usando otra app: mantiene viva la Emision (que es la que hace el trabajo), pone el
 * aviso con los botones, y cuenta en la interfaz y en casa lo que se está viendo.
 */
public class Emisor extends Service {
    private static final int NOTI = 21;
    private static volatile Emisor este;
    private static volatile String pendiente, ultimo = "";
    static volatile boolean usandoCuenta;

    private Emision emision; private String aQuien = ""; private JSONObject datos = new JSONObject(); private JSONArray casa;
    private PowerManager.WakeLock despierto; private WifiManager.WifiLock wifi;
    private final Handler reloj = new Handler(Looper.getMainLooper());
    private String clave = ""; private double pos, dura; private long guardado;

    /** { tele: {nombre, ip, cast | dlna, sonido}, clave, titulo, sub, imagen, urls, gi, libre, directo, inicio, idioma, soltado, casa } */
    static void poner(Context c, String json) {
        final String p = Cuenta.completar(c, json); Emisor e = este;
        if (e != null && !e.yendose) { e.reloj.post(() -> { try { e.empezar(new JSONObject(p)); } catch (Exception mal) { orden("parar", 0); } }); return; }       // (ya está en marcha: con la pantalla apagada, Android no dejaría arrancarlo otra vez)
        pendiente = p;
        Intent i = new Intent(c, Emisor.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); }
        catch (Exception noDeja) { MainActivity.ejecutarEnWeb("window.alEmision && alEmision({activa:false,que:'error',texto:'Android no deja empezar ahora. Abre Telón y prueba otra vez.'})"); }
    }
    static String estado() { return ultimo; }
    static boolean activo() { Emisor e = este; return e != null && e.emision != null; }
    static void orden(String o, double v) { Emisor e = este; if (e != null && e.emision != null) e.emision.orden(o, v); }
    /** Se va a ver otra cosa en el móvil: la cuenta solo admite una conexión. */
    static void dejar() { orden("parar", 0); }

    private static boolean deLaMisma(byte[] a, byte[] b, int bits) { if (a.length != b.length) return false; for (int i = 0; i < bits; i++) if (((a[i / 8] ^ b[i / 8]) & 0x80 >> i % 8) != 0) return false; return true; }
    /** Con la tele se habla por la Wi‑Fi, aunque el móvil tenga puesta una VPN o prefiera los datos: por la que llega a su dirección, si hay más de una. */
    private static void porLaWifi(Context c, String ip) {
        android.net.ConnectivityManager m = (android.net.ConnectivityManager) c.getSystemService(CONNECTIVITY_SERVICE); android.net.Network w = null; int mejor = 0;
        byte[] t = null; try { if (ip.matches("[0-9.]+|[0-9a-fA-F:]*:[0-9a-fA-F:.]*")) t = java.net.InetAddress.getByName(ip).getAddress(); } catch (Exception rara) { }
        for (android.net.Network n : m.getAllNetworks()) {
            android.net.NetworkCapabilities x = m.getNetworkCapabilities(n); android.net.LinkProperties p = m.getLinkProperties(n);
            if (t == null || x == null || p == null || x.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN) || !x.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) && !x.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) continue;
            int nota = 0; for (android.net.RouteInfo r : p.getRoutes()) if (r.isDefaultRoute() && r.getDestination().getAddress().getAddress().length == t.length) nota = 1;          // (aún sin dirección ni salida: no sirve)
            for (android.net.LinkAddress a : p.getLinkAddresses()) if (deLaMisma(a.getAddress().getAddress(), t, a.getPrefixLength())) nota = 2;
            if (nota > mejor) { mejor = nota; w = n; }
        }
        final android.net.Network red = w; Cast.enchufe = red == null ? s -> { } : s -> { try { red.bindSocket(s); } catch (Exception noDeja) { } };          // (hay VPN que no dejan salirse de ellas: entonces, como se pueda)
        Dlna.abre = u -> { if (red != null) try (java.net.Socket s = new java.net.Socket()) { red.bindSocket(s); return (java.net.HttpURLConnection) red.openConnection(u); } catch (Exception noDeja) { } return (java.net.HttpURLConnection) u.openConnection(); };
    }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onCreate() {
        super.onCreate(); este = this;
        if (Build.VERSION.SDK_INT >= 26) {          // (de los normales y no de los «en silencio»: así sale arriba y en la pantalla bloqueada; pero sin sonar)
            NotificationChannel k = new NotificationChannel("transmitir", "Transmitir a una tele", NotificationManager.IMPORTANCE_DEFAULT); k.setSound(null, null); k.enableVibration(false); k.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(k);
        }
        despierto = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tvsp:transmitir");
        wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "tvsp:transmitir");
        limpiar(carpeta());
    }
    private File carpeta() { return new File(getCacheDir(), "transmitir"); }
    /** Lo que quedara de otra vez, si Android cerró la app a medias. */
    private static void limpiar(File f) { File[] l = f.listFiles(); if (l != null) for (File x : l) { limpiar(x); x.delete(); } }

    @Override public int onStartCommand(Intent i, int marcas, int id) {
        Notification n = aviso(new JSONObject());
        try { if (Build.VERSION.SDK_INT >= 34) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(NOTI, n); }
        catch (Exception noDeja) { stopSelf(); return START_NOT_STICKY; }
        String o = i == null ? null : i.getStringExtra("orden");
        if (o != null) { orden(o, i.getDoubleExtra("valor", 0)); if (emision == null) acabar(); return START_NOT_STICKY; }
        String p = pendiente; pendiente = null;
        if (p == null) { if (emision == null) acabar(); return START_NOT_STICKY; }
        try { empezar(new JSONObject(p)); } catch (Exception e) { decir("{\"activa\":false,\"que\":\"error\",\"texto\":\"No se ha podido transmitir.\"}"); acabar(); }
        return START_NOT_STICKY;
    }

    private void empezar(JSONObject d) throws Exception {
        guardar(true); yendose = false;
        if (!despierto.isHeld()) despierto.acquire(12 * 3600_000L); if (!wifi.isHeld()) wifi.acquire();
        datos = d; casa = d.optJSONArray("casa"); clave = d.optString("clave"); pos = d.optDouble("inicio", 0); dura = 0; guardado = System.currentTimeMillis();
        JSONObject t = d.getJSONObject("tele"); Emision.Que q = new Emision.Que(); JSONArray u = d.getJSONArray("urls"); for (int k = 0; k < u.length(); k++) q.urls.add(u.getString(k));
        q.clave = clave; q.titulo = d.optString("titulo"); q.sub = d.optString("sub"); q.imagen = d.optString("imagen"); q.idioma = d.optString("idioma"); q.directo = d.optBoolean("directo"); q.libre = d.optBoolean("libre"); q.gi = d.optInt("gi", -1); q.inicio = Math.max(0, pos); q.soltado = d.optLong("soltado");
        boolean cuenta = !(q.libre && q.gi < 0) && q.urls.get(0).startsWith("http");
        if (cuenta) GrabacionServicio.parar(this, "video");
        DescargaServicio.pausarPorVideo(this, cuenta);
        porLaWifi(this, t.has("cast") || !t.has("dlna") ? t.optString("ip") : String.valueOf(Uri.parse(t.optString("dlna")).getHost()));
        String a = t.optString("ip") + t.optString("dlna");
        if (emision != null && a.equals(aQuien)) emision.otra(q);
        else {
            Emision vieja = emision; emision = null; if (vieja != null) vieja.acabar("parada", "");
            boolean cast = t.has("cast"); TeleAjena tele = cast ? new Cast(t.getString("ip"), t.optInt("cast")) : new Dlna(t.getString("dlna"), t.optString("sonido")); aQuien = a;
            Emision[] yo = new Emision[1];
            yo[0] = new Emision(tele, t.optString("nombre", "La tele"), cast, carpeta(), Turno.mia(), Sonido::para, new Guardados(this), e -> reloj.post(() -> { if (emision == yo[0]) cambia(e); }));
            emision = yo[0]; emision.empezar(q);
        }
        usandoCuenta = cuenta; reloj.removeCallbacks(latido); latido.run();
    }
    /** En casa, cada minuto: «aquí se está viendo esto» (con la pantalla apagada, la interfaz no puede decirlo). */
    private final Runnable latido = new Runnable() { @Override public void run() { if (usandoCuenta) Casa.decir(Emisor.this, casa, datos.optString("titulo"), () -> usandoCuenta); reloj.postDelayed(this, 50_000); } };

    private void cambia(JSONObject e) {
        if (e.optBoolean("activa") && usandoCuenta && !e.optBoolean("cuenta", true)) { usandoCuenta = false; Casa.decir(this, casa, ""); }          // (ha acabado en la emisión gratuita)
        if (!e.optBoolean("directo") && e.optDouble("pos", 0) > 0) { pos = e.optDouble("pos"); dura = Math.max(dura, e.optDouble("dura", 0)); if (System.currentTimeMillis() - guardado > 30_000) guardar(false); }
        if (e.optString("que").equals("fin") && dura > 0) { pos = dura; guardar(true); }
        decir(e.toString());
        if (e.optBoolean("activa")) { getSystemService(NotificationManager.class).notify(NOTI, aviso(e)); return; }
        // No ha podido con Google Cast y la tele también tiene DLNA: por ahí
        JSONObject t = datos.optJSONObject("tele");
        if (e.optString("que").equals("error") && e.optString("texto").contains("no se puede ver en") && t != null && t.has("cast") && t.has("dlna")) try { t.remove("cast"); datos.put("inicio", pos); emision = null; empezar(datos); return; } catch (Exception ignorado) { }
        emision = null; acabar();
    }
    private static void decir(String e) { ultimo = e; MainActivity.ejecutarEnWeb("window.alEmision && alEmision(" + e + ")"); }
    /** Por dónde va la película, a la interfaz. */
    private void guardar(boolean tambienPoco) {
        guardado = System.currentTimeMillis();
        if (clave.isEmpty() || dura <= 0 || datos.optBoolean("directo") || !tambienPoco && pos < 5) return;
        MainActivity.ejecutarEnWeb("window.alGuardarSitio && alGuardarSitio(" + JSONObject.quote(clave) + "," + (long) pos + "," + (long) dura + ")");
    }
    private volatile boolean yendose;
    private void acabar() { yendose = true; if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    @Override public void onDestroy() {
        guardar(true); reloj.removeCallbacksAndMessages(null);
        Emision e = emision; emision = null; if (e != null) { e.acabar("parada", ""); decir("{\"activa\":false,\"que\":\"parada\",\"texto\":\"\"}"); }
        if (usandoCuenta) { usandoCuenta = false; ReproductorActivity.dejoDeUsar = System.currentTimeMillis(); if (!ReproductorActivity.usandoCuenta) Casa.decir(this, casa, ""); }
        if (!ReproductorActivity.abierto()) DescargaServicio.pausarPorVideo(this, false);
        if (despierto.isHeld()) despierto.release(); if (wifi.isHeld()) wifi.release();
        este = null; super.onDestroy();
    }

    // ------------------------------------------------------------------ el aviso

    private PendingIntent boton(int n, String orden, double valor) { return PendingIntent.getService(this, 60 + n, new Intent(this, Emisor.class).setAction("orden" + n).putExtra("orden", orden).putExtra("valor", valor), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private Notification aviso(JSONObject e) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "transmitir") : new Notification.Builder(this);
        String tele = e.optString("tele"), que = e.optString("que"), titulo = e.optString("titulo"), sub = e.optString("sub"); boolean pausa = que.equals("pausa"), carga = que.equals("cargando") && e.optBoolean("visto"), se = pausa || carga || que.equals("viendo");
        b.setSmallIcon(R.drawable.ic_transmitir).setContentTitle(titulo.isEmpty() ? "Transmitir a una tele" : titulo + (sub.isEmpty() ? "" : " · " + sub))
                .setContentText(tele.isEmpty() ? "Conectando…" : se ? (pausa ? "En pausa en " : carga ? "Cargando en " : "Viéndose en ") + tele : "Conectando con " + tele + "…")
                .setGroup("transmitir").setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(this, 59, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE));
        if (se) b.addAction(new Notification.Action.Builder(Icon.createWithResource(this, pausa ? R.drawable.ic_play : R.drawable.ic_pausa), pausa ? "Seguir" : "Pausa", boton(1, pausa ? "seguir" : "pausa", 0)).build());
        if (se && !e.optBoolean("directo")) b.addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_mas10), "+10 s", boton(2, "mas", 10)).build());
        b.addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_tele), "Dejar de transmitir", boton(3, "parar", 0)).build());
        return b.build();
    }

    // ------------------------------------------------------------------ lo guardado en el móvil

    /** Descargas y «Tus vídeos» (archivos y content://). */
    private static final class Guardados implements Emision.Local {
        private final Context c; Guardados(Context c) { this.c = c.getApplicationContext(); }
        private FileInputStream archivo(String u) throws IOException {
            Uri x = Uri.parse(u);
            if ("content".equals(x.getScheme())) { android.content.res.AssetFileDescriptor f = c.getContentResolver().openAssetFileDescriptor(x, "r"); if (f == null) throw new IOException("no está"); return f.createInputStream(); }
            return new FileInputStream("file".equals(x.getScheme()) ? x.getPath() : u);
        }
        @Override public long largo(String u) { try (FileInputStream f = archivo(u)) { return f.getChannel().size(); } catch (Exception e) { return -1; } }
        @Override public Desmontador.Entrada abrir(String u) throws IOException {
            FileInputStream f = archivo(u); FileChannel k = f.getChannel();
            return new Desmontador.Entrada() {
                @Override public long abrir(long p) throws IOException { k.position(p); return k.size() - p; }
                @Override public int leer(byte[] b, int off, int n) throws IOException { return k.read(ByteBuffer.wrap(b, off, n)); }
                @Override public void cerrar() { }
                @Override protected void finalize() { try { f.close(); } catch (IOException ignorado) { } }
            };
        }
    }
}

package es.ivan.tvsp;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Teles con nuestra app en la misma Wi‑Fi, sin PC.
 * Cada tele se anuncia en la red como "_tvsp._tcp" (como hacen Chromecast o las
 * impresoras) y el móvil las busca. Así funciona en cualquier casa sin configurar nada.
 * Hay routers y repetidores que no dejan pasar esos anuncios: por eso, a la vez, se llama a la
 * puerta de Telón en todas las direcciones de la red de casa y se pregunta quién es (/hola).
 */
public class Descubridor {

    static final String TIPO = "_tvsp._tcp.", CAST = "_googlecast._tcp.";

    /** La tele se anuncia (lo llama ReceptorService). Devuelve el objeto para dejar de anunciarse. */
    static NsdManager.RegistrationListener anunciar(Context ctx, Hogar yo, int puerto) {
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(yo.nombre());
        info.setAttribute("id", yo.id);
        info.setServiceType(TIPO);
        info.setPort(puerto);
        NsdManager.RegistrationListener l = new NsdManager.RegistrationListener() {
            @Override public void onRegistrationFailed(NsdServiceInfo s, int e) { }
            @Override public void onUnregistrationFailed(NsdServiceInfo s, int e) { }
            @Override public void onServiceRegistered(NsdServiceInfo s) { }
            @Override public void onServiceUnregistered(NsdServiceInfo s) { }
        };
        try { ((NsdManager) ctx.getSystemService(Context.NSD_SERVICE)).registerService(info, NsdManager.PROTOCOL_DNS_SD, l); }
        catch (Exception ignorado) { }
        return l;
    }

    static void callar(Context ctx, NsdManager.RegistrationListener l) { try { if (l != null) ((NsdManager) ctx.getSystemService(Context.NSD_SERVICE)).unregisterService(l); } catch (Exception ignorado) { } }

    static final int PUERTO = 8738;

    /** El móvil busca teles durante "ms" milisegundos: [{nombre, ip, puerto, id, pc?}] las que tienen Telón y [{nombre, ip, cast, modelo}] las de Google Cast. */
    static JSONArray buscar(Context ctx, long ms) {
        final JSONArray[] llamando = {new JSONArray()};
        Thread t = new Thread(() -> llamando[0] = barrer());
        t.start();
        JSONArray r = porAnuncios(ctx, ms);
        try { t.join(10_000); } catch (InterruptedException ignorado) { }
        for (int i = 0; i < llamando[0].length(); i++) {
            JSONObject x = llamando[0].optJSONObject(i);
            boolean esta = false;
            for (int k = 0; k < r.length(); k++) esta |= r.optJSONObject(k).optString("ip").equals(x.optString("ip")) && r.optJSONObject(k).has("cast") == x.has("cast");
            if (!esta) r.put(x);
        }
        return r;
    }

    /** Las direcciones de este aparato en la red de casa. */
    private static List<String> mias() {
        List<String> l = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (n.isUp() && !n.isLoopback() && !n.isPointToPoint() && !n.getName().startsWith("rmnet"))
                    for (InetAddress a : Collections.list(n.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress()) l.add(a.getHostAddress());
        } catch (Exception ignorado) { }
        return l;
    }

    /** Llamar al puerto de Telón en las 254 direcciones de la red (dura unos segundos). */
    private static JSONArray barrer() {
        List<String> yo = mias();
        List<JSONObject> l = Collections.synchronizedList(new ArrayList<>());
        if (yo.isEmpty()) return new JSONArray();
        String base = yo.get(0).substring(0, yo.get(0).lastIndexOf('.') + 1);
        ExecutorService hilos = Executors.newFixedThreadPool(64);
        for (int n = 1; n < 255; n++) {
            final String ip = base + n;
            if (yo.contains(ip)) continue;
            hilos.execute(() -> {
                try (Socket s = new Socket()) { s.connect(new InetSocketAddress(ip, PUERTO), 600); }
                catch (Exception e) { JSONObject t = cast(ip, 500); if (t != null && !t.has("sinNombre")) l.add(t); return; }          // (sin Telón: ¿tendrá Google Cast?)
                try {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL("http://" + ip + ":" + PUERTO + "/hola").openConnection();
                    c.setConnectTimeout(1500); c.setReadTimeout(2000);
                    java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                    try (java.io.InputStream in = c.getInputStream()) { byte[] b = new byte[1024]; int k; while (o.size() < 10_000 && (k = in.read(b)) > 0) o.write(b, 0, k); }
                    JSONObject r = new JSONObject(o.toString("UTF-8"));
                    if (r.optString("nombre").isEmpty()) return;
                    JSONObject t = new JSONObject().put("nombre", r.getString("nombre")).put("ip", ip).put("puerto", PUERTO);
                    if (r.has("id")) t.put("id", r.optString("id"));
                    if (r.optString("rol").equals("pc")) t.put("pc", true);
                    l.add(t);
                } catch (Exception ignorado) { }
            });
        }
        hilos.shutdown();
        try { hilos.awaitTermination(9, TimeUnit.SECONDS); } catch (InterruptedException ignorado) { }
        hilos.shutdownNow();
        return new JSONArray(new ArrayList<>(l));
    }

    private static final class Oido implements NsdManager.DiscoveryListener {
        final List<NsdServiceInfo> vistos; Oido(List<NsdServiceInfo> l) { vistos = l; }
        @Override public void onStartDiscoveryFailed(String t, int e) { }
        @Override public void onStopDiscoveryFailed(String t, int e) { }
        @Override public void onDiscoveryStarted(String t) { }
        @Override public void onDiscoveryStopped(String t) { }
        @Override public void onServiceFound(NsdServiceInfo s) { synchronized (vistos) { vistos.add(s); } }
        @Override public void onServiceLost(NsdServiceInfo s) { }
    }
    /** Lo que se anuncia en la red: aparatos con Telón y teles con Google Cast (estas, con "cast": su puerto). */
    private static JSONArray porAnuncios(Context ctx, long ms) {
        NsdManager nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        List<NsdServiceInfo> vistos = new ArrayList<>(); List<Oido> oyen = new ArrayList<>();
        for (String tipo : new String[]{TIPO, CAST}) { Oido o = new Oido(vistos); try { nsd.discoverServices(tipo, NsdManager.PROTOCOL_DNS_SD, o); oyen.add(o); } catch (Exception ignorado) { } }
        try { Thread.sleep(ms); } catch (InterruptedException ignorado) { }
        for (Oido o : oyen) try { nsd.stopServiceDiscovery(o); } catch (Exception ignorado) { }

        // Averiguar la IP de cada una (de una en una: Android no deja hacer varias a la vez)
        JSONArray teles = new JSONArray();
        List<NsdServiceInfo> copia;
        synchronized (vistos) { copia = new ArrayList<>(vistos); }
        for (NsdServiceInfo s : copia) {
            CountDownLatch hecho = new CountDownLatch(1);
            final NsdServiceInfo[] res = new NsdServiceInfo[1];
            try {
                nsd.resolveService(s, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo i, int e) { hecho.countDown(); }
                    @Override public void onServiceResolved(NsdServiceInfo i) { res[0] = i; hecho.countDown(); }
                });
                hecho.await(3, TimeUnit.SECONDS);
                NsdServiceInfo r = res[0]; if (r == null || r.getHost() == null) continue;
                String ip = r.getHost().getHostAddress();
                if (String.valueOf(s.getServiceType()).contains("googlecast")) {
                    // «ca» dice de qué es capaz: el 1 es que tiene pantalla (los altavoces no)
                    String ca = dato(r, "ca"), nombre = dato(r, "fn"); int que = 1; try { que = Integer.parseInt(ca); } catch (NumberFormatException sinDecir) { }
                    if ((que & 1) == 0 || !(r.getHost() instanceof Inet4Address)) continue;
                    teles.put(new JSONObject().put("nombre", !nombre.isEmpty() ? nombre : r.getServiceName()).put("ip", ip).put("cast", r.getPort()).put("modelo", dato(r, "md")));
                    continue;
                }
                JSONObject t = new JSONObject().put("nombre", r.getServiceName()).put("ip", ip).put("puerto", r.getPort());
                // Los ordenadores con la app se anuncian con rol=pc: se les manda vídeo y se usa
                // el móvil de mando, pero no son el punto de encuentro de casa (eso es la caja)
                if ("pc".equals(dato(r, "rol"))) t.put("pc", true);
                if (!dato(r, "id").isEmpty()) t.put("id", dato(r, "id"));
                teles.put(t);
            } catch (Exception ignorado) { }
        }
        return teles;
    }
    /** Las que salen por varios sitios son una sola: con Telón, eso basta; si no, Google Cast, y DLNA por si acaso. */
    static JSONArray juntar(JSONArray anuncios, JSONArray dlna) {
        java.util.LinkedHashMap<String, JSONObject> con = new java.util.LinkedHashMap<>(), sin = new java.util.LinkedHashMap<>();
        for (int i = 0; i < anuncios.length(); i++) { JSONObject t = anuncios.optJSONObject(i); (t.has("cast") ? sin : con).putIfAbsent(t.optString("ip"), t); }
        for (int i = 0; i < dlna.length(); i++) { JSONObject t = dlna.optJSONObject(i), y = sin.get(t.optString("ip")); if (y == null) sin.put(t.optString("ip"), t); else try { y.put("dlna", t.optString("dlna")).put("sonido", t.optString("sonido")); } catch (Exception ignorado) { } }
        JSONArray r = new JSONArray(); for (JSONObject t : con.values()) r.put(t);
        for (JSONObject t : sin.values()) if (!con.containsKey(t.optString("ip"))) r.put(t);
        return r;
    }
    private static String dato(NsdServiceInfo s, String cual) { byte[] b = s.getAttributes() != null ? s.getAttributes().get(cual) : null; return b == null ? "" : new String(b, java.nio.charset.StandardCharsets.UTF_8); }

    /** ¿Hay una tele con Google Cast en esta dirección? Para las que no se anuncian (o el router no deja pasar el anuncio). */
    static JSONObject cast(String ip, int ms) {
        try (Socket s = new Socket()) { s.connect(new InetSocketAddress(ip, Cast.PUERTO), ms); } catch (Exception e) { return null; }
        try {
            JSONObject t = new JSONObject().put("nombre", "Tele " + ip).put("ip", ip).put("cast", Cast.PUERTO);
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL("http://" + ip + ":8008/setup/eureka_info?params=name,device_info").openConnection();
                c.setConnectTimeout(1500); c.setReadTimeout(2000); java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                try (java.io.InputStream in = c.getInputStream()) { byte[] b = new byte[2048]; int k; while (o.size() < 100_000 && (k = in.read(b)) > 0) o.write(b, 0, k); }
                JSONObject r = new JSONObject(o.toString("UTF-8")), d = r.optJSONObject("device_info"), q = d == null ? null : d.optJSONObject("capabilities");
                if (q != null && !q.optBoolean("display_supported", true)) return null;          // un altavoz
                if (!r.optString("name").isEmpty()) t.put("nombre", r.getString("name"));
            } catch (Exception noLoDice) { t.put("sinNombre", true); }
            return t;
        } catch (Exception e) { return null; }
    }
}

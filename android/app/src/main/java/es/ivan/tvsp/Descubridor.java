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

    static final String TIPO = "_tvsp._tcp.";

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

    /** El móvil busca teles durante "ms" milisegundos: [{nombre, ip, puerto, id, pc?}] */
    static JSONArray buscar(Context ctx, long ms) {
        final JSONArray[] llamando = {new JSONArray()};
        Thread t = new Thread(() -> llamando[0] = barrer());
        t.start();
        JSONArray r = porAnuncios(ctx, ms);
        try { t.join(6000); } catch (InterruptedException ignorado) { }
        for (int i = 0; i < llamando[0].length(); i++) {
            JSONObject x = llamando[0].optJSONObject(i);
            boolean esta = false;
            for (int k = 0; k < r.length(); k++) esta |= r.optJSONObject(k).optString("ip").equals(x.optString("ip"));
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

    /** Llamar al puerto de Telón en las 254 direcciones de la red (dura unos 3 s). */
    private static JSONArray barrer() {
        List<String> yo = mias();
        List<JSONObject> l = Collections.synchronizedList(new ArrayList<>());
        if (yo.isEmpty()) return new JSONArray();
        String base = yo.get(0).substring(0, yo.get(0).lastIndexOf('.') + 1);
        ExecutorService hilos = Executors.newFixedThreadPool(48);
        for (int n = 1; n < 255; n++) {
            final String ip = base + n;
            if (yo.contains(ip)) continue;
            hilos.execute(() -> {
                try (Socket s = new Socket()) { s.connect(new InetSocketAddress(ip, PUERTO), 600); } catch (Exception e) { return; }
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
        try { hilos.awaitTermination(5, TimeUnit.SECONDS); } catch (InterruptedException ignorado) { }
        hilos.shutdownNow();
        return new JSONArray(new ArrayList<>(l));
    }

    private static JSONArray porAnuncios(Context ctx, long ms) {
        NsdManager nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
        List<NsdServiceInfo> vistos = new ArrayList<>();
        NsdManager.DiscoveryListener l = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String t, int e) { }
            @Override public void onStopDiscoveryFailed(String t, int e) { }
            @Override public void onDiscoveryStarted(String t) { }
            @Override public void onDiscoveryStopped(String t) { }
            @Override public void onServiceFound(NsdServiceInfo s) { synchronized (vistos) { vistos.add(s); } }
            @Override public void onServiceLost(NsdServiceInfo s) { }
        };
        try { nsd.discoverServices(TIPO, NsdManager.PROTOCOL_DNS_SD, l); } catch (Exception e) { return new JSONArray(); }
        try { Thread.sleep(ms); } catch (InterruptedException ignorado) { }
        try { nsd.stopServiceDiscovery(l); } catch (Exception ignorado) { }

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
                if (res[0] != null && res[0].getHost() != null) {
                    JSONObject t = new JSONObject().put("nombre", res[0].getServiceName())
                            .put("ip", res[0].getHost().getHostAddress()).put("puerto", res[0].getPort());
                    // Los ordenadores con la app se anuncian con rol=pc: se les manda vídeo y se usa
                    // el móvil de mando, pero no son el punto de encuentro de casa (eso es la caja)
                    byte[] rol = res[0].getAttributes() != null ? res[0].getAttributes().get("rol") : null;
                    if (rol != null && "pc".equals(new String(rol, java.nio.charset.StandardCharsets.UTF_8))) t.put("pc", true);
                    byte[] id = res[0].getAttributes() != null ? res[0].getAttributes().get("id") : null;
                    if (id != null) t.put("id", new String(id, java.nio.charset.StandardCharsets.UTF_8));
                    teles.put(t);
                }
            } catch (Exception ignorado) { }
        }
        return teles;
    }
}

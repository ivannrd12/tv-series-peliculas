package es.ivan.tvsp;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Teles con nuestra app en la misma Wi‑Fi, sin PC.
 * Cada tele se anuncia en la red como "_tvsp._tcp" (como hacen Chromecast o las
 * impresoras) y el móvil las busca. Así funciona en cualquier casa sin configurar nada.
 */
public class Descubridor {

    static final String TIPO = "_tvsp._tcp.";

    /** La tele se anuncia (lo llama ReceptorService). Devuelve el objeto para dejar de anunciarse. */
    static NsdManager.RegistrationListener anunciar(Context ctx, String nombre, int puerto) {
        NsdServiceInfo info = new NsdServiceInfo();
        info.setServiceName(nombre);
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

    /** El móvil busca teles durante "ms" milisegundos: [{nombre, ip, puerto}] */
    static JSONArray buscar(Context ctx, long ms) {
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
                    teles.put(t);
                }
            } catch (Exception ignorado) { }
        }
        return teles;
    }
}

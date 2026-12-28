package es.ivan.tvsp;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * «¿Por qué se corta?»: cuando un canal se para, se mide de verdad cada tramo del camino
 * y se dice en claro dónde está el problema.
 *
 *   1. La red de casa: ¿Wi‑Fi o cable? Señal (dBm) y velocidad del enlace con el router.
 *   2. Internet: velocidad real bajando 3 MB de un servidor rápido (Cloudflare).
 *   3. El servidor del proveedor: ¿responde?, ¿cuánto tarda?, ¿acepta la cuenta?
 *   4. El canal: lo que está enviando el proveedor (medido mientras se veía) frente a
 *      lo que necesita el canal para verse bien (su "peso", sacado del propio vídeo).
 *
 * Con eso se elige UNA conclusión, la más probable, con sus números.
 * Todo corre en un hilo aparte y tarda unos 3–6 segundos.
 */
final class DiagnosticoCortes {
    private DiagnosticoCortes() { }

    /** Lo que sabe el reproductor del canal cuando se pide el diagnóstico. */
    static final class Canal {
        String url = "";              // dirección del canal (ya con usuario y contraseña)
        long recibe = -1;             // bits/s que envía el proveedor (media de los últimos 30 s), -1 = no se sabe
        long necesita = 0;            // bits/s que necesita el canal, 0 = no se sabe
        int reconexiones = 0;         // veces que se ha tenido que reconectar en esta sesión
        boolean nunca;                // no ha llegado a verse
        int http;                     // y lo que contestó entonces el servidor (0 = nada claro)
    }

    static final class Resultado {
        final List<String> lineas = new ArrayList<>();   // "✓ …" / "✗ …" / "· …"
        String conclusion = "";
        String texto() { return conclusion + "\n\n" + String.join("\n", lineas); }
    }

    interface Al { void listo(Resultado r); }

    static void analizar(Context c, Canal canal, Al al) {
        new Thread(() -> {
            Resultado r = new Resultado();
            try { hacer(c.getApplicationContext(), canal, r); }
            catch (Exception e) { r.conclusion = "No se pudo completar el diagnóstico (" + e.getMessage() + ")"; }
            Diagnostico.apuntar("Diagnóstico de corte: " + r.conclusion.replace('\n', ' '));
            al.listo(r);
        }, "diagnostico").start();
    }

    // ------------------------------------------------------------------

    private static void hacer(Context c, Canal canal, Resultado r) {
        // 1. Red de casa
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities cap = cm.getNetworkCapabilities(cm.getActiveNetwork());
        boolean hayRed = cap != null;
        boolean cable = hayRed && cap.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET);
        boolean wifi = hayRed && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
        int dbm = 0, enlace = 0;
        if (wifi) {
            @SuppressWarnings("deprecation")
            WifiInfo w = ((WifiManager) c.getSystemService(Context.WIFI_SERVICE)).getConnectionInfo();
            if (w != null) { dbm = w.getRssi(); enlace = w.getLinkSpeed(); }
        }
        boolean wifiDebil = wifi && dbm != 0 && (dbm < -75 || (enlace > 0 && enlace < 20));
        if (!hayRed) r.lineas.add("✗ Sin conexión a ninguna red");
        else if (cable) r.lineas.add("✓ Conectado por cable");
        else if (wifi) r.lineas.add((wifiDebil ? "✗" : "✓") + " Wi‑Fi: señal " + dbm + " dBm (" + calidad(dbm) + ")"
                + (enlace > 0 ? ", enlace " + enlace + " Mb/s" : ""));

        // 2. Internet
        double mbps = -1;
        long t0 = System.currentTimeMillis();
        try {
            HttpURLConnection h = abrir("https://speed.cloudflare.com/__down?bytes=3000000", 5000, 10000);
            long bytes = 0;
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[32768]; int n;
                while ((n = in.read(b)) > 0) { bytes += n; if (System.currentTimeMillis() - t0 > 8000) break; }
            }
            mbps = bytes * 8 / 1e6 / Math.max(0.2, (System.currentTimeMillis() - t0) / 1000.0);
            h.disconnect();
        } catch (Exception ignorado) { }
        final int lineaInternet = r.lineas.size();
        if (mbps < 0) r.lineas.add("✗ Internet no responde");
        else r.lineas.add((mbps < 8 ? "✗" : "✓") + " Internet: " + mb(mbps) + " Mb/s");

        // 3. Servidor del proveedor
        String host = "", servidor = "";
        int puerto = 80;
        long ms = -1;
        int codigo = 0;
        org.json.JSONObject cuenta = null;
        try {
            URL u = new URL(canal.url);
            host = u.getHost();
            puerto = u.getPort() > 0 ? u.getPort() : u.getDefaultPort();
            long a = System.currentTimeMillis();
            try (Socket s = new Socket()) { s.connect(new InetSocketAddress(host, puerto), 4000); }
            ms = System.currentTimeMillis() - a;
            // Si es tipo Xtream, preguntar por la cuenta (no abre ningún canal: no gasta la conexión)
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("^(https?://[^/]+)/(?:live/)?([^/]+)/([^/]+)/\\d+").matcher(canal.url);
            if (m.find()) {
                HttpURLConnection h = abrir(m.group(1) + "/player_api.php?username=" + m.group(2) + "&password=" + m.group(3), 4000, 6000);
                codigo = h.getResponseCode();
                if (canal.nunca && codigo == 200) try (InputStream in = h.getInputStream()) {
                    java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                    byte[] b = new byte[4096]; int n;
                    while (o.size() < 200_000 && (n = in.read(b)) > 0) o.write(b, 0, n);
                    cuenta = new org.json.JSONObject(o.toString("UTF-8")).optJSONObject("user_info");
                } catch (Exception ignorado) { }                    // no es de los que lo dicen
                h.disconnect();
            }
        } catch (Exception ignorado) { }
        if (mbps < 0 && ms >= 0) r.lineas.set(lineaInternet, "· No se ha podido medir la velocidad de internet");   // el proveedor sí contesta
        servidor = host.isEmpty() ? "el servidor del proveedor" : "el servidor del proveedor (" + host + ")";
        if (ms < 0) r.lineas.add("✗ El servidor del proveedor no responde");
        else r.lineas.add((ms > 800 || codigo >= 400 ? "✗" : "✓") + " Servidor del proveedor: responde en " + ms + " ms"
                + (codigo >= 400 ? " pero rechaza la cuenta (error " + codigo + ")" : ""));

        // 4. El canal
        if (canal.recibe >= 0) {
            String nec = canal.necesita > 0 ? ", y el canal necesita " + mb(canal.necesita / 1e6) : "";
            boolean corto = canal.necesita > 0 ? canal.recibe < canal.necesita * 1.1 : canal.recibe < 1_500_000;
            r.lineas.add((corto ? "✗" : "✓") + " Este canal llega a " + mb(canal.recibe / 1e6) + " Mb/s" + nec);
        }
        if (canal.reconexiones > 0) r.lineas.add("· Se ha tenido que reconectar " + canal.reconexiones + " " + (canal.reconexiones == 1 ? "vez" : "veces"));

        // Conclusión: de lo más cercano a casa a lo más lejano
        String deEse = canal.nunca ? deEseCanal(canal.http, cuenta) : "";
        boolean canalCorto = canal.recibe >= 0 && (canal.necesita > 0 ? canal.recibe < canal.necesita * 1.1 : canal.recibe < 1_500_000);
        if (!hayRed) r.conclusion = "El aparato no tiene conexión a la red. Revisa el Wi‑Fi o el cable.";
        else if (wifiDebil) r.conclusion = "El problema está en tu casa: la señal Wi‑Fi de este aparato es débil ("
                + dbm + " dBm). Acerca el router, quita obstáculos o conéctalo por cable.";
        else if (!deEse.isEmpty() && ms >= 0 && codigo != 401 && codigo != 403 && codigo != 404) r.conclusion = deEse;
        else if (mbps >= 0 && mbps < 8) r.conclusion = "Tu conexión a internet va lenta ahora mismo (" + mb(mbps)
                + " Mb/s). Puede que otro aparato de casa esté descargando, o que sea cosa de tu operador.";
        else if (mbps < 0 && ms < 0) r.conclusion = "No hay salida a internet. Revisa el router.";
        else if (ms < 0) r.conclusion = "Tu internet va bien, pero " + servidor + " no responde. Es cosa del proveedor: espera unos minutos.";
        else if (codigo == 401 || codigo == 403 || codigo == 404) r.conclusion = "Tu internet va bien, pero " + servidor
                + " rechaza la cuenta. Puede que otro aparato la esté usando o que haya caducado.";
        else if (canalCorto) r.conclusion = "Tu internet va bien" + (mbps > 0 ? " (" + mb(mbps) + " Mb/s)" : "") + ", pero el proveedor solo está enviando este canal a "
                + mb(canal.recibe / 1e6) + " Mb/s" + (canal.necesita > 0 ? " y necesita " + mb(canal.necesita / 1e6) : "")
                + ". Es cosa del proveedor (servidor saturado). Suele pasar en partidos importantes.";
        else if (ms > 800) r.conclusion = "Tu internet va bien, pero " + servidor + " tarda mucho en responder (" + ms
                + " ms). Es cosa del proveedor: está saturado.";
        else if (canal.reconexiones >= 3) r.conclusion = "Tu red y el proveedor van bien, pero este canal se ha cortado "
                + canal.reconexiones + " veces. Parece cosa de este canal en concreto: prueba otro y vuelve más tarde.";
        else r.conclusion = "Ahora mismo todo va bien (red, internet y proveedor). El corte fue momentáneo o es cosa de este canal.";
    }

    /** Un canal que no se abre, con la red bien: ¿es la cuenta o es ese canal? (lo mismo en diagnostico.js y Diagnostico.swift). "" = no está claro. */
    static String deEseCanal(int http, org.json.JSONObject cuenta) {
        String error = http > 0 ? " (error " + http + ")" : "";
        if (http == 404 || http == 410) return "Tu proveedor no tiene ahora este canal" + error + ". Actualiza la lista en Ajustes o prueba con otro.";
        if (cuenta == null) return http >= 400 ? "El servidor no deja ver este canal" + error + ". Puede que tu cuenta se esté usando en otro aparato, o que haya caducado." : "";
        String estado = cuenta.optString("status");
        if (estado.isEmpty() ? cuenta.optInt("auth") != 1 : !estado.equals("Active")) return "Tu cuenta no está activa: puede que haya caducado. Pregunta a tu proveedor.";
        int usa = cuenta.optInt("active_cons"), maximo = cuenta.optInt("max_connections");
        if (maximo > 0 && usa >= maximo) return "Tu proveedor dice que la cuenta está en uso (" + usa + " de " + maximo + ")" + error + ". Si acabas de cerrar algo, espera un minuto y prueba otra vez.";
        return "Tu proveedor no está dando este canal ahora" + error + ". Tu cuenta y tu internet van bien: prueba con otro.";
    }

    private static HttpURLConnection abrir(String url, int conectar, int leer) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(conectar);
        h.setReadTimeout(leer);
        h.setRequestProperty("User-Agent", "VLC/3.0.20 LibVLC/3.0.20");
        return h;
    }

    private static String calidad(int dbm) {
        return dbm >= -55 ? "excelente" : dbm >= -67 ? "buena" : dbm >= -75 ? "justa" : "débil";
    }

    private static String mb(double mbps) { return String.format(Locale.ROOT, mbps >= 10 ? "%.0f" : "%.1f", mbps).replace('.', ','); }
}

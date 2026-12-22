package es.ivan.tvsp;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * La caja Xiaomi hace de "intermediario" para la Samsung de la cocina.
 *
 * El servidor IPTV solo deja ver los canales a reproductores que se presentan como
 * VLC (por eso la app y el PC se presentan así). La Samsung se presenta como
 * Samsung y la rechaza: "error inesperado". Solución: la Samsung le pide el vídeo
 * a la caja (GET /relevo?u=enlace) y la caja lo pide al servidor IPTV como VLC y
 * se lo va pasando tal cual. No se convierte nada: la caja apenas trabaja y no
 * hace falta el PC.
 */
public class Relevo {

    private static final String AGENTE = "VLC/3.0.20 LibVLC/3.0.20";
    /** Una conexión por enlace: si la Samsung vuelve a pedirlo, se corta la anterior
     *  (muchas cuentas IPTV solo admiten una conexión a la vez). */
    private static final Map<String, HttpURLConnection> abiertas = new HashMap<>();

    public static void servir(String metodo, String ruta, String rango, OutputStream out) throws Exception {
        String u = null;
        int q = ruta.indexOf('?');
        if (q >= 0) for (String par : ruta.substring(q + 1).split("&"))
            if (par.startsWith("u=")) u = URLDecoder.decode(par.substring(2), "UTF-8");
        if (u == null) { cabeceras(out, 400, "text/plain", -1, null, false); return; }

        HttpURLConnection c = abrir(u, metodo.equals("HEAD") ? "HEAD" : "GET", rango);
        if (c == null) { cabeceras(out, 502, "text/plain", -1, null, false); return; }
        if (!metodo.equals("HEAD")) synchronized (abiertas) {
            HttpURLConnection vieja = abiertas.put(u, c);
            if (vieja != null && vieja != c) try { vieja.disconnect(); } catch (Exception ignorado) { }
        }
        try {
            int cod = c.getResponseCode();
            String tipo = tipoDe(u, c.getContentType());
            long largo = c.getContentLengthLong();
            String rangoResp = c.getHeaderField("Content-Range");
            boolean saltable = rangoResp != null || "bytes".equalsIgnoreCase(c.getHeaderField("Accept-Ranges"));
            cabeceras(out, cod == 206 ? 206 : (cod < 400 ? 200 : cod), tipo, largo, rangoResp, saltable);
            if (metodo.equals("HEAD") || cod >= 400) return;
            InputStream in = c.getInputStream();
            byte[] b = new byte[64 * 1024];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);   // hasta que la tele se vaya
        } finally {
            c.disconnect();
            synchronized (abiertas) { if (abiertas.get(u) == c) abiertas.remove(u); }
        }
    }

    /** Abre el enlace como VLC, siguiendo redirecciones (también de http a https). */
    private static HttpURLConnection abrir(String url, String metodo, String rango) {
        try {
            for (int i = 0; i < 5; i++) {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setRequestMethod(metodo);
                c.setConnectTimeout(8000); c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", AGENTE);
                c.setRequestProperty("Accept-Encoding", "identity");   // sin comprimir, como VLC
                if (rango != null) c.setRequestProperty("Range", rango);
                int cod = c.getResponseCode();
                String loc = c.getHeaderField("Location");
                if (cod >= 300 && cod < 400 && loc != null) {
                    c.disconnect();
                    url = new URL(new URL(url), loc).toString();
                    continue;
                }
                return c;
            }
        } catch (Exception ignorado) { }
        return null;
    }

    /** Los servidores IPTV a veces no dicen qué es: se deduce por el enlace. */
    private static String tipoDe(String url, String tipo) {
        if (tipo != null && tipo.startsWith("video/")) return tipo;
        String u = url.toLowerCase(Locale.ROOT);
        if (u.contains(".mkv")) return "video/x-mkv";
        if (u.contains(".mp4") || u.contains(".m4v")) return "video/mp4";
        if (u.contains(".avi")) return "video/x-msvideo";
        return "video/mpeg";                                  // directos: MPEG‑TS
    }

    private static void cabeceras(OutputStream out, int cod, String tipo, long largo, String rango,
                                  boolean saltable) throws Exception {
        StringBuilder h = new StringBuilder("HTTP/1.1 ").append(cod).append(cod == 206 ? " Partial Content" : " OK").append("\r\n")
                .append("Content-Type: ").append(tipo).append("\r\n")
                .append("transferMode.dlna.org: Streaming\r\n")
                .append("contentFeatures.dlna.org: ")
                .append(saltable ? "DLNA.ORG_OP=01;DLNA.ORG_CI=0" : "DLNA.ORG_OP=00;DLNA.ORG_CI=0")
                .append(";DLNA.ORG_FLAGS=01700000000000000000000000000000\r\n")
                .append("Connection: close\r\n");
        if (saltable) h.append("Accept-Ranges: bytes\r\n");
        if (largo >= 0) h.append("Content-Length: ").append(largo).append("\r\n");
        if (rango != null) h.append("Content-Range: ").append(rango).append("\r\n");
        h.append("\r\n");
        out.write(h.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }
}

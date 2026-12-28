package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;

/**
 * Qué contesta un servidor cuando se le pide un vídeo, sin abrir el reproductor: solo el principio, siguiendo a mano las
 * redirecciones para saber qué servidor lo manda de verdad. Para «Comprobar por qué no se ve» (web/js/datos/comprobar.js,
 * que es quien lo entiende y tapa los nombres). Igual que escritorio/nativo/mirainicio.js.
 */
final class MiraInicio {
    private MiraInicio() { }

    /** { saltos: [{ http, a: "http://servidor:puerto" }], http, tipo, largo, rango, ms, error }; lo que ha llegado, en cuerpo. */
    static JSONObject mirar(String url, int bytes, ByteArrayOutputStream cuerpo) {
        JSONObject r = new JSONObject();
        JSONArray saltos = new JSONArray();
        try { Turno.mia().paso(() -> true); } catch (InterruptedException e) { return r; }
        long t0 = System.currentTimeMillis();
        HttpURLConnection c = null;
        try {
            r.put("saltos", saltos);
            for (int i = 0; i < 10; i++) {
                URL u = new URL(url);
                JSONObject salto = new JSONObject().put("http", 0).put("a", servidor(u));
                saltos.put(salto);
                c = (HttpURLConnection) u.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(8_000); c.setReadTimeout(12_000);                  // (como el reproductor)
                c.setRequestProperty("User-Agent", Enlace.AGENTE);
                c.setRequestProperty("Accept-Encoding", "identity");
                c.setRequestProperty("Range", "bytes=0-" + (bytes - 1));
                int http = c.getResponseCode();
                salto.put("http", http);
                String va = c.getHeaderField("Location");
                if (http / 100 == 3 && va != null) { c.disconnect(); url = new URL(u, va).toString(); continue; }
                r.put("http", http).put("tipo", c.getContentType() == null ? "" : c.getContentType()).put("rango", http == 206);
                r.put("largo", largo(c.getHeaderField("Content-Range"), c.getHeaderField("Content-Length")));
                try (InputStream in = http >= 400 ? c.getErrorStream() : c.getInputStream()) {
                    byte[] t = new byte[16384];
                    int n;
                    while (in != null && cuerpo.size() < bytes && (n = in.read(t, 0, Math.min(t.length, bytes - cuerpo.size()))) > 0) {
                        cuerpo.write(t, 0, n);
                        if (System.currentTimeMillis() - t0 > 25_000) break;           // va muy lento: con lo que haya
                    }
                }
                break;
            }
            if (!r.has("http")) r.put("error", "corta");                              // no paran de mandar a otro sitio
        } catch (Exception e) {
            try { r.put("error", error(e)); } catch (Exception ignorado) { }
        } finally {
            Turno.mia().cerrando(cuerpo.size() > 0);
            if (c != null) c.disconnect();                                           // que el proveedor suelte la conexión ya
            Turno.mia().cerrada();
        }
        try { r.put("ms", System.currentTimeMillis() - t0); } catch (Exception ignorado) { }
        return r;
    }

    static String servidor(URL u) { return u.getProtocol() + "://" + u.getHost() + ":" + (u.getPort() > 0 ? u.getPort() : u.getDefaultPort()); }

    /** El tamaño del archivo entero: de «bytes 0-99/1234» o de Content-Length. */
    static long largo(String rango, String contenido) {
        try {
            if (rango != null && rango.contains("/")) return Long.parseLong(rango.substring(rango.lastIndexOf('/') + 1).trim());
            return contenido == null ? 0 : Long.parseLong(contenido.trim());
        } catch (NumberFormatException e) { return 0; }
    }

    static String error(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof UnknownHostException) return "dns";
            if (t instanceof SocketTimeoutException) return "tiempo";
            if (t instanceof java.security.cert.CertificateException || t instanceof javax.net.ssl.SSLHandshakeException) return "certificado";
            String m = String.valueOf(t.getMessage()).toLowerCase(java.util.Locale.ROOT);
            if (t instanceof ConnectException) return m.contains("refused") ? "rechaza" : m.contains("timed out") ? "tiempo" : "red";
            if (m.contains("reset") || m.contains("unexpected end") || m.contains("broken pipe") || t instanceof java.io.EOFException) return "corta";
        }
        return "red";
    }
}

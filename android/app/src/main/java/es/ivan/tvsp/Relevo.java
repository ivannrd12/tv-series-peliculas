package es.ivan.tvsp;

import java.io.OutputStream;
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

    /** Una conexión por tele: si vuelve a pedir algo (otro canal, u otro punto de la película), se cierra la
     *  anterior antes de abrir la nueva (muchas cuentas IPTV solo admiten una conexión a la vez). */
    private static final Map<String, Enlace> abiertas = new HashMap<>();

    public static void servir(String metodo, String ruta, String rango, OutputStream out, String tele) throws Exception {
        String u = null;
        int q = ruta.indexOf('?');
        if (q >= 0) for (String par : ruta.substring(q + 1).split("&"))
            if (par.startsWith("u=")) u = URLDecoder.decode(par.substring(2), "UTF-8");
        if (u == null) { cabeceras(out, 400, "text/plain", -1, null, false); return; }

        boolean soloPregunta = metodo.equals("HEAD");
        Enlace c = new Enlace(Turno.mia(), u);
        c.rango = rango; if (soloPregunta) c.metodo = "HEAD";
        Enlace vieja;
        synchronized (abiertas) { vieja = abiertas.put(tele, c); }
        if (vieja != null) vieja.cerrar();
        try {
            try { c.abrir(u, -1, 12_000, () -> true); }
            catch (Enlace.NoDa e) { cabeceras(out, e.http >= 400 ? e.http : 502, "text/plain", -1, null, false); return; }
            cabeceras(out, c.parte ? 206 : 200, tipoDe(u, c.tipo), c.largo, c.trozo, c.parte || c.saltable);
            if (soloPregunta) return;
            byte[] b = new byte[64 * 1024];
            for (int n; (n = c.leer(b, 0, b.length)) > 0; ) out.write(b, 0, n);   // hasta que la tele se vaya
        } finally {
            c.cerrar();
            synchronized (abiertas) { if (abiertas.get(tele) == c) abiertas.remove(tele); }
        }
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

package es.ivan.tvsp;

import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Listas HLS (.m3u8), para poder grabarlas.
 * Un .m3u8 no es vídeo: es una lista de trozos que se renueva cada pocos segundos. Antes, si la
 * dirección .ts fallaba y se probaba la .m3u8, se guardaba el texto de la lista en vez del vídeo.
 * Aquí solo se lee la lista; quien baja los trozos es GrabacionServicio. (Igual que nativo/hls.js.)
 */
final class Hls {
    private Hls() { }

    static final class Trozo { final long n; final String url; Trozo(long n, String url) { this.n = n; this.url = url; } }

    static final class Lista {
        String mejor;                                       // lista maestra: la variante de más calidad (si no, null)
        final List<Trozo> trozos = new ArrayList<>();
        int duracion = 6;                                   // segundos de cada trozo, como mucho
        boolean fin, cifrada;
    }

    static boolean esHls(String url) { return url.toLowerCase(java.util.Locale.ROOT).matches("(?s).*\\.m3u8(\\?.*)?$"); }

    private static final Pattern ANCHO = Pattern.compile("[:,]BANDWIDTH=(\\d+)");

    static Lista leer(String texto, String base) throws Exception {
        String[] lineas = texto.trim().split("\\s*\\r?\\n\\s*");
        if (!lineas[0].startsWith("#EXTM3U")) throw new Exception("el canal no es una lista HLS");
        Lista l = new Lista();
        long ancho = -1, secuencia = 0;
        URL b = new URL(base);
        for (int i = 0; i < lineas.length; i++) {
            String s = lineas[i].trim();
            if (s.startsWith("#EXT-X-STREAM-INF")) {
                Matcher m = ANCHO.matcher(s);
                long a = m.find() ? Long.parseLong(m.group(1)) : 0;
                for (int j = i + 1; j < lineas.length; j++) if (!lineas[j].startsWith("#")) {
                    if (a > ancho) { ancho = a; l.mejor = new URL(b, lineas[j].trim()).toString(); }
                    break;
                }
            } else if (s.startsWith("#EXT-X-MEDIA-SEQUENCE:")) secuencia = Long.parseLong(s.substring(22).trim());
            else if (s.startsWith("#EXT-X-TARGETDURATION:")) l.duracion = Math.max(1, (int) Double.parseDouble(s.substring(22).trim()));
            else if (s.startsWith("#EXT-X-KEY") && !s.contains("METHOD=NONE")) l.cifrada = true;
            else if (s.equals("#EXT-X-ENDLIST")) l.fin = true;
            else if (!s.isEmpty() && !s.startsWith("#") && l.mejor == null)
                l.trozos.add(new Trozo(secuencia + l.trozos.size(), new URL(b, s).toString()));
        }
        return l;
    }
}

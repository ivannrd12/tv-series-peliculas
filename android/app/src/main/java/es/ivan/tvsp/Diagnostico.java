package es.ivan.tvsp;

import java.text.SimpleDateFormat;
import java.util.ArrayDeque;
import java.util.Date;
import java.util.Locale;

/**
 * Libreta de lo que pasa al reproducir (reconexiones, cortes, recuperaciones…).
 * Se ve en la app: Ajustes → Diagnóstico de reproducción. Sirve para saber si los
 * parones vienen de la Wi‑Fi, del servidor IPTV o del reproductor.
 */
public class Diagnostico {
    private static final ArrayDeque<String> lineas = new ArrayDeque<>();
    private static final SimpleDateFormat HORA = new SimpleDateFormat("HH:mm:ss", Locale.ROOT);

    public static synchronized void apuntar(String texto) {
        lineas.addLast(HORA.format(new Date()) + "  " + texto);
        while (lineas.size() > 150) lineas.removeFirst();
    }

    public static synchronized String texto() {
        StringBuilder b = new StringBuilder();
        for (String l : lineas) b.append(l).append('\n');
        return b.toString();
    }
}

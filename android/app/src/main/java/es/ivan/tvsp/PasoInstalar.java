package es.ivan.tvsp;

import java.util.Locale;

/**
 * Qué hacer con lo que contesta el instalador de Android al actualizar la app (Actualizador.java).
 * Sin nada de Android dentro: se prueba en el PC (PasoInstalarTest).
 *
 * Android usa la MISMA respuesta («abortada», 3) para dos cosas muy distintas: que la persona diga que no, y que
 * Google Play Protect la pare o tarde demasiado en mirarla. Se distinguen por el código de dentro y por el mensaje.
 * Lo segundo casi nunca es definitivo: con el mismo archivo, la siguiente vez entra. Por eso se repite sola.
 */
final class PasoInstalar {
    private PasoInstalar() { }

    enum Que {
        /** Instalada. */ HECHO,
        /** Android quiere preguntar a la persona. */ PREGUNTAR,
        /** La paró la comprobación de Google (o se quedó a medias): se vuelve a instalar sola. */ OTRA_VEZ,
        /** La persona ha dicho que no: no es un fallo. */ DIJO_NO,
        /** No se puede: hay que decir por qué. */ FALLO
    }

    // PackageInstaller.STATUS_…
    static final int PENDIENTE = -1, BIEN = 0, FALLO = 1, BLOQUEADA = 2, ABORTADA = 3, NO_VALE = 4, CHOCA = 5, SIN_SITIO = 6, NO_ES_PARA_ESTE = 7, TARDO = 8;
    // El código de dentro (PackageManager.INSTALL_FAILED_…), que llega en «android.content.pm.extra.LEGACY_STATUS»
    static final int V_TARDO = -21, V_NO = -22, V_MAS_VIEJA = -25, V_RESTRINGIDO = -111;

    /** Cuántas veces se repite sola antes de decir que no se puede. */
    static final int REPETIR = 2;
    /**
     * Si la ha parado Google, más veces y dándole tiempo (segundos antes de cada una). Una versión recién publicada no la ha visto nunca: Play
     * Protect pide analizarla, tarda de medio minuto a un par de minutos y mientras tanto dice que no. Repitiéndola enseguida se gastaban las
     * veces antes de que acabara, y había que pulsar «Reintentar» a mano.
     */
    static final int[] ESPERA_GOOGLE = {15, 25, 40, 60, 60, 60};
    /** Android solo deja una instalación sin preguntar cada 30 s: antes de eso, volvería a salir su aviso. */
    static final long ENTRE_SILENCIOSAS = 31_000, RESPIRO = 1_500;
    /** Una actualización a medias se olvida pasado este rato (no se instala nada por sorpresa horas después). */
    static final long CADUCA = 20 * 60_000L;

    static Que decidir(int estado, int dentro, String mensaje, int repetidas) {
        String m = mensaje == null ? "" : mensaje.toLowerCase(Locale.ROOT);
        if (estado == BIEN) return Que.HECHO;
        if (estado == PENDIENTE) return Que.PREGUNTAR;
        if (estado == ABORTADA && !google(estado, dentro, mensaje) && (m.contains("user rejected") || m.contains("user cancel") || m.contains("canceled by user"))) return Que.DIJO_NO;
        boolean pasajero = google(estado, dentro, mensaje) || estado == ABORTADA || estado == TARDO || estado == FALLO;
        return pasajero && repetidas < (google(estado, dentro, mensaje) ? ESPERA_GOOGLE.length : REPETIR) ? Que.OTRA_VEZ : Que.FALLO;
    }

    /** ¿La ha parado la comprobación de Google (Play Protect)? */
    static boolean google(int estado, int dentro, String mensaje) {
        String m = mensaje == null ? "" : mensaje.toUpperCase(Locale.ROOT);
        return dentro == V_TARDO || dentro == V_NO || estado == BLOQUEADA || m.contains("VERIFICATION");
    }

    /** Cuánto esperar antes de repetirla: sinPreguntar = la anterior se lanzó sin que Android preguntara; hace = ms desde entonces. */
    static long espera(boolean sinPreguntar, long hace) {
        return sinPreguntar ? Math.max(RESPIRO, ENTRE_SILENCIOSAS - Math.max(0, hace)) : RESPIRO;
    }
    static long esperaGoogle(boolean sinPreguntar, long hace, int repetidas) { return Math.max(espera(sinPreguntar, hace), ESPERA_GOOGLE[Math.min(repetidas, ESPERA_GOOGLE.length - 1)] * 1000L); }

    /** Lo que se le dice a la persona cuando de verdad no se puede, con lo que hay que hacer. */
    static String texto(int estado, int dentro, String mensaje) {
        if (google(estado, dentro, mensaje)) return "Google Play Protect no ha dejado instalarla. Pulsa «Reintentar» y, en su aviso, «Más detalles» y después «Instalar de todas formas»";
        if (dentro == V_RESTRINGIDO) return "El aparato no ha dejado instalarla. Pulsa «Reintentar» y acepta su aviso";
        if (dentro == V_MAS_VIEJA) return "Ya tienes esta versión o una más nueva";
        switch (estado) {
            case SIN_SITIO: return "No queda sitio en el aparato para instalarla. Borra alguna descarga y vuelve a intentarlo";
            case CHOCA: case NO_ES_PARA_ESTE: return "Android no deja instalarla encima de esta. Instálala a mano desde la página de descargas";
            case NO_VALE: return "El archivo no se ha podido abrir. Pulsa «Reintentar» para descargarlo otra vez";
            default: return "Android no ha podido instalarla. Pulsa «Reintentar» o descárgala a mano";
        }
    }
}

package es.ivan.tvsp;

/**
 * Por qué no se ve una película o un capítulo, y qué hacer. Solo cuentas y textos: se prueba sin Android.
 *
 * Las películas suelen estar en otro servidor que los canales: puede fallar uno y el otro no.
 * Por eso se prueba la misma en los demás servidores de la cuenta (datos/servidores.js) y, si
 * ninguno puede, se dice lo que ha pasado de verdad en vez de un «no se puede reproducir».
 */
final class FalloPeli {
    enum Causa { NO_ESTA, RECHAZADA, SERVIDOR, RED, CERTIFICADO, NO_ES_VIDEO, FORMATO, OTRA }

    /** Si es por el formato, cuál («HEVC de 10 bits»). */
    String formato = "";
    private Causa causa;
    private int http;

    /** codigo: el de PlaybackException; http: lo que contestó el servidor (0 si no llegó a contestar). */
    static Causa de(int codigo, int http) {
        if (http >= 400) return deNombre(Turno.causa(http));
        if (codigo == 2005) return Causa.NO_ESTA;                                    // archivo del aparato
        if (codigo == 2003 || codigo >= 3000 && codigo < 4000) return Causa.NO_ES_VIDEO;     // contestó otra cosa (un aviso, una web)
        if (codigo >= 2000 && codigo < 3000) return Causa.RED;
        if (codigo >= 4000 && codigo < 6000) return Causa.FORMATO;
        return Causa.OTRA;
    }

    /** El nombre de la causa para la web (pantallas/nosve.js) y para nativo/fallopeli.js. */
    String nombre() { return (causa == null ? Causa.OTRA : causa).name().toLowerCase(java.util.Locale.ROOT); }
    int http() { return http; }

    /** De la causa que da Enlace.NoDa. */
    static Causa deNombre(String n) { try { return Causa.valueOf(n.toUpperCase(java.util.Locale.ROOT)); } catch (Exception e) { return Causa.OTRA; } }
    void apuntar(Causa c, int respuesta) { causa = c; http = respuesta; }

    /** ¿Es cosa del título, y no del servidor o de la red? (solo entonces se marca como caído) */
    boolean delTitulo() { return causa == Causa.NO_ESTA || causa == Causa.FORMATO; }

    /** tuya: de la lista del usuario (no de Jellyfin ni de sus vídeos); archivo: está guardado en el aparato. */
    String texto(boolean tuya, boolean archivo) {
        if (archivo && causa != Causa.FORMATO) return "No se puede abrir el archivo de este aparato. Bórralo y vuelve a descargarlo.";
        String error = http > 0 ? " (error " + http + ")" : "";
        switch (causa == null ? Causa.OTRA : causa) {
            case NO_ESTA: return (tuya ? "Tu proveedor ya no tiene este título" : "Este vídeo ya no está en su sitio") + error + ". Actualiza la lista en Ajustes o prueba con otro.";
            case RECHAZADA: return "El servidor no deja verlo" + error + "." + (tuya ? " Suele ser porque tu cuenta ya se está usando en otro aparato, o porque ha caducado." : "");
            case SERVIDOR: return "El servidor de las películas está fallando" + error + ". Es cosa " + (tuya ? "de tu proveedor" : "suya") + ": prueba dentro de un rato.";
            case RED: return "El servidor de las películas no contesta." + (tuya ? " Los canales suelen ir por otro distinto. Prueba dentro de un rato o con otra conexión a internet." : " Comprueba que está encendido y que hay conexión.");
            case CERTIFICADO: return "El servidor de las películas tiene mal su certificado de seguridad, y Android no deja conectarse a él. Es cosa " + (tuya ? "de tu proveedor" : "suya") + ".";
            case NO_ES_VIDEO: return "Lo que ha mandado el servidor no es un vídeo." + (tuya ? " Puede ser un aviso de tu proveedor o un bloqueo de tu compañía de internet." : "");
            case FORMATO: return "Este aparato no puede con el formato de este vídeo" + (formato.isEmpty() ? "" : " (" + formato + ")") + ". Prueba en otro o con otra versión.";
            default: return "No se puede reproducir. Prueba dentro de un rato o con otro título.";
        }
    }
}

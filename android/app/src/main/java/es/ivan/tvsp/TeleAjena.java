package es.ivan.tvsp;

/** Una tele sin Telón a la que se le manda vídeo: con Google Cast (Cast.java) o con DLNA (Dlna.java). La manda Emision.java. Todo esto tarda: nunca desde el hilo de la pantalla. */
interface TeleAjena {
    /** Qué hay que poner. */
    final class Video {
        String url, tipo, titulo = "", sub = "", imagen = ""; boolean directo; double inicio, dura;
        boolean ts;                                                  // (Cast) los trozos van en .ts y no en fMP4
        int ancho, alto; long largo = -1;                            // (DLNA)
    }
    /** Cómo está. que: "" (aún nada), "cargando", "viendo", "pausa", "fin" (se ha acabado), "error" (no ha podido), "fuera" (en la tele han puesto otra cosa o la han apagado). */
    final class Estado { String que = ""; double pos = -1, dura = -1; String motivo = ""; int volumen = -1; }

    void poner(Video v) throws Exception;
    void seguir() throws Exception;
    void pausar() throws Exception;
    void saltar(double s) throws Exception;
    /** De 0 a 100. */
    void volumen(int v) throws Exception;
    /** Dejar de verlo en la tele. */
    void parar();
    Estado estado() throws Exception;
    /** La dirección del móvil que ve la tele. */
    String desde() throws Exception;
    void cerrar();
}

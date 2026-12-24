package es.ivan.tvsp;

/**
 * ¿Se está viendo el directo o algo de antes?
 *
 * No se puede saber solo por los segundos que se va por detrás: aun en directo la imagen llega con un
 * retraso que sube y baja (lo que tarda la red y lo que se guarda por si acaso). Con un límite fijo, el
 * botón parpadeaba entre «En directo» y «Volver al directo». Así que lo que manda es lo que se ha hecho:
 * se está en directo hasta que se vuelve atrás, se pausa un rato o se queda muy atrás de verdad.
 */
final class EnDirecto {
    /** Pausas más cortas no cuentan · retraso que ya no es normal, y cuánto tiene que durar. */
    static final long PAUSA = 6_000, LEJOS = 40_000, DURANTE = 5_000;

    private boolean atras;
    private long lejosDesde, pausado;

    boolean atras() { return atras; }

    /** Canal recién abierto o «Volver al directo». */
    void alDirecto() { atras = false; lejosDesde = 0; pausado = 0; }
    /** Se ha elegido ver algo de antes. */
    void alPasado() { atras = true; lejosDesde = 0; }
    void pausa(long ahora) { pausado = ahora; }
    void sigue(long ahora) { if (pausado > 0 && ahora - pausado > PAUSA) alPasado(); pausado = 0; }

    /** Cada medio segundo, con lo que se va por detrás. */
    boolean mirar(long retraso, long ahora) {
        if (atras) return true;
        if (retraso < LEJOS) lejosDesde = 0;
        else if (lejosDesde == 0) lejosDesde = ahora;
        else if (ahora - lejosDesde >= DURANTE) alPasado();
        return atras;
    }
}

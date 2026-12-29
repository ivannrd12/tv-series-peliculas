package es.ivan.tvsp;

import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.function.BooleanSupplier;

/**
 * Cuándo se puede pedir algo al servidor de la cuenta, y qué hacer cuando dice que no.
 *
 * Casi todas las cuentas IPTV admiten UNA conexión, y el proveedor bloquea a quien insiste demasiado. Todo lo que abre una conexión
 * de vídeo (ver, grabar, descargar, comprobar) pasa por aquí. Las mismas reglas en escritorio/nativo/turno.js y en Turno.swift:
 *
 *   1. No se abre nada hasta que lo anterior está cerrado de verdad, y hasta que el proveedor lo ha soltado: cuánto tarda el tuyo
 *      se aprende solo (tarda). Así no hace falta preguntarle una y otra vez.
 *   2. Freno: como mucho 20 aperturas en 30 segundos, y si dice que no varias veces seguidas, cada vez se espera más.
 *   3. Qué hacer si no abre (siguiente), siempre con pocos intentos:
 *        no está (404)        otra dirección; si no hay, se dice
 *        dice que no (403…)   si se acaba de cerrar algo, puede que aún lo cuente: se espera y se repite mientras pueda ser eso (lo que
 *                             suele tardar en soltar, y algo más; si aún no se sabe, hasta 10 s). Si no, otra dirección que no sea
 *                             lo mismo con la misma cuenta; si no hay, se dice
 *        falla o no contesta  otra dirección; si no hay, una vuelta más al cabo de 3 s; si tampoco, se dice
 *   4. Si se corta lo que ya se veía: se vuelve a pedir esperando cada vez más (trasCorte), y mientras se ve lo guardado.
 */
final class Turno {
    static final String NO_ESTA = "no_esta", RECHAZADA = "rechazada", SERVIDOR = "servidor", RED = "red", NO_ES_VIDEO = "no_es_video", OTRA = "otra";
    private static final long RECIENTE = 15_000;                     // lo que tarda un proveedor normal en soltar lo que se cierra
    private static final int MUCHAS = 20;
    private static final long[] NO = { 400, 600, 1000, 1500, 2500, 4000 };
    private static final long[] CORTES = { 300, 700, 1500, 3000, 5000, 5000, 8000, 8000, 10_000, 15_000, 15_000, 20_000, 30_000, 30_000, 30_000 };       // unos tres minutos

    private static final Map<String, Turno> CUENTAS = new HashMap<>();
    /** El turno de una cuenta. (La de tu lista es "mia"; una lista o un servidor aparte tienen el suyo.) */
    static synchronized Turno de(String cuenta) { return CUENTAS.computeIfAbsent(cuenta, k -> new Turno()); }
    static Turno mia() { return de("mia"); }

    private int cerrandose, noes, noesTrasCierre, confirmado, faltan;
    private final ArrayDeque<Long> aperturas = new ArrayDeque<>();
    private long ultimoNo, primerNo, ultimoCierre, tarda;
    private Object noDe;
    private boolean sabido;                                          // (lo que tarda en soltar)

    static long ya() { return System.currentTimeMillis(); }

    /** Lo que contesta un servidor → causa. Los paneles IPTV usan números propios (509, 551…) cuando no quieren dar el vídeo: no es que estén averiados. */
    static String causa(int http) {
        if (http == 404 || http == 410) return NO_ESTA;
        if (http == 509 || http > 511 && http < 520 || http > 530) return RECHAZADA;
        return http >= 500 ? SERVIDOR : http >= 400 ? RECHAZADA : OTRA;
    }

    /** Se empieza a cerrar una conexión (conDatos: había llegado a dar vídeo). Cuando esté cerrada, cerrada(). */
    synchronized void cerrando(boolean conDatos) { cerrandose++; if (conDatos) { ultimoCierre = ya(); noesTrasCierre = 0; } }
    synchronized void cerrada() { cerrandose = Math.max(0, cerrandose - 1); notifyAll(); }

    /** Cuánto hay que esperar para la siguiente apertura (ms). */
    synchronized long freno() {
        long ya = ya();
        while (!aperturas.isEmpty() && ya - aperturas.peekFirst() >= 30_000) aperturas.pollFirst();
        long muchas = 0;
        if (aperturas.size() >= MUCHAS) { int sobra = aperturas.size() - MUCHAS, k = 0; for (long t : aperturas) if (k++ == sobra) { muchas = t + 30_000 - ya; break; } }
        long no = noes >= 4 ? ultimoNo + Math.min(20_000, 1000L << (noes - 3)) - ya : 0;
        return Math.max(0, Math.max(Math.max(muchas, no), noesTrasCierre > 0 ? 0 : ultimoCierre + pausa() - ya));
    }
    /** Si lo que hace esperar es el freno (y no que se cierre lo anterior), qué decir a quien está mirando la pantalla. "" si no toca. */
    synchronized String aviso() {
        long ms = freno(), s = (ms + 999) / 1000;                    // (freno() ha quitado las aperturas viejas)
        boolean muchas = aperturas.size() >= MUCHAS;
        return s < 2 || !muchas && noes < 4 ? "" : muchas ? "Muchas aperturas seguidas. Espero " + s + " s para que tu proveedor no te bloquee…" : "Tu proveedor ha dicho que no varias veces. Espero " + s + " s antes de volver a pedirlo…";
    }
    /** Cuánto se espera tras un cierre: lo que tarda en soltar. De vez en cuando se prueba con la mitad, por si ya no tarda tanto: al
     *  principio enseguida y, según se confirma, cada vez más de tarde en tarde. */
    private long pausa() { return faltan > 0 ? tarda : tarda / 2; }
    /** Esperar turno para abrir (en un hilo aparte). sigue: false = ya no hace falta. Devuelve si se puede abrir. */
    boolean paso(BooleanSupplier sigue) throws InterruptedException {
        long tope = ya() + 3000;                                     // un cierre que no acaba no puede parar lo demás
        synchronized (this) { while (cerrandose > 0 && ya() < tope && sigue.getAsBoolean()) wait(50); if (ya() >= tope) cerrandose = 0; }
        for (long ms; sigue.getAsBoolean() && (ms = freno()) > 0; ) Thread.sleep(Math.min(ms, 100));
        if (!sigue.getAsBoolean()) return false;
        synchronized (this) { aperturas.addLast(ya()); }
        return true;
    }
    /** Lo que ha contestado al pedirle «de» ("" = ha dado el vídeo): con esto se sabe si hay que frenar, y cuánto tarda en soltar. */
    synchronized void dicho(String causa, String de) {
        if (RECHAZADA.equals(causa)) { if (noesTrasCierre == 0) primerNo = ya(); noes++; noesTrasCierre++; ultimoNo = ya(); noDe = de; return; }
        if (!causa.isEmpty()) return;
        // Dijo que no a esto mismo, nada más cerrar nosotros lo anterior, y un momento después que sí: aún lo contaba. (Si no fue nada más cerrar, pudo ser por otro aparato.)
        boolean eraEso = de.equals(noDe) && ya() - ultimoNo < 6000 && primerNo - ultimoCierre < 5000;
        long hace = (aperturas.isEmpty() ? 0 : aperturas.peekLast()) - ultimoCierre;          // lo que ha pasado entre el cierre y la apertura buena
        if (noesTrasCierre > 0) {
            if (eraEso && hace > 0 && hace < 20_000) {
                if (tarda > 0 && faltan == 0) confirmado = Math.min(4, confirmado + 1);          // se ha probado con la mitad, y no
                tarda = Math.min(10_000, hace); faltan = (2 << confirmado) - 1; sabido = true;
            }
        } else {
            if (hace < 5000) sabido = true;
            if (tarda > 0 && hace < pausa() + 300) {
                if (faltan > 0) faltan--; else { tarda = tarda < 200 ? 0 : tarda / 2; confirmado = 0; }
            }
        }
        noes = 0; noesTrasCierre = 0;
    }
    synchronized long tarda() { return tarda; }
    /** ¿Se acaba de cerrar algo, aquí o en otro aparato de casa (soltado)? Entonces un «no» puede ser solo que aún lo cuenta. */
    synchronized boolean reciente(long soltado, long margen) { return ya() - Math.max(ultimoCierre, soltado) < RECIENTE + margen; }

    enum Que { REPETIR, OTRA, VUELTA, DEJAR }
    static final class Paso { final Que que; final long ms; Paso(Que q, long m) { que = q; ms = m; } }
    /** Cuánto después de un cierre puede ser aún eso un «no». Si se sabe lo que tarda este proveedor en soltar, poco más; menos, si hay otra dirección donde probar. */
    private long paciencia(int repetidas, boolean otra) { return !sabido ? RECIENTE + (repetidas > 0 ? 10_000 : 0) : otra ? tarda * 3 / 2 + 1000 : tarda * 2 + 4000; }
    /**
     * No ha abierto por esta dirección. repetidas: cuántas veces se ha repetido ya esta; vuelta: por cuál se va;
     * otra: ¿queda otra dirección donde probar?; soltado: cuándo se cerró lo último en otro aparato de casa.
     */
    synchronized Paso siguiente(String causa, int repetidas, int vuelta, boolean otra, long soltado) {
        if (soltado > ultimoCierre) noDe = null;                     // el «no» es por lo de otro aparato: no dice lo que tarda en soltar lo nuestro
        if (RECHAZADA.equals(causa) && repetidas < NO.length && ya() - Math.max(ultimoCierre, soltado) < paciencia(repetidas, otra)) return new Paso(Que.REPETIR, NO[repetidas]);
        if (otra) return new Paso(Que.OTRA, 0);
        if ((SERVIDOR.equals(causa) || RED.equals(causa)) && vuelta < 1) return new Paso(Que.VUELTA, 3000);
        return new Paso(Que.DEJAR, 0);
    }
    /** El servidor dice que no a una conexión que viene detrás de otra nuestra: cuánto esperar para repetir (-1: ya no más). */
    static long trasNo(int n) { return n < NO.length ? NO[n] : -1; }
    /** Se ha cortado lo que se veía: cuánto esperar para pedirlo otra vez (-1: ya no más). */
    static long trasCorte(int n) { return n < CORTES.length ? CORTES[n] : -1; }
}

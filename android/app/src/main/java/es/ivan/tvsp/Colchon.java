package es.ivan.tvsp;

import java.io.File;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.io.RandomAccessFile;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Una película o un capítulo, con UNA sola conexión con el servidor y varios minutos guardados por delante.
 *
 * ExoPlayer no lee una película de principio a fin: busca el índice al final, vuelve, y en las mal montadas (el sonido guardado
 * aparte) va y viene. Si cada salto es una conexión nueva, con las cuentas de una sola la película tarda en abrirse, se para o no
 * se abre. Aquí un hilo descarga por adelantado a un archivo que rueda, y ExoPlayer lee de lo guardado (FuentePeli):
 *   · un salto a algo que ya se tiene no toca la conexión, y si va y viene entre dos sitios, se adelantan los dos;
 *   · si el servidor corta, se vuelve a pedir desde el mismo byte mientras se ve lo guardado;
 *   · al cerrar, la conexión se suelta al momento;
 *   · si el aparato no tiene sitio (o se llena a mitad), sigue con un poco de memoria. No es un corte: al servidor no se le vuelve a pedir nada.
 * Lo mismo que nativo/conducto.js (Peli) en el ordenador e Intermediario.swift en el iPhone.
 */
final class Colchon {
    /** Lo que va pasando, para contárselo a quien está viendo: porque = null si ya ha vuelto. */
    interface Aviso { void corte(Enlace.NoDa porque, int n); }
    static final String ES_HLS = "es_hls";

    private static final int BLOQUE = 262_144;                       // lo guardado va en bloques, cada uno lleno desde su principio
    private static final long MB = 1_000_000, CERCA = 3 * MB;        // si lo que se quiere está a menos de esto de lo que se baja, se espera
    private static final int SEGUIR = 0, PARAR = 1, CAMBIAR = 2;

    /** Un sitio por donde lee el reproductor. */
    static final class Sitio { final long ini; long pos, t = Turno.ya(); int vueltas; boolean espera, muerto; Sitio(long p) { ini = pos = p; } }

    private final String url;
    private final Turno turno;
    private final int tope;
    private final Aviso aviso;
    private final File f;
    private RandomAccessFile disco;                                  // (null: no hay sitio en el aparato, solo memoria)
    private final Map<Long, int[]> bloques = new HashMap<>();        // número de bloque → { hueco, bytes que tiene }
    private int huecos, caben;                                       // huecos del archivo: los que se han usado y los que puede haber
    private final List<byte[]> memoria = new ArrayList<>();          // el hueco -1 es el primero de estos, el -2 el segundo…
    private static final int EN_MEMORIA = (int) (Math.max(8, Math.min(24, Runtime.getRuntime().maxMemory() / MB / 8)) * MB / BLOQUE);
    private long bueno, poco, adelanto, detras;

    private Sitio p;                                                 // el que manda: lo último que ha pedido el reproductor
    private final ArrayDeque<Sitio> antes = new ArrayDeque<>();
    private Sitio destino;
    private long total = -1, va, conectadoEn;
    private boolean visto, rangos, rendido, cortado, acabado;
    private Enlace.NoDa fallo;
    private String directa;                                          // a dónde redirige: la próxima vez se va directo
    private volatile Enlace enlace;
    private volatile boolean cerrado;
    private Thread hilo;
    int conexiones;

    Colchon(String url, Turno turno, File carpeta, int tope, Aviso aviso) throws IOException {
        this.url = url; this.turno = turno; this.tope = tope; this.aviso = aviso;
        File[] viejas = carpeta.listFiles();                         // restos de otra vez
        if (viejas != null) for (File v : viejas) if (Turno.ya() - v.lastModified() > 60_000) v.delete();
        carpeta.mkdirs();
        f = new File(carpeta, "p" + System.nanoTime());
        long cabe = Math.min(480 * MB, carpeta.getUsableSpace() / 4);
        if (cabe >= EN_MEMORIA * (long) BLOQUE) try {
            disco = new RandomAccessFile(f, "rw");
            f.delete();                                              // (sin nombre: al cerrarlo, o si la app se cierra sola, el sitio queda libre)
            caben = (int) (cabe / BLOQUE);
        } catch (IOException lleno) { disco = null; }
        if (disco == null) Diagnostico.apuntar("Queda muy poco sitio en el aparato: la película se guarda en la memoria");
        medidas(disco == null ? EN_MEMORIA * (long) BLOQUE : cabe);
    }
    private void medidas(long cabe) {
        bueno = Math.min(24 * MB, cabe / 8); poco = bueno / 4; adelanto = cabe * 2 / 5; detras = cabe / 12;
    }

    // ------------------------------------------------------------------ el reproductor lee

    /** Empieza a leer en «pos». Espera a que el servidor conteste; lanza NoDa si no la da. Devuelve hasta dónde llega (-1: no se sabe). */
    synchronized Sitio abrir(long pos) throws IOException {
        Sitio s = new Sitio(pos);
        List<Sitio> todos = new ArrayList<>(antes); if (p != null) todos.add(p);
        for (Sitio v : todos) if (pos - v.pos >= -4 * MB && pos - v.pos <= 16 * MB || pos - v.ini >= -4 * MB && pos <= v.ini) { s.vueltas = Math.max(s.vueltas, v.vueltas + 1); antes.remove(v); if (v == p) p = null; }          // vuelve cerca de donde ya estuvo
        if (p != null) dejar(p);
        p = s; acabado = false;
        if (hilo == null && fallo == null) { hilo = new Thread(this::bajar, "colchon"); hilo.start(); }
        notifyAll();
        while (!visto && fallo == null && !cerrado) esperar(500);
        if (cerrado) throw new InterruptedIOException();
        if (!visto) throw fallo;
        return s;
    }
    synchronized long total() { return total; }
    /** ¿Ya se ha leído hasta el último byte del archivo? */
    synchronized boolean hastaElFinal() { return acabado; }
    synchronized void dejar(Sitio s) { if (s.muerto) return; s.muerto = true; s.espera = false; s.t = Turno.ya(); antes.addLast(s); while (antes.size() > 3) antes.pollFirst(); }

    synchronized int leer(Sitio s, byte[] b, int off, int n) throws IOException {
        int[] x; int o;
        while (true) {
            if (cerrado) throw new InterruptedIOException();
            if (total >= 0 && s.pos >= total) { if (s == p) acabado = true; return -1; }
            x = bloques.get(s.pos / BLOQUE); o = (int) (s.pos % BLOQUE);
            if (x != null && x[1] > o) break;
            if (rendido) throw fallo;
            if (!s.espera) { s.espera = true; notifyAll(); }
            esperar(500);
        }
        s.espera = false;
        int k = Math.min(n, x[1] - o);
        if (x[0] < 0) System.arraycopy(memoria.get(-x[0] - 1), o, b, off, k);
        else { disco.seek((long) x[0] * BLOQUE + o); disco.readFully(b, off, k); }
        s.pos += k; s.t = Turno.ya();
        return k;
    }
    private void esperar(long ms) throws InterruptedIOException { try { wait(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new InterruptedIOException(); } }

    /** Se suelta todo ya. */
    void cerrar() {
        cerrado = true;
        Enlace e = enlace; if (e != null) e.cerrar();
        synchronized (this) { notifyAll(); if (conexiones > 3) Diagnostico.apuntar("Película: " + conexiones + " conexiones con el servidor"); if (hilo == null) soltarDisco(); }
    }
    private synchronized void soltarDisco() { try { if (disco != null) disco.close(); } catch (IOException ignorado) { } disco = null; bloques.clear(); memoria.clear(); }

    // ------------------------------------------------------------------ lo guardado

    /** El primer byte que falta, desde «pos». */
    private long falta(long pos) {
        long b = pos / BLOQUE; int[] x;
        while ((x = bloques.get(b)) != null && x[1] == BLOQUE) b++;
        return Math.max(pos, b * BLOQUE + (x == null ? 0 : x[1]));
    }
    private long delante(Sitio s) { long h = falta(s.pos); return total >= 0 && h >= total ? Long.MAX_VALUE : h - s.pos; }
    /** Por dónde hay que pedir para que «s» tenga lo que le falta. */
    private long inicio(Sitio s) {
        if (visto && !rangos) return 0;
        long b = falta(s.pos) / BLOQUE; int[] x = bloques.get(b);
        // En un salto a un sitio nuevo, un poco antes: el reproductor suele volver un paso atrás
        if (x == null && s.pos == s.ini && !s.muerto) for (int k = 0; k < 2 && b > 0 && !bloques.containsKey(b - 1); k++) b--;
        return b * BLOQUE + (x == null ? 0 : x[1]);
    }
    private void escribir(byte[] b, int n) throws IOException {
        for (int i = 0; i < n; ) {
            long q = va / BLOQUE; int o = (int) (va % BLOQUE), k = Math.min(BLOQUE - o, n - i);
            int[] x = bloques.get(q);
            if (x == null) bloques.put(q, x = new int[]{ hueco(q), 0 });
            if (o <= x[1] && o + k > x[1]) {                         // (lo que ya se tenía no se vuelve a escribir)
                if (x[0] >= 0) try { disco.seek((long) x[0] * BLOQUE + x[1]); disco.write(b, i + x[1] - o, o + k - x[1]); }
                catch (IOException e) { if (cerrado) throw new InterruptedIOException(); sinSitio(q, x); }
                if (x[0] < 0) System.arraycopy(b, i + x[1] - o, memoria.get(-x[0] - 1), x[1], o + k - x[1]);
                x[1] = o + k;
            }
            va += k; i += k;
        }
    }
    /** Dónde poner un bloque nuevo. Si no cabe, en el sitio del más antiguo que no le haga falta a nadie. */
    private int hueco(long ahora) {
        if (huecos < caben) return huecos++;
        if ((disco == null || lleno) && memoria.size() < EN_MEMORIA) { memoria.add(new byte[BLOQUE]); return -memoria.size(); }
        long mejor = -1, peor = -1;
        for (long b : bloques.keySet()) {
            if (Math.abs(b - ahora) <= 2) continue;
            if (peor < 0 || b < peor) peor = b;
            if (mejor >= 0 && b > mejor) continue;
            boolean util = false;
            for (Sitio s : sitios()) if (b >= Math.max(0, s.pos - detras) / BLOQUE && b <= falta(s.pos) / BLOQUE) { util = true; break; }
            if (!util) mejor = b;
        }
        return bloques.remove(mejor >= 0 ? mejor : peor)[0];
    }

    private boolean lleno;
    /** El aparato se ha quedado sin sitio a mitad de este bloque: pasa a la memoria, y los que vengan van ahí o donde los más antiguos. */
    private void sinSitio(long q, int[] x) throws IOException {
        if (!lleno) Diagnostico.apuntar("Sin sitio en el aparato: se sigue con la memoria y se guarda menos por adelantado");
        lleno = true; caben = huecos;
        int h; do h = hueco(q); while (h >= 0);                      // (el hueco del archivo se da por perdido)
        disco.seek((long) x[0] * BLOQUE); disco.readFully(memoria.get(-h - 1), 0, x[1]);
        x[0] = h;
        medidas((bloques.size() - memoria.size() + EN_MEMORIA) * (long) BLOQUE);
    }

    // ------------------------------------------------------------------ qué se baja

    private List<Sitio> sitios() {
        long ya = Turno.ya(); List<Sitio> l = new ArrayList<>();
        antes.removeIf(s -> ya - s.t > 120_000);
        for (Sitio s : antes) if (total < 0 || s.pos < total) l.add(s);
        if (p != null && !p.muerto && (total < 0 || p.pos < total)) l.add(p);
        return l;
    }
    /** Otro sitio por donde va y viene, y del que queda poco. */
    private Sitio falto(List<Sitio> l, Sitio menos) { for (Sitio s : l) if (s != menos && (s.vueltas > 1 || Turno.ya() - s.t < 5000) && delante(s) < poco) return s; return null; }

    /** Con la conexión abierta: seguir, parar (hay de sobra) o pedir otro sitio (destino). */
    private int decidir() {
        List<Sitio> l = sitios();
        if (l.isEmpty()) return PARAR;
        Sitio m = l.get(l.size() - 1), de = null;
        if (!rangos) return va - m.pos > adelanto ? PARAR : SEGUIR;
        if (falta(va) - va > CERCA) { destino = null; return CAMBIAR; }          // se ha llegado a algo que ya se tenía: a por lo que falte
        long tiene = delante(m), base = va / BLOQUE * BLOQUE;
        for (Sitio s : l) if (s.pos <= va && falta(s.pos) >= base) de = s;       // de quién es lo que se está bajando
        if (tiene == 0 && m.espera) {
            if (va <= m.pos && m.pos - va < CERCA) return SEGUIR;
            // Si el proveedor tarda en soltar, irse nada más llegar sale caro (habrá que volver): antes, un poco más de lo de aquí
            if (de != null && Turno.ya() - conectadoEn < (de.vueltas > 2 ? 1500 : Math.min(turno.tarda(), 800))) return SEGUIR;
            destino = m; return CAMBIAR;
        }
        if (de == null) { if (tiene >= bueno) return PARAR; destino = m; return CAMBIAR; }
        long lleva = va - de.pos;
        if (de != m) {                                               // adelantando el otro sitio: hasta que tenga bastante, o al principal le falte
            if (lleva < (tiene >= poco ? bueno : poco)) return SEGUIR;
            if (tiene >= adelanto / 2) return PARAR;
            destino = m; return CAMBIAR;
        }
        if (lleva >= bueno) { Sitio s = falto(l, m); if (s != null) { destino = s; return CAMBIAR; } }
        return lleva > adelanto ? PARAR : SEGUIR;
    }
    /** Sin conexión: por dónde pedir, o -1 si no hace falta nada. */
    private long quePedir() {
        List<Sitio> l = sitios();
        if (l.isEmpty()) return -1;
        Sitio m = l.get(l.size() - 1), s = destino; destino = null;
        long tiene = delante(m);
        if (s == null || m.espera && tiene == 0) s = tiene < adelanto / 2 ? m : rangos ? falto(l, m) : null;
        if (s == null || delante(s) == Long.MAX_VALUE) return -1;
        return inicio(s);
    }

    private void bajar() {
        byte[] b = new byte[64 * 1024];
        int noes = 0, cortes = 0;
        try {
            while (!cerrado) {
                long desde;
                synchronized (this) { while ((desde = quePedir()) < 0 && !cerrado) wait(250); if (cerrado) return; va = desde; }
                Enlace e = enlace = new Enlace(turno, url);
                if (cerrado) { e.cerrar(); return; }
                conexiones++;
                boolean cambio = false, fin = false, porDirecta = directa != null; long recibidos = 0;
                Enlace.NoDa porque = null;
                try {
                    e.abrir(porDirecta ? directa : url, desde, visto ? 15_000 : tope, () -> !cerrado);
                    if (!visto && e.tipo.contains("mpegurl")) throw new Enlace.NoDa(ES_HLS, e.http, "es una lista HLS");
                    if (!e.parte && desde > 0) { if (visto && rangos) throw new Enlace.NoDa(Turno.SERVIDOR, e.http, "ya no deja empezar a medias"); va = 0; }
                    if (!e.url.equals(url)) directa = e.url;
                    synchronized (this) { if (!visto) { visto = true; rangos = e.parte; total = e.total; } conectadoEn = Turno.ya(); notifyAll(); }
                    for (int n; !cambio; ) {
                        if ((n = e.leer(b, 0, b.length)) <= 0) { fin = true; break; }
                        recibidos += n;
                        if (cortado) { cortado = false; aviso.corte(null, 0); }
                        synchronized (this) {
                            escribir(b, n); notifyAll();
                            int q;
                            while ((q = decidir()) == PARAR && !cerrado) { wait(250); }
                            cambio = q == CAMBIAR;
                        }
                        if (cerrado) return;
                        noes = 0; if (recibidos > MB) cortes = 0;     // (algunos cortan cada pocos megas: mientras avance, no es un fallo)
                    }
                } catch (Enlace.NoDa x) { porque = x;
                } catch (IOException x) { if (cerrado) return; porque = Enlace.red(x);
                } finally { e.cerrar(); }
                if (cambio) continue;
                synchronized (this) {
                    if (fin && total < 0) { total = va; notifyAll(); }
                    if (porque == null && total >= 0 && va >= total) continue;
                    if (porque == null) porque = new Enlace.NoDa(Turno.RED, 0, "cortada");
                    if (porDirecta && recibidos == 0) { directa = null; continue; }          // la dirección a la que redirigió ya no vale: desde la de siempre
                    if (!visto) { fallo = porque; notifyAll(); return; }                     // ni se ha abierto: qué hacer lo decide el reproductor
                    if (p != null && delante(p) > adelanto / 2) continue;                    // hay de sobra: ya se pedirá cuando haga falta
                    long ms = Turno.RECHAZADA.equals(porque.causa) && turno.reciente(0, 10_000) ? Turno.trasNo(noes++) : -1;
                    if (ms < 0) ms = Turno.trasCorte(cortes++);
                    fallo = porque;
                    if (ms < 0) { rendido = true; notifyAll(); return; }
                    if (!cortado) Diagnostico.apuntar("Película: " + (porque.http > 0 ? "el servidor contesta " + porque.http : "el servidor ha cortado o no contesta") + "; se vuelve a pedir desde el mismo sitio");
                    cortado = true; aviso.corte(porque, noes + cortes);
                    for (long hasta = Turno.ya() + ms; !cerrado && Turno.ya() < hasta; ) wait(Math.max(1, hasta - Turno.ya()));
                }
            }
        } catch (InterruptedException ignorado) {
        } finally { if (cerrado) soltarDisco(); else synchronized (this) { hilo = null; } }
    }
}

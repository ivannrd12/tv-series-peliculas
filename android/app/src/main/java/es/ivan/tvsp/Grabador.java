package es.ivan.tvsp;

import java.io.File;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.List;

/**
 * Graba el directo en el almacenamiento de la caja mientras lo ves, para poder
 * pausar y retroceder (lo mismo que hace la app del PC con su "caché en disco").
 *
 * Cómo funciona:
 *  - Un hilo descarga el canal (flujo .ts) sin parar y lo va escribiendo en
 *    trozos de unos 8 MB (archivos trozo_0, trozo_1…).
 *  - Cada cuarto de segundo apunta "a esta hora llevaba X bytes": así se sabe
 *    en qué byte está, por ejemplo, "hace 2 minutos".
 *  - Solo se guardan los últimos "minutos" minutos (Ajustes de la app): los trozos más viejos se borran.
 *  - El reproductor lee de aquí (BufferDataSource) en lugar de ir a internet.
 *  - La conexión es una (Enlace), espera su turno (Turno) y, si el servidor corta, se vuelve
 *    a pedir y se sigue guardando a continuación, con las esperas de Turno.trasCorte.
 *
 * Todo lo que comparten los dos hilos (descarga y reproductor) va con "synchronized".
 */
public class Grabador {

    private final int minutos;                             // cuánto se puede retroceder (Ajustes)
    private static final long BYTES_TROZO = 8L * 1024 * 1024;
    private static final long MAX_RAM = Math.max(8, Math.min(24, Runtime.getRuntime().maxMemory() >> 23)) << 20;
    private static final int TS = 188;                     // tamaño de un paquete de un flujo .ts

    /** Un archivo de la grabación y en qué byte (del total) empieza. */
    private static class Trozo {
        final File archivo; final long inicio; long largo;
        final byte[] ram;                                    // sin sitio en el aparato: en la memoria, en trozos pequeños
        Trozo(File a, long i, byte[] m) { archivo = a; inicio = i; ram = m; }
    }

    private final String url;
    private final Turno turno;
    private final File carpeta;
    private final List<Trozo> trozos = new ArrayList<>();
    private final List<long[]> marcas = new ArrayList<>();  // {hora en ms, bytes grabados hasta entonces}
    /** Bytes donde empieza una reconexión. Al reconectar, el servidor manda el flujo
     *  "desde cero" (relojes internos distintos): si el reproductor pasa por ahí sin
     *  enterarse se queda congelado. Por eso se para en cada corte y se vuelve a abrir. */
    private final List<Long> cortes = new ArrayList<>();
    private volatile long ultimoDato = System.currentTimeMillis();
    // Continuidad: al reconectar se mira el reloj interno (PTS) del vídeo. Si sigue por
    // donde iba (lo normal), no hace falta corte y no se nota nada. Solo si salta, corte.
    private long ultimoPts = -1;                 // último PTS de vídeo visto (90 000 por segundo)
    // Para saber cuánto "pesa" el canal (bits por segundo de vídeo): {pts, bytes grabados}, uno por segundo de vídeo
    private final java.util.ArrayDeque<long[]> ptsMarcas = new java.util.ArrayDeque<>();
    private long candidato = -1, ptsAntes = -1, horaCandidato;
    private boolean esperandoPts;                // mientras se decide, no se deja leer más allá de "candidato"
    private final byte[] resto = new byte[TS];
    private int restoN;
    public volatile int reconexiones, cortesReales;
    private long ultimoInforme, bytesInforme;
    private volatile Enlace conexion;
    private long total;                                      // bytes grabados en total
    private long caben = MAX_RAM * 3 / 4;                    // cuánto se puede guardar: como mucho la mitad de lo que quede libre
    private boolean enRam;                                   // no queda sitio en el aparato: un poco, en la memoria
    private long enUso = Long.MAX_VALUE;                     // byte que está leyendo el reproductor (no borrar)
    private volatile boolean parar;
    private volatile String error;
    private volatile boolean esTs = true;
    private Thread hilo;

    private final File base;
    private int numTrozo;                                    // nombre del siguiente trozo (nunca se repite)
    /** Cuánto se espera a que conteste al abrir (menos, si hay otra dirección donde probar). */
    int tope = 12_000;
    /** Por qué no se ha podido abrir, o por qué se ha dejado de intentar. */
    private volatile Enlace.NoDa porque;
    Enlace.NoDa porque() { return porque; }
    /** Mientras se vuelve a pedir tras un corte: por qué ha sido (null: está llegando). */
    private volatile Enlace.NoDa corte;
    Enlace.NoDa corte() { return corte; }

    public Grabador(String url, Turno turno, File carpeta, int minutos) {
        this.url = url; this.turno = turno;
        // Cada grabación en su propia carpeta: antes compartían carpeta y nombres de archivo,
        // y la grabación anterior (o la limpieza de lo viejo) podía escribir encima de la nueva
        this.base = carpeta;
        this.carpeta = new File(carpeta, "g" + System.nanoTime());
        this.minutos = Math.max(2, Math.min(60, minutos));
    }

    public void empezar() {
        File[] viejas = base.listFiles();                  // restos de grabaciones anteriores (la que se acaba de cerrar se borra sola)
        if (viejas != null) for (File v : viejas) if (Turno.ya() - v.lastModified() > 60_000) borrar(v);
        carpeta.mkdirs();
        long libre = carpeta.getUsableSpace() / 2;
        if (libre < 2 * BYTES_TROZO) sinSitio(); else caben = Math.min(4L << 30, libre);
        hilo = new Thread(this::grabar, "grabador-directo");
        hilo.start();
    }

    /** Se suelta la conexión YA, también si aún se estaba conectando. */
    public void detener() {
        parar = true;
        Enlace c = conexion;
        if (c != null) c.cerrar();
        if (hilo != null) hilo.interrupt();
        synchronized (this) { notifyAll(); }
        new Thread(() -> { try { if (hilo != null) hilo.join(5000); } catch (InterruptedException ignorado) { } borrar(carpeta); }).start();
    }

    /** Al abrir la app: lo que quedara de un canal si Android la cerró a medias (pueden ser cientos de MB). */
    static void limpiar(File base) { new Thread(() -> { File[] l = base.listFiles(); if (l != null) for (File v : l) borrar(v); }).start(); }
    private static void borrar(File f) {
        File[] hijos = f.listFiles();
        if (hijos != null) for (File h : hijos) borrar(h);
        f.delete();
    }

    // ------------------------------------------------------------------
    // Hilo de descarga
    // ------------------------------------------------------------------

    private void grabar() {
        byte[] buf = new byte[64 * 1024];
        int cortes = 0, noes = 0;
        String directa = null;                             // a dónde redirige: la próxima vez se va directo
        while (!parar) {
            Enlace c = conexion = new Enlace(turno, url);
            if (parar) { c.cerrar(); return; }
            long antes = total, desde = 0; boolean porDirecta = directa != null;
            Enlace.NoDa fallo;
            try {
                c.abrir(porDirecta ? directa : url, -1, total == 0 ? tope : 15_000, () -> !parar);
                if (total == 0) Diagnostico.apuntar("Conectado (HTTP " + c.http + "), esperando datos…");
                if (!c.url.equals(url)) directa = c.url;
                ultimoDato = desde = System.currentTimeMillis();
                if (total == 0 && c.tipo.contains("mpegurl")) { esTs = false; error = "es una lista HLS"; return; }
                marcarCorte();
                boolean primero = true;
                for (int n; !parar && (n = c.leer(buf, 0, buf.length)) > 0; ) {
                    int off = 0;
                    if (primero) {
                        primero = false;
                        off = sincronizar(buf, n);                 // puede no empezar en un paquete
                        if (total == 0 && off < 0) {               // un .ts lleva un 0x47 cada 188 bytes
                            esTs = !new String(buf, 0, Math.min(n, 60), "ISO-8859-1").trim().startsWith("#EXTM3U");
                            porque = new Enlace.NoDa(Turno.NO_ES_VIDEO, 0, "no es un flujo .ts"); error = porque.getMessage(); return;
                        }
                        off = Math.max(0, off);
                        if (total == 0) Diagnostico.apuntar("Primeros datos del canal tras " + (System.currentTimeMillis() - ultimoDato) / 100 / 10.0 + " s");
                        corte = null; noes = 0;
                    }
                    if (n - off > 0) escribir(buf, off, n - off);
                    ultimoDato = System.currentTimeMillis();
                }
                fallo = new Enlace.NoDa(Turno.RED, 0, "el servidor cerró el canal");
            } catch (InterruptedException e) { if (parar) return; fallo = new Enlace.NoDa(Turno.RED, 0, "se vuelve a pedir");
            } catch (Exception e) { fallo = Enlace.red(e);
            } finally { c.cerrar(); }
            if (parar) return;
            if (porDirecta && total == antes) { directa = null; continue; }          // la dirección a la que redirigió ya no vale: desde la de siempre
            porque = fallo;
            if (total == 0) { error = fallo.getMessage(); return; }                  // no ha llegado a verse: qué hacer lo decide el reproductor
            // Se veía y se ha cortado: se vuelve a pedir y se sigue guardando a continuación, esperando cada vez más
            if (desde > 0 && System.currentTimeMillis() - desde > 20_000) cortes = 0;
            long ms = Turno.RECHAZADA.equals(fallo.causa) && turno.reciente(0, 10_000) ? Turno.trasNo(noes++) : -1;
            if (ms < 0) ms = Turno.trasCorte(cortes++);
            Diagnostico.apuntar((fallo.http > 0 ? "El servidor contesta " + fallo.http : "El servidor ha cortado o no contesta") + (ms < 0 ? ": se deja de intentar" : ": se vuelve a pedir en " + ms / 100 / 10.0 + " s"));
            if (ms < 0) { error = fallo.getMessage(); return; }
            corte = fallo;
            try { Thread.sleep(ms); } catch (InterruptedException e) { return; }
        }
    }

    /**
     * Al empezar una conexión nueva (no la primera): quitar el último paquete si quedó
     * a medias y apuntar un "posible corte". Se decide al ver el primer reloj (PTS) del
     * vídeo nuevo: si continúa, no hay corte; si salta, el reproductor se reabrirá ahí.
     */
    private synchronized void marcarCorte() throws Exception {
        if (total == 0) return;
        reconexiones++;
        long sobra = total % TS;
        if (sobra != 0 && !trozos.isEmpty()) {
            Trozo t = trozos.get(trozos.size() - 1);
            long nuevo = Math.max(0, t.largo - sobra);
            if (t.ram == null) try (RandomAccessFile f = new RandomAccessFile(t.archivo, "rw")) { f.setLength(nuevo); }
            total -= t.largo - nuevo;
            t.largo = nuevo;
        }
        restoN = 0;
        if (esperandoPts) decidir(false);            // la anterior sin decidir: corte por si acaso
        candidato = total; ptsAntes = ultimoPts; horaCandidato = System.currentTimeMillis();
        esperandoPts = true;
    }

    /** Termina la decisión del posible corte. */
    private void decidir(boolean continua) {
        if (!continua) { cortes.add(candidato); cortesReales++; Diagnostico.apuntar("Corte real en el canal (el reloj del vídeo saltó)"); }
        else Diagnostico.apuntar("Reconexión sin salto: sigue sin cortes");
        esperandoPts = false;
        notifyAll();
    }

    /** Dónde empieza el primer paquete .ts completo (-1: no lo parece). */
    static int sincronizar(byte[] b, int n) {
        if (n > 0 && b[0] == 0x47 && (n <= TS || b[TS] == 0x47)) return 0;
        for (int i = 1; i < Math.min(n - TS, TS * 4); i++) if (b[i] == 0x47 && b[i + TS] == 0x47) return i;
        return -1;
    }

    /** Busca relojes (PTS) de vídeo en los paquetes recién llegados. */
    void mirarPts(byte[] b, int off, int n) {
        int i = off, fin = off + n;
        if (restoN > 0) {                                   // completar el paquete que quedó a medias
            int falta = Math.min(TS - restoN, n);
            System.arraycopy(b, i, resto, restoN, falta);
            restoN += falta; i += falta;
            if (restoN == TS) { paquete(resto, 0); restoN = 0; }
        }
        for (; i + TS <= fin; i += TS) {
            if (b[i] != 0x47) {                             // perdió el paso: buscar el siguiente paquete
                while (i < fin && b[i] != 0x47) i++;
                i -= TS; continue;
            }
            paquete(b, i);
        }
        if (i < fin) { restoN = fin - i; System.arraycopy(b, i, resto, 0, restoN); }
    }

    // ---- Hora de emisión: la tabla TDT/TOT (PID 0x14) que mandan las cadenas lleva la hora oficial (UTC).
    //      Comparándola con la hora a la que llega, se sabe cuánto va retrasada la emisión.
    private volatile long horaEmision = 0, horaLlegada = 0;

    /** Cuánto llega retrasada la emisión respecto a la realidad (ms), o -1 si el canal no trae la hora. */
    public long retrasoEmision() {
        if (horaEmision == 0 || System.currentTimeMillis() - horaLlegada > 120_000) return -1;
        long r = horaLlegada - horaEmision;
        return r >= 0 && r < 10 * 60_000L ? r : -1;          // relojes raros: no se usa
    }

    private void leerHora(byte[] p, int o) {
        int afc = (p[o + 3] >> 4) & 3;
        if (afc == 2) return;
        int d = o + 4 + (afc == 3 ? 1 + (p[o + 4] & 0xff) : 0);
        d += 1 + (p[d] & 0xff);                              // pointer_field
        if (d + 8 > o + TS) return;
        int tabla = p[d] & 0xff;
        if (tabla != 0x70 && tabla != 0x73) return;          // TDT o TOT
        int mjd = ((p[d + 3] & 0xff) << 8) | (p[d + 4] & 0xff);
        int h = bcd(p[d + 5]), m = bcd(p[d + 6]), sg = bcd(p[d + 7]);
        if (mjd < 50000 || h > 23 || m > 59 || sg > 59) return;
        horaEmision = (mjd - 40587L) * 86_400_000L + h * 3_600_000L + m * 60_000L + sg * 1000L;
        horaLlegada = System.currentTimeMillis();
    }
    private static int bcd(byte b) { return ((b >> 4) & 0xf) * 10 + (b & 0xf); }

    private void paquete(byte[] p, int o) {
        int pid = ((p[o + 1] & 0x1f) << 8) | (p[o + 2] & 0xff);
        if (pid == 0x14 && (p[o + 1] & 0x40) != 0) { leerHora(p, o); return; }
        if ((p[o + 1] & 0x40) == 0) return;                 // no empieza un PES
        int afc = (p[o + 3] >> 4) & 3;
        if (afc == 2) return;                               // sin datos
        int d = o + 4 + (afc == 3 ? 1 + (p[o + 4] & 0xff) : 0);
        if (d + 14 > o + TS || p[d] != 0 || p[d + 1] != 0 || p[d + 2] != 1) return;
        int sid = p[d + 3] & 0xff;
        if (sid < 0xE0 || sid > 0xEF || (p[d + 7] & 0x80) == 0) return;   // solo vídeo con PTS
        long pts = ((long) ((p[d + 9] >> 1) & 7) << 30) | ((long) (p[d + 10] & 0xff) << 22)
                | ((long) ((p[d + 11] >> 1) & 0x7f) << 15) | ((long) (p[d + 12] & 0xff) << 7)
                | ((p[d + 13] >> 1) & 0x7f);
        if (esperandoPts) {
            boolean continua = false;
            if (ptsAntes >= 0) {
                long esperado = ptsAntes + (System.currentTimeMillis() - horaCandidato) * 90;
                long dif = (pts - esperado) & ((1L << 33) - 1);           // el reloj da la vuelta cada 26 h
                if (dif >= (1L << 32)) dif -= (1L << 33);
                continua = dif > -90_000L * 3 / 2 && dif < 90_000L * 8;   // entre −1,5 s y +8 s: sigue igual
            }
            decidir(continua);
        }
        ultimoPts = pts;
        long[] ult = ptsMarcas.peekLast();
        if (ult != null && (pts < ult[0] || pts - ult[0] > 10 * 90000L)) ptsMarcas.clear();   // salto o vuelta del reloj
        if (ult == null || pts - ult[0] >= 90000) {
            ptsMarcas.addLast(new long[]{pts, total});
            while (ptsMarcas.size() > 90) ptsMarcas.pollFirst();
        }
    }

    /** Lo que llega no se entiende: se pide el canal otra vez. */
    public void reconectar() { Enlace c = conexion; if (c != null) c.cerrar(); }

    /** Milisegundos desde que llegó el último dato del servidor. */
    public long msSinDatos() { return System.currentTimeMillis() - ultimoDato; }

    /** Primer corte después de "desde" (o Long.MAX_VALUE si no hay). */
    public synchronized long siguienteCorte(long desde) {
        for (long c : cortes) if (c > desde) return c;
        return Long.MAX_VALUE;
    }

    private void escribir(byte[] buf, int off, int n) throws Exception {
        Trozo t;
        synchronized (this) {
            t = trozos.isEmpty() ? null : trozos.get(trozos.size() - 1);
            if (t == null || (t.ram != null ? t.largo + n > t.ram.length : t.largo >= BYTES_TROZO)) t = otroTrozo();
        }
        try { alFinal(t, buf, off, n); }
        catch (java.io.IOException lleno) {                        // el aparato se ha quedado sin sitio: se retrocede menos, pero no se corta
            synchronized (this) {
                caben = Math.min(caben, (total - trozos.get(0).inicio) * 3 / 4);
                if (caben < BYTES_TROZO) sinSitio(); else Diagnostico.apuntar("Sin sitio en el aparato: se podrá retroceder menos");
                borrarViejos(System.currentTimeMillis());
            }
            try { if (enRam) throw lleno; alFinal(t, buf, off, n); }
            catch (java.io.IOException otraVez) { synchronized (this) { if (!enRam) sinSitio(); if (t.largo == 0) trozos.remove(t); t = otroTrozo(); borrarViejos(System.currentTimeMillis()); } alFinal(t, buf, off, n); }
        }
        synchronized (this) {
            t.largo += n;
            total += n;
            mirarPts(buf, off, n);
            // Si en 4 s (o 3 MB) no aparece el reloj del vídeo, se pone el corte por seguridad
            if (esperandoPts && (System.currentTimeMillis() - horaCandidato > 4000 || total - candidato > 3_000_000))
                decidir(false);
            long ahora = System.currentTimeMillis();
            if (marcas.isEmpty() || ahora - marcas.get(marcas.size() - 1)[0] >= 250)
                marcas.add(new long[]{ahora, total});
            if (ahora - ultimoInforme > 30_000) {
                if (ultimoInforme > 0)
                    Diagnostico.apuntar(String.format(java.util.Locale.ROOT, "Descarga media %.1f Mb/s", (total - bytesInforme) * 8 / 1e3 / (ahora - ultimoInforme)));
                ultimoInforme = ahora; bytesInforme = total;
            }
            borrarViejos(ahora);
            notifyAll();                                       // despertar al reproductor si esperaba datos
        }
    }

    private void sinSitio() { enRam = true; caben = MAX_RAM * 3 / 4; Diagnostico.apuntar("Sin sitio en el aparato: el canal se guarda en la memoria"); }

    /** Uno nuevo por detrás. Nombre siempre distinto: repitiéndolos al borrar los viejos se mezclaba el vídeo nuevo con el de antes. */
    private Trozo otroTrozo() {
        Trozo t = new Trozo(new File(carpeta, "trozo_" + (numTrozo++)), total, enRam ? new byte[1 << 20] : null);
        trozos.add(t);
        return t;
    }

    /** Lo escribe donde acaba el trozo (y no al final del archivo: un intento a medias puede haber dejado algo). */
    private static void alFinal(Trozo t, byte[] buf, int off, int n) throws java.io.IOException {
        if (t.ram != null) { System.arraycopy(buf, off, t.ram, (int) t.largo, n); return; }
        try (RandomAccessFile f = new RandomAccessFile(t.archivo, "rw")) { f.seek(t.largo); f.write(buf, off, n); }
    }

    /** Borra lo grabado hace más de "minutos" minutos (salvo lo que se está viendo). */
    private void borrarViejos(long ahora) {
        long limite = Math.max(byteEnHora(ahora - minutos * 60_000L), total - caben);
        while (trozos.size() > 1) {
            Trozo t = trozos.get(0);
            // (en pausa no se borra lo que falta por ver, salvo que ya no quepa: entonces se sigue desde lo más antiguo que haya)
            if (t.inicio + t.largo > Math.max(Math.min(limite, enUso), total - caben)) break;
            if (t.ram == null) t.archivo.delete();
            trozos.remove(0);
        }
        while (marcas.size() > 1 && marcas.get(1)[1] <= trozos.get(0).inicio) marcas.remove(0);
    }

    // ------------------------------------------------------------------
    // Consultas (desde el reproductor)
    // ------------------------------------------------------------------

    public boolean fallo() { return error != null || !esTs; }
    /** Lo que manda no es un .ts (es una lista HLS sin decirlo, o un vídeo de otra clase): lo abre el reproductor directamente. */
    boolean noEsTs() { return !esTs; }

    public synchronized long bytesGrabados() { return total; }

    /** Hora (ms) a la que se grabó el byte "pos". */
    public synchronized long horaDeByte(long pos) {
        if (marcas.isEmpty()) return System.currentTimeMillis();
        for (long[] m : marcas) if (m[1] >= pos) return m[0];
        return marcas.get(marcas.size() - 1)[0];
    }

    /** Byte que se estaba grabando a la hora "hora" (alineado a un paquete .ts). */
    public synchronized long byteEnHora(long hora) {
        long pos = trozos.isEmpty() ? 0 : trozos.get(0).inicio;
        for (long[] m : marcas) { if (m[0] > hora) break; pos = m[1]; }
        return Math.max(primerByte(), pos - pos % TS);
    }

    /** Lo más antiguo que queda guardado. */
    public synchronized long primerByte() {
        if (trozos.isEmpty()) return 0;
        long p = trozos.get(0).inicio;
        return p + (TS - p % TS) % TS;
    }

    public synchronized void marcarEnUso(long pos) { enUso = pos; }

    /** Bytes ya descargados que el reproductor todavía no ha pedido. */
    public synchronized long bytesSinLeer() { return enUso == Long.MAX_VALUE ? 0 : Math.max(0, total - enUso); }

    /** Lo que necesita el canal para verse sin cortes (bits por segundo), según su reloj interno. 0 = aún no se sabe. */
    public synchronized long bitrate() {
        if (ptsMarcas.size() < 8) return 0;
        long[] a = ptsMarcas.peekFirst(), b = ptsMarcas.peekLast();
        long dp = b[0] - a[0];
        return dp <= 0 ? 0 : (b[1] - a[1]) * 8 * 90000L / dp;
    }

    /** Velocidad media de descarga de los últimos "ms" milisegundos (bytes por segundo). */
    public synchronized long velocidadMedia(long ms) {
        long ahora = System.currentTimeMillis();
        for (long[] m : marcas) if (m[0] >= ahora - ms) return (total - m[1]) * 1000 / Math.max(1000, ahora - m[0]);
        return 0;
    }

    /** Velocidad de descarga de los últimos 5 s (bytes por segundo). */
    public synchronized long velocidad() {
        long ahora = System.currentTimeMillis(), b0 = -1;
        for (long[] m : marcas) if (m[0] >= ahora - 5000) { b0 = m[1]; break; }
        return b0 < 0 ? 0 : (total - b0) / 5;
    }

    /**
     * Lee bytes a partir de "pos". Si todavía no se han grabado, espera a que lleguen
     * (así el reproductor va siempre "detrás" de la grabación). No pasa de "hasta"
     * (el siguiente corte). Devuelve -1 si se paró o si se ha llegado al corte.
     */
    public int leer(long pos, long desde, byte[] destino, int off, int largo) throws Exception {
        Trozo t = null;
        synchronized (this) {
            long hasta;
            while (true) {
                hasta = siguienteCorte(desde);                 // puede aparecer un corte mientras espera
                if (parar || pos >= hasta) return -1;          // -1: fin (se paró o hay un corte)
                long visible = esperandoPts ? Math.min(total, candidato) : total;
                if (pos < visible) { largo = (int) Math.min(largo, visible - pos); break; }
                wait(200);
            }
            largo = (int) Math.min(largo, hasta - pos);
            for (Trozo x : trozos) if (pos >= x.inicio && pos < x.inicio + x.largo) { t = x; break; }
            if (t == null) throw new Exception("ese momento ya no está guardado");
            largo = (int) Math.min(largo, t.inicio + t.largo - pos);
        }
        if (t.ram != null) { System.arraycopy(t.ram, (int) (pos - t.inicio), destino, off, largo); return largo; }
        try (RandomAccessFile f = new RandomAccessFile(t.archivo, "r")) {
            f.seek(pos - t.inicio);
            return f.read(destino, off, largo);
        }
    }
}

package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

/**
 * El móvil hace de puente entre el proveedor y una tele sin Telón.
 *
 *   proveedor ──(una conexión, la de siempre: Grabador o Colchon)──▶ móvil ──(Wi‑Fi de casa)──▶ tele
 *
 * Así la cuenta solo gasta una conexión, el proveedor habla con Telón (a las teles muchas veces les dice que no) y a la tele se le da lo que entiende:
 *   con Google Cast   trozos de unos segundos (HLS) que hace Remontador.java sin tocar la imagen
 *   con DLNA          el vídeo tal cual
 * La tele pide las cosas a este móvil por una dirección con una clave que cambia cada vez: sin saberla, nadie más de la red puede verlo.
 * No sabe nada de Android (eso es Emisor.java): se prueba en el ordenador, con teles de mentira.
 */
final class Emision {
    interface Aviso { void cambia(JSONObject estado); }
    /** Lo guardado en el aparato (descargas, tus vídeos). */
    interface Local { Desmontador.Entrada abrir(String url) throws IOException; long largo(String url); }
    static final class Que { String clave = "", titulo = "", sub = "", imagen = "", idioma = ""; List<String> urls = new ArrayList<>(); boolean directo, libre; int gi = -1, audio = -1; double inicio; long soltado; }

    private final TeleAjena tele; private final String nombre; private final boolean cast; private final File carpeta; private final Turno mia; private final Remontador.Taller taller; private final Local local; private final Aviso aviso;
    private final Thread hilo; private ServerSocket puerta;
    private volatile boolean acabada; private volatile Que nueva, q; private final ArrayDeque<Object[]> ordenes = new ArrayDeque<>();
    private volatile Fuente fuente; private volatile Cinta cinta, vieja; private volatile String clave = "", claveVieja = "", tipoCrudo = "", dicho = "";
    private volatile boolean conTamano;
    private String que = "abriendo", texto = ""; private boolean visto; private TeleAjena.Estado como = new TeleAjena.Estado(); private double desdeCero;
    private List<String> audios = new ArrayList<>(); private int audio = -1;

    Emision(TeleAjena tele, String nombre, boolean cast, File carpeta, Turno mia, Remontador.Taller taller, Local local, Aviso aviso) {
        this.tele = tele; this.nombre = nombre; this.cast = cast; this.carpeta = carpeta; this.mia = mia; this.taller = taller; this.local = local; this.aviso = aviso;
        hilo = new Thread(this::mandar, "emision");
    }
    void empezar(Que x) throws IOException { puerta = new ServerSocket(0, 20); Thread t = new Thread(this::escuchar, "emision-puerta"); t.setDaemon(true); t.start(); nueva = x; hilo.start(); }
    /** Ver otra cosa en la misma tele. */
    void otra(Que x) { synchronized (ordenes) { ordenes.clear(); nueva = x; ordenes.notifyAll(); } Fuente f = fuente; if (f != null) f.dejar(); }
    /** seguir, pausa, ir (s), mas (s, hacia delante o hacia atrás), vol (0-100), audio (cuál), parar. */
    void orden(String o, double v) {
        if (o.equals("parar")) { acabar("parada", ""); return; }
        synchronized (ordenes) { ordenes.add(new Object[]{o, v}); ordenes.notifyAll(); }
    }
    JSONObject estado() {
        Que x = nueva != null ? nueva : q; JSONObject e = new JSONObject();
        try {
            e.put("activa", !acabada).put("tele", nombre).put("cast", cast).put("que", que).put("texto", texto);
            if (x != null) e.put("clave", x.clave).put("titulo", x.titulo).put("sub", x.sub).put("imagen", x.imagen).put("directo", x.directo).put("visto", visto).put("cuenta", gasta());
            double p = como.pos < 0 ? -1 : como.pos + desdeCero, d = dura();
            if (x != null && !x.directo) e.put("pos", Math.max(0, p < 0 ? x.inicio : p)).put("dura", d);
            e.put("volumen", como.volumen).put("audios", new JSONArray(audios)).put("audio", audio);
        } catch (Exception ignorado) { }
        return e;
    }
    /** ¿Lo que se ve ahora gasta la conexión de la cuenta? (una emisión gratuita o algo guardado en el móvil, no) */
    private boolean gasta() { Que x = q; Fuente f = fuente; return x != null && (f == null ? !(x.libre && x.gi < 0) && x.urls.get(0).startsWith("http") : esMia(x.urls.indexOf(f.url))); }
    private double dura() { Cinta c = cinta; if (c != null && c.dura > 0) return c.dura; return como.dura > 0 ? como.dura : -1; }
    private void decir(String nuevo, String t) { que = nuevo; texto = t; avisar(); }
    private void avisar() { JSONObject e = estado(); String h = e.toString(); if (h.equals(dicho)) return; dicho = h; aviso.cambia(e); }

    // ------------------------------------------------------------------ el que manda

    /** Quitando de la tele lo de antes: si se empieza otra cosa enseguida, hay que esperar a que acabe, o quitaría lo nuevo. */
    private static volatile Thread despidiendo;

    private static final class Cambio extends Exception { }          // han pedido otra cosa: se deja lo que se estaba haciendo

    private void mandar() {
        int sinSaber = 0;
        try {
            Thread d = despidiendo; if (d != null) d.join(5000);
            while (!acabada) {
                if (nueva != null) {
                    q = nueva; nueva = null; como = new TeleAjena.Estado(); corte = null; paradas = 0; desdeCero = 0; audios = new ArrayList<>(); audio = -1; visto = false; decir("abriendo", ""); sinSaber = 0;
                    apartar(); Fuente f = fuente; fuente = null; if (f != null) f.dejar();
                    try { fuente = abrir(); montar(); } catch (Cambio c) { continue; }
                }
                Object[] o; synchronized (ordenes) { if (ordenes.isEmpty() && nueva == null && !acabada) ordenes.wait(1000); o = ordenes.poll(); }
                if (acabada) return;
                if (nueva != null) continue;
                if (o != null) { try { hacer((String) o[0], (Double) o[1]); } catch (Cambio c) { continue; } catch (Remontador.NoSePuede e) { throw e; } catch (IOException e) { Diagnostico.apuntar("Transmitir: " + o[0] + ": " + e.getMessage()); } }
                Fuente f = fuente; if (f != null && f.muerta() != null) throw f.muerta();
                Cinta c = cinta; if (c != null && c.fallo != null) throw c.fallo;
                TeleAjena.Estado e;
                try { e = tele.estado(); sinSaber = 0; } catch (Exception x) { if (++sinSaber < 8) continue; throw new IOException("sin tele"); }
                como = e;
                if (e.que.equals("fin")) {                           // (un momento, por si viene el capítulo siguiente: así la tele no sale del reproductor)
                    decir("fin", ""); synchronized (ordenes) { long hasta = Turno.ya() + 8000; while (nueva == null && !acabada && Turno.ya() < hasta) ordenes.wait(Math.max(1, hasta - Turno.ya())); }
                    if (nueva == null) acabar("fin", ""); continue;
                }
                if (e.que.equals("fuera")) { acabar("fuera", "Se ha dejado de ver en " + nombre); return; }
                if (e.que.equals("error")) { Diagnostico.apuntar("Transmitir: la tele se ha parado (" + e.motivo + ")"); if (q.directo && ++paradas < 3) { try { montar(); } catch (Cambio x) { } continue; } throw new Remontador.NoSePuede("la tele se ha parado"); }
                if (!e.que.isEmpty()) { que = e.que; visto |= que.equals("viendo"); texto = que.equals("cargando") && (corte != null || f instanceof DeCanal && ((DeCanal) f).g.corte() != null) ? "El servidor ha cortado. Reconectando…" : ""; }
                avisar();
            }
        } catch (InterruptedException e) { acabar("parada", "");
        } catch (Throwable e) { if (!acabada) { Diagnostico.apuntar("Transmitir a " + nombre + ": " + e); acabar("error", explicar(e)); } }
    }
    private int paradas; private volatile Enlace.NoDa corte;         // (la película se ha cortado y se está volviendo a pedir)

    private void hacer(String o, double v) throws Exception {
        switch (o) {
            case "seguir": tele.seguir(); break;
            case "pausa": tele.pausar(); break;
            case "vol": tele.volumen((int) v); como.volumen = (int) v; break;
            case "mas": hacer("ir", Math.max(0, (como.pos < 0 ? 0 : como.pos + desdeCero) + v)); break;
            case "ir": {
                if (q.directo) return;
                double d = dura(); if (d > 0) v = Math.min(v, d - 3);
                if (cinta != null && !cinta.saltable()) { q.inicio = v; montar(); } else { tele.saltar(v); como.pos = v; }
                break;
            }
            case "audio": { if (cinta == null || (int) v == audio) return; q.audio = (int) v; if (!q.directo) q.inicio = como.pos < 0 ? q.inicio : como.pos + desdeCero; montar(); break; }
            default:
        }
    }

    private String explicar(Throwable e) {
        String donde = "«" + (q == null ? "" : q.titulo) + "»";
        if (e instanceof Enlace.NoDa) {
            Enlace.NoDa n = (Enlace.NoDa) e;
            if (q != null && !q.directo) { FalloPeli f = new FalloPeli(); f.apuntar(FalloPeli.deNombre(n.causa), n.http); return f.texto(!q.libre, false); }
            return Turno.RECHAZADA.equals(n.causa) ? "Tu proveedor no deja ver " + donde + (n.http > 0 ? " (error " + n.http + ")" : "") + ". Suele ser porque la cuenta se está usando en otro aparato." : Turno.NO_ESTA.equals(n.causa) ? "Tu proveedor ya no tiene " + donde + "." : donde + " no contesta ahora mismo. Prueba dentro de un rato o con otro.";
        }
        if (e instanceof Remontador.NoSePuede) return donde + " no se puede ver en " + nombre + ": " + e.getMessage() + ".";
        return nombre + " no responde. ¿Está encendida y en esta misma Wi‑Fi?";
    }

    /** Se acaba: por qué («parada», «fin», «fuera» o «error») y qué decir. */
    void acabar(String por, String t) {
        synchronized (ordenes) { if (acabada) return; acabada = true; que = por; texto = t; ordenes.notifyAll(); }
        soltar();
        try { puerta.close(); } catch (Exception ignorado) { }
        Thread f = despidiendo = new Thread(() -> { if (!por.equals("fuera")) tele.parar(); tele.cerrar(); }, "emision-fin"); f.start();
        hilo.interrupt();
        avisar();
    }
    private void soltar() { clave = claveVieja = ""; Cinta c = cinta, v = vieja; cinta = vieja = null; if (c != null) c.dejar(); if (v != null) v.dejar(); Fuente f = fuente; fuente = null; if (f != null) f.dejar(); }
    /** Se va a poner otra cosa: mientras se prepara, la tele puede seguir pidiendo lo que ya estaba hecho de lo de antes (si no, daría error en su pantalla). */
    private void apartar() { if (cinta == null) return; tirarVieja(); vieja = cinta; claveVieja = clave; cinta = null; clave = ""; vieja.parar(); if (vieja.f instanceof DeHls) vieja.esperar(); }          // (un canal en HLS solo lo puede leer uno a la vez)
    private void tirarVieja() { Cinta v = vieja; vieja = null; claveVieja = ""; if (v != null) v.dejar(); }

    // ------------------------------------------------------------------ de dónde sale el vídeo

    /** Una conexión con el proveedor, o un archivo. */
    private abstract static class Fuente {
        /** Leerla (cada uno, por donde quiera). desde: -1, lo de hace un momento (canales). */
        abstract Desmontador.Entrada leer();
        long largo() { return -1; }
        /** Por qué se ha dejado de recibir, si ya no se va a seguir intentando. */
        IOException muerta() { return null; }
        /** El canal se cortó y volvió: por dónde seguir (-1: no se sabe). */
        long corte(long desde) { return -1; }
        long ahora() { return 0; }
        String url = "";
        abstract void dejar();
    }
    private boolean esMia(int i) { return i >= 0 && !(q.libre && q.gi < 0) && i != q.gi && q.urls.get(i).startsWith("http"); }

    /** La primera dirección que dé el vídeo, con las reglas de siempre (Turno). */
    private Fuente abrir() throws Exception {
        int i = 0, vuelta = 0, repetidas = 0; Enlace.NoDa porque = null; Que x = q;
        while (true) {
            if (nueva != null || acabada) throw new Cambio();
            String u = x.urls.get(i); Turno t = esMia(i) ? mia : Turno.de(casa(u));
            try { Fuente f = !u.startsWith("http") ? new DeArchivo(u) : x.directo ? canal(u, t, esMia(i)) : new DePeli(u, t); f.url = u; return f; }
            catch (Enlace.NoDa n) {
                if (nueva != null || acabada) throw new Cambio();
                Diagnostico.apuntar("Transmitir " + x.titulo + ": la dirección " + (i + 1) + " de " + x.urls.size() + " no va (" + (n.http > 0 ? "el servidor contesta " + n.http : n.causa) + ")");
                if (porque == null || Turno.NO_ESTA.equals(porque.causa)) porque = n;
                Turno.Paso p = t.siguiente(n.causa, repetidas, vuelta, i + 1 < x.urls.size(), x.soltado);
                switch (p.que) {
                    case DEJAR: throw porque;
                    case REPETIR: repetidas++; decir("abriendo", "Tu proveedor aún cuenta la conexión de antes. Esperando a que la suelte…"); break;
                    case OTRA: i++; repetidas = 0; break;
                    case VUELTA: vuelta++; i = 0; repetidas = 0; porque = null; break;
                }
                synchronized (ordenes) { long fin = Turno.ya() + p.ms; while (!acabada && nueva == null && Turno.ya() < fin) ordenes.wait(Math.max(1, fin - Turno.ya())); }
            }
        }
    }
    private static String casa(String u) { try { return new java.net.URL(u).getHost(); } catch (Exception e) { return u; } }

    private Fuente canal(String u, Turno t, boolean mia) throws Exception {
        if (Hls.esHls(u)) return new DeHls(u, t, mia);
        Grabador g = new Grabador(u, t, new File(carpeta, "canal"), 4); DeCanal f = new DeCanal(g); g.empezar();
        while (g.bytesGrabados() < 100_000 && !g.fallo() && nueva == null && !acabada) Thread.sleep(50);
        if (nueva != null || acabada) { f.dejar(); throw new Cambio(); }
        if (!g.fallo()) return f;
        boolean hls = g.noEsTs(); Enlace.NoDa n = g.porque(); f.dejar();
        if (hls) return new DeHls(u, t, mia);
        throw n != null ? n : new Enlace.NoDa(Turno.RED, 0, "no contesta");
    }

    private static final class DeCanal extends Fuente {
        final Grabador g; DeCanal(Grabador g) { this.g = g; }
        @Override Desmontador.Entrada leer() {
            return new Desmontador.Entrada() {
                long pos, desde;
                @Override public long abrir(long p) { pos = desde = p; return -1; }
                @Override public int leer(byte[] b, int off, int n) throws IOException { try { int k = g.leer(pos, desde, b, off, n); if (k > 0) { pos += k; g.marcarEnUso(pos); } return k; } catch (IOException e) { throw e; } catch (Exception e) { throw new IOException(e.getMessage()); } }
                @Override public void cerrar() { }
            };
        }
        @Override IOException muerta() { if (!g.fallo()) return null; Enlace.NoDa n = g.porque(); return n != null ? n : new Enlace.NoDa(Turno.RED, 0, "cortado"); }
        @Override long corte(long desde) { long c = g.siguienteCorte(desde); return c == Long.MAX_VALUE ? -1 : c; }
        @Override long ahora() { return g.byteEnHora(Turno.ya() - 8000); }
        @Override void dejar() { g.detener(); }
    }
    private static final class DeHls extends Fuente {
        final CanalHls h; DeHls(String u, Turno t, boolean mia) throws IOException { h = new CanalHls(u, t, mia); try { h.abrir(0); } catch (IOException e) { h.acabar(); throw e instanceof Enlace.NoDa || e instanceof Remontador.NoSePuede ? e : Enlace.red(e); } }
        @Override Desmontador.Entrada leer() { return h; }
        @Override long corte(long desde) { return h.terminada() ? -1 : 0; }
        @Override void dejar() { h.acabar(); }
    }
    private final class DePeli extends Fuente {
        final Colchon c;
        DePeli(String u, Turno t) throws IOException { c = new Colchon(u, t, new File(carpeta, "peli"), 9000, (n, k) -> corte = n); fuente = this; try { c.dejar(c.abrir(0)); } catch (IOException e) { c.cerrar(); throw e; } }
        @Override Desmontador.Entrada leer() {
            return new Desmontador.Entrada() {
                Colchon.Sitio s;
                @Override public long abrir(long p) throws IOException { cerrar(); s = c.abrir(p); return c.total() < 0 ? -1 : c.total() - p; }
                @Override public int leer(byte[] b, int off, int n) throws IOException { return c.leer(s, b, off, n); }
                @Override public void cerrar() { if (s != null) c.dejar(s); s = null; }
            };
        }
        @Override long largo() { return c.total(); }
        @Override void dejar() { c.cerrar(); }
    }
    private final class DeArchivo extends Fuente {
        final String u; DeArchivo(String u) { this.u = u; }
        @Override Desmontador.Entrada leer() { try { return local.abrir(u); } catch (IOException e) { throw new java.io.UncheckedIOException(e); } }
        @Override long largo() { return local.largo(u); }
        @Override void dejar() { }
    }

    // ------------------------------------------------------------------ dárselo a la tele

    private String base() throws Exception { return "http://" + tele.desde() + ":" + puerta.getLocalPort() + "/" + clave + "/"; }

    private void montar() throws Exception {
        apartar(); clave = "";
        como.que = ""; decir("cargando", ""); desdeCero = 0;
        if (!cast) { crudo(); return; }
        Boolean ts = null; IOException ultimo = null; boolean hevc = false; String motivo = "";
        for (int vez = 0; vez < 2; vez++) {
            Cinta c = new Cinta(fuente, q, ts != null && ts, vez > 0);
            try { cinta = c; c.preparar(); } catch (Remontador.NoSePuede e) {
                c.dejar(); cinta = null;
                // Una emisión en abierto que Telón no sabe cambiar de formato: quizá la tele la entiende tal cual, y no hay cuenta que proteger
                if (fuente instanceof DeHls && !esMia(q.urls.indexOf(fuente.url))) { TeleAjena.Video v = video(fuente.url, "application/x-mpegURL"); v.ts = true; tele.poner(v); if (seVe(null)) return; }
                throw e;
            }
            hevc = c.r.hevc(); audios = c.r.audios; audio = c.r.audioPuesto; clave = Cifra.claveCorta() + Cifra.claveCorta(); c.empezar();
            TeleAjena.Video v = video(base() + "lista.m3u8", "application/x-mpegURL"); v.ts = c.enTs; v.dura = c.dura; v.ancho = c.r.ancho(); v.alto = c.r.alto();
            if (!c.saltable()) { desdeCero = q.directo ? 0 : q.inicio; v.inicio = 0; }
            tele.poner(v); tirarVieja();
            if (seVe(c)) { Diagnostico.apuntar("Transmitir a " + nombre + ": se ve (" + c.r.codecs() + ", " + c.r.ancho() + "×" + c.r.alto() + (c.enTs ? ", ts" : "") + ")"); return; }
            motivo = como.motivo; Diagnostico.apuntar("Transmitir a " + nombre + ": no ha podido con " + c.r.codecs() + (c.enTs ? " en ts" : "") + " (" + motivo + ", ha pedido " + c.pedidas + " trozos)");
            if (hevc) break;                                         // (en .ts es peor)
            ts = !(ts != null && ts); c.dejar(); cinta = null;
        }
        throw new Remontador.NoSePuede(hevc ? "la tele no puede con este formato (HEVC" + (cinta != null && cinta.r.alto() > 1100 ? ", 4K" : "") + "). Busca el mismo en Full HD" : "la tele no ha podido abrirlo");
    }
    private TeleAjena.Video video(String url, String tipo) { TeleAjena.Video v = new TeleAjena.Video(); v.url = url; v.tipo = tipo; v.titulo = q.titulo; v.sub = q.sub; v.imagen = q.imagen; v.directo = q.directo; v.inicio = q.directo ? 0 : q.inicio; return v; }

    /** Se espera a que en la tele se vea de verdad. false: ha dicho que no puede (o en un minuto no ha arrancado). */
    private boolean seVe(Cinta c) throws Exception {
        long fin = Turno.ya() + 60_000; int fallos = 0;
        while (Turno.ya() < fin) {
            if (nueva != null || acabada) throw new Cambio();
            if (c != null && c.fallo != null) throw c.fallo;
            Fuente f = fuente; if (f != null && f.muerta() != null) throw f.muerta();
            try { como = tele.estado(); fallos = 0; } catch (Exception e) { if (++fallos > 5) throw e; }
            if (como.que.equals("viendo") || como.que.equals("pausa")) { decir(como.que, ""); return true; }
            if (como.que.equals("error")) return false;
            if (como.que.equals("fuera")) { acabar("fuera", "Se ha dejado de ver en " + nombre); throw new Cambio(); }
            synchronized (ordenes) { if (nueva == null && !acabada) ordenes.wait(500); }
        }
        return false;
    }

    /** DLNA: tal cual. Cada marca es un mundo: si no arranca, se prueba a decirle lo mismo de otra manera. */
    private void crudo() throws Exception {
        String u = fuente.url, t = q.directo ? "video/mpeg" : Dlna.tipo(u);
        String[] formas = q.directo ? new String[]{t, "video/vnd.dlna.mpeg-tts", "video/mpeg+"} : t.equals("video/x-mkv") ? new String[]{t, "video/x-matroska"} : t.equals("video/mpeg") ? new String[]{t, "video/mp4"} : new String[]{t};
        for (String forma : formas) {
            conTamano = forma.endsWith("+"); tipoCrudo = forma.replace("+", ""); clave = Cifra.claveCorta() + Cifra.claveCorta(); pedidas = 0;
            TeleAjena.Video v = video(base() + "v" + (q.directo ? ".ts" : u.replaceFirst("[?#].*", "").matches("(?s).*\\.\\w{2,4}") ? u.replaceFirst("[?#].*", "").replaceFirst("(?s).*(\\.\\w+)$", "$1") : ".mp4"), tipoCrudo); v.largo = fuente.largo();
            try { tele.poner(v); if (seVe(null)) { Diagnostico.apuntar("Transmitir a " + nombre + ": se ve (" + forma + ")"); return; } }
            catch (Cambio | Enlace.NoDa e) { throw e; }
            catch (Exception e) { Diagnostico.apuntar("Transmitir a " + nombre + ": " + e.getMessage()); if (e instanceof java.net.ConnectException || e instanceof java.net.SocketTimeoutException) throw e; }
            Diagnostico.apuntar("Transmitir a " + nombre + ": no ha podido como " + forma + " (la tele ha pedido el vídeo " + pedidas + " veces)");
        }
        throw new Remontador.NoSePuede("la tele no ha podido abrirlo");
    }
    private volatile int pedidas;

    // ------------------------------------------------------------------ los trozos para Google Cast

    /** Va haciendo los trozos (Remontador) y los guarda hasta que la tele los pide. */
    private final class Cinta {
        final Remontador r; final boolean enTs, directo; final Fuente f; final Que x; final File sitio;
        private final TreeMap<Integer, Object> trozos = new TreeMap<>(); private final TreeMap<Integer, Double> duran = new TreeMap<>(); private final TreeMap<Integer, Integer> cabecera = new TreeMap<>();
        private final List<byte[]> cabeceras = new ArrayList<>(); private final List<Integer> saltos = new ArrayList<>();
        private int hechos, primero, pedido, saltosFuera; private boolean acabado, reciente; volatile IOException fallo; volatile boolean dejada, parada; volatile int pedidas;
        double dura = -1; private long guardado, bits; private Thread t; private long desde;

        Cinta(Fuente f, Que x, boolean enTs, boolean reciente) { this.f = f; this.x = x; this.enTs = enTs; this.reciente = reciente; directo = x.directo; sitio = new File(carpeta, "trozos" + System.nanoTime()); sitio.mkdirs(); r = new Remontador(f.leer(), directo, x.idioma, x.audio, enTs, taller); }
        boolean saltable() { return r.cortes != null; }

        /** Hasta saber qué hay dentro y tener el primer trozo (o los primeros, en un canal). */
        void preparar() throws IOException {
            if (directo && reciente && (desde = f.ahora()) > 0) r.desde(desde);
            r.preparar(x.inicio);
            if (r.duracion > 0) dura = r.duracion / 1e6;
            if (r.cortes != null) { int n = 0; while (n + 1 < r.cortes.length && r.cortes[n + 1] / 1e6 <= x.inicio + 0.5) n++; primero = pedido = hechos = n; r.ir(n); }
            // En un canal se espera a tener unos segundos por delante, para que la tele no se pare a cargar: 8 de vídeo, o lo que dé tiempo en 5,5 (si el proveedor manda de golpe lo último, hasta 12)
            long ini = Turno.ya(); double hay = 0;
            for (int i = 1; ; i++) {
                if (!hacer()) { if (i == 1) throw new Remontador.NoSePuede("no trae imagen"); break; }
                if (!directo) break;
                long va = Turno.ya() - ini; hay += duran.get(duran.lastKey());
                if (hay >= 12 || va > 12_000 || i > 1 && va > (hay < 8 ? 5500 : 2500)) break;
            }
        }
        void empezar() { t = new Thread(this::seguir, "emision-trozos"); t.start(); }
        /** No se hace ni uno más (los que hay se siguen dando). */
        void parar() { parada = true; synchronized (this) { notifyAll(); } Thread h = t; if (h != null) h.interrupt(); }
        void esperar() { Thread h = t; if (h != null) try { h.join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }
        void dejar() {
            if (dejada) return; dejada = true; parar(); Thread h = t;
            new Thread(() -> { try { if (h != null) h.join(4000); } catch (InterruptedException ignorado) { } r.cerrar(); File[] l = sitio.listFiles(); if (l != null) for (File v : l) v.delete(); sitio.delete(); }, "emision-limpiar").start();
        }
        /** Hace el siguiente y lo guarda. false: ya no hay más. */
        private boolean hacer() throws IOException {
            Remontador.Trozo z;
            while ((z = r.siguiente()) == null) {
                if (!directo) return false;
                long c = f.corte(desde); if (c < 0 || parada) { if (f.muerta() != null) throw f.muerta(); return false; }
                r.otraVez(desde = c);
            }
            synchronized (this) {
                int n = directo || r.cortes == null ? hechos++ : r.va() - 1;
                if (z.cabecera != null) cabeceras.add(z.cabecera);
                if (z.salto) saltos.add(n);
                cabecera.put(n, cabeceras.size() - 1); duran.put(n, z.dura); bits = Math.max(bits, (long) (pesa(z) * 8 / Math.max(0.5, z.dura)));
                if (z.suelto != null) sueltos.put(n, z.suelto);
                byte[] b = z.suelto != null ? guardar(z.suelto) : z.datos; Object donde = b; File a = new File(sitio, "t" + n);
                try (FileOutputStream o = new FileOutputStream(a)) { o.write(b); donde = a; } catch (IOException lleno) { a.delete(); }              // (sin sitio en el móvil: en la memoria)
                trozos.put(n, donde); guardado += b.length; tirar(); notifyAll();
            }
            return true;
        }
        private void tirar() {
            while (trozos.size() > 3) {
                int v = trozos.firstKey(); boolean sobra;
                if (directo) { double s = 0; for (int k : trozos.keySet()) s += duran.get(k); sobra = s > 300 || guardado > 400_000_000 || trozos.get(trozos.lastKey()) instanceof byte[] && trozos.size() > 6; }
                else if (v < pedido - 2) sobra = true;
                else { v = trozos.lastKey(); sobra = v > pedido + 6; }
                if (!sobra) return;
                Object o = trozos.remove(v); sueltos.remove(v); if (o instanceof File) { guardado -= ((File) o).length(); ((File) o).delete(); } else guardado -= ((byte[]) o).length;
                if (directo) { primero = trozos.firstKey(); duran.remove(v); cabecera.remove(v); if (saltos.remove((Integer) v)) saltosFuera++; }
            }
        }
        private void seguir() {
            try {
                while (!parada) {
                    int toca;
                    synchronized (this) {
                        if (directo) toca = 0;
                        else {
                            toca = pedido; while (trozos.containsKey(toca)) toca++;
                            if (toca > pedido + 3 || r.cortes != null && toca >= r.cortes.length || r.cortes == null && acabado) { wait(1000); continue; }
                        }
                    }
                    if (r.cortes != null) r.ir(toca);
                    if (!hacer()) { synchronized (this) { acabado = true; notifyAll(); if (directo) { if (!parada && fallo == null) fallo = new Enlace.NoDa(Turno.RED, 0, "se ha cortado"); return; } if (r.cortes != null) { wait(1000); } } }
                }
            } catch (InterruptedException ignorado) {
            } catch (IOException e) { if (!parada) fallo = e; synchronized (this) { notifyAll(); }
            } catch (RuntimeException e) { if (!parada) fallo = new Remontador.NoSePuede("el vídeo está dañado"); Diagnostico.apuntar("Transmitir: " + e); }
        }

        synchronized String lista() {
            return "#EXTM3U\n#EXT-X-VERSION:" + (enTs ? 3 : 7) + "\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-STREAM-INF:BANDWIDTH=" + Math.max(500_000, bits * 13 / 10) + ",CODECS=\"" + r.codecs() + "\",RESOLUTION=" + r.ancho() + "x" + r.alto() + "\nm.m3u8\n";
        }
        synchronized String trozos() {
            StringBuilder s = new StringBuilder("#EXTM3U\n#EXT-X-VERSION:" + (enTs ? 3 : 7) + "\n#EXT-X-INDEPENDENT-SEGMENTS\n"); double max = 4; String ext = enTs ? ".ts" : ".m4s";
            if (r.cortes != null) {
                StringBuilder l = new StringBuilder(); if (!enTs) l.append("#EXT-X-MAP:URI=\"c0.mp4\"\n");
                for (int i = 0; i < r.cortes.length; i++) { double d = ((i + 1 < r.cortes.length ? r.cortes[i + 1] : Math.max(r.duracion, r.cortes[i] + 40_000)) - r.cortes[i]) / 1e6; max = Math.max(max, d); l.append(String.format(Locale.ROOT, "#EXTINF:%.6f,\nt%d%s\n", d, i, ext)); }
                return s.append("#EXT-X-TARGETDURATION:").append((int) Math.ceil(max)).append("\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n").append(l).append("#EXT-X-ENDLIST\n").toString();
            }
            StringBuilder l = new StringBuilder(); int c = -1;
            for (int n : duran.keySet()) {
                max = Math.max(max, duran.get(n)); if (saltos.contains(n)) l.append("#EXT-X-DISCONTINUITY\n");
                if (!enTs && cabecera.get(n) != c) { c = cabecera.get(n); l.append("#EXT-X-MAP:URI=\"c").append(c).append(".mp4\"\n"); }
                l.append(String.format(Locale.ROOT, "#EXTINF:%.6f,\nt%d%s\n", duran.get(n), n, ext));
            }
            s.append("#EXT-X-TARGETDURATION:").append((int) Math.ceil(max)).append("\n#EXT-X-MEDIA-SEQUENCE:").append(duran.isEmpty() ? 0 : duran.firstKey()).append('\n');
            if (saltosFuera > 0) s.append("#EXT-X-DISCONTINUITY-SEQUENCE:").append(saltosFuera).append('\n');
            if (!directo) s.append("#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n");
            return s.append(l).append(acabado && !directo ? "#EXT-X-ENDLIST\n" : "").toString();
        }
        private int pesa(Remontador.Trozo z) { if (z.suelto == null) return z.datos.length; int n = 0; for (Fmp4.Muestra m : z.suelto.vi) n += m.datos.length; for (Fmp4.Muestra m : z.suelto.so) n += m.datos.length; return n; }

        // Los que no empiezan por una imagen IDR se guardan por piezas, y se escriben al dárselos a la tele: hay que saber si es el primero que pide (Enderezar.java)
        private final TreeMap<Integer, Remontador.Suelto> sueltos = new TreeMap<>(); private Enderezar recto; private int dado = -9; private byte[] loDado;
        private byte[] guardar(Remontador.Suelto s) throws IOException {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(1 << 20); java.io.DataOutputStream o = new java.io.DataOutputStream(b);
            for (List<Fmp4.Muestra> l : Arrays.asList(s.vi, s.so)) { o.writeInt(l.size()); for (Fmp4.Muestra m : l) { o.writeLong(m.t); o.writeLong(m.d); o.writeInt(m.dura); o.writeBoolean(m.clave); o.writeInt(m.datos.length); o.write(m.datos); } }
            s.vi = s.so = null; return b.toByteArray();
        }
        private List<List<Fmp4.Muestra>> piezas(byte[] b) throws IOException {
            java.io.DataInputStream in = new java.io.DataInputStream(new java.io.ByteArrayInputStream(b)); List<List<Fmp4.Muestra>> r = new ArrayList<>();
            for (int k = 0; k < 2; k++) { List<Fmp4.Muestra> l = new ArrayList<>(); r.add(l); for (int i = in.readInt(); i > 0; i--) { long t = in.readLong(), d = in.readLong(); int dura = in.readInt(); boolean c = in.readBoolean(); byte[] x = new byte[in.readInt()]; in.readFully(x); Fmp4.Muestra m = new Fmp4.Muestra(x, t, c); m.d = d; m.dura = dura; l.add(m); } }
            return r;
        }
        private final Object turno = new Object();
        /** Un trozo (se espera a que esté hecho), o null si ya no está. */
        byte[] trozo(int n) throws IOException, InterruptedException {
            byte[] b = hecho(n); if (b == null) return null;
            Remontador.Suelto s; synchronized (this) { s = sueltos.get(n); }
            synchronized (turno) {
                if (n == dado && loDado != null) return loDado;
                boolean empieza = n != dado + 1 || s != null && s.corte; dado = n; loDado = null;
                if (s == null) { recto = null; return b; }
                if (empieza) recto = new Enderezar(s.v);
                List<List<Fmp4.Muestra>> l = piezas(b); List<Fmp4.Muestra> vi = recto == null ? l.get(0) : recto.pasar(l.get(0), empieza);
                return loDado = enTs ? new Ts(s.v, s.a).fragmento(vi, l.get(1)) : new Fmp4(s.v, s.a).fragmento(vi, l.get(1));
            }
        }
        private byte[] hecho(int n) throws IOException, InterruptedException {
            Object o;
            synchronized (this) {
                pedidas++; if (!directo) { pedido = n; notifyAll(); }
                long fin = Turno.ya() + 40_000;
                while ((o = trozos.get(n)) == null && !parada && fallo == null && !(directo && (n < primero || n > hechos + 2)) && Turno.ya() < fin) wait(500);
                if (o == null) return null;
                if (o instanceof byte[]) return (byte[]) o;
            }
            try (RandomAccessFile f = new RandomAccessFile((File) o, "r")) { byte[] b = new byte[(int) f.length()]; f.readFully(b); return b; }
        }
        synchronized byte[] cabecera(int n) { return n < cabeceras.size() ? cabeceras.get(n) : null; }
    }

    // ------------------------------------------------------------------ la puerta por la que pide la tele

    private void escuchar() {
        while (!acabada) { try { Socket s = puerta.accept(); Thread t = new Thread(() -> atender(s), "emision-tele"); t.setDaemon(true); t.start(); } catch (IOException e) { if (acabada || puerta.isClosed()) return; } }
    }
    private void atender(Socket s) {
        try (Socket x = s) {
            x.setSoTimeout(15_000); x.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(x.getInputStream()); OutputStream out = x.getOutputStream();
            String l = linea(in), rango = null; if (l.isEmpty()) return;
            for (String h; !(h = linea(in)).isEmpty(); ) if (h.toLowerCase(Locale.ROOT).startsWith("range:")) rango = h.substring(6).trim();
            String[] p = l.split(" "); String c = clave, cv = claveVieja; Cinta k = cinta;
            if (p.length < 2) return;
            if (!cv.isEmpty() && p[1].startsWith("/" + cv + "/")) { c = cv; k = vieja; }
            boolean solo = p[0].equals("HEAD");
            if (p[0].equals("OPTIONS")) { cabeceras(out, 204, "text/plain", 0, ""); return; }
            if (c.isEmpty() || !p[1].startsWith("/" + c + "/") || !solo && !p[0].equals("GET")) { cabeceras(out, 404, "text/plain", 0, ""); return; }
            String que = p[1].substring(c.length() + 2).replaceFirst("\\?.*", ""); byte[] b = null; String tipo = "video/mp4";
            if (k == null) { if (que.startsWith("v.")) crudo(out, solo, rango); else cabeceras(out, 404, "text/plain", 0, ""); return; }
            if (que.endsWith(".m3u8")) { b = (que.equals("lista.m3u8") ? k.lista() : k.trozos()).getBytes(StandardCharsets.UTF_8); tipo = "application/vnd.apple.mpegurl"; }
            else if (que.matches("c\\d{1,4}\\.mp4")) b = k.cabecera(Integer.parseInt(que.substring(1, que.length() - 4)));
            else if (que.matches("t\\d{1,7}\\.(m4s|ts)")) { b = k.trozo(Integer.parseInt(que.substring(1, que.indexOf('.')))); if (que.endsWith(".ts")) tipo = "video/mp2t"; }
            if (b == null) { cabeceras(out, 404, "text/plain", 0, ""); return; }
            int de = 0, a = b.length - 1;
            long[] r = rango(rango, b.length); if (r != null) { de = (int) r[0]; a = (int) r[1]; }
            cabeceras(out, r != null ? 206 : 200, tipo, a - de + 1, (r != null ? "Content-Range: bytes " + de + "-" + a + "/" + b.length + "\r\n" : "") + (tipo.contains("mpegurl") ? "Cache-Control: no-cache\r\n" : ""));
            if (!solo) out.write(b, de, a - de + 1);
            out.flush();
        } catch (Exception ignorado) { }
    }
    private static long[] rango(String t, long total) {
        if (t == null || total <= 0 || !t.matches("bytes=\\d*-\\d*") || t.equals("bytes=-")) return null;
        String[] p = t.substring(6).split("-", 2); long de = p[0].isEmpty() ? Math.max(0, total - Long.parseLong(p[1])) : Long.parseLong(p[0]), a = p[0].isEmpty() || p[1].isEmpty() ? total - 1 : Math.min(total - 1, Long.parseLong(p[1]));
        return de > a ? null : new long[]{de, a};
    }
    private static void cabeceras(OutputStream out, int codigo, String tipo, long largo, String mas) throws IOException {
        out.write(("HTTP/1.1 " + codigo + (codigo == 206 ? " Partial Content" : codigo < 300 ? " OK" : " Not Found") + "\r\nContent-Type: " + tipo + "\r\n" + (largo >= 0 ? "Content-Length: " + largo + "\r\n" : "")
                + "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Expose-Headers: *\r\nAccess-Control-Allow-Private-Network: true\r\n" + mas + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }
    /** DLNA: el vídeo tal cual, por el trozo que pida la tele. Lo que se le pregunta sin querer verlo (HEAD) se contesta sin molestar al proveedor. */
    private void crudo(OutputStream out, boolean solo, String rango) throws Exception {
        Fuente f = fuente; Que x = q; if (f == null || x == null) { cabeceras(out, 404, "text/plain", 0, ""); return; }
        if (!solo) pedidas++;
        String mas = "transferMode.dlna.org: Streaming\r\ncontentFeatures.dlna.org: " + Dlna.rasgos(x.directo) + "\r\n";
        if (x.directo) {
            long enorme = conTamano ? 50_000_000_000L : -1; int mia = ++turnoCrudo;
            cabeceras(out, 200, tipoCrudo, enorme, mas + "Cache-Control: no-cache\r\n"); if (solo) return;
            Desmontador.Entrada e = f.leer(); long desde = f.ahora(); e.abrir(desde); byte[] b = new byte[64 * 1024];
            while (!acabada && fuente == f && mia == turnoCrudo) {
                int n = e.leer(b, 0, b.length);
                if (n > 0) { out.write(b, 0, n); continue; }
                long c = f.corte(desde); if (c < 0) return; e.abrir(desde = c);          // (el proveedor cortó y ha vuelto: se sigue)
            }
            return;
        }
        long total = f.largo(); long[] r = rango(rango, total);
        cabeceras(out, r != null ? 206 : 200, tipoCrudo, r != null ? r[1] - r[0] + 1 : total, mas + (total > 0 ? "Accept-Ranges: bytes\r\n" : "") + (r != null ? "Content-Range: bytes " + r[0] + "-" + r[1] + "/" + total + "\r\n" : ""));
        if (solo) return;
        Desmontador.Entrada e = f.leer();
        try {
            e.abrir(r != null ? r[0] : 0); long quedan = r != null ? r[1] - r[0] + 1 : Long.MAX_VALUE; byte[] b = new byte[64 * 1024];
            while (!acabada && fuente == f && quedan > 0) { int n = e.leer(b, 0, (int) Math.min(b.length, quedan)); if (n <= 0) break; out.write(b, 0, n); quedan -= n; }
            out.flush();
        } finally { e.cerrar(); }
    }
    private volatile int turnoCrudo;
    private static String linea(InputStream in) throws IOException { StringBuilder s = new StringBuilder(); for (int c; (c = in.read()) >= 0 && c != '\n'; ) { if (c != '\r') s.append((char) c); if (s.length() > 8000) throw new IOException("línea enorme"); } return s.toString(); }
}

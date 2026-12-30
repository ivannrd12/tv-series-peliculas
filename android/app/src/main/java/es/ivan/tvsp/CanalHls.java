package es.ivan.tvsp;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayDeque;

/**
 * Un canal que viene en HLS (una lista de trozos .ts que se renueva: Hls.java), leído como si fuera seguido. Para transmitirlo a una tele (Emision.java).
 * Baja los trozos de uno en uno, según se van leyendo. Si se corta, se vuelve a pedir la lista con las esperas de siempre (Turno).
 */
final class CanalHls implements Desmontador.Entrada {
    private String url; private final Turno turno; private final boolean mia;
    private volatile boolean cerrado; private volatile HttpURLConnection c; private InputStream in;
    private final ArrayDeque<Hls.Trozo> cola = new ArrayDeque<>();
    private long ultimo = -1, mirada, empezo, dado; private int espera = 6, fallos; private boolean fin, conTurno;

    /** mia: gasta la cuenta (hay que esperar turno). */
    CanalHls(String url, Turno turno, boolean mia) { this.url = url; this.turno = turno; this.mia = mia; }

    @Override public long abrir(long pos) throws IOException {
        if (mia && !conTurno) { try { if (!turno.paso(() -> !cerrado)) throw new IOException("cerrado"); conTurno = true; } catch (InterruptedException e) { throw new IOException("cerrado"); } }
        if (cola.isEmpty() && in == null) mirar();
        return -1;
    }
    @Override public void cerrar() { }                               // (el Desmontador la abre y la cierra cada vez que salta: aquí se sigue por donde iba)

    /** ¿Se ha terminado la emisión? */
    boolean terminada() { return fin && cola.isEmpty() && in == null; }

    void acabar() {
        cerrado = true; HttpURLConnection x = c; if (x != null) new Thread(x::disconnect).start();
        if (conTurno) { conTurno = false; turno.cerrando(true); turno.cerrada(); }
    }
    private InputStream pedir(String de) throws IOException {
        for (int i = 0; i < 6; i++) {
            HttpURLConnection x = c = (HttpURLConnection) new URL(de).openConnection();
            x.setInstanceFollowRedirects(false); x.setConnectTimeout(10_000); x.setReadTimeout(20_000);
            x.setRequestProperty("User-Agent", Enlace.AGENTE); x.setRequestProperty("Accept-Encoding", "identity");
            if (cerrado) { x.disconnect(); throw new IOException("cerrado"); }
            int cod = x.getResponseCode(); String va = x.getHeaderField("Location");
            if (cod / 100 == 3 && va != null) { de = new URL(new URL(de), va).toString(); x.disconnect(); continue; }
            if (cod >= 400) { x.disconnect(); if (mia) turno.dicho(Turno.causa(cod), url); throw new Enlace.NoDa(Turno.causa(cod), cod, "HTTP " + cod); }
            return x.getInputStream();
        }
        throw new Enlace.NoDa(Turno.OTRA, 0, "demasiadas redirecciones");
    }
    /** La lista otra vez: los trozos nuevos, a la cola. */
    private void mirar() throws IOException {
        for (int nivel = 0; nivel < 3; nivel++) {
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192];
            try (InputStream i = pedir(url)) { for (int n; (n = i.read(b)) > 0 && o.size() < 2_000_000; ) o.write(b, 0, n); }
            Hls.Lista l; try { l = Hls.leer(o.toString("UTF-8"), c.getURL().toString()); } catch (Exception e) { throw new Enlace.NoDa(Turno.NO_ES_VIDEO, 0, e.getMessage()); }
            if (l.mejor != null) { url = l.mejor; continue; }
            if (l.cifrada) throw new Remontador.NoSePuede("el canal va cifrado");
            int n = l.trozos.size(); espera = l.duracion; fin = l.fin; mirada = System.currentTimeMillis();
            if (n > 0 && l.trozos.get(n - 1).n < ultimo) ultimo = -1;                    // (el servidor ha empezado de cero)
            for (int i = ultimo < 0 && !fin ? Math.max(0, n - 3) : 0; i < n; i++) if (l.trozos.get(i).n > ultimo) { cola.add(l.trozos.get(i)); ultimo = l.trozos.get(i).n; }
            return;
        }
        throw new Enlace.NoDa(Turno.NO_ES_VIDEO, 0, "listas dentro de listas");
    }
    @Override public int leer(byte[] b, int off, int n) throws IOException {
        while (!cerrado) {
            try {
                if (in == null) {
                    if (cola.isEmpty()) {
                        if (fin) return -1;
                        long falta = mirada + Math.max(1000, espera * 500L) - System.currentTimeMillis();
                        if (falta > 0) Thread.sleep(Math.min(falta, 200)); else mirar();
                        continue;
                    }
                    // Si la lista ya viene entera, no se baja más deprisa de lo que se ve (con unos trozos de adelanto)
                    if (empezo == 0) empezo = System.currentTimeMillis();
                    if (dado - (System.currentTimeMillis() - empezo) > 20_000) { Thread.sleep(200); continue; }
                    in = pedir(cola.peek().url); dado = Math.max(dado, System.currentTimeMillis() - empezo) + espera * 1000L;
                }
                int k = in.read(b, off, n);
                if (k > 0) { fallos = 0; return k; }
                in.close(); in = null; cola.poll();
            } catch (InterruptedException e) { return -1;
            } catch (Remontador.NoSePuede e) { throw e;
            } catch (IOException e) {
                if (cerrado) return -1;
                in = null; cola.poll();                              // (un trozo que no llega se salta)
                long ms = Turno.trasCorte(fallos++); if (ms < 0) throw e;
                try { Thread.sleep(ms); } catch (InterruptedException x) { return -1; }
                mirada = 0;
            }
        }
        return -1;
    }
}

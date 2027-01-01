package es.ivan.tvsp;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Cuántas conexiones se abren al ver una película (Colchon) y un canal (Grabador), con un proveedor de una sola conexión que tarda un
 * segundo en soltarla (pruebas/proveedor.py). Nunca dos a la vez, ninguna viva al cerrar, y lo que se lee, byte a byte lo que hay.
 *   python3 pruebas/proveedor.py --videos C; python3 pruebas/proveedor.py 9557 C &
 *   TVSP_PROVEEDOR=http://127.0.0.1:9557 TVSP_VIDEOS=C gradle testReleaseUnitTest
 */
public class ConexionesTest {
    private static final String BASE = System.getenv("TVSP_PROVEEDOR"), VIDEOS = System.getenv("TVSP_VIDEOS");
    private final File carpeta = new File(System.getProperty("java.io.tmpdir"), "conexiones" + System.nanoTime());

    private static JSONObject pide(String x) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + x).openConnection(); ByteArrayOutputStream o = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) { byte[] b = new byte[8192]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); }
        String t = o.toString("UTF-8"); return t.startsWith("{") ? new JSONObject(t) : new JSONObject();
    }
    private static void cero(double suelta) throws Exception { assumeTrue("sin proveedor de mentira", BASE != null); pide("/cero?suelta=" + suelta); }
    private static String peli(int n, String ext) { return BASE + "/movie/ivan/secreta/" + n + "." + ext; }
    private static String canal(int n) { return BASE + "/live/ivan/secreta/" + n + ".ts"; }
    /** Al acabar: como mucho estas abiertas y estos «no», nunca dos a la vez y ninguna viva. */
    private static void cuenta(String que, int abiertas, int negadas) throws Exception {
        JSONObject i = pide("/informe"); String t = que + ": abiertas " + i.getInt("abiertas") + ", negadas " + i.getInt("negadas") + ", a la vez " + i.getInt("max") + ", vivas " + i.getInt("vivas");
        System.out.println("CONEXIONES " + t);
        String todo = t + "\n" + i.getJSONArray("sucesos").join("\n");
        assertTrue(todo, i.getInt("max") <= 1); assertEquals(todo, 0, i.getInt("vivas")); assertTrue(todo, i.getInt("abiertas") <= abiertas); assertTrue(todo, i.getInt("negadas") <= negadas);
    }

    /** Lee como un reproductor: «n» bytes desde «pos» a un ritmo (Mb/s), y comprueba que son los del archivo. */
    private static void lee(Colchon c, RandomAccessFile f, long pos, int n, double mbps) throws Exception {
        Colchon.Sitio s = c.abrir(pos); byte[] a = new byte[32 * 1024], b = new byte[32 * 1024]; long t0 = Turno.ya();
        for (int van = 0; van < n; ) {
            int k = c.leer(s, a, 0, Math.min(a.length, n - van)); if (k < 0) break;
            f.seek(pos + van); f.readFully(b, 0, k); for (int i = 0; i < k; i++) if (a[i] != b[i]) fail("en el byte " + (pos + van + i) + " no es lo que hay");
            van += k; long falta = (long) (van / (mbps * 125)) - (Turno.ya() - t0); if (falta > 0) Thread.sleep(falta);
        }
        c.dejar(s);
    }
    private Colchon colchon(String url, Turno t) throws Exception { return new Colchon(url, t, carpeta, 7000, (x, n) -> { }); }

    @Test public void peliculaSeguida() throws Exception {
        cero(1); Turno t = new Turno();
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/rapida.mp4", "r")) { Colchon c = colchon(peli(2001, "mp4"), t); lee(c, f, 0, 6_000_000, 8); c.cerrar(); Thread.sleep(300); }
        cuenta("película", 1, 0);
    }
    @Test public void indiceAlFinalYSaltos() throws Exception {
        cero(1); Turno t = new Turno();
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/final.mp4", "r")) {
            Colchon c = colchon(peli(2002, "mp4"), t); long z = f.length();
            lee(c, f, 0, 40, 100); lee(c, f, z - 90_000, 90_000, 100); lee(c, f, 48, 2_000_000, 8);      // el índice, y vuelta al principio
            lee(c, f, z / 2, 2_000_000, 8); lee(c, f, z / 2 + 300_000, 1_000_000, 8);                    // un salto lejos, y otro a algo que ya se tiene
            assertEquals(z, c.total()); c.cerrar(); Thread.sleep(300);
        }
        cuenta("índice al final y saltos", 4, 9);
    }
    /** El sonido guardado aparte: el reproductor va y viene cada poco entre dos sitios. */
    @Test public void yendoYViniendo() throws Exception {
        cero(1); Turno t = new Turno(); long t0 = Turno.ya();
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/plana.mp4", "r")) {
            Colchon c = colchon(peli(2005, "mp4"), t); long lejos = f.length() - 4_000_000;
            for (int k = 0; k < 60; k++) { lee(c, f, 48 + k * 160_000L, 160_000, 60); lee(c, f, lejos + k * 8_000L, 8_000, 60); }
            c.cerrar(); Thread.sleep(300);
        }
        System.out.println("CONEXIONES (120 saltos en " + (Turno.ya() - t0) / 100 / 10.0 + " s)");
        cuenta("va y viene entre dos sitios", 8, 12);
    }
    @Test public void cortaCadaDosMegas() throws Exception {
        cero(0); Turno t = new Turno();
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/peli.mkv", "r")) { Colchon c = colchon(peli(2006, "mkv"), t); lee(c, f, 0, 9_000_000, 8); c.cerrar(); Thread.sleep(300); }
        cuenta("película que corta cada 2 MB", 12, 0);
    }
    @Test public void peliculasQueNoDa() throws Exception {
        cero(1); int[][] que = { { 2008, 404 }, { 2009, 403 }, { 2010, 500 } };
        for (int[] q : que) {
            Colchon c = colchon(peli(q[0], "mp4"), new Turno());
            try { c.abrir(0); fail(); } catch (Enlace.NoDa e) { assertEquals(q[1], e.http); assertEquals(Turno.causa(q[1]), e.causa); }
            c.cerrar();
        }
        assertTrue(pide("/informe").getJSONObject("por").toString(), pide("/informe").getJSONObject("por").getInt("2009") == 1);
        cuenta("películas que no da", 0, 1);
    }
    @Test public void cerrarMientrasAbre() throws Exception {
        cero(1); Turno t = new Turno(); AtomicBoolean fuera = new AtomicBoolean();
        Colchon c = colchon(peli(2003, "mkv"), t); Thread h = new Thread(() -> { try { c.abrir(0); } catch (Exception e) { fuera.set(true); } }); h.start(); Thread.sleep(15); c.cerrar(); h.join(1500);
        assertFalse(h.isAlive());
        Grabador g = new Grabador(canal(1005), t, carpeta, 5); g.empezar(); Thread.sleep(400); long a = Turno.ya(); g.detener(); assertTrue("detener no espera", Turno.ya() - a < 100);
        a = Turno.ya(); assertTrue(t.paso(() -> true)); assertTrue("lo que no contesta se cierra al momento: " + (Turno.ya() - a), Turno.ya() - a < 1500);
        Thread.sleep(300); cuenta("cerrar mientras abre", 1, 0);
    }

    private static boolean hasta(java.util.function.BooleanSupplier f, long ms) throws Exception { for (long t = Turno.ya(); Turno.ya() - t < ms; Thread.sleep(20)) if (f.getAsBoolean()) return true; return false; }
    @Test public void pasandoCanales() throws Exception {
        cero(1); Turno t = new Turno(); Grabador g = null;
        for (int k = 0; k < 4; k++) {
            if (g != null) g.detener();
            long a = Turno.ya(); Grabador este = g = new Grabador(canal(1001 + k % 2), t, carpeta, 5); g.empezar();
            assertTrue("canal " + k, hasta(() -> este.bytesGrabados() > 188 * 600 || este.fallo(), 8000));
            if (este.fallo()) {                                       // el primer cambio: aún no se sabe cuánto tarda en soltar (lo repite el reproductor)
                assertEquals(Turno.RECHAZADA, este.porque().causa); Turno.Paso p = t.siguiente(este.porque().causa, 0, 0, false, 0); assertEquals(Turno.Que.REPETIR, p.que); Thread.sleep(p.ms); k--; continue;
            }
            System.out.println("CONEXIONES canal " + k + " en " + (Turno.ya() - a) + " ms"); Thread.sleep(700);
        }
        g.detener(); Thread.sleep(300); cuenta("pasando canales", 4, 7);
    }
    @Test public void canalQueCorta() throws Exception {
        cero(.2); Turno t = new Turno(); Grabador g = new Grabador(canal(1003), t, carpeta, 5); g.empezar(); Thread.sleep(17_000);
        assertFalse(g.fallo()); long b = g.bytesGrabados(); assertTrue("ha seguido llegando: " + b, b > 188 * 600 * 25L); g.detener(); Thread.sleep(300); cuenta("canal que corta cada 5 s", 4, 4);
    }
    @Test public void canalQueNoDa() throws Exception {
        cero(1); Grabador g = new Grabador(canal(1004), new Turno(), carpeta, 5); g.empezar(); assertTrue(hasta(g::fallo, 3000)); assertEquals(403, g.porque().http);
        Grabador h = new Grabador(canal(1008), new Turno(), carpeta, 5); h.empezar(); assertTrue(hasta(h::fallo, 3000)); assertTrue(h.noEsTs());
        Grabador i = new Grabador(canal(1005), new Turno(), carpeta, 5); i.tope = 2000; i.empezar(); long a = Turno.ya(); assertTrue(hasta(i::fallo, 6000)); assertEquals(Turno.RED, i.porque().causa); assertTrue(Turno.ya() - a < 3000);
        g.detener(); h.detener(); i.detener(); Thread.sleep(300); cuenta("canal que no da", 0, 1);
    }

    // ------------------------------------------------------------------ sin sitio en el aparato (TVSP_LLENO: una carpeta en un disco de 120 MB)

    private static final File LLENO = System.getenv("TVSP_LLENO") == null || new File(System.getenv("TVSP_LLENO")).getTotalSpace() > 300L << 20 ? null : new File(System.getenv("TVSP_LLENO"));      // (nunca el disco de verdad: lo llenaría)
    /** Llena el disco hasta el último byte. */
    private static File llenar() throws Exception {
        File r = new File(LLENO, "relleno"); byte[] b = new byte[60_001];
        try (java.io.FileOutputStream o = new java.io.FileOutputStream(r)) { while (true) o.write(b); } catch (java.io.IOException lleno) { }
        try (java.io.FileOutputStream o = new java.io.FileOutputStream(r, true)) { while (true) o.write(1); } catch (java.io.IOException lleno) { }
        return r;
    }
    /** Se llena a mitad de la película: sigue en la memoria, con la misma conexión y sin que falte un byte. */
    @Test public void peliculaYSeLlena() throws Exception {
        assumeTrue(LLENO != null); cero(1); Turno t = new Turno(); File r = null;
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/rapida.mp4", "r")) {
            Colchon c = new Colchon(peli(2001, "mp4"), t, new File(LLENO, "p"), 7000, (x, n) -> { });
            lee(c, f, 0, 1_000_000, 8); r = llenar(); lee(c, f, 1_000_000, 45_000_000, 60);
            c.cerrar(); Thread.sleep(300);
        } finally { if (r != null) r.delete(); }
        cuenta("película y se llena el disco", 1, 0);
    }
    /** No hay sitio ni al empezar. */
    @Test public void peliculaSinSitio() throws Exception {
        assumeTrue(LLENO != null); cero(1); Turno t = new Turno(); File r = llenar();
        try (RandomAccessFile f = new RandomAccessFile(VIDEOS + "/rapida.mp4", "r")) {
            Colchon c = new Colchon(peli(2001, "mp4"), t, new File(LLENO, "p"), 7000, (x, n) -> { });
            lee(c, f, 0, 40_000_000, 60); lee(c, f, 39_000_000, 3_000_000, 60); c.cerrar(); Thread.sleep(300);
        } finally { r.delete(); }
        cuenta("película sin sitio", 1, 0);
    }
    /** Un canal: se guarda menos, pero no se corta. */
    @Test public void canalSinSitio() throws Exception {
        assumeTrue(LLENO != null);
        for (boolean desdeElPrincipio : new boolean[]{ true, false }) {
            cero(1); Turno t = new Turno(); File r = desdeElPrincipio ? llenar() : null;
            Grabador g = new Grabador(canal(1001), t, new File(LLENO, "d"), 10); g.empezar();
            byte[] b = new byte[64 * 1024]; long pos = 0, t0 = Turno.ya();
            while (Turno.ya() - t0 < 12_000) {
                if (r == null && Turno.ya() - t0 > 3000) r = llenar();
                int k = g.leer(pos, 0, b, 0, b.length); assertTrue("no llega nada", k > 0);
                assertEquals("se ha perdido el paso", 0x47, b[(int) ((188 - pos % 188) % 188)]); pos += k; g.marcarEnUso(pos);
            }
            assertTrue("poco: " + pos, pos > 2_000_000); assertFalse(g.fallo());
            g.detener(); Thread.sleep(400); r.delete();
            cuenta("canal sin sitio" + (desdeElPrincipio ? "" : ", y se llena a mitad"), 1, 0);
        }
    }
}

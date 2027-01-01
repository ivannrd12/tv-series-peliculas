package es.ivan.tvsp;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import org.junit.Test;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;

/**
 * Cambiar el envoltorio de un canal o de una película para una tele con Google Cast (Remontador): con vídeos de verdad hechos con ffmpeg.
 * Deja la lista y los trozos en TVSP_TROZOS/nombre, y pruebas/trozos.py mira que dentro estén las mismas imágenes y el mismo sonido, a su hora.
 */
public class RemontadorTest {
    private static final String DE = System.getenv("TVSP_TRANSMITIR"), A = System.getenv("TVSP_TROZOS");

    /** Un archivo; si tiene «cortes», se acaba en cada uno (como un canal cuando el proveedor corta y vuelve). */
    static final class Archivo implements Desmontador.Entrada {
        final RandomAccessFile f; long pos, hasta; final long[] cortes; int saltos;
        Archivo(String n, long... cortes) throws IOException { f = new RandomAccessFile(n, "r"); this.cortes = cortes; }
        @Override public long abrir(long p) throws IOException { pos = p; saltos++; hasta = f.length(); for (long c : cortes) if (c > p) { hasta = c; break; } return cortes.length > 0 ? -1 : hasta - p; }
        @Override public int leer(byte[] b, int off, int n) throws IOException { if (pos >= hasta) return -1; f.seek(pos); int k = f.read(b, off, (int) Math.min(n, hasta - pos)); if (k > 0) pos += k; return k; }
        @Override public void cerrar() { }
    }
    private static void guardar(File f, byte[] b) throws IOException { try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); } }

    private static Enderezar recto; private static int sueltos, salta; private static double segundos, masLargo;
    private static byte[] recto(Remontador.Suelto s, boolean empieza, boolean ts) {
        if (empieza || s.corte) recto = new Enderezar(s.v);
        java.util.List<Fmp4.Muestra> vi = recto == null ? s.vi : recto.pasar(s.vi, empieza || s.corte);
        return ts ? new Ts(s.v, s.a).fragmento(vi, s.so) : new Fmp4(s.v, s.a).fragmento(vi, s.so);
    }
    private static Remontador hacer(String archivo, String nombre, boolean directo, boolean ts, double desde, int[] saltos, long... cortes) throws Exception {
        assumeTrue("sin vídeos", DE != null && A != null);
        File c = new File(A, nombre); c.mkdirs(); Archivo e = new Archivo(DE + "/" + archivo, cortes);
        Remontador r = new Remontador(e, directo, "es", -1, ts, null); long t0 = System.nanoTime();
        r.preparar(desde);
        StringBuilder l = new StringBuilder("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:30\n#EXT-X-PLAYLIST-TYPE:VOD\n"); int n = 0, cab = 0; double total = 0; recto = null; sueltos = 0; masLargo = 0;
        if (saltos != null) for (int s : saltos) { r.ir(s); Remontador.Trozo t = r.siguiente(); if (t.cabecera != null) guardar(new File(c, "salto-cab"), t.cabecera); guardar(new File(c, "salto" + s), t.datos != null ? t.datos : recto(t.suelto, true, ts)); }
        if (saltos != null) { r.cerrar(); r = new Remontador(e, directo, "es", -1, ts, null); r.preparar(desde); }
        for (int k = 0; ; ) {
            Remontador.Trozo t;
            while ((t = r.siguiente()) != null) {
                if (t.salto) l.append("#EXT-X-DISCONTINUITY\n");
                if (t.cabecera != null) { guardar(new File(c, "cab" + cab + ".mp4"), t.cabecera); l.append("#EXT-X-MAP:URI=\"cab").append(cab++).append(".mp4\"\n"); }
                byte[] b = t.datos; if (b == null) sueltos++;
                if (n >= salta) { if (b == null) b = recto(t.suelto, n == salta, ts); else recto = null; } else if (b == null) b = new byte[0];          // (como Emision: la tele empieza por el trozo «salta»)
                if (n < salta) { n++; continue; }
                guardar(new File(c, n + (ts ? ".ts" : ".m4s")), b); l.append(String.format(java.util.Locale.ROOT, "#EXTINF:%.6f,\n%d%s\n", t.dura, n++, ts ? ".ts" : ".m4s")); total += t.dura; masLargo = Math.max(masLargo, t.dura);
            }
            if (k >= cortes.length) break;
            r.otraVez(cortes[k++]);
        }
        segundos = total; guardar(new File(c, "index.m3u8"), (l + "#EXT-X-ENDLIST\n").getBytes());
        System.out.println("TROZOS " + nombre + ": " + n + " trozos, " + Math.round(total * 100) / 100.0 + " s, " + r.codecs() + ", " + r.ancho() + "x" + r.alto() + ", cortes " + (r.cortes == null ? "no" : r.cortes.length) + ", idiomas " + r.audios + " (" + r.audioPuesto + "), sin IDR " + sueltos + ", aperturas " + e.saltos + ", " + (System.nanoTime() - t0) / 1_000_000 + " ms");
        assertTrue(n > 1);
        return r;
    }
    @Test public void canal() throws Exception { hacer("canal_b.ts", "canal", true, false, 0, null); hacer("canal_b.ts", "canal_ts", true, true, 0, null); }
    @Test public void canalSinImagenesDeEmpezar() throws Exception { hacer("abierto.ts", "abierto", true, false, 0, null); assertTrue("" + sueltos, sueltos > 10); hacer("abierto.ts", "abierto_ts", true, true, 0, null);
        hacer("abierto_cavlc.ts", "abierto_cavlc", true, false, 0, null); hacer("abierto_entrelazado.ts", "abierto_entrelazado", true, false, 0, null);
        try { salta = 6; hacer("abierto.ts", "abierto_a_medias", true, false, 0, null); } finally { salta = 0; }
    }
    /** (las de Blu-ray suelen venir así: empieza por una IDR y ya no hay más) */
    @Test public void peliculaSinIdr() throws Exception { hacer("abierto.mkv", "peliabierta", false, false, 0, null); assertTrue("" + sueltos, sueltos > 5); try { salta = 4; hacer("abierto.mkv", "peliabierta_a_medias", false, false, 0, null); } finally { salta = 0; } }
    @Test public void canalEntrelazado() throws Exception { hacer("entrelazado.ts", "entrelazado", true, false, 0, null); }
    @Test public void canalAntiguo() throws Exception { hacer("sd_ac3.ts", "sd", true, false, 0, null); }
    /** El reloj del canal salta (hacia atrás y hacia delante) sin que se corte nada: sigue todo seguido. */
    @Test public void canalQueCambiaDeReloj() throws Exception { Remontador r = hacer("relojes.ts", "relojes", true, false, 0, null); assertEquals(120, segundos, 1); assertTrue("" + masLargo, masLargo < 4.5); }
    @Test public void canalQueSeCorta() throws Exception { long c = 60_000 * 188L; hacer("canal_b.ts", "cortado", true, false, 0, null, c, 2 * c); }
    @Test public void peliculaHevc() throws Exception { assertTrue(hacer("hevc.mkv", "hevc", false, false, 0, new int[]{4}).hevc()); }
    @Test public void peliculaMkv() throws Exception { assertEquals(1, hacer("multi.mkv", "mkv", false, false, 0, new int[]{3, 5, 1}).audioPuesto); }
    @Test public void peliculaMp4() throws Exception { hacer("multi.mp4", "mp4", false, false, 0, new int[]{2}); }
    @Test public void peliculaSinIndice() throws Exception { assertNull(hacer("sincues.mkv", "sinindice", false, false, 0, null).cortes); }
    @Test public void loQueNoSePuede() throws Exception {
        try { hacer("mpeg2.ts", "mpeg2", true, false, 0, null); fail(); } catch (Remontador.NoSePuede e) { assertTrue(e.getMessage(), e.getMessage().contains("formato antiguo")); }
    }
}

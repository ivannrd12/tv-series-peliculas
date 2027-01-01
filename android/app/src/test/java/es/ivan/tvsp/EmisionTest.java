package es.ivan.tvsp;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.function.Predicate;

/**
 * Transmitir a teles sin Telón (Emision, Cast, Dlna): con un proveedor de una sola conexión (pruebas/proveedor.py) y dos teles de mentira (pruebas/tele_ajena.js).
 *   node pruebas/tele_ajena.js 18009 19197 &     TVSP_TELE=18009,19197
 */
public class EmisionTest {
    private static final String BASE = System.getenv("TVSP_PROVEEDOR"), TELE = System.getenv("TVSP_TELE");
    private final File carpeta = new File(System.getProperty("java.io.tmpdir"), "emision" + System.nanoTime());
    private volatile JSONObject ultimo = new JSONObject();
    private Emision e;

    private static String texto(String u) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(); ByteArrayOutputStream o = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) { byte[] b = new byte[8192]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); }
        return o.toString("UTF-8");
    }
    private static String ctl(String x) throws Exception { return texto("http://127.0.0.1:" + TELE.split(",")[1] + x); }
    private static JSONObject tele(String cual) throws Exception { return new JSONObject(ctl("/_que")).getJSONObject(cual); }
    private static JSONObject informe() throws Exception { return new JSONObject(texto(BASE + "/informe")); }

    @Before public void listo() throws Exception {
        assumeTrue("sin teles de mentira", BASE != null && TELE != null);
        texto(BASE + "/cero?suelta=1"); ctl("/_modo?cero=1&nomp4=&nada=&notipo=&apagada=");
    }
    @org.junit.After public void fuera() throws Exception { if (e != null) { e.acabar("parada", ""); Thread.sleep(500); } }
    private Emision.Que que(boolean directo, double inicio, String... urls) { Emision.Que q = new Emision.Que(); q.clave = "k"; q.titulo = directo ? "Canal Uno" : "Una peli"; q.directo = directo; q.inicio = inicio; for (String u : urls) q.urls.add(BASE + u); return q; }
    private Emision poner(boolean cast, Emision.Que q) throws Exception {
        TeleAjena t = cast ? new Cast("127.0.0.1", Integer.parseInt(TELE.split(",")[0])) : new Dlna(Dlna.leerFicha("http://127.0.0.1:" + TELE.split(",")[1] + "/ficha.xml").getString("dlna"), Dlna.leerFicha("http://127.0.0.1:" + TELE.split(",")[1] + "/ficha.xml").getString("sonido"));
        e = new Emision(t, "la tele", cast, carpeta, new Turno(), null, null, x -> { ultimo = x; System.out.println("ESTADO " + x); });
        e.empezar(q); return e;
    }
    private void espera(String que, int s, Predicate<JSONObject> p) throws Exception {
        for (long fin = Turno.ya() + s * 1000L; Turno.ya() < fin; Thread.sleep(100)) if (p.test(e.estado())) return;
        fail(que + ": " + e.estado() + "\ncast " + ctl("/_que"));
    }
    private void seVe() throws Exception { espera("no se ve", 40, x -> x.optString("que").equals("viendo")); }
    private void soltada() throws Exception { for (int i = 0; i < 40 && informe().getInt("vivas") > 0; i++) Thread.sleep(100); assertEquals("sigue conectada", 0, informe().getInt("vivas")); }
    private void unaSola(int abiertas) throws Exception { JSONObject i = informe(); String t = "transmitir: abiertas " + i.getInt("abiertas") + ", negadas " + i.getInt("negadas") + ", a la vez " + i.getInt("max"); System.out.println("CONEXIONES " + t); assertTrue(t + i.getJSONArray("sucesos").join("\n"), i.getInt("max") <= 1 && i.getInt("abiertas") <= abiertas); }

    @Test public void canalPorCast() throws Exception {
        long t0 = Turno.ya(); poner(true, que(true, 0, "/live/ivan/secreta/1001.ts")); seVe(); System.out.println("CONEXIONES transmitir: el canal se ve a los " + (Turno.ya() - t0) + " ms");
        Thread.sleep(12_000); assertEquals("viendo", e.estado().getString("que"));
        // otro canal en la misma tele: la conexión de antes se suelta y no se abren dos
        e.otra(que(true, 0, "/live/ivan/secreta/1002.ts")); Thread.sleep(500); seVe(); Thread.sleep(3000); assertEquals("viendo", e.estado().getString("que"));
        assertFalse(tele("cast").toString(), tele("cast").has("fallo")); unaSola(2);
        e.orden("vol", 30); Thread.sleep(500); assertEquals(30, e.estado().getInt("volumen"));
        e.orden("parar", 0); soltada(); assertEquals("parada", e.estado().getString("que")); Thread.sleep(500); assertTrue(tele("cast").getJSONArray("ordenes").toString(), tele("cast").getJSONArray("ordenes").toString().contains("STOP"));
    }
    /** Un proveedor que manda a la velocidad justa, sin nada de golpe: la tele empieza con margen y no se para a cargar. */
    @Test public void canalSinParones() throws Exception {
        long t0 = Turno.ya(); poner(true, que(true, 0, "/live/ivan/secreta/1013.ts")); seVe(); long ve = Turno.ya() - t0; double menos = 99; int cargando = 0;
        for (int i = 0; i < 180; i++) {
            Thread.sleep(250); JSONObject t = tele("cast").optJSONObject("info"); if (!e.estado().getString("que").equals("viendo")) cargando++;
            if (t != null && t.getJSONArray("buf").length() > 1) menos = Math.min(menos, t.getJSONArray("buf").getDouble(1) - t.getDouble("t"));
        }
        JSONObject t = tele("cast").optJSONObject("info"); System.out.println("CONEXIONES transmitir sin parones: se ve a los " + ve + " ms, paradas " + (t == null ? "?" : t.getInt("esperas")) + ", cargando " + cargando * 250 + " ms, lo mínimo por delante " + (t == null ? "?" : String.format(java.util.Locale.ROOT, "%.1f s", menos)));
        JSONArray ped = tele("cast").getJSONArray("pedido"); StringBuilder ult = new StringBuilder(); for (int i = Math.max(0, ped.length() - 14); i < ped.length(); i++) ult.append(ped.get(i));
        assertTrue("se para a cargar: " + cargando * 250 + " ms; " + ult + " " + tele("cast").opt("donde") + " " + e.estado(), cargando * 250 < 1500);
    }
    @Test public void canalQueSeCorta() throws Exception {
        poner(true, que(true, 0, "/live/ivan/secreta/1003.ts")); seVe(); Thread.sleep(20_000);
        assertEquals(e.estado().toString(), "viendo", e.estado().getString("que")); assertFalse(tele("cast").toString(), tele("cast").has("fallo")); unaSola(9); e.orden("parar", 0); soltada();
    }
    @Test public void canalSoloEnHls() throws Exception { poner(true, que(true, 0, "/live/ivan/secreta/1008.ts")); seVe(); Thread.sleep(9000); assertEquals(e.estado().toString(), "viendo", e.estado().getString("que")); e.orden("parar", 0); soltada(); }
    @Test public void canalQueNoDa() throws Exception {
        poner(true, que(true, 0, "/live/ivan/secreta/1009.ts")); espera("no lo dice", 20, x -> x.optString("que").equals("error")); assertTrue(e.estado().toString(), e.estado().getString("texto").contains("ya no tiene")); soltada();
    }
    @Test public void peliculaPorCast() throws Exception {
        poner(true, que(false, 100, "/movie/ivan/secreta/2003.mkv")); seVe();
        espera("no empieza donde iba", 10, x -> x.optDouble("pos") > 100 && x.optDouble("pos") < 110); assertEquals(240, e.estado().getDouble("dura"), 1);
        e.orden("ir", 200); espera("no salta", 20, x -> x.optDouble("pos") > 200.5 && x.optString("que").equals("viendo"));
        e.orden("mas", -150); espera("no vuelve atrás", 20, x -> x.optDouble("pos") > 50.5 && x.optDouble("pos") < 60 && x.optString("que").equals("viendo"));
        e.orden("pausa", 0); espera("no se para", 10, x -> x.optString("que").equals("pausa")); double p = e.estado().getDouble("pos"); Thread.sleep(2000); assertEquals(p, e.estado().getDouble("pos"), 0.6);
        e.orden("seguir", 0); espera("no sigue", 10, x -> x.optString("que").equals("viendo"));
        e.orden("ir", 236); espera("no acaba", 40, x -> x.optString("que").equals("fin")); soltada(); unaSola(14);
        assertFalse(tele("cast").toString(), tele("cast").has("fallo"));
    }
    @Test public void peliculaMp4() throws Exception { poner(true, que(false, 0, "/movie/ivan/secreta/2002.mp4")); seVe(); espera("no avanza", 20, x -> x.optDouble("pos") > 8); e.orden("parar", 0); soltada(); unaSola(6); }
    /** (el reproductor de verdad no sabe hacerse el torpe) */
    private static void deMentira() { assumeTrue(System.getenv("TVSP_TELE_REAL") == null); }
    @Test public void siNoPuedeConUnoElOtro() throws Exception {
        deMentira();
        ctl("/_modo?nomp4=1"); poner(true, que(true, 0, "/live/ivan/secreta/1001.ts")); seVe(); Thread.sleep(4000); assertEquals("viendo", e.estado().getString("que")); assertFalse(tele("cast").getBoolean("fmp4")); e.orden("parar", 0); soltada();
    }
    @Test public void siNoPuedeConNada() throws Exception {
        deMentira();
        ctl("/_modo?nada=1"); poner(true, que(false, 0, "/movie/ivan/secreta/2003.mkv")); espera("no lo dice", 60, x -> x.optString("que").equals("error")); assertTrue(e.estado().toString(), e.estado().getString("texto").contains("no ha podido abrirlo")); soltada();
    }
    @Test public void seSaleConElMandoDeLaTele() throws Exception { poner(true, que(true, 0, "/live/ivan/secreta/1001.ts")); seVe(); ctl("/_modo?salir=1"); espera("no se entera", 10, x -> x.optString("que").equals("fuera")); soltada(); }
    @Test public void teleApagada() throws Exception { ctl("/_modo?apagada=1"); poner(true, que(true, 0, "/live/ivan/secreta/1001.ts")); espera("no lo dice", 40, x -> x.optString("que").equals("error")); assertTrue(e.estado().toString(), e.estado().getString("texto").contains("no responde")); soltada(); }
    @Test public void canalPorDlna() throws Exception {
        poner(false, que(true, 0, "/live/ivan/secreta/1001.ts")); seVe(); Thread.sleep(6000); assertEquals("viendo", e.estado().getString("que")); JSONObject d = tele("dlna"); assertEquals(d.toString(), 0x47, d.getInt("empieza")); assertTrue(d.toString(), d.getLong("bytes") > 2_000_000); unaSola(1); e.orden("parar", 0); soltada();
    }
    @Test public void peliculaPorDlna() throws Exception {
        poner(false, que(false, 60, "/movie/ivan/secreta/2003.mkv")); seVe(); espera("no empieza donde iba", 20, x -> x.optDouble("pos") > 60); e.orden("pausa", 0); espera("no se para", 10, x -> x.optString("que").equals("pausa")); e.orden("ir", 30); e.orden("seguir", 0); espera("no sigue", 10, x -> x.optString("que").equals("viendo") && x.optDouble("pos") > 30 && x.optDouble("pos") < 45);
        e.orden("vol", 20); Thread.sleep(500); assertEquals(20, tele("dlna").getInt("volumen")); unaSola(5); e.orden("parar", 0); soltada();
    }
    @Test public void dlnaQueNoQuiereEseTipo() throws Exception { ctl("/_modo?notipo=video/mpeg"); poner(false, que(true, 0, "/live/ivan/secreta/1001.ts")); espera("no se ve", 60, x -> x.optString("que").equals("viendo")); assertEquals("video/vnd.dlna.mpeg-tts", tele("dlna").getString("tipo")); e.orden("parar", 0); soltada(); }

    @Test public void mensajesDeCast() throws Exception {
        String largo = new String(new char[300]).replace('\0', 'ñ'); byte[] b = Cast.mensaje("yo", "ella", "canal", largo);
        String[] m = Cast.leer(java.util.Arrays.copyOfRange(b, 4, b.length)); assertArrayEquals(new String[]{"yo", "ella", "canal", largo}, m); assertEquals(b.length - 4, (b[2] & 0xff) << 8 | b[3] & 0xff);
    }
}

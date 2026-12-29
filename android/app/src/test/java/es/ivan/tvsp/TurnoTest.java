package es.ivan.tvsp;

import static org.junit.Assert.*;
import org.junit.Test;

/** Las reglas de Turno: las mismas en escritorio/nativo/turno.js y en Turno.swift. */
public class TurnoTest {
    private static String paso(Turno t, String causa, int repetidas, int vuelta, boolean otra, long soltado) { Turno.Paso p = t.siguiente(causa, repetidas, vuelta, otra, soltado); return p.que + " " + p.ms; }

    @Test public void queHacerSiNoAbre() {
        Turno t = new Turno();
        assertEquals("OTRA 0", paso(t, Turno.NO_ESTA, 0, 0, true, 0)); assertEquals("DEJAR 0", paso(t, Turno.NO_ESTA, 0, 0, false, 0));
        assertEquals("si no se ha cerrado nada, no se repite", "DEJAR 0", paso(t, Turno.RECHAZADA, 0, 0, false, 0));
        assertEquals("OTRA 0", paso(t, Turno.RECHAZADA, 0, 0, true, 0));
        assertEquals("otro aparato acaba de cerrar", "REPETIR 400", paso(t, Turno.RECHAZADA, 0, 0, true, Turno.ya() - 2000));
        assertEquals("REPETIR 4000", paso(t, Turno.RECHAZADA, 5, 0, true, Turno.ya() - 2000)); assertEquals("OTRA 0", paso(t, Turno.RECHAZADA, 6, 0, true, Turno.ya() - 2000));
        assertEquals("OTRA 0", paso(t, Turno.SERVIDOR, 0, 0, true, 0)); assertEquals("VUELTA 3000", paso(t, Turno.SERVIDOR, 0, 0, false, 0)); assertEquals("DEJAR 0", paso(t, Turno.RED, 0, 1, false, 0));
    }
    @Test public void freno() throws Exception {
        Turno t = new Turno();
        for (int i = 0; i < 20; i++) assertTrue(t.paso(() -> true));
        assertTrue("veinte aperturas en 30 s: la siguiente espera", t.freno() > 25_000);
        assertTrue("y se dice por qué: " + t.aviso(), t.aviso().matches("Muchas aperturas seguidas\\. Espero (29|30) s .*"));
        t = new Turno(); t.cerrando(true); t.cerrada(); assertEquals("esperar a que suelte lo anterior no es el freno", "", t.aviso());
        for (int i = 0; i < 3; i++) t.dicho(Turno.RECHAZADA, "a");
        assertEquals(0, t.freno()); t.dicho(Turno.RECHAZADA, "a"); assertTrue(t.freno() > 1_500);
        for (int i = 0; i < 9; i++) t.dicho(Turno.RECHAZADA, "a");
        assertTrue("como mucho, 20 s", t.freno() > 19_000 && t.freno() <= 20_000);
        assertTrue(t.aviso(), t.aviso().startsWith("Tu proveedor ha dicho que no varias veces. Espero 20 s"));
        t.dicho("", "a"); assertEquals("ha abierto: sin freno", 0, t.freno());
    }
    @Test public void aprendeCuantoTardaEnSoltar() throws Exception {
        Turno t = new Turno();
        t.paso(() -> true); t.dicho("", "a"); t.cerrando(true); t.cerrada();
        t.paso(() -> true); t.dicho(Turno.RECHAZADA, "a"); Thread.sleep(400); t.paso(() -> true); t.dicho("", "a");
        assertTrue(t.tarda() >= 390 && t.tarda() < 700);
        long tarda = t.tarda(); t.cerrando(true); t.cerrada(); long c = Turno.ya(); t.paso(() -> true); assertTrue("la próxima vez espera eso, sin preguntar", Turno.ya() - c >= tarda - 5); t.dicho("", "a");
        // Luego prueba con la mitad, por si ya no tarda tanto. Que no: otra vez lo de antes
        t.cerrando(true); t.cerrada(); long a = Turno.ya(); t.paso(() -> true); long b = Turno.ya() - a; assertTrue("la mitad: " + b, b >= tarda / 2 - 5 && b < tarda);
        t.dicho(Turno.RECHAZADA, "a"); Thread.sleep(250); t.paso(() -> true); t.dicho("", "a"); assertTrue(t.tarda() >= 390 && t.tarda() < 800);
        tarda = t.tarda(); t.cerrando(true); t.cerrada(); a = Turno.ya(); t.paso(() -> true); assertTrue(Turno.ya() - a >= tarda - 5); t.dicho("", "a");
        // Y si ya suelta antes, se nota enseguida
        for (int i = 0; i < 7; i++) { t.cerrando(true); t.cerrada(); t.paso(() -> true); t.dicho("", "a"); }
        assertTrue("" + t.tarda(), t.tarda() < 100); t.cerrando(true); t.cerrada(); t.paso(() -> true); t.dicho(Turno.RECHAZADA, "a"); Thread.sleep(400); t.paso(() -> true); t.dicho("", "a"); t.cerrando(true); t.cerrada();
        assertEquals("ya ha pasado de sobra: el «no» es por otra cosa", "REPETIR 400", paso(t, Turno.RECHAZADA, 0, 0, true, 0)); Thread.sleep(1700);
        assertEquals("OTRA 0", paso(t, Turno.RECHAZADA, 1, 0, true, 0)); assertEquals("sin otra dirección, algo más de paciencia", "REPETIR 600", paso(t, Turno.RECHAZADA, 1, 0, false, 0));
    }
    @Test public void unCanalQueNoDaNoEnsenaNada() throws Exception {
        Turno t = new Turno();
        t.cerrando(true); t.cerrada(); t.paso(() -> true); t.dicho(Turno.RECHAZADA, "el que no da nunca"); Thread.sleep(300);
        t.paso(() -> true); t.dicho("", "otro"); assertEquals("que otro sí se dé no dice cuánto tarda en soltar", 0, t.tarda());
    }
    /** Se cierra la tele y se abre aquí: que el proveedor tarde en soltar la de la tele no enseña nada de las nuestras. */
    @Test public void loDeOtroAparatoTampoco() throws Exception {
        Turno t = new Turno();
        t.cerrando(true); t.cerrada(); Thread.sleep(200); long tele = Turno.ya();
        t.paso(() -> true); t.dicho(Turno.RECHAZADA, "a"); assertEquals(Turno.Que.REPETIR, t.siguiente(Turno.RECHAZADA, 0, 0, true, tele).que);
        Thread.sleep(300); t.paso(() -> true); t.dicho("", "a"); assertEquals(0, t.tarda());
    }
    @Test public void noSeAbreHastaQueLoAnteriorEstaCerrado() throws Exception {
        Turno t = new Turno(); t.cerrando(true);
        new Thread(() -> { try { Thread.sleep(300); } catch (InterruptedException e) { } t.cerrada(); }).start();
        long a = Turno.ya(); assertTrue(t.paso(() -> true)); assertTrue(Turno.ya() - a >= 280);
        t.cerrando(true); a = Turno.ya(); assertTrue("y un cierre que no acaba no lo para todo", t.paso(() -> true)); assertTrue(Turno.ya() - a < 4000);
        assertFalse(t.paso(() -> false));
    }
    /** Por dónde empieza un canal: al principio de un paquete, a medias de uno, o no es un .ts. */
    @Test public void dondeEmpiezaElPaquete() {
        byte[] b = new byte[1000]; for (int i = 0; i < b.length; i += 188) b[i] = 0x47;
        assertEquals(0, Grabador.sincronizar(b, 1000)); assertEquals(0, Grabador.sincronizar(b, 100));
        byte[] c = new byte[1000]; for (int i = 70; i < c.length; i += 188) c[i] = 0x47;
        assertEquals(70, Grabador.sincronizar(c, 1000));
        byte[] t = "#EXTM3U\n#EXT-X-TARGETDURATION:5\n".getBytes(); assertEquals(-1, Grabador.sincronizar(t, t.length));
    }
}

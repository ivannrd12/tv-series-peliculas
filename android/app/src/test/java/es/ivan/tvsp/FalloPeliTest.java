package es.ivan.tvsp;

import static org.junit.Assert.*;
import org.junit.Test;

public class FalloPeliTest {
    @Test public void causas() {
        assertEquals(FalloPeli.Causa.NO_ESTA, FalloPeli.de(2004, 404));
        assertEquals(FalloPeli.Causa.RECHAZADA, FalloPeli.de(2004, 403));
        assertEquals(FalloPeli.Causa.SERVIDOR, FalloPeli.de(2004, 502));
        assertEquals(FalloPeli.Causa.SERVIDOR, FalloPeli.de(2004, 522));
        for (int panel : new int[]{406, 456, 458, 509, 551}) assertEquals("no está averiado: no quiere", FalloPeli.Causa.RECHAZADA, FalloPeli.de(2004, panel));
        assertEquals(FalloPeli.Causa.RED, FalloPeli.de(2001, 0));
        assertEquals(FalloPeli.Causa.RED, FalloPeli.de(2002, 0));
        assertEquals(FalloPeli.Causa.NO_ES_VIDEO, FalloPeli.de(3003, 0));
        assertEquals(FalloPeli.Causa.FORMATO, FalloPeli.de(4003, 0));
    }
    /** El servidor de las películas no contesta y los otros dicen que ahí no está: el fallo es el primero, y no se culpa al título. */
    @Test public void cuentaElQueLoExplica() {
        FalloPeli f = new FalloPeli();
        f.apuntar(2001, 0); f.apuntar(2004, 404);
        assertFalse(f.delTitulo()); assertTrue(f.texto(true, false).contains("no contesta"));
        f.olvidar(false); f.apuntar(2004, 404); f.apuntar(2004, 502);
        assertTrue(f.texto(true, false).contains("502"));
        f.olvidar(false); f.apuntar(2004, 404); f.apuntar(2004, 404);
        assertTrue(f.delTitulo()); assertTrue(f.texto(true, false).contains("ya no tiene"));
    }
    @Test public void vueltas() {
        FalloPeli f = new FalloPeli();
        f.apuntar(2004, 403); assertEquals(3_000, f.otraVuelta()); f.olvidar(false);
        f.apuntar(2004, 403); assertEquals(6_000, f.otraVuelta()); assertEquals(10_000, f.otraVuelta()); assertEquals(-1, f.otraVuelta());
        f.olvidar(true); f.apuntar(2001, 0); assertEquals(3_000, f.otraVuelta()); assertEquals(-1, f.otraVuelta());
        f = new FalloPeli(); f.apuntar(2004, 404); assertEquals(-1, f.otraVuelta());
    }
    @Test public void archivoDelAparato() {
        FalloPeli f = new FalloPeli(); f.apuntar(2005, 0);
        assertTrue(f.texto(true, true).contains("archivo"));
    }
    @Test public void certificado() {
        FalloPeli f = new FalloPeli(); f.apuntar(2001, 0, true);
        assertEquals("certificado", f.nombre()); assertEquals("no se arregla esperando", -1, f.otraVuelta()); assertFalse(f.delTitulo()); assertTrue(f.texto(true, false).contains("certificado"));
    }
    @Test public void loQueSeCuentaALaWeb() {
        FalloPeli f = new FalloPeli(); f.apuntar(2004, 404);
        assertEquals("no_esta", f.nombre()); assertEquals(404, f.http());
        f = new FalloPeli(); f.formato = "HEVC de 10 bits"; f.apuntar(4003, 0);
        assertEquals("formato", f.nombre()); assertTrue(f.texto(true, false).contains("(HEVC de 10 bits)")); assertTrue(f.delTitulo());
    }
}

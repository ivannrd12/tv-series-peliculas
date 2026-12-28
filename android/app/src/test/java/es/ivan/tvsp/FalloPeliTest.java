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
    private static FalloPeli con(int codigo, int http) { FalloPeli f = new FalloPeli(); f.apuntar(FalloPeli.de(codigo, http), http); return f; }
    @Test public void textos() {
        assertFalse(con(2001, 0).delTitulo()); assertTrue(con(2001, 0).texto(true, false).contains("no contesta"));
        assertTrue(con(2004, 502).texto(true, false).contains("502"));
        assertTrue(con(2004, 404).delTitulo()); assertTrue(con(2004, 404).texto(true, false).contains("ya no tiene"));
        assertTrue(con(2005, 0).texto(true, true).contains("archivo"));
    }
    @Test public void certificado() {
        FalloPeli f = new FalloPeli(); f.apuntar(FalloPeli.deNombre("certificado"), 0);
        assertEquals("certificado", f.nombre()); assertFalse(f.delTitulo()); assertTrue(f.texto(true, false).contains("certificado"));
    }
    @Test public void loQueSeCuentaALaWeb() {
        FalloPeli f = con(2004, 404);
        assertEquals("no_esta", f.nombre()); assertEquals(404, f.http());
        f = new FalloPeli(); f.formato = "HEVC de 10 bits"; f.apuntar(FalloPeli.deNombre("formato"), 0);
        assertEquals("formato", f.nombre()); assertTrue(f.texto(true, false).contains("(HEVC de 10 bits)")); assertTrue(f.delTitulo());
        assertEquals("lo que no se conoce", "otra", nombreDe("incompleta"));
    }
    private static String nombreDe(String causa) { FalloPeli f = new FalloPeli(); f.apuntar(FalloPeli.deNombre(causa), 0); return f.nombre(); }
}

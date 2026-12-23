package es.ivan.tvsp;

import static org.junit.Assert.*;
import org.junit.Test;

public class HlsTest {
    @Test public void maestraEligeLaMejor() throws Exception {
        Hls.Lista l = Hls.leer("#EXTM3U\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9,BANDWIDTH=800000\nbajo.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nalto/i.m3u8\n", "http://h.tv/a/c.m3u8?x=1");
        assertEquals("http://h.tv/a/alto/i.m3u8", l.mejor);
    }
    @Test public void trozosConSuNumero() throws Exception {
        Hls.Lista l = Hls.leer("#EXTM3U\r\n#EXT-X-TARGETDURATION:4\r\n#EXT-X-MEDIA-SEQUENCE:120\r\n#EXTINF:4,\r\n/s/120.ts\r\n#EXTINF:4,\r\n121.ts\r\n", "http://h.tv/a/c.m3u8");
        assertNull(l.mejor); assertEquals(2, l.trozos.size()); assertEquals(4, l.duracion);
        assertEquals("http://h.tv/s/120.ts", l.trozos.get(0).url); assertEquals(121, l.trozos.get(1).n);
        assertFalse(l.fin); assertFalse(l.cifrada);
    }
    @Test(expected = Exception.class) public void loQueNoEsHls() throws Exception { Hls.leer("<html>", "http://h.tv/"); }
    @Test public void direcciones() {
        assertTrue(Hls.esHls("http://h/u/p/1.m3u8?token=a")); assertFalse(Hls.esHls("http://h/u/p/1.ts"));
    }
    /** Solo pueden mandar órdenes la app y las páginas de la red de casa, no cualquier web de internet. */
    @Test public void origenes() {
        assertTrue(ReceptorService.origenValido(null)); assertTrue(ReceptorService.origenValido("tvsp://app"));
        assertTrue(ReceptorService.origenValido("https://appassets.androidplatform.net"));
        assertTrue(ReceptorService.origenValido("http://192.168.1.20:8738")); assertTrue(ReceptorService.origenValido("http://127.0.0.1:9330"));
        assertFalse(ReceptorService.origenValido("https://malo.com")); assertFalse(ReceptorService.origenValido("https://192.168.1.20.malo.com"));
    }
}

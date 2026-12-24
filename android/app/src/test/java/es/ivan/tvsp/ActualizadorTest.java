package es.ivan.tvsp;

import static org.junit.Assert.*;

import org.junit.Test;

import java.io.File;
import java.nio.file.Files;

/** Actualizar la app: de dónde se puede descargar y la huella del archivo. */
public class ActualizadorTest {
    @Test public void soloDelRepositorio() {
        String b = Actualizador.ORIGEN;
        assertTrue(Actualizador.direccionBuena(b + "v3.21/TVSP-3.21-android.apk"));
        assertFalse(Actualizador.direccionBuena("https://github.com/otro/tv-series-peliculas/releases/download/v9/TVSP-9-android.apk"));
        assertFalse(Actualizador.direccionBuena(b.replace("https", "http") + "v3.21/a.apk"));
        assertFalse(Actualizador.direccionBuena(b + "../../../otro/releases/download/v9/a.apk"));
        assertFalse(Actualizador.direccionBuena("https://github.com.malo.es/ivannrd12/tv-series-peliculas/releases/download/a.apk"));
        assertFalse(Actualizador.direccionBuena(b + "v3.21/a.exe"));
        assertFalse(Actualizador.direccionBuena(null));
    }
    @Test public void huella() throws Exception {
        File f = File.createTempFile("tvsp", ".apk");
        Files.write(f.toPath(), "abc".getBytes());
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Actualizador.huella(f));
        assertTrue(f.delete());
    }
}

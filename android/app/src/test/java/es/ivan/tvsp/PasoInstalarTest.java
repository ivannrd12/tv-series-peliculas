package es.ivan.tvsp;

import static es.ivan.tvsp.PasoInstalar.*;
import static org.junit.Assert.*;

import org.junit.Test;

/** Actualizar la app: qué se hace con cada respuesta del instalador de Android (mensajes sacados de su código). */
public class PasoInstalarTest {
    private static final String VERIFICA = "INSTALL_FAILED_VERIFICATION_FAILURE: Install not allowed for file:///data/app/vmdl1034.tmp";

    @Test public void siLaParaGoogleSeRepiteSola() {
        assertEquals(Que.OTRA_VEZ, decidir(ABORTADA, V_NO, VERIFICA, 0));
        assertEquals("aunque no venga el código de dentro", Que.OTRA_VEZ, decidir(ABORTADA, 0, VERIFICA, 1));
        assertEquals("tardó en mirarla", Que.OTRA_VEZ, decidir(ABORTADA, V_TARDO, "INSTALL_FAILED_VERIFICATION_TIMEOUT", 0));
        assertEquals("bloqueada por un comprobador", Que.OTRA_VEZ, decidir(BLOQUEADA, 0, null, 0));
        assertEquals("más veces que por otras cosas: puede tardar en analizarla", Que.OTRA_VEZ, decidir(ABORTADA, V_NO, VERIFICA, REPETIR + 2));
        assertEquals("pero no para siempre", Que.FALLO, decidir(ABORTADA, V_NO, VERIFICA, ESPERA_GOOGLE.length));
        assertTrue("y entonces dice qué hacer", texto(ABORTADA, V_NO, VERIFICA).contains("Instalar de todas formas"));
    }
    @Test public void decirQueNoNoEsUnFallo() {
        assertEquals(Que.DIJO_NO, decidir(ABORTADA, -115, "INSTALL_FAILED_ABORTED: User rejected permissions", 0));
        assertEquals("ni se le insiste", Que.DIJO_NO, decidir(ABORTADA, 0, "User rejected permissions", 1));
    }
    @Test public void unaSesionPerdidaSeRepite() {
        assertEquals(Que.OTRA_VEZ, decidir(ABORTADA, -115, "INSTALL_FAILED_ABORTED: Session was abandoned", 0));
        assertEquals(Que.OTRA_VEZ, decidir(FALLO, -110, "INSTALL_FAILED_INTERNAL_ERROR: Session relinquished", 0));
        assertEquals(Que.OTRA_VEZ, decidir(TARDO, 0, null, 0));
    }
    @Test public void loQueNoTieneArregloSeDiceYa() {
        assertEquals(Que.FALLO, decidir(SIN_SITIO, -4, "INSTALL_FAILED_INSUFFICIENT_STORAGE", 0));
        assertTrue(texto(SIN_SITIO, -4, null).contains("sitio"));
        assertEquals(Que.FALLO, decidir(CHOCA, -7, "INSTALL_FAILED_UPDATE_INCOMPATIBLE", 0));
        assertTrue(texto(CHOCA, -7, null).contains("a mano"));
        assertEquals(Que.FALLO, decidir(NO_ES_PARA_ESTE, V_RESTRINGIDO, "INSTALL_FAILED_USER_RESTRICTED: Install canceled by user", 0));
        assertTrue(texto(NO_ES_PARA_ESTE, V_RESTRINGIDO, null).contains("acepta"));
        assertEquals(Que.FALLO, decidir(NO_VALE, V_MAS_VIEJA, "INSTALL_FAILED_VERSION_DOWNGRADE", 0));
    }
    @Test public void bienYPreguntar() {
        assertEquals(Que.HECHO, decidir(BIEN, 1, "INSTALL_SUCCEEDED", 0));
        assertEquals(Que.PREGUNTAR, decidir(PENDIENTE, 0, null, 0));
    }
    /** Android deja una instalación silenciosa cada 30 s: si se repite antes, pregunta, que es lo que se quiere evitar. */
    @Test public void esperaLoJustoParaQueAndroidNoPregunte() {
        assertEquals(31_000 - 8_000, espera(true, 8_000));
        assertEquals("si Google ha tardado más de 30 s, enseguida", RESPIRO, espera(true, 45_000));
        assertEquals("si ya preguntó, no hay nada que esperar", RESPIRO, espera(false, 2_000));
        assertEquals(31_000, espera(true, -5));
    }
    /** Lo que pasaba: Google tarda más de 30 s en analizarla, se repetía al momento, volvía a decir que no y se acababan las veces. */
    @Test public void aGoogleSeLeDaTiempoDeAnalizarla() {
        assertEquals(15_000, esperaGoogle(true, 45_000, 0));
        assertEquals("cada vez más", 40_000, esperaGoogle(false, 45_000, 2));
        assertEquals("y nunca antes de que Android vuelva a dejar instalar sin preguntar", 29_000, esperaGoogle(true, 2_000, 1));
        long total = 0; for (int s : ESPERA_GOOGLE) total += s;
        assertTrue("en total, varios minutos sin tener que tocar nada", total >= 240 && total * 1000 < CADUCA);
    }
}

package es.ivan.tvsp;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.File;
import java.util.*;

/** Pruebas en el PC: clasificación en directo, qué gol afecta a tu equipo y hora de emisión (TDT). */
public class GolesTest {

    private static JSONObject fila(int pos, int id, String n, int pts, String zona) throws Exception {
        return new JSONObject().put("pos", pos).put("id", id).put("n", n).put("pts", pts).put("dg", 0).put("zona", zona);
    }
    private static JSONObject partido(long id, int l, String ln, int v, String vn, boolean fav) throws Exception {
        return new JSONObject().put("id", id).put("ini", 0).put("liga", "esp.2").put("fav", fav)
                .put("l", new JSONObject().put("id", l).put("n", ln)).put("v", new JSONObject().put("id", v).put("n", vn));
    }

    /** Segunda: Burgos 6.º (último de playoff) a 1 punto del Racing 7.º. */
    private JSONArray tabla() throws Exception {
        return new JSONArray()
                .put(fila(1, 1, "Levante", 40, "Promotion - LaLiga"))
                .put(fila(2, 2, "Elche", 38, "Promotion - LaLiga"))
                .put(fila(3, 3, "Oviedo", 35, "Promotion - Play Offs"))
                .put(fila(4, 4, "Mirandés", 34, "Promotion - Play Offs"))
                .put(fila(5, 5, "Almería", 33, "Promotion - Play Offs"))
                .put(fila(6, 7001, "Burgos", 31, "Promotion - Play Offs"))
                .put(fila(7, 7002, "Racing Santander", 30, ""))
                .put(fila(8, 8, "Huesca", 20, ""))
                .put(fila(19, 19, "Cartagena", 10, "Relegation - Primera RFEF"));
    }

    @Test public void zonasEnEspanol() {
        assertEquals("el playoff de ascenso", Goles.zona("Promotion - Play Offs"));
        assertEquals("el ascenso directo", Goles.zona("Promotion - LaLiga"));
        assertEquals("puestos de Champions", Goles.zona("Promotion - Champions League (League phase: )"));
        assertEquals("el descenso", Goles.zona("Relegation - LaLiga2"));
        assertEquals("", Goles.zona(""));
    }

    @Test public void tablaEnVivoSumaYReordena() throws Exception {
        List<JSONObject> ps = List.of(partido(10, 7002, "Racing Santander", 8, "Huesca", false));
        Map<Long, int[]> marc = new HashMap<>();
        marc.put(10L, new int[]{1, 0});                                // gana el Racing: 33 pts
        List<Goles.Fila> t = Goles.enVivo(tabla(), ps, marc);
        Goles.Fila racing = t.stream().filter(f -> f.id == 7002).findFirst().get();
        Goles.Fila burgos = t.stream().filter(f -> f.id == 7001).findFirst().get();
        assertEquals(33, racing.pts);
        assertEquals(5, racing.pos);                                   // 33 pts como el Almería, pero mejor diferencia
        assertEquals(7, burgos.pos);
        assertEquals("Promotion - Play Offs", racing.zona);            // la zona va con el puesto
        assertEquals("", burgos.zona);
    }

    @Test public void golQueSacaATuEquipoDelPlayoff() throws Exception {
        JSONObject p = partido(10, 7002, "Racing Santander", 8, "Huesca", false);
        Map<Long, int[]> marc = new HashMap<>();
        marc.put(10L, new int[]{1, 0});
        String aviso = Goles.cambioFavoritos(tabla(), List.of(p), marc, p, new JSONArray().put(0).put(0), Set.of(7001));
        assertEquals("el Burgos baja al 7.º y sale del playoff de ascenso", aviso);
    }

    @Test public void golQueNoCambiaNadaNoAvisa() throws Exception {
        JSONObject p = partido(11, 1, "Levante", 2, "Elche", false);
        Map<Long, int[]> marc = new HashMap<>();
        marc.put(11L, new int[]{1, 0});
        assertNull(Goles.cambioFavoritos(tabla(), List.of(p), marc, p, new JSONArray().put(0).put(0), Set.of(7001)));
    }

    @Test public void soloInteresanRivalesATresPuntos() throws Exception {
        assertTrue(Goles.puedeMover(tabla(), Set.of(7001), 7002, 8));   // Racing a 1 punto
        assertFalse(Goles.puedeMover(tabla(), Set.of(7001), 1, 19));    // Levante y Cartagena, lejos
    }

    @Test public void leeLosDatosDeEspn() throws Exception {
        JSONObject ev = new JSONObject("{\"id\":\"401883094\",\"date\":\"2026-12-11T19:30Z\",\"status\":{\"displayClock\":\"67'\",\"type\":{\"state\":\"in\"}},"
                + "\"competitions\":[{\"competitors\":[{\"homeAway\":\"home\",\"score\":\"2\",\"team\":{\"id\":\"6832\",\"shortDisplayName\":\"Almería\"}},"
                + "{\"homeAway\":\"away\",\"score\":\"1\",\"team\":{\"id\":\"2737\",\"shortDisplayName\":\"Albacete\"}}]}]}");
        JSONObject f = Goles.partido(ev, "esp.2");
        assertEquals(401883094L, f.getLong("id"));
        assertEquals("in", f.getString("estado"));
        assertEquals(6832, f.getJSONObject("l").getInt("id"));
        assertEquals(2, f.getInt("gl")); assertEquals(1, f.getInt("gv")); assertEquals(67, f.getInt("min"));
        assertEquals(java.time.Instant.parse("2026-12-11T19:30:00Z").getEpochSecond(), f.getLong("ini"));
        JSONObject t = new JSONObject("{\"children\":[{\"standings\":{\"entries\":[{\"team\":{\"id\":\"4438\",\"shortDisplayName\":\"Castellón\"},"
                + "\"note\":{\"description\":\"Promotion\"},\"stats\":[{\"name\":\"rank\",\"value\":1},{\"name\":\"points\",\"value\":43},{\"name\":\"pointDifferential\",\"value\":28}]}]}}]}");
        JSONObject fila = Goles.tabla(t).getJSONObject(0);
        assertEquals(4438, fila.getInt("id")); assertEquals(43, fila.getInt("pts")); assertEquals(1, fila.getInt("pos"));
        assertEquals("el ascenso directo", Goles.zona(fila.getString("zona")));
        assertEquals("el playoff de ascenso", Goles.zona("Promotion playoffs"));
    }

    /** Un paquete TS con la tabla TDT (hora oficial): 2026-12-22 15:00:00 UTC. */
    @Test public void leeLaHoraDeEmision() throws Exception {
        byte[] p = new byte[188];
        Arrays.fill(p, (byte) 0xff);
        p[0] = 0x47; p[1] = 0x40; p[2] = 0x14; p[3] = 0x10;          // PID 0x14, empieza tabla, solo datos
        p[4] = 0;                                                     // pointer_field
        p[5] = 0x70; p[6] = 0x70; p[7] = 0x05;                        // TDT, longitud 5
        int mjd = (int) (java.time.LocalDate.of(2026, 12, 22).toEpochDay() + 40587);
        p[8] = (byte) (mjd >> 8); p[9] = (byte) mjd;
        p[10] = 0x15; p[11] = 0x00; p[12] = 0x00;                     // 15:00:00 en BCD
        Grabador g = new Grabador("http://x", new Turno(), new File(System.getProperty("java.io.tmpdir")), 5);
        g.mirarPts(p, 0, 188);
        long r = g.retrasoEmision();
        long esperado = System.currentTimeMillis() - java.time.Instant.parse("2026-12-22T15:00:00Z").toEpochMilli();
        if (esperado >= 0 && esperado < 10 * 60_000L) assertTrue(Math.abs(r - esperado) < 2000);
        else assertEquals(-1, r);                                    // fuera de rango razonable: no se usa
    }
}

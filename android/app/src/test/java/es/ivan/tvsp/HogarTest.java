package es.ivan.tvsp;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;
import static org.junit.Assume.assumeTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Los aparatos de casa: conectar con el número, hablar cifrado y presentarse. Con las mismas cuentas que el ordenador (escritorio/nativo), hablando con él de verdad. */
public class HogarTest {
    private static final File RAIZ = new File(System.getProperty("user.dir")).getAbsoluteFile().getParentFile().getParentFile();
    private final List<AutoCloseable> cerrar = new ArrayList<>();
    @After public void alAcabar() throws Exception { for (AutoCloseable c : cerrar) c.close(); }

    interface Contesta { Hogar.Respuesta a(String ruta, byte[] cuerpo) throws Exception; }
    /** Un servidor web diminuto. Devuelve su dirección. */
    private String servidor(Contesta c) throws Exception {
        java.net.ServerSocket s = new java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1")); cerrar.add(s);
        Thread t = new Thread(() -> { while (!s.isClosed()) try { java.net.Socket x = s.accept(); new Thread(() -> atender(x, c)).start(); } catch (Exception fin) { return; } }); t.setDaemon(true); t.start();
        return "http://127.0.0.1:" + s.getLocalPort();
    }
    private static void atender(java.net.Socket x, Contesta c) {
        try (x) {
            java.io.DataInputStream in = new java.io.DataInputStream(new java.io.BufferedInputStream(x.getInputStream())); String ruta = in.readLine().split(" ")[1], l; int largo = 0;
            while (!(l = in.readLine()).isEmpty()) if (l.toLowerCase().startsWith("content-length:")) largo = Integer.parseInt(l.substring(15).trim());
            byte[] b = new byte[largo]; in.readFully(b); Hogar.Respuesta r; try { r = c.a(ruta, b); } catch (Exception e) { r = new Hogar.Respuesta(400, Cifra.utf(String.valueOf(e))); }
            x.getOutputStream().write(Cifra.pegar(Cifra.utf("HTTP/1.1 " + r.codigo + " OK\r\nContent-Length: " + r.cuerpo.length + "\r\nConnection: close\r\n\r\n"), r.cuerpo)); x.getOutputStream().flush();
        } catch (Exception ignorado) { }
    }

    /** Un aparato con su servidor: lo que hace ReceptorService, con lo justo. */
    private final class Aparato {
        final Hogar h; final Puerta p; final String base; volatile String numero, nombre; final String[] guardado = {null};
        final List<String> dice = Collections.synchronizedList(new ArrayList<>()), llega = Collections.synchronizedList(new ArrayList<>());
        Aparato(String nombre, String papel) throws Exception {
            h = new Hogar(new Hogar.Almacen() { public String leer() { return guardado[0]; } public void guardar(String t) { guardado[0] = t; } }, papel, nombre);
            p = new Puerta(h, new Puerta.Pantalla() { public Object ensenar(String n, String x, Runnable c) { Aparato.this.nombre = n; numero = x; return this; } public void quitar(Object o) { numero = null; } });
            base = servidor((u, b) -> {
                llega.add(u + " " + new String(b, java.nio.charset.StandardCharsets.ISO_8859_1));
                if (u.equals("/hola")) return new Hogar.Respuesta(200, Cifra.utf(new JSONObject().put("id", h.id).put("nombre", h.nombre()).toString()));
                if (u.equals("/enlazar")) return p.enlazar(new JSONObject(new String(b, "UTF-8")));
                if (u.equals("/sesion")) return p.sesion(new JSONObject(new String(b, "UTF-8")));
                byte[] t = p.atender(u.substring(5), b, q -> q.ruta.equals("/viendo") ? new Hogar.Respuesta(200, Cifra.utf(q.metodo.equals("POST") ? "{}" : "[{\"de\":\"" + q.deNombre + "\"}]")) : new Hogar.Respuesta(200, Cifra.pegar(Cifra.utf(q.metodo + q.ruta + "|" + q.deNombre + "|"), q.cuerpo)));
                return new Hogar.Respuesta(t == null ? 440 : 200, t == null ? new byte[0] : t);
            });
        }
        String conectar(String b, java.util.function.Supplier<String> num) { dice.clear(); h.enlazar(b, o -> dice.add(o.optString("paso"))); if (dice.contains("numero")) h.numero(num.get(), o -> dice.add(o.optString("paso"))); return dice.get(dice.size() - 1); }
    }
    private static String otro(String n) { return String.format("%06d", (Integer.parseInt(n) + 1) % 1_000_000); }

    @Test public void lasMismasCuentasQueElOrdenador() throws Exception {
        JSONObject v = new JSONObject(new String(Files.readAllBytes(new File(RAIZ, "pruebas/datos/cifra.json").toPath()), "UTF-8"));
        PrivateKey c = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(Cifra.bytes(v.getString("privadaC")))), s = KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(Cifra.bytes(v.getString("privadaS"))));
        String idC = v.getString("idC"), idS = v.getString("idS"), pubC = v.getString("pubC"), pubS = v.getString("pubS"), clave = v.getString("clave");
        assertEquals(v.getString("compartido"), Cifra.hex(Cifra.secreto(c, pubS))); assertEquals(v.getString("compartido"), Cifra.hex(Cifra.secreto(s, pubC)));
        List<String> az = new ArrayList<>(); JSONArray a = v.getJSONArray("azares"); for (int i = 0; i < a.length(); i++) az.add(a.getString(i));
        assertEquals(v.getString("sobre"), Cifra.sobre(az.get(0), "c", 1, '4', pubC, pubS)); assertEquals(clave, Cifra.deEnlace(Cifra.bytes(v.getString("compartido")), az, idC, idS, pubC, pubS));
        assertEquals(v.getString("confirmo"), Cifra.confirmo(clave, "s")); assertEquals(v.getString("presentar"), Cifra.presentar(clave, idS, idC, "1234567890abcdef")); assertEquals(v.getString("llamo"), Cifra.llamo(clave, idC, idS, v.getString("a")));
        byte[] kc = Cifra.sesion(clave, v.getString("a"), v.getString("b"), idC, idS, v.getString("sid"), "c"); assertEquals(v.getString("sesionC"), Cifra.hex(kc)); assertEquals(v.getString("sesionS"), Cifra.hex(Cifra.sesion(clave, v.getString("a"), v.getString("b"), idC, idS, v.getString("sid"), "s")));
        assertEquals(v.getString("cerrado"), Cifra.hex(Cifra.cerrar(kc, v.getLong("n"), v.getString("sid"), Cifra.bytes(v.getString("claro"))))); byte[] cerrado = Cifra.bytes(v.getString("cerrado")); assertEquals(258, Cifra.numeroDe(cerrado)); assertArrayEquals(Cifra.bytes(v.getString("claro")), Cifra.abrir(kc, v.getString("sid"), cerrado));
        cerrado[20] ^= 1; try { Cifra.abrir(kc, v.getString("sid"), cerrado); fail("cambiado y se ha abierto"); } catch (Exception bien) { }
        assertEquals("Móvil de Iván", new Cifra.Partes(Cifra.bytes(v.getString("claro"))).cabecera.getString("n"));
        assertEquals(v.getString("cifrarLista"), Cifra.hex(Cifra.deCorta(v.getString("corta"))[0])); assertEquals(v.getString("sellarLista"), Cifra.hex(Cifra.deCorta(v.getString("corta"))[1]));
        // Un punto que no es de la curva, no
        String malo = pubS.substring(0, pubS.length() - 2) + (pubS.endsWith("00") ? "01" : "00"); try { Cifra.secreto(c, malo); fail("punto inventado"); } catch (Exception bien) { }
    }

    @Test public void conectarConElNumero() throws Exception {
        Aparato tele = new Aparato("Tele del salón", "tele"), movil = new Aparato("Móvil", "movil");
        assertEquals("sin conectar, nada", 401, movil.h.pedir(tele.base, "/sync", null, 3000).codigo);
        assertEquals("mal", movil.conectar(tele.base, () -> otro(tele.numero))); assertNull("ese número ya no vale", tele.numero); assertEquals("[]", movil.h.lista()); assertEquals("[]", tele.h.lista());
        assertEquals("hecho", movil.conectar(tele.base, () -> tele.numero)); assertEquals("Móvil", tele.nombre); assertNull(tele.numero);
        Hogar.Respuesta r = movil.h.pedir(tele.base, "/mando", Cifra.utf("{\"o\":\"arriba ñ\"}"), 3000); assertEquals("POST/mando|Móvil|{\"o\":\"arriba ñ\"}", r.texto());
        for (String x : tele.llega) assertFalse("a la vista: " + x, x.contains("arriba") || x.contains("mando"));
        tele.p.olvidarSesiones(movil.h.id); assertEquals("la tele se ha reiniciado: se abre otra sesión sola", 200, movil.h.pedir(tele.base, "/x", null, 3000).codigo);
        movil.h.ponerNombre("  Móvil <b>de</b> Iván "); movil.h.pedir(tele.base, "/x", null, 3000); assertEquals("el nombre nuevo llega solo", "Móvil bde/b Iván", tele.h.nombreDe(movil.h.id));
        // Se guarda: otra vez la app, con lo mismo
        Hogar otra = new Hogar(new Hogar.Almacen() { public String leer() { return movil.guardado[0]; } public void guardar(String t) { } }, "movil", "x"); assertEquals(movil.h.id, otra.id); assertEquals(200, otra.pedir(tele.base, "/x", null, 3000).codigo);
        // Olvidado en la tele: fuera, y se puede volver a conectar
        tele.h.olvidar(movil.h.id); tele.p.olvidarSesiones(movil.h.id); assertEquals(401, movil.h.pedir(tele.base, "/x", null, 3000).codigo); assertTrue(new JSONArray(movil.h.lista()).getJSONObject(0).getBoolean("no"));
        assertEquals("hecho", movil.conectar(tele.base, () -> tele.numero)); assertEquals(200, movil.h.pedir(tele.base, "/x", null, 3000).codigo); assertFalse(new JSONArray(movil.h.lista()).getJSONObject(0).has("no"));
    }

    @Test public void repetidoOCambiadoNoVale() throws Exception {
        Aparato tele = new Aparato("Tele", "tele"), movil = new Aparato("Móvil", "movil"); movil.conectar(tele.base, () -> tele.numero); movil.h.pedir(tele.base, "/ver", Cifra.utf("uno"), 3000);
        String ultima = null; for (String x : tele.llega) if (x.startsWith("/c?s=")) ultima = x;
        int e = ultima.indexOf(' '); String sid = ultima.substring(5, e); byte[] b = ultima.substring(e + 1).getBytes("ISO-8859-1");
        assertNull("lo mismo otra vez", tele.p.atender(sid, b, q -> { throw new AssertionError("se ha hecho dos veces"); }));
        b[30] ^= 1; assertNull("cambiado", tele.p.atender(sid, b, q -> { throw new AssertionError("cambiado y se ha hecho"); })); assertNull("sesión inventada", tele.p.atender(Cifra.azar(16), b, null));
    }

    @Test public void aCiegasSeAcabaEsperando() throws Exception {
        Aparato tele = new Aparato("Tele", "tele"), malo = new Aparato("Otro", "movil"); int n = 0; String r;
        while ((r = malo.conectar(tele.base, () -> otro(tele.numero))).equals("mal")) n++;
        assertEquals("espera", r); assertEquals(5, n);
    }

    @Test public void laTelePresenta() throws Exception {
        Aparato tele = new Aparato("Tele", "tele"), pc = new Aparato("Portátil", "pc"), movil = new Aparato("Móvil", "movil");
        assertEquals("hecho", pc.conectar(tele.base, () -> tele.numero)); assertEquals("hecho", movil.conectar(tele.base, () -> tele.numero));
        assertTrue("conoce el ordenador", movil.h.lista().contains("Portátil")); assertEquals("y habla con él sin otro número", 200, movil.h.pedir(pc.base, "/x", null, 3000).codigo); assertTrue(pc.h.lista().contains("Móvil"));
        // …y también al revés, aunque cada uno tenga su clave
        pc.h.presentarse(tele.base); assertEquals(200, movil.h.pedir(pc.base, "/x", null, 3000).codigo);
        tele.h.olvidar(movil.h.id); tele.p.olvidarSesiones(movil.h.id); pc.h.presentarse(tele.base); pc.p.olvidarSesiones(movil.h.id);
        assertEquals("quitado en la tele, tampoco entra en el ordenador", 401, movil.h.pedir(pc.base, "/x", null, 3000).codigo); assertFalse(pc.h.lista().contains("Móvil"));
    }

    @Test public void quienSePoneEnMedioNoPasa() throws Exception {
        // El de en medio habla con los dos con sus propias claves y repite lo que uno le dice al otro: los sobres llevan dentro las claves, así que no cuadran
        Aparato tele = new Aparato("Tele", "tele"), movil = new Aparato("Móvil", "movil");
        java.security.KeyPair suya = Cifra.par();
        String enMedio = servidor((u, b) -> {
            if (u.equals("/hola")) return Hogar.traer(tele.base + u, null, 3000);
            JSONObject d = new JSONObject(new String(b, "UTF-8")); if (d.optInt("paso") == 1) d.put("pub", Cifra.publica(suya));
            Hogar.Respuesta r = Hogar.traer(tele.base + u, Cifra.utf(d.toString()), 3000); JSONObject t = new JSONObject(r.texto()); if (d.optInt("paso") == 1) t.put("pub", Cifra.publica(suya));
            return new Hogar.Respuesta(r.codigo, Cifra.utf(t.toString()));
        });
        assertEquals("mal", movil.conectar(enMedio, () -> tele.numero)); assertEquals("[]", movil.h.lista()); assertEquals("[]", tele.h.lista());
    }

    // ------------------------------------------------------------------ con el ordenador de verdad (Node)
    private Process node(String... a) throws Exception { List<String> l = new ArrayList<>(List.of("node", new File(RAIZ, "pruebas/casa_de_prueba.js").getPath())); l.addAll(List.of(a)); Process p = new ProcessBuilder(l).redirectErrorStream(true).start(); cerrar.add(p::destroyForcibly); return p; }
    private static boolean hayNode() { try { return new ProcessBuilder("node", "--version").start().waitFor() == 0; } catch (Exception e) { return false; } }

    @Test public void conElOrdenador() throws Exception {
        assumeTrue(hayNode()); int puerto; try (java.net.ServerSocket s = new java.net.ServerSocket(0)) { puerto = s.getLocalPort(); }
        Process p = node(String.valueOf(puerto), "pc", "Portátil"); new BufferedReader(new InputStreamReader(p.getInputStream())).readLine(); String base = "http://127.0.0.1:" + puerto; Aparato movil = new Aparato("Móvil", "movil");
        java.util.function.Supplier<String> num = () -> { try { return new JSONObject(Hogar.traer(base + "/_num", null, 2000).texto()).getString("numero"); } catch (Exception e) { throw new RuntimeException(e); } };
        assertEquals("mal", movil.conectar(base, () -> otro(num.get()))); assertEquals("hecho", movil.conectar(base, num)); assertEquals(200, movil.h.pedir(base, "/viendo", Cifra.utf("{\"que\":\"La 1 ñ\",\"latido\":true}"), 3000).codigo);
        JSONObject v = new JSONArray(movil.h.pedir(base, "/viendo", null, 3000).texto()).getJSONObject(0); assertEquals("Móvil", v.getString("aparato")); assertEquals("La 1 ñ", v.getString("que")); assertEquals(movil.h.id, v.getString("id"));
        // Y al revés: el ordenador se conecta con esta tele
        Aparato tele = new Aparato("Tele", "tele"); Process c = node("cliente", tele.base); BufferedReader s = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8")); assertEquals("numero?", s.readLine());
        c.getOutputStream().write((tele.numero + "\n").getBytes()); c.getOutputStream().flush(); assertEquals("hecho", s.readLine()); assertEquals("200 [{\"de\":\"Portátil\"}]", s.readLine()); assertNotNull(tele.h.de(new JSONArray(tele.h.lista()).getJSONObject(0).getString("id")));
    }

    @Test public void laListaSellada() throws Exception {
        assumeTrue(hayNode()); File f = File.createTempFile("lista", "sellada"); f.deleteOnExit();
        String js = "const c=require('" + new File(RAIZ, "escritorio/nativo/cifra").getPath() + "'),x=require('crypto');const k=c.deCorta('ABCDE23456'),iv=x.randomBytes(16),q=x.createCipheriv('aes-256-ctr',k.cifrar,iv);const d=Buffer.concat([iv,q.update(c.juntar({nombre:'m\\u00eda.m3u'},'#EXTM3U\\n'.repeat(40000)))]);process.stdout.write(Buffer.concat([d,c.hmac(k.sellar,d)]))";
        assertEquals(0, new ProcessBuilder("node", "-e", js).redirectOutput(f).start().waitFor());
        Cifra.Partes p = new Cifra.Partes(Cifra.abrirLista("ABCDE23456", f).readAllBytes()); assertEquals("mía.m3u", p.cabecera.getString("nombre")); assertEquals(320_000, p.cuerpo.length); assertTrue(new String(p.cuerpo).endsWith("#EXTM3U\n"));
        try { Cifra.abrirLista("ABCDE23457", f); fail("con otra clave"); } catch (SecurityException bien) { }
    }
}

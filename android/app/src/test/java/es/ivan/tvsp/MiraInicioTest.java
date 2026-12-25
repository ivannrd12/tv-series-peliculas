package es.ivan.tvsp;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.*;

import java.io.*;
import java.net.*;

/** Un servidor de vídeo de mentira: qué se cuenta de cada respuesta. */
public class MiraInicioTest {
    private ServerSocket s;
    private String base;
    private final java.util.List<String> pedido = java.util.Collections.synchronizedList(new java.util.ArrayList<>());

    @Before public void abrir() throws Exception {
        s = new ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"));
        base = "http://127.0.0.1:" + s.getLocalPort();
        new Thread(() -> { while (!s.isClosed()) try (Socket k = s.accept()) { atender(k); } catch (IOException e) { /* cerrado */ } }).start();
    }
    private void atender(Socket k) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(k.getInputStream()));
        String p = in.readLine().split(" ")[1], cab = "", l;
        while ((l = in.readLine()) != null && !l.isEmpty()) cab += l + "|";
        pedido.add(p + " " + cab);
        byte[] b = new byte[0];
        String r = "HTTP/1.1 302 X\r\nLocation: ";
        if (p.equals("/uno")) r += "/dos?token=abc";
        else if (p.startsWith("/dos")) r += "http://localhost:" + s.getLocalPort() + "/peli.mp4";
        else if (p.equals("/vueltas")) r += "/vueltas";
        else if (p.equals("/peli.mp4")) { b = new byte[1000]; b[4] = 'f'; r = "HTTP/1.1 206 X\r\nContent-Type: video/mp4\r\nContent-Range: bytes 0-999/123456789"; }
        else { b = "Max connections".getBytes(); r = "HTTP/1.1 458 X"; }
        k.getOutputStream().write((r + "\r\nConnection: close\r\nContent-Length: " + b.length + "\r\n\r\n").getBytes()); k.getOutputStream().write(b); k.getOutputStream().flush();
        k.shutdownOutput(); k.setSoTimeout(500); try { while (k.getInputStream().read() >= 0) { } } catch (IOException e) { /* ya está */ }
    }
    @After public void cerrar() throws Exception { s.close(); }

    @Test public void sigueLasRedirecciones() throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        JSONObject r = MiraInicio.mirar(base + "/uno", 500, b);
        assertEquals(206, r.getInt("http")); assertEquals(3, r.getJSONArray("saltos").length());
        assertTrue(r.getJSONArray("saltos").getJSONObject(2).getString("a").contains("localhost"));
        assertEquals(123456789L, r.getLong("largo")); assertTrue(r.getBoolean("rango")); assertEquals("video/mp4", r.getString("tipo"));
        assertEquals("solo el principio", 500, b.size()); assertFalse(r.has("error"));
        assertTrue(pedido.get(2).contains("bytes=0-499") && pedido.get(2).contains("VLC"));
    }
    @Test public void loQueDiceElPanel() throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        JSONObject r = MiraInicio.mirar(base + "/lleno", 500, b);
        assertEquals(458, r.getInt("http")); assertEquals("Max connections", b.toString("UTF-8"));
    }
    @Test public void errores() throws Exception {
        assertEquals("corta", MiraInicio.mirar(base + "/vueltas", 500, new ByteArrayOutputStream()).getString("error"));
        JSONObject r = MiraInicio.mirar("http://127.0.0.1:1/x", 500, new ByteArrayOutputStream());
        assertEquals("rechaza", r.getString("error")); assertEquals("http://127.0.0.1:1", r.getJSONArray("saltos").getJSONObject(0).getString("a"));
        assertEquals("dns", MiraInicio.error(new java.net.UnknownHostException("x"))); assertEquals("tiempo", MiraInicio.error(new java.net.SocketTimeoutException()));
        assertEquals("certificado", MiraInicio.error(new javax.net.ssl.SSLHandshakeException("x")));
    }
}

package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Hablar con una tele que tiene Google Cast (Google TV, y muchas LG y Samsung de 2024 en adelante) sin las librerías de Google.
 *
 * Se abre una conexión cifrada con el puerto 8009 de la tele y por ella van mensajes cortos: «abre el reproductor de Google» (LAUNCH CC1AD845, el que trae
 * toda tele con Cast), «pon esta dirección» (LOAD), «pausa»… Ella contesta cómo va (MEDIA_STATUS). El vídeo no va por aquí: lo pide ella al móvil (Emision.java).
 * El certificado de la tele no se comprueba porque se lo hace ella misma (igual hacen los demás programas): aquí no viaja nada secreto.
 */
final class Cast implements TeleAjena {
    static final int PUERTO = 8009;
    private static final String APP = "CC1AD845", NS = "urn:x-cast:com.google.cast.", CONEXION = NS + "tp.connection", LATIDO = NS + "tp.heartbeat", RECEPTOR = NS + "receiver", MEDIOS = NS + "media";
    private static final String YO = "sender-telon", ELLA = "receiver-0";

    /** Por qué red se sale (lo pone Emisor: la Wi‑Fi). */
    static volatile java.util.function.Consumer<Socket> enchufe = s -> { };
    /** Una conexión con la tele, por esa red. Si por ahí no se llega (la Wi‑Fi se está conectando otra vez, por ejemplo), por la que use el móvil, y ya así con todo lo demás. */
    static Socket conectado(String ip, int puerto, int ms) throws IOException {
        Socket s = new Socket(); enchufe.accept(s);
        try { s.connect(new InetSocketAddress(ip, puerto), ms); return s; }
        catch (IOException e) {
            try { s.close(); } catch (IOException ya) { }
            if (!String.valueOf(e.getMessage()).toLowerCase(java.util.Locale.ROOT).contains("unreach")) throw e;
            s = new Socket();
            try { s.connect(new InetSocketAddress(ip, puerto), ms); } catch (IOException tampoco) { try { s.close(); } catch (IOException ya) { } throw e; }
            enchufe = x -> { }; Dlna.abre = u -> (java.net.HttpURLConnection) u.openConnection(); return s;
        }
    }
    private final String ip; private final int puerto;
    private SSLSocket s; private OutputStream out;
    private volatile boolean cerrada; private volatile String roto = "";
    private String app = "", sesion = ""; private long medio = -1, viejo = -2; private int num;
    private final Estado e = new Estado(); private long estadoEn; private boolean sonando;
    private long pedido = -1; private String respuesta; private JSONObject datosRespuesta;
    private boolean lanzada, puesta;

    Cast(String ip, int puerto) { this.ip = ip; this.puerto = puerto > 0 ? puerto : PUERTO; }

    // ------------------------------------------------------------------ mensajes

    /** Un mensaje de Cast: seis campos (protobuf) y delante lo que ocupa. */
    static byte[] mensaje(String de, String para, String canal, String texto) {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(8); o.write(0); campo(o, 0x12, de); campo(o, 0x1a, para); campo(o, 0x22, canal); o.write(0x28); o.write(0); campo(o, 0x32, texto);
        byte[] b = o.toByteArray(); int n = b.length;
        return Cifra.pegar(new byte[]{(byte) (n >> 24), (byte) (n >> 16), (byte) (n >> 8), (byte) n}, b);
    }
    private static void campo(ByteArrayOutputStream o, int cual, String t) { byte[] b = t.getBytes(StandardCharsets.UTF_8); o.write(cual); int n = b.length; while (n > 127) { o.write(n & 127 | 128); n >>= 7; } o.write(n); o.write(b, 0, b.length); }
    /** { de, para, canal, texto } */
    static String[] leer(byte[] b) throws IOException {
        String[] r = {"", "", "", ""}; int[] p = {0};
        while (p[0] < b.length) {
            int cual = (int) varint(b, p), campo = cual >> 3, clase = cual & 7;
            if (clase == 0) varint(b, p);
            else if (clase == 2) { int n = (int) varint(b, p); if (n < 0 || p[0] + n > b.length) throw new IOException("mensaje roto"); String t = new String(b, p[0], n, StandardCharsets.UTF_8); p[0] += n; if (campo >= 2 && campo <= 4) r[campo - 2] = t; else if (campo == 6) r[3] = t; }
            else throw new IOException("mensaje raro");
        }
        return r;
    }
    private static long varint(byte[] b, int[] p) throws IOException { long r = 0; for (int i = 0; i < 64; i += 7) { if (p[0] >= b.length) throw new IOException("mensaje cortado"); int x = b[p[0]++]; r |= (long) (x & 127) << i; if (x >= 0) return r; } throw new IOException("mensaje raro"); }

    private void mandar(String para, String canal, JSONObject d) throws IOException {
        byte[] b = mensaje(YO, para, canal, d.toString());
        OutputStream o = out; if (o == null || !roto.isEmpty()) throw new IOException(roto.isEmpty() ? "sin conexión" : roto);
        synchronized (o) { o.write(b); o.flush(); }
    }
    /** Manda algo y espera su contestación (o "" si no llega a tiempo). */
    private String preguntar(String para, String canal, JSONObject d, int ms) throws Exception {
        synchronized (this) { pedido = ++num; respuesta = null; datosRespuesta = null; }
        mandar(para, canal, d.put("requestId", pedido));
        synchronized (this) { long fin = System.currentTimeMillis() + ms; while (respuesta == null && roto.isEmpty() && System.currentTimeMillis() < fin) wait(Math.max(1, fin - System.currentTimeMillis())); if (respuesta == null && !roto.isEmpty()) throw new IOException(roto); return respuesta == null ? "" : respuesta; }
    }

    // ------------------------------------------------------------------ la conexión

    private void conectar() throws Exception {
        if (s != null && roto.isEmpty()) return;
        SSLContext c = SSLContext.getInstance("TLS");
        c.init(null, new TrustManager[]{new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] x, String t) { }
            @Override public void checkServerTrusted(X509Certificate[] x, String t) { }
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }}, new SecureRandom());
        Socket base = conectado(ip, puerto, 5000);
        SSLSocket x = (SSLSocket) c.getSocketFactory().createSocket(base, ip, puerto, true);
        x.setSoTimeout(20_000); x.startHandshake();
        roto = ""; app = sesion = ""; medio = -1; viejo = -2; lanzada = puesta = false; s = x; out = x.getOutputStream();
        mandar(ELLA, CONEXION, new JSONObject().put("type", "CONNECT").put("origin", new JSONObject()));
        Thread t = new Thread(() -> oir(x), "cast"); t.setDaemon(true); t.start();
        Thread l = new Thread(() -> { while (!cerrada && s == x && roto.isEmpty()) { try { mandar(ELLA, LATIDO, new JSONObject().put("type", "PING")); Thread.sleep(5000); } catch (Exception ex) { return; } } }, "cast-latido"); l.setDaemon(true); l.start();
    }
    private void oir(SSLSocket x) {
        try {
            DataInputStream in = new DataInputStream(x.getInputStream());
            while (!cerrada) {
                int n = in.readInt(); if (n < 0 || n > 2_000_000) throw new IOException("mensaje enorme");
                byte[] b = new byte[n]; in.readFully(b);
                String[] m = leer(b); JSONObject d; try { d = new JSONObject(m[3]); } catch (Exception raro) { continue; }
                recibir(m[0], m[2], d);
            }
        } catch (Exception ex) { synchronized (this) { if (s == x && !cerrada) { roto = "la tele ha cortado"; notifyAll(); } } }
        finally { try { x.close(); } catch (Exception ignorado) { } }
    }
    private void recibir(String de, String canal, JSONObject d) throws Exception {
        String tipo = d.optString("type");
        if (canal.equals(LATIDO)) { if (tipo.equals("PING")) mandar(de, LATIDO, new JSONObject().put("type", "PONG")); return; }
        synchronized (this) {
            if (canal.equals(RECEPTOR) && tipo.equals("RECEIVER_STATUS")) {
                JSONObject st = d.optJSONObject("status"); JSONArray l = st == null ? null : st.optJSONArray("applications"); String a = "", ss = "";
                if (st != null && st.optJSONObject("volume") != null) e.volumen = (int) Math.round(st.optJSONObject("volume").optDouble("level", -0.01) * 100);
                for (int i = 0; l != null && i < l.length(); i++) if (APP.equals(l.optJSONObject(i).optString("appId"))) { a = l.optJSONObject(i).optString("transportId"); ss = l.optJSONObject(i).optString("sessionId"); }
                if (lanzada && a.isEmpty()) poner("fuera", "");      // (han salido del reproductor con el mando de la tele)
                app = a; sesion = ss;
            } else if (canal.equals(MEDIOS) && tipo.equals("MEDIA_STATUS")) {
                JSONArray l = d.optJSONArray("status");
                for (int i = 0; l != null && i < l.length(); i++) medios(l.getJSONObject(i));
            } else if (canal.equals(CONEXION) && tipo.equals("CLOSE") && de.equals(app)) { if (lanzada) poner("fuera", ""); app = ""; }
            else if (canal.equals(MEDIOS) && (tipo.equals("LOAD_FAILED") || tipo.equals("ERROR"))) { if (puesta) poner("error", d.optString("detailedErrorCode")); }
            if (d.optLong("requestId", -1) == pedido) { respuesta = tipo; datosRespuesta = d; }
            notifyAll();
        }
    }
    private void poner(String que, String motivo) { e.que = que; e.motivo = motivo; sonando = false; }
    private void medios(JSONObject m) {
        if (!puesta) return;
        long id = m.optLong("mediaSessionId", -1); if (id == viejo || medio >= 0 && id != medio) return;          // (lo de antes, que se está quitando)
        medio = id;
        if (m.has("currentTime")) { e.pos = m.optDouble("currentTime"); estadoEn = System.currentTimeMillis(); }
        JSONObject x = m.optJSONObject("media"); if (x != null && x.optDouble("duration", -1) > 0) e.dura = x.optDouble("duration");
        String p = m.optString("playerState"), por = m.optString("idleReason"); sonando = false;
        if (p.equals("PLAYING")) { e.que = "viendo"; sonando = true; }
        else if (p.equals("PAUSED")) e.que = "pausa";
        else if (p.equals("BUFFERING") || p.equals("LOADING")) e.que = "cargando";
        else if (p.equals("IDLE") && !por.isEmpty()) { e.que = por.equals("FINISHED") ? "fin" : por.equals("ERROR") ? "error" : "fuera"; }
    }

    // ------------------------------------------------------------------ lo que se le pide

    @Override public String desde() throws Exception { conectar(); return s.getLocalAddress().getHostAddress(); }

    private void abrirReproductor() throws Exception {
        conectar();
        if (app.isEmpty()) preguntar(ELLA, RECEPTOR, new JSONObject().put("type", "GET_STATUS"), 5000);
        if (app.isEmpty()) {
            String r = preguntar(ELLA, RECEPTOR, new JSONObject().put("type", "LAUNCH").put("appId", APP), 20_000);
            if (r.equals("LAUNCH_ERROR")) throw new IOException("la tele no ha dejado abrir su reproductor");
            synchronized (this) { long fin = System.currentTimeMillis() + 15_000; while (app.isEmpty() && roto.isEmpty() && System.currentTimeMillis() < fin) wait(500); }
            if (app.isEmpty()) throw new IOException("la tele no ha abierto su reproductor");
        }
        lanzada = true;
        mandar(app, CONEXION, new JSONObject().put("type", "CONNECT").put("origin", new JSONObject()));
    }
    @Override public void poner(Video v) throws Exception {
        synchronized (this) { puesta = false; if (medio >= 0) viejo = medio; medio = -1; }
        abrirReproductor();
        JSONObject datos = new JSONObject().put("metadataType", 0).put("title", v.titulo).put("subtitle", v.sub);
        if (v.imagen.startsWith("http")) datos.put("images", new JSONArray().put(new JSONObject().put("url", v.imagen)));
        JSONObject m = new JSONObject().put("contentId", v.url).put("contentUrl", v.url).put("contentType", v.tipo).put("streamType", v.directo ? "LIVE" : "BUFFERED").put("metadata", datos);
        if (v.tipo.contains("mpegurl")) m.put("hlsSegmentFormat", v.ts ? "ts_aac" : "fmp4").put("hlsVideoSegmentFormat", v.ts ? "mpeg2_ts" : "fmp4");
        if (!v.directo && v.dura > 0) m.put("duration", v.dura);
        JSONObject l = new JSONObject().put("type", "LOAD").put("autoplay", true).put("media", m).put("sessionId", sesion);
        if (!v.directo) l.put("currentTime", v.inicio);
        synchronized (this) { e.que = "cargando"; e.motivo = ""; e.pos = v.directo ? -1 : v.inicio; e.dura = -1; sonando = false; puesta = true; }
        String r = preguntar(app, MEDIOS, l, 30_000);
        if (r.equals("LOAD_FAILED") || r.equals("LOAD_CANCELLED") || r.equals("INVALID_REQUEST")) synchronized (this) { poner("error", r); }
    }
    private void orden(String que, JSONObject mas) throws Exception {
        if (medio < 0 || app.isEmpty()) return;
        mandar(app, MEDIOS, mas.put("type", que).put("mediaSessionId", medio).put("requestId", ++num));
    }
    @Override public void seguir() throws Exception { orden("PLAY", new JSONObject()); }
    @Override public void pausar() throws Exception { orden("PAUSE", new JSONObject()); }
    @Override public void saltar(double s) throws Exception { orden("SEEK", new JSONObject().put("currentTime", s)); synchronized (this) { e.pos = s; estadoEn = System.currentTimeMillis(); } }
    @Override public void volumen(int v) throws Exception { conectar(); mandar(ELLA, RECEPTOR, new JSONObject().put("type", "SET_VOLUME").put("requestId", ++num).put("volume", new JSONObject().put("level", Math.max(0, Math.min(100, v)) / 100.0))); e.volumen = v; }
    @Override public void parar() {
        try { lanzada = puesta = false; if (!sesion.isEmpty() && s != null && roto.isEmpty()) preguntar(ELLA, RECEPTOR, new JSONObject().put("type", "STOP").put("sessionId", sesion), 3000); } catch (Exception ignorado) { }
    }
    private long preguntadoEn;
    @Override public Estado estado() throws Exception {
        if (s == null) return new Estado();
        // Se le pregunta de vez en cuando (cada 5 s: ella solo avisa cuando algo cambia). Si se ha perdido la conexión, se intenta una vez más.
        if (!roto.isEmpty()) {
            boolean habia = puesta; String antes = app;
            conectar(); preguntar(ELLA, RECEPTOR, new JSONObject().put("type", "GET_STATUS"), 5000);
            if (app.isEmpty() || !app.equals(antes)) { synchronized (this) { poner("fuera", ""); } }
            else { lanzada = true; puesta = habia; mandar(app, CONEXION, new JSONObject().put("type", "CONNECT").put("origin", new JSONObject())); mandar(app, MEDIOS, new JSONObject().put("type", "GET_STATUS").put("requestId", ++num)); }
        } else if (puesta && !app.isEmpty() && System.currentTimeMillis() - preguntadoEn > 5000) { preguntadoEn = System.currentTimeMillis(); mandar(app, MEDIOS, new JSONObject().put("type", "GET_STATUS").put("requestId", ++num)); }
        synchronized (this) {
            Estado r = new Estado(); r.que = e.que; r.motivo = e.motivo; r.dura = e.dura; r.volumen = e.volumen;
            r.pos = e.pos < 0 ? -1 : e.pos + (sonando ? (System.currentTimeMillis() - estadoEn) / 1000.0 : 0);
            return r;
        }
    }
    @Override public void cerrar() {
        cerrada = true;
        try { if (s != null) { if (roto.isEmpty()) mandar(ELLA, CONEXION, new JSONObject().put("type", "CLOSE")); s.close(); } } catch (Exception ignorado) { }
    }
}

package es.ivan.tvsp;

import android.content.Context;
import android.net.wifi.WifiManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.MulticastSocket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Teles que no tienen nuestra app (la Samsung de la cocina) pero sí DLNA.
 *
 * Paso 1 · buscar(): se pregunta en la red "¿qué teles hay?" (SSDP) y cada tele
 *          contesta con la dirección de su ficha (XML). De la ficha se saca su
 *          nombre y la dirección a la que se le mandan órdenes (AVTransport).
 * Paso 2 · enviar(): se le dice a la tele "reproduce este enlace" (SetAVTransportURI)
 *          y "dale al play" (Play). La tele descarga el vídeo ella sola: el móvil
 *          queda libre y no hace falta el PC.
 *
 * Todo esto es lento (red): llamar siempre desde un hilo aparte.
 */
public class Dlna {

    private static final String AVT = "urn:schemas-upnp-org:service:AVTransport:1";

    // ------------------------------------------------------------------
    // Paso 1: buscar teles
    // ------------------------------------------------------------------

    /** Devuelve [{nombre, ip, dlna: "http://…/control"}] de las teles DLNA de casa. */
    public static JSONArray buscar(Context ctx, int esperaMs) {
        JSONArray teles = new JSONArray();
        // Android ignora los mensajes "a todos" de la Wi‑Fi si no se pide este permiso
        WifiManager wifi = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        WifiManager.MulticastLock candado = wifi.createMulticastLock("tvsp-dlna");
        candado.acquire();
        Set<String> fichas = new LinkedHashSet<>();
        // La pregunta se manda por cada red del móvil (Wi‑Fi…): si también tiene datos móviles,
        // Android podría mandarla por ahí y la Samsung no la oiría.
        List<MulticastSocket> sockets = new ArrayList<>();
        try {
            // Se pregunta de tres formas: algunas teles solo contestan a una de ellas
            String[] tipos = {"urn:schemas-upnp-org:device:MediaRenderer:1",
                    "urn:schemas-upnp-org:service:AVTransport:1", "ssdp:all"};
            List<byte[]> preguntas = new ArrayList<>();
            for (String st : tipos) preguntas.add(pregunta(st, "239.255.255.250:1900").getBytes(StandardCharsets.US_ASCII));
            InetAddress grupo = InetAddress.getByName("239.255.255.250");
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                try {
                    if (!ni.isUp() || !ni.supportsMulticast()) continue;
                    boolean ipv4 = false;
                    for (InetAddress d : Collections.list(ni.getInetAddresses())) ipv4 |= d instanceof Inet4Address;
                    if (!ipv4) continue;
                    MulticastSocket s = new MulticastSocket();
                    s.setNetworkInterface(ni);
                    s.setSoTimeout(100);
                    for (byte[] b : preguntas) s.send(new DatagramPacket(b, b.length, grupo, 1900));
                    sockets.add(s);
                } catch (Exception ignorado) { }
            }

            long inicio = System.currentTimeMillis(), fin = inicio + esperaMs;
            boolean repetida = false;
            byte[] buf = new byte[4096];
            while (System.currentTimeMillis() < fin && !sockets.isEmpty()) {
                if (!repetida && System.currentTimeMillis() - inicio > 1200) {   // otra vez, por si se perdió
                    repetida = true;
                    for (MulticastSocket s : sockets)
                        for (byte[] b : preguntas) try { s.send(new DatagramPacket(b, b.length, grupo, 1900)); } catch (Exception ignorado) { }
                }
                for (MulticastSocket s : sockets) {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    try { s.receive(p); } catch (SocketTimeoutException e) { continue; }
                    String r = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                    Matcher m = Pattern.compile("(?im)^LOCATION:\\s*(\\S+)").matcher(r);
                    if (m.find()) fichas.add(m.group(1));
                }
            }
        } catch (Exception ignorado) {
        } finally {
            for (MulticastSocket s : sockets) s.close();
            candado.release();
        }

        Set<String> vistas = new LinkedHashSet<>();
        for (String ficha : fichas) {
            try {
                JSONObject t = leerFicha(ficha);
                if (t != null && vistas.add(t.getString("ip"))) teles.put(t);
            } catch (Exception ignorado) { }
        }
        return teles;
    }

    private static String pregunta(String st, String host) {
        return "M-SEARCH * HTTP/1.1\r\nHOST: " + host + "\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: " + st + "\r\n\r\n";
    }

    /**
     * Añadir una tele escribiendo su IP (si no aparece sola). Se prueba:
     * 1) la dirección fija de las Samsung (puerto 9197, /dmr);
     * 2) preguntarle directamente a esa IP qué es (SSDP a ella sola).
     */
    public static JSONObject porIp(String ip) {
        try { JSONObject t = leerFicha("http://" + ip + ":9197/dmr"); if (t != null) return t; } catch (Exception ignorado) { }
        try (java.net.DatagramSocket s = new java.net.DatagramSocket()) {
            s.setSoTimeout(800);
            InetAddress destino = InetAddress.getByName(ip);
            for (String st : new String[]{"urn:schemas-upnp-org:device:MediaRenderer:1", "ssdp:all"}) {
                byte[] b = pregunta(st, ip + ":1900").getBytes(StandardCharsets.US_ASCII);
                s.send(new DatagramPacket(b, b.length, destino, 1900));
            }
            long fin = System.currentTimeMillis() + 3000;
            byte[] buf = new byte[4096];
            while (System.currentTimeMillis() < fin) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try { s.receive(p); } catch (SocketTimeoutException e) { continue; }
                Matcher m = Pattern.compile("(?im)^LOCATION:\\s*(\\S+)").matcher(
                        new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                if (m.find()) {
                    try { JSONObject t = leerFicha(m.group(1)); if (t != null) return t; } catch (Exception ignorado) { }
                }
            }
        } catch (Exception ignorado) { }
        return null;
    }

    /** Lee la ficha XML de una tele: nombre y dirección de control del AVTransport. */
    private static JSONObject leerFicha(String ficha) throws Exception {
        String xml = descargar(ficha);
        String nombre = etiqueta(xml, "friendlyName");
        // Buscar el bloque <service> del AVTransport y su <controlURL>
        Matcher m = Pattern.compile("(?s)<service>(.*?)</service>").matcher(xml);
        String control = null;
        while (m.find()) {
            if (m.group(1).contains("AVTransport")) { control = etiqueta(m.group(1), "controlURL"); break; }
        }
        if (control == null) return null;
        String base = etiqueta(xml, "URLBase");
        URL u = new URL(new URL(base != null && !base.isEmpty() ? base : ficha), control);
        return new JSONObject()
                .put("nombre", nombre != null ? limpiar(nombre) : u.getHost())
                .put("ip", u.getHost())
                .put("dlna", u.toString());
    }

    // ------------------------------------------------------------------
    // Paso 2: mandar un vídeo
    // ------------------------------------------------------------------

    /**
     * Manda a la tele el primer enlace que consiga reproducir.
     * - Enlaces originales primero (.ts / .mp4): la tele los abre sola, sin PC.
     * - Las listas HLS (.m3u8) después: a muchas teles no les gustan.
     * Devuelve true si la tele se ha quedado reproduciendo.
     */
    public static boolean enviar(String control, List<String> urls, String titulo, double inicio,
                                 boolean directo, List<String> relevos, String firma) {
        List<String> orden = new ArrayList<>();
        // 1º) A través de la caja Xiaomi (pide el vídeo como VLC: el servidor IPTV no rechaza a la Samsung)
        for (String caja : relevos) {
            if (!cajaEncendida(caja)) continue;
            for (String u : urls) if (!u.toLowerCase(Locale.ROOT).contains(".m3u8")) {
                try { orden.add(caja + "/relevo?u=" + URLEncoder.encode(u, "UTF-8") + (firma.isEmpty() ? "" : "&" + firma)); } catch (Exception ignorado) { }
            }
            break;                                       // con una caja basta
        }
        // 2º) Directamente (por si la tele sí puede)
        for (String u : urls) if (!u.toLowerCase(Locale.ROOT).contains(".m3u8")) orden.add(u);
        for (String u : urls) if (!orden.contains(u)) orden.add(u);

        for (String url : orden) {
            try {
                boolean porCaja = url.contains("/relevo?u=");
                String final_ = porCaja ? url : seguirRedireccion(url);
                try { orden(control, "Stop", ""); } catch (Exception ignorado) { }   // por si estaba con otra cosa
                orden(control, "SetAVTransportURI",
                        "<CurrentURI>" + xml(final_) + "</CurrentURI>" +
                        "<CurrentURIMetaData>" + xml(metadatos(porCaja ? urlDentro(final_) : final_, final_, titulo, directo)) + "</CurrentURIMetaData>");
                orden(control, "Play", "<Speed>1</Speed>");
                if (seEstaReproduciendo(control)) {
                    // Película empezada: saltar a donde iba
                    if (!directo && inicio > 5) {
                        try { orden(control, "Seek", "<Unit>REL_TIME</Unit><Target>" + hhmmss(inicio) + "</Target>"); }
                        catch (Exception ignorado) { }   // algunas teles no dejan saltar: empieza desde el principio
                    }
                    if (sigueReproduciendo(control)) return true;
                }
            } catch (Exception ignorado) { }
        }
        return false;
    }

    /** ¿Está encendida la caja Xiaomi? */
    private static boolean cajaEncendida(String caja) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(caja + "/hola").openConnection();
            c.setConnectTimeout(1500); c.setReadTimeout(1500);
            boolean ok = c.getResponseCode() == 200;
            c.disconnect();
            return ok;
        } catch (Exception e) { return false; }
    }

    /** "http://caja:8738/relevo?u=http%3A…" → el enlace original (para saber si es MKV, MP4…). */
    private static String urlDentro(String relevo) {
        try { return URLDecoder.decode(relevo.substring(relevo.indexOf("?u=") + 3).replaceFirst("&.*", ""), "UTF-8"); }
        catch (Exception e) { return relevo; }
    }

    /** Pregunta a la tele unas cuantas veces si ya está reproduciendo (tarda unos segundos en abrir). */
    private static boolean seEstaReproduciendo(String control) throws Exception {
        for (int i = 0; i < 15; i++) {
            Thread.sleep(1000);
            String estado = estado(control);
            if ("PLAYING".equals(estado)) return true;
            if (("STOPPED".equals(estado) || "NO_MEDIA_PRESENT".equals(estado)) && i >= 5) return false;
        }
        return false;
    }

    /**
     * La Samsung a veces empieza ("PLAYING") y a los pocos segundos sale con
     * "error inesperado" y vuelve a la tele: se vigila un rato más antes de dar el OK.
     */
    private static boolean sigueReproduciendo(String control) throws Exception {
        for (int i = 0; i < 6; i++) {
            Thread.sleep(1000);
            String estado = estado(control);
            if ("STOPPED".equals(estado) || "NO_MEDIA_PRESENT".equals(estado)) return false;
        }
        return true;
    }

    private static String estado(String control) throws Exception {
        return etiqueta(orden(control, "GetTransportInfo", ""), "CurrentTransportState");
    }

    /** Las listas IPTV suelen redirigir a otro servidor: se le da a la tele ya el enlace final. */
    private static String seguirRedireccion(String url) {
        try {
            for (int i = 0; i < 3; i++) {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(4000); c.setReadTimeout(4000);
                int cod = c.getResponseCode();
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (cod < 300 || cod >= 400 || loc == null) break;
                url = new URL(new URL(url), loc).toString();
            }
        } catch (Exception ignorado) { }
        return url;
    }

    /** Descripción del vídeo (DIDL‑Lite): sin ella muchas Samsung no aceptan el enlace. */
    private static String metadatos(String original, String url, String titulo, boolean chorro) {
        String u = original.toLowerCase(Locale.ROOT);
        String tipo = u.contains(".m3u8") ? "application/vnd.apple.mpegurl"
                : u.contains(".mkv") ? "video/x-mkv"                 // así lo llama Samsung
                : u.contains(".mp4") || u.contains(".m4v") ? "video/mp4"
                : u.contains(".avi") ? "video/x-msvideo"
                : "video/mpeg";                                     // directos: MPEG‑TS
        // DLNA.ORG_OP=01: se puede saltar dentro del archivo; 00: es un chorro (directo)
        String extra = (chorro ? "DLNA.ORG_OP=00;DLNA.ORG_CI=1" : "DLNA.ORG_OP=01;DLNA.ORG_CI=0")
                + ";DLNA.ORG_FLAGS=01700000000000000000000000000000";
        return "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" " +
                "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" " +
                "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">" +
                "<item id=\"0\" parentID=\"-1\" restricted=\"1\">" +
                "<dc:title>" + xml(titulo) + "</dc:title>" +
                "<upnp:class>object.item.videoItem</upnp:class>" +
                "<res protocolInfo=\"http-get:*:" + tipo + ":" + extra + "\">" + xml(url) + "</res>" +
                "</item></DIDL-Lite>";
    }

    /** Manda una orden SOAP al AVTransport de la tele y devuelve la respuesta. */
    private static String orden(String control, String accion, String args) throws Exception {
        String cuerpo = "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
                "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
                "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body>" +
                "<u:" + accion + " xmlns:u=\"" + AVT + "\"><InstanceID>0</InstanceID>" + args +
                "</u:" + accion + "></s:Body></s:Envelope>";
        HttpURLConnection c = (HttpURLConnection) new URL(control).openConnection();
        c.setRequestMethod("POST"); c.setDoOutput(true);
        c.setConnectTimeout(4000); c.setReadTimeout(8000);
        c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
        c.setRequestProperty("SOAPACTION", "\"" + AVT + "#" + accion + "\"");
        c.getOutputStream().write(cuerpo.getBytes(StandardCharsets.UTF_8));
        int cod = c.getResponseCode();
        InputStream in = cod < 400 ? c.getInputStream() : c.getErrorStream();
        String r = in != null ? leer(in) : "";
        c.disconnect();
        if (cod >= 400) throw new Exception(accion + " → " + cod);
        return r;
    }

    // ------------------------------------------------------------------
    // Utilidades
    // ------------------------------------------------------------------

    private static String descargar(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(3000); c.setReadTimeout(3000);
        try { return leer(c.getInputStream()); } finally { c.disconnect(); }
    }

    private static String leer(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    /** Contenido de la primera <etiqueta> (con o sin prefijo, p. ej. <u:CurrentTransportState>). */
    private static String etiqueta(String xml, String nombre) {
        Matcher m = Pattern.compile("(?s)<(?:\\w+:)?" + nombre + "(?:\\s[^>]*)?>(.*?)</(?:\\w+:)?" + nombre + ">").matcher(xml);
        return m.find() ? m.group(1).trim() : null;
    }

    /** "[TV] Samsung 4 Series (32)" → "Samsung 4 Series (32)" */
    private static String limpiar(String nombre) {
        return nombre.replace("&amp;", "&").replaceFirst("^\\[TV\\]\\s*", "").trim();
    }

    private static String xml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String hhmmss(double seg) {
        long s = (long) seg;
        return String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60);
    }
}

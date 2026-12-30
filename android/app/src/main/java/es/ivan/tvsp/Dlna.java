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
 * Teles sin Telón y sin Google Cast (la Samsung de la cocina), pero con DLNA: casi todas las de los últimos quince años.
 *
 * Paso 1 · buscar(): se pregunta en la red "¿qué teles hay?" (SSDP) y cada tele contesta con la dirección de su ficha (XML). De la ficha se saca su
 *          nombre y la dirección a la que se le mandan órdenes (AVTransport).
 * Paso 2 · poner(): se le dice a la tele "reproduce esta dirección" (SetAVTransportURI) y "dale al play" (Play). La dirección es del móvil (Emision.java),
 *          que le va pasando el vídeo tal cual: así solo hay una conexión con el proveedor, y a este le habla Telón y no la tele, a la que suele rechazar.
 *
 * Todo esto es lento (red): llamar siempre desde un hilo aparte.
 */
final class Dlna implements TeleAjena {

    private static final String AVT = "urn:schemas-upnp-org:service:AVTransport:1", RCS = "urn:schemas-upnp-org:service:RenderingControl:1";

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
    static JSONObject leerFicha(String ficha) throws Exception {
        String xml = descargar(ficha);
        String nombre = etiqueta(xml, "friendlyName");
        // Buscar el bloque <service> del AVTransport y su <controlURL>
        Matcher m = Pattern.compile("(?s)<service>(.*?)</service>").matcher(xml);
        String control = null, sonido = null;
        while (m.find()) {
            if (control == null && m.group(1).contains("AVTransport")) control = etiqueta(m.group(1), "controlURL");
            if (sonido == null && m.group(1).contains("RenderingControl")) sonido = etiqueta(m.group(1), "controlURL");
        }
        if (control == null) return null;
        String base = etiqueta(xml, "URLBase");
        URL de = new URL(base != null && !base.isEmpty() ? base : ficha), u = new URL(de, control);
        return new JSONObject()
                .put("nombre", nombre != null ? limpiar(nombre) : u.getHost())
                .put("ip", u.getHost())
                .put("dlna", u.toString()).putOpt("sonido", sonido == null ? null : new URL(de, sonido).toString());
    }

    // ------------------------------------------------------------------
    // Paso 2: mandar un vídeo y manejarlo
    // ------------------------------------------------------------------

    /** Por qué red se sale (lo pone Emisor: la Wi‑Fi). */
    interface Abre { HttpURLConnection con(URL u) throws java.io.IOException; }
    static volatile Abre abre = u -> (HttpURLConnection) u.openConnection();
    private final String control, sonido;                            // a dónde se le mandan las órdenes: las del vídeo y las del volumen
    private boolean puesto, empezado; private long puestoEn, noEn;

    Dlna(String control, String sonido) { this.control = control; this.sonido = sonido == null ? "" : sonido; }

    /** La dirección del móvil por la que se llega a la tele. */
    @Override public String desde() throws Exception {
        URL u = new URL(control);
        try (java.net.Socket s = new java.net.Socket()) { Cast.enchufe.accept(s); s.connect(new java.net.InetSocketAddress(u.getHost(), u.getPort() > 0 ? u.getPort() : 80), 4000); return s.getLocalAddress().getHostAddress(); }
    }

    /** DLNA.ORG_OP=01: se puede saltar dentro del archivo; 00: es un chorro (directo). Lo mismo se dice en la ficha del vídeo y en lo que contesta el móvil al mandarlo. */
    static String rasgos(boolean directo) { return "DLNA.ORG_OP=" + (directo ? "00" : "01") + ";DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"; }
    /** Qué es, dicho como lo llaman las teles. */
    static String tipo(String url) {
        String u = url.toLowerCase(Locale.ROOT).replaceFirst("[?#].*", "");
        return u.endsWith(".mkv") ? "video/x-mkv" : u.endsWith(".mp4") || u.endsWith(".m4v") || u.endsWith(".mov") ? "video/mp4" : u.endsWith(".avi") ? "video/x-msvideo" : "video/mpeg";
    }

    @Override public void poner(Video v) throws Exception {
        puesto = empezado = false;
        try { orden("Stop", ""); } catch (Exception nada) { }        // (por si estaba con otra cosa)
        String datos = "<CurrentURI>" + xml(v.url) + "</CurrentURI><CurrentURIMetaData>" + xml(ficha(v)) + "</CurrentURIMetaData>";
        // «Ahora no» (701, 705, 715…): algunas tardan un momento en soltar lo que tenían
        for (int i = 0; ; i++) try { orden("SetAVTransportURI", datos); break; } catch (Exception e) { if (i >= 3) throw e; Thread.sleep(700); try { orden("Stop", ""); } catch (Exception nada) { } }
        for (int i = 0; ; i++) try { orden("Play", "<Speed>1</Speed>"); break; } catch (Exception e) { if (i >= 5) throw e; Thread.sleep(700); }
        puesto = true; puestoEn = System.currentTimeMillis(); noEn = 0;
        if (!v.directo && v.inicio > 5) {                            // empezada: en cuanto se ponga a verse, a donde iba
            for (int i = 0; i < 25 && !"PLAYING".equals(fase()); i++) Thread.sleep(600);
            try { saltar(v.inicio); } catch (Exception noDeja) { }   // (algunas no dejan saltar: empieza desde el principio)
        }
    }
    private String fase() throws Exception { return String.valueOf(etiqueta(orden("GetTransportInfo", ""), "CurrentTransportState")); }

    @Override public Estado estado() throws Exception {
        Estado e = new Estado(); if (!puesto) return e;
        String f = fase(); long ya = System.currentTimeMillis();
        if (f.equals("PLAYING")) { empezado = true; e.que = "viendo"; noEn = 0; }
        else if (f.startsWith("PAUSED")) { empezado = true; e.que = "pausa"; noEn = 0; }
        else if (f.equals("TRANSITIONING")) { e.que = "cargando"; noEn = 0; }
        else {
            // Parada: ¿aún no ha empezado, no ha podido, se ha acabado o la han quitado con su mando? Se mira dos veces, que entre medias también lo dice
            if (noEn == 0) noEn = ya;
            e.que = "cargando";
            if (empezado ? ya - noEn > 2500 : ya - puestoEn > 12_000 && ya - noEn > 5000) e.que = empezado ? "fuera" : "error";
        }
        if (empezado) {
            String p = orden("GetPositionInfo", ""); e.pos = segundos(etiqueta(p, "RelTime")); e.dura = segundos(etiqueta(p, "TrackDuration"));
            if (e.que.equals("fuera") && ultimaDura > 0 && ultimaPos > ultimaDura - 20) e.que = "fin";
            if (e.pos > 0) ultimaPos = e.pos; if (e.dura > 0) ultimaDura = e.dura;
        }
        return e;
    }
    private double ultimaPos, ultimaDura;

    @Override public void seguir() throws Exception { orden("Play", "<Speed>1</Speed>"); }
    @Override public void pausar() throws Exception { orden("Pause", ""); }
    @Override public void saltar(double s) throws Exception { orden("Seek", "<Unit>REL_TIME</Unit><Target>" + hhmmss(s) + "</Target>"); }
    @Override public void volumen(int v) throws Exception { if (!sonido.isEmpty()) orden(sonido, RCS, "SetVolume", "<Channel>Master</Channel><DesiredVolume>" + Math.max(0, Math.min(100, v)) + "</DesiredVolume>"); }
    @Override public void parar() { puesto = false; try { orden("Stop", ""); } catch (Exception ignorado) { } }
    @Override public void cerrar() { }

    /** Descripción del vídeo (DIDL‑Lite): sin ella muchas Samsung no aceptan la dirección. */
    private static String ficha(Video v) {
        return "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">"
                + "<item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>" + xml(v.titulo + (v.sub.isEmpty() ? "" : " · " + v.sub)) + "</dc:title><upnp:class>object.item.videoItem" + (v.directo ? ".videoBroadcast" : ".movie") + "</upnp:class>"
                + (v.imagen.startsWith("http") ? "<upnp:albumArtURI>" + xml(v.imagen) + "</upnp:albumArtURI>" : "")
                + "<res protocolInfo=\"http-get:*:" + v.tipo + ":" + rasgos(v.directo) + "\"" + (v.largo > 0 ? " size=\"" + v.largo + "\"" : "") + (v.dura > 0 ? " duration=\"" + hhmmss(v.dura) + ".000\"" : "") + ">" + xml(v.url) + "</res></item></DIDL-Lite>";
    }

    private String orden(String accion, String args) throws Exception { return orden(control, AVT, accion, args); }
    /** Manda una orden (SOAP) a la tele y devuelve la respuesta. */
    private static String orden(String control, String servicio, String accion, String args) throws Exception {
        String cuerpo = "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
                "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" " +
                "s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body>" +
                "<u:" + accion + " xmlns:u=\"" + servicio + "\"><InstanceID>0</InstanceID>" + args +
                "</u:" + accion + "></s:Body></s:Envelope>";
        HttpURLConnection c = abre.con(new URL(control));
        c.setRequestMethod("POST"); c.setDoOutput(true);
        c.setConnectTimeout(4000); c.setReadTimeout(8000);
        c.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"");
        c.setRequestProperty("SOAPACTION", "\"" + servicio + "#" + accion + "\"");
        c.getOutputStream().write(cuerpo.getBytes(StandardCharsets.UTF_8));
        int cod = c.getResponseCode();
        InputStream in = cod < 400 ? c.getInputStream() : c.getErrorStream();
        String r = in != null ? leer(in) : "";
        c.disconnect();
        if (cod >= 400) { String e = etiqueta(r, "errorCode"); throw new Exception(accion + " → " + (e != null ? e : cod)); }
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

    /** "1:02:03" → 3723 (-1: no lo dice). */
    private static double segundos(String t) {
        Matcher m = Pattern.compile("(\\d+):(\\d\\d):(\\d\\d(?:\\.\\d+)?)").matcher(String.valueOf(t));
        return m.find() ? Integer.parseInt(m.group(1)) * 3600 + Integer.parseInt(m.group(2)) * 60 + Double.parseDouble(m.group(3)) : -1;
    }
    private static String hhmmss(double seg) {
        long s = (long) seg;
        return String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60);
    }
}

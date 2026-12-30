package es.ivan.tvsp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * "Receptor" de la tele: un servidor web diminuto (puerto 8738) que sigue
 * funcionando aunque cierres la app, para que los móviles puedan mandar cosas.
 *
 * Solo hace caso a los aparatos conectados con esta tele (una vez, con un número que sale en la pantalla), y todo va cifrado: Hogar.java y Puerta.java.
 * Lo que pueden pedir (hacer):
 *   POST /ver    {"clave": "...", "inicio": 123}   -> abre la app y lo reproduce
 *   POST /lista  {"url": "..."} o el archivo M3U    -> la tele carga esa lista
 *   GET/POST /sync                                  -> punto de encuentro de los perfiles (web/js/datos/sync.js)
 *   POST /mando  {"o": "arriba"} o {"texto": "…"}   -> el móvil como mando (Mando.java)
 *   GET/POST /viendo                                -> qué se ve en cada aparato (Viendo.java)
 *   GET/POST /deportes                              -> datos de deportes ya pedidos por otro aparato
 * A la vista de cualquiera de la red solo queda:
 *   GET  /hola                                      -> {"nombre": "Tele salón", "id": "…"}
 *   POST /enlazar, /sesion                          -> conectar otro aparato y empezar a hablar
 *   GET  /, POST /lista                             -> mandar la lista desde el navegador de un móvil sin Telón (web/subir.html): va cifrada con la clave del QR
 *
 * Se anuncia en la Wi‑Fi (Descubridor.java) para que los móviles la encuentren solos.
 */
public class ReceptorService extends Service {

    public static final int PUERTO = 8738;
    private volatile boolean parar;
    private ServerSocket socket;

    /** Arranca el receptor (solo en la tele). Se llama al abrir la app y al encender la caja. */
    public static void arrancar(Context c) {
        try {
            Intent i = new Intent(c, ReceptorService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception ignorado) { /* si Android no lo deja, funcionará con la app abierta */ }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        ponerEnPrimerPlano();
        if (socket == null) {
            new Thread(this::escuchar, "receptor").start();
            anuncio = Descubridor.anunciar(this, Casa.hogar(this), PUERTO); este = this;
        }
        return START_STICKY;                  // si Android lo para, que lo vuelva a arrancar
    }

    /** Android obliga a que un servicio que vive siempre tenga una notificación (en la tele no se ve). */
    private void ponerEnPrimerPlano() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        Notification.Builder n;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("receptor", "Recibir desde el móvil",
                    NotificationManager.IMPORTANCE_MIN));
            n = new Notification.Builder(this, "receptor");
        } else n = new Notification.Builder(this);
        Notification noti = n.setSmallIcon(R.drawable.ic_telon)
                .setContentTitle("Lista para recibir desde el móvil").build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, noti, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, noti);
        } catch (Exception noDeja) { /* Android lo ha vuelto a arrancar solo y ahora no lo permite: sigue como servicio normal */ }
    }

    private static volatile ReceptorService este;
    /** Le han cambiado el nombre: se anuncia con el nuevo. */
    static void otroNombre() { ReceptorService s = este; if (s == null) return; Descubridor.callar(s, s.anuncio); s.anuncio = Descubridor.anunciar(s, Casa.hogar(s), PUERTO); }

    /** Cómo se llama este aparato en los ajustes de Android (en Telón se le puede poner otro: Hogar.nombre). */
    static String nombreDelSistema(Context c) {
        String n = Settings.Global.getString(c.getContentResolver(), Settings.Global.DEVICE_NAME);
        return n == null || n.isEmpty() ? Build.MODEL : n;
    }

    // ------------------------------------------------------------------
    // Servidor web mínimo
    // ------------------------------------------------------------------

    private void escuchar() {
        // (como mucho 24 a la vez: una avalancha no deja a la tele sin memoria)
        java.util.concurrent.ExecutorService hilos = new java.util.concurrent.ThreadPoolExecutor(0, 24, 20, java.util.concurrent.TimeUnit.SECONDS, new java.util.concurrent.SynchronousQueue<>());
        try { socket = new ServerSocket(PUERTO); } catch (Exception ocupado) { return; }
        while (!parar) {
            Socket s = null;
            try { s = socket.accept(); final Socket este = s; hilos.execute(() -> atender(este)); }
            catch (Exception e) {
                if (s != null) try { s.close(); } catch (Exception ignorado) { }
                else if (!parar) try { Thread.sleep(500); } catch (InterruptedException fin) { return; }
            }
        }
        hilos.shutdownNow();
    }

    private void atender(Socket s) {
        try (Socket cliente = s) {
            cliente.setSoTimeout(10_000);
            // Se lee a mano (bytes) para poder guardar cuerpos grandes (una lista M3U) sin
            // cargarlos enteros en memoria
            InputStream in = new BufferedInputStream(cliente.getInputStream());
            String[] linea = leerLinea(in).split(" ");                 // "POST /ver HTTP/1.1"
            if (linea.length < 2) return;
            String metodo = linea[0], ruta = linea[1];
            long largo = 0;
            String cab, origen = null, sitio = "";
            while (!(cab = leerLinea(in)).isEmpty()) {
                String c = cab.toLowerCase();
                if (c.startsWith("content-length:")) largo = Long.parseLong(cab.substring(15).trim());
                if (c.startsWith("origin:")) origen = c.substring(7).trim();
                if (c.startsWith("host:")) sitio = c.substring(5).trim();
            }
            OutputStream out = cliente.getOutputStream();
            if (!origenValido(origen) || !sitioValido(sitio)) { responder(out, 403, "{}"); return; }
            if (metodo.equals("OPTIONS")) { responder(out, 204, ""); return; }   // permiso previo del navegador (CORS)
            if (largo < 0 || largo > (ruta.startsWith("/lista") ? ListaM3u.MAXIMO : 24_000_000)) { responder(out, 413, "{}"); return; }
            if (ruta.startsWith("/hola")) { responder(out, 200, new JSONObject().put("nombre", Casa.hogar(this).nombre()).put("id", Casa.hogar(this).id).toString()); return; }
            if (metodo.equals("POST") && ruta.matches("/(enlazar|sesion)")) {
                JSONObject d = new JSONObject(new String(leerTodo(in, Math.min(largo, 20_000)), StandardCharsets.UTF_8));
                Hogar.Respuesta r = ruta.equals("/sesion") ? puerta(this).sesion(d) : puerta(this).enlazar(d);
                responder(out, r.codigo, r.texto());
                return;
            }
            if (metodo.equals("POST") && ruta.startsWith("/c?s=")) {
                byte[] r = puerta(this).atender(ruta.substring(5), leerTodo(in, largo), p -> hacer(this, p));
                responder(out, r == null ? Hogar.OTRA_SESION : 200, r == null ? new byte[0] : r, "application/octet-stream");
                return;
            }
            // Página para mandar la lista desde el navegador de cualquier móvil (la tele enseña un QR con esta dirección y la clave)
            if (metodo.equals("GET") && (ruta.equals("/") || ruta.startsWith("/subir"))) {
                java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                try (InputStream h = getAssets().open("web/subir.html")) { byte[] b = new byte[8192]; for (int n; (n = h.read(b)) > 0; ) o.write(b, 0, n); }
                responder(out, 200, o.toString("UTF-8").replace("__NOMBRE__", Casa.hogar(this).nombre()).getBytes(StandardCharsets.UTF_8), "text/html; charset=utf-8");
                return;
            }
            if (metodo.equals("POST") && ruta.startsWith("/lista")) { listaSellada(in, largo, out); return; }
            responder(out, 404, "{}");
        } catch (Exception ignorado) { }
    }

    // --- Lo que piden los aparatos conectados (ya descifrado) o la propia app de esta tele (deId: null).
    static Hogar.Respuesta hacer(Context c, Puerta.Peticion p) {
        try {
            boolean post = p.metodo.equals("POST"); int q = p.ruta.indexOf('?'); String ruta = q < 0 ? p.ruta : p.ruta.substring(0, q), texto = new String(p.cuerpo, StandardCharsets.UTF_8);
            switch (ruta) {
                case "/sync": {                                      // punto de encuentro de los perfiles de casa
                    if (!post) return si(leerSync(c));
                    String r = guardarSync(c, texto); if (r == null) return new Hogar.Respuesta(409, Cifra.utf("{\"conflicto\":true}"));
                    Runnable aviso = alCambiarPerfiles; if (p.deId != null && aviso != null) aviso.run();       // la app de esta tele se pone al día ya
                    return si(r);
                }
                case "/viendo": {                                    // qué se está viendo en cada aparato de casa (para avisar antes de quitarle la conexión)
                    if (!post) return si(Viendo.lista());
                    JSONObject d = new JSONObject(texto); String id = p.deId == null ? Casa.hogar(c).id : p.deId, n = p.deId == null ? Casa.hogar(c).nombre() : p.deNombre;
                    if (d.has("que")) Viendo.poner(id, n, d.optString("que"), d.optBoolean("latido"));
                    if (d.has("partido")) Viendo.partido(id, n, d.optLong("partido"));
                    return si("{\"ok\":true}");
                }
                case "/deportes": {                                  // datos de deportes ya pedidos por algún aparato de casa (para no gastar consultas dos veces)
                    if (post) {
                        JSONObject d = new JSONObject(texto);
                        synchronized (DEPORTES) { DEPORTES.put(d.getString("k"), texto); while (DEPORTES.size() > 80) DEPORTES.remove(DEPORTES.keySet().iterator().next()); }
                        return si("{\"ok\":true}");
                    }
                    String k = java.net.URLDecoder.decode(p.ruta.replaceFirst("^/deportes\\?k=", ""), "UTF-8"), v; synchronized (DEPORTES) { v = DEPORTES.get(k); }
                    return v != null ? si(v) : no(404, "");
                }
                case "/mando": {                                     // el móvil hace de mando: {"o":"arriba"} o {"texto":"barça"}
                    JSONObject d = new JSONObject(texto);
                    if (d.has("texto")) { Mando.escribir(c, d.getString("texto")); return si("{\"ok\":true}"); }
                    return Mando.orden(c, d.optString("o")) ? si("{\"ok\":true}") : new Hogar.Respuesta(400, Cifra.utf("{\"ok\":false}"));
                }
                case "/ver": { JSONObject d = new JSONObject(texto); abrirEnLaTele(c, d.getString("clave"), d.optDouble("inicio", 0)); return si("{\"ok\":true}"); }
                case "/lista": {                                     // una dirección, o un archivo en trozos (/lista?i=0&de=3&nombre=…)
                    if (parametro(p.ruta, "i").isEmpty()) return ponerLista(c, new JSONObject(texto), p.deNombre, null);
                    int i = Integer.parseInt(parametro(p.ruta, "i")), de = Integer.parseInt(parametro(p.ruta, "de"));
                    synchronized (TROZOS) {
                        java.io.File f = new java.io.File(c.getCacheDir(), "lista.trozos");
                        if (i == 0) { TROZOS[0] = p.deId; TROZOS[1] = 0; }
                        else if (!String.valueOf(p.deId).equals(TROZOS[0]) || !TROZOS[1].equals(i) || f.length() + p.cuerpo.length > ListaM3u.MAXIMO) return no(409, "Hay que mandarla otra vez");
                        try (java.io.FileOutputStream o = new java.io.FileOutputStream(f, i > 0)) { o.write(p.cuerpo); }
                        TROZOS[1] = i + 1;
                        if (i + 1 < de) return si("{\"ok\":true}");
                        try { return ponerLista(c, new JSONObject().put("nombre", parametro(p.ruta, "nombre")), p.deNombre, new java.io.FileInputStream(f)); } finally { //noinspection ResultOfMethodCallIgnored
                            f.delete(); }
                    }
                }
            }
            return no(404, "");
        } catch (Exception e) { return no(400, String.valueOf(e.getMessage())); }
    }
    private static final Object[] TROZOS = {null, 0};                // un archivo que está llegando: de quién y por qué trozo va
    private static Hogar.Respuesta si(String t) { return new Hogar.Respuesta(200, Cifra.utf(t)); }
    private static Hogar.Respuesta no(int codigo, String error) { try { return new Hogar.Respuesta(codigo, Cifra.utf(error.isEmpty() ? "{}" : new JSONObject().put("error", error).toString())); } catch (Exception e) { return new Hogar.Respuesta(codigo, new byte[0]); } }
    private static String parametro(String ruta, String cual) {
        int q = ruta.indexOf('?');
        if (q >= 0) for (String p : ruta.substring(q + 1).split("&")) if (p.startsWith(cual + "=")) try { return java.net.URLDecoder.decode(p.substring(cual.length() + 1), "UTF-8"); } catch (Exception e) { return ""; }
        return "";
    }

    /** Ha llegado una lista: { url } o { nombre } con su contenido. deQuien: quién la manda (la app pregunta antes de cambiar la que ya hay); vacío, con la clave del QR: no se pregunta. */
    private static Hogar.Respuesta ponerLista(Context c, JSONObject d, String deQuien, InputStream contenido) throws Exception {
        JSONObject fuente = new JSONObject().put("deQuien", deQuien == null ? "" : deQuien);
        if (d.has("url")) {
            if (!d.getString("url").matches("(?i)https?://.*")) return no(400, "La dirección tiene que empezar por http");
            fuente.put("tipo", "url").put("url", d.getString("url"));
        } else {
            if (contenido == null) return no(400, "No ha llegado nada");
            ListaM3u.guardar(c, contenido);
            String n = d.optString("nombre"); fuente.put("tipo", "archivo").put("nombre", n.isEmpty() ? "lista.m3u" : n.substring(0, Math.min(120, n.length())));
        }
        abrirConLista(c, fuente.toString());
        return si("{\"ok\":true}");
    }
    /** La lista mandada desde el navegador de un móvil: viene cifrada con la clave del QR. Se guarda tal cual llega y se abre si el sello es bueno. */
    private void listaSellada(InputStream in, long largo, OutputStream out) throws Exception {
        java.io.File f = new java.io.File(getCacheDir(), "lista.sellada");
        synchronized (ReceptorService.class) {
            try {
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { byte[] b = new byte[64 * 1024]; for (long q = largo; q > 0; ) { int n = in.read(b, 0, (int) Math.min(b.length, q)); if (n < 0) break; o.write(b, 0, n); q -= n; } }
                InputStream dentro;
                try { if (codigo == null) throw new SecurityException("gastada"); dentro = new BufferedInputStream(Cifra.abrirLista(codigo, f)); }
                catch (Exception e) { if (++malas >= 10) codigo = null; responder(out, 401, "{}"); return; }
                try (InputStream d = dentro) {
                    Hogar.Respuesta r = ponerLista(this, new JSONObject(leerLinea(d)), "", d);
                    if (r.codigo == 200) codigo = null;
                    responder(out, r.codigo, r.texto());
                }
            } catch (Exception e) { responder(out, 400, no(400, String.valueOf(e.getMessage())).texto()); }
            finally { //noinspection ResultOfMethodCallIgnored
                f.delete(); }
        }
    }

    // --- El número para conectar otro aparato, en la pantalla de la app que esté delante (si no hay ninguna, se abre).
    private static Puerta puerta;
    static synchronized Puerta puerta(Context c) {
        Context app = c.getApplicationContext();
        if (puerta == null) puerta = new Puerta(Casa.hogar(app), new Puerta.Pantalla() {
            @Override public Object ensenar(String nombre, String numero, Runnable alCancelar) { return new Numero(app, nombre, numero, alCancelar); }
            @Override public void quitar(Object puesto) { if (puesto != null) ((Numero) puesto).quitar(); }
        });
        return puerta;
    }

    /** Datos de deportes que ha pedido algún aparato de casa: nombre → {k, t, datos} (en memoria). */
    private static final java.util.LinkedHashMap<String, String> DEPORTES = new java.util.LinkedHashMap<>();

    /** La app de esta tele, si está abierta, se apunta aquí para enterarse de cambios de otros aparatos. */
    static volatile Runnable alCambiarPerfiles;
    private static final Object CERROJO_SYNC = new Object();

    private static java.io.File archivoSync(Context c) { return new java.io.File(c.getFilesDir(), "sync.json"); }

    private static String leerSync(Context c) {
        synchronized (CERROJO_SYNC) {
            try {
                java.io.File f = archivoSync(c);
                if (!f.exists() || f.length() == 0) return "{\"v\":0,\"datos\":{}}";
                byte[] b = new byte[(int) f.length()];
                try (java.io.FileInputStream e = new java.io.FileInputStream(f)) {
                    int n = 0; while (n < b.length) { int r = e.read(b, n, b.length - n); if (r < 0) break; n += r; }
                }
                return new String(b, StandardCharsets.UTF_8);
            } catch (Exception e) { return "{\"v\":0,\"datos\":{}}"; }
        }
    }

    /** Guarda la copia nueva si se basa en la última (si no, null = conflicto: el aparato lo repite). */
    private static String guardarSync(Context c, String cuerpo) throws Exception {
        synchronized (CERROJO_SYNC) {
            JSONObject pedido = new JSONObject(cuerpo);
            int actual = new JSONObject(leerSync(c)).optInt("v", 0);
            if (pedido.optInt("base", 0) != actual) return null;
            JSONObject nuevo = new JSONObject().put("v", actual + 1).put("datos", pedido.getJSONObject("datos"));
            java.io.File tmp = new java.io.File(c.getFilesDir(), "sync.tmp");
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(tmp)) { o.write(nuevo.toString().getBytes(StandardCharsets.UTF_8)); }
            if (!tmp.renameTo(archivoSync(c))) throw new Exception("no se pudo guardar");
            return "{\"v\":" + (actual + 1) + "}";
        }
    }

    /**
     * ¿Quién lo pide? Una página de internet abierta en un navegador de casa podría intentar mandar órdenes a la tele
     * (cambiarle la lista, por ejemplo). El navegador dice de qué página sale: solo valen la app y la red de casa.
     */
    static boolean origenValido(String o) {
        if (o == null || o.isEmpty() || o.startsWith("tvsp://") || o.equals("https://appassets.androidplatform.net")) return true;
        try {
            String h = new java.net.URI(o).getHost();
            return h != null && (h.equals("localhost") || h.matches("(10|127)(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|169\\.254(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}"));
        } catch (Exception e) { return false; }
    }

    /** ¿Nos llaman por nuestra dirección? Una página de internet puede hacer que su nombre apunte a esta tele y saltarse lo de arriba. */
    static boolean sitioValido(String s) { return s.isEmpty() || s.matches("(\\d{1,3}(\\.\\d{1,3}){3}|localhost|\\[[0-9a-f:.%]+\\]|[a-z0-9-]+\\.local)(:\\d+)?"); }

    /** La clave que lleva el QR de «mandar la lista». Vale una vez y, mientras no se use, es siempre la misma; con diez intentos malos, se cambia. */
    private static String codigo; private static int malas;
    static synchronized String codigo() { if (codigo == null) { codigo = Cifra.claveCorta(); malas = 0; } return codigo; }

    private static String leerLinea(InputStream in) throws Exception {
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) >= 0 && c != '\n'; ) { if (c != '\r') b.append((char) c); if (b.length() > 32_768) throw new Exception("línea demasiado larga"); }
        return new String(b.toString().getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
    }

    private static byte[] leerTodo(InputStream in, long largo) throws Exception {
        byte[] b = new byte[(int) Math.min(largo, 24_000_000)];
        int leidos = 0;
        while (leidos < b.length) { int n = in.read(b, leidos, b.length - leidos); if (n < 0) break; leidos += n; }
        return java.util.Arrays.copyOf(b, leidos);
    }

    /** Pone la app delante para que cargue la lista que ha llegado. */
    private static void abrirConLista(Context c, String fuente) {
        c.startActivity(new Intent(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("lista", fuente));
    }

    /** "http://192.168.1.20:8738/" (la dirección de esta tele en la Wi‑Fi) o "" si no tiene. */
    static String miDireccion() {
        try {
            for (java.net.NetworkInterface n : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (java.net.InetAddress a : java.util.Collections.list(n.getInetAddresses()))
                    if (a instanceof java.net.Inet4Address && a.isSiteLocalAddress())
                        return "http://" + a.getHostAddress() + ":" + PUERTO + "/";
            }
        } catch (Exception ignorado) { }
        return "";
    }

    /** Respuesta HTTP con permisos CORS: la web del móvil puede llamar a la tele. */
    private static void responder(OutputStream out, int codigo, String cuerpo) throws Exception { responder(out, codigo, cuerpo.getBytes(StandardCharsets.UTF_8), "application/json"); }
    private static void responder(OutputStream out, int codigo, byte[] b, String tipo) throws Exception {
        String cab = "HTTP/1.1 " + codigo + " OK\r\n"
                + "Content-Type: " + tipo + "\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
                + "Access-Control-Allow-Headers: Content-Type\r\n"
                + "Access-Control-Allow-Private-Network: true\r\n"
                + "Cache-Control: no-store\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n";
        out.write(cab.getBytes(StandardCharsets.UTF_8));
        out.write(b);
        out.flush();
    }

    /** Pone la app delante y le pasa qué reproducir. */
    private static void abrirEnLaTele(Context c, String clave, double inicio) {
        Intent i = new Intent(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("clave", clave)
                .putExtra("inicio", inicio);
        c.startActivity(i);
    }

    // ------------------------------------------------------------------
    // Anunciarse en la Wi‑Fi para que los móviles encuentren esta tele
    // ------------------------------------------------------------------
    private android.net.nsd.NsdManager.RegistrationListener anuncio;

    @Override
    public void onDestroy() {
        parar = true; if (este == this) este = null;
        try { if (socket != null) socket.close(); } catch (Exception ignorado) { }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}

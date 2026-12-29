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
 *   POST /ver    {"clave": "...", "inicio": 123}   -> abre la app y lo reproduce
 *   POST /lista  {"url": "..."} o el archivo M3U    -> la tele carga esa lista
 *   GET/POST /sync                                  -> punto de encuentro de los perfiles (web/js/datos/sync.js)
 *   POST /mando  {"o": "arriba"} o {"texto": "…"}   -> el móvil como mando (Mando.java)
 *   GET  /hola                                      -> {"nombre": "Tele salón"} (para comprobar)
 *   GET  /relevo?u=enlace                           -> el vídeo, pedido como VLC (para la Samsung)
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
            anuncio = Descubridor.anunciar(this, nombreTele(this), PUERTO);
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

    /** Nombre de la tele (el que se puso en los ajustes de Google TV). */
    static String nombreTele(Context c) {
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
            String cab, rango = null, origen = null, sitio = "", tipo = "", nombreArchivo = "lista.m3u";
            while (!(cab = leerLinea(in)).isEmpty()) {
                String c = cab.toLowerCase();
                if (c.startsWith("content-length:")) largo = Long.parseLong(cab.substring(15).trim());
                if (c.startsWith("origin:")) origen = c.substring(7).trim();
                if (c.startsWith("host:")) sitio = c.substring(5).trim();
                if (c.startsWith("range:")) rango = cab.substring(6).trim();
                if (c.startsWith("content-type:")) tipo = c.substring(13).trim();
                if (c.startsWith("x-nombre:")) nombreArchivo = java.net.URLDecoder.decode(cab.substring(9).trim(), "UTF-8");
            }
            OutputStream out = cliente.getOutputStream();
            if (!origenValido(origen) || !sitioValido(sitio)) { responder(out, 403, "{}"); return; }
            if (metodo.equals("OPTIONS")) { responder(out, 204, ""); return; }   // permiso previo del navegador (CORS)
            // ¿Lo pide un aparato que puede usar esta tele? (Permisos.java). Sin permiso, solo quién es esta tele, la página de mandar la lista, los datos de
            // deportes, que son públicos, y si la cuenta está en uso (hace falta para no cortarse unos a otros), pero no qué se ve
            boolean conCodigo = ruta.startsWith("/lista") && gastar(Permisos.parametro(ruta, "c"));
            if (!conCodigo && !cliente.getInetAddress().isLoopbackAddress() && ruta.matches("/(relevo|sync|lista|mando|ver)\\b.*")) {
                Permisos.Es puede = Permisos.mirar(this, ruta, cliente.getInetAddress().getHostAddress(), metodo.equals("POST") && ruta.matches("/(lista|mando|ver)\\b.*"));
                if (puede != Permisos.Es.SI) { responder(out, puede == Permisos.Es.NO ? 403 : 401, "{\"permiso\":\"" + (puede == Permisos.Es.NO ? "no" : "preguntando") + "\"}"); return; }
            }
            if (largo < 0 || largo > (ruta.startsWith("/lista") ? ListaM3u.MAXIMO : 8_000_000)) { responder(out, 413, "{\"error\":\"demasiado grande\"}"); return; }
            if (ruta.startsWith("/relevo")) {                      // la Samsung pide un vídeo a través de la caja
                Relevo.servir(metodo, ruta, rango, out, String.valueOf(cliente.getInetAddress()));
                return;
            }
            // Punto de encuentro de los perfiles de casa (ver Sync en datos.js)
            if (ruta.startsWith("/sync")) {
                if (metodo.equals("POST")) {
                    String cuerpo = new String(leerTodo(in, largo), StandardCharsets.UTF_8);
                    String r = guardarSync(cuerpo);
                    if (r == null) { responder(out, 409, "{\"conflicto\":true}"); return; }
                    responder(out, 200, r);
                    boolean deFuera = !cliente.getInetAddress().isLoopbackAddress();
                    Runnable aviso = alCambiarPerfiles;
                    if (deFuera && aviso != null) aviso.run();       // la app de esta tele se pone al día ya
                } else responder(out, 200, leerSync());
                return;
            }
            // Página para mandar la lista desde el navegador de cualquier móvil (la tele enseña un QR con esta dirección)
            if (metodo.equals("GET") && (ruta.equals("/") || ruta.startsWith("/subir"))) {
                responderHtml(out, PAGINA_SUBIR.replace("__NOMBRE__", nombreTele(this).replace("<", "")));
                return;
            }
            if (ruta.startsWith("/hola")) {
                responder(out, 200, new JSONObject().put("nombre", nombreTele(this)).toString());
                return;
            }
            // Un móvil manda su lista a esta tele: una dirección (JSON) o el archivo entero
            if (metodo.equals("POST") && ruta.startsWith("/lista")) {
                JSONObject fuente;
                if (tipo.startsWith("application/json")) {
                    JSONObject d = new JSONObject(new String(leerTodo(in, largo), StandardCharsets.UTF_8));
                    if (!d.getString("url").matches("(?i)https?://.*")) { responder(out, 400, "{}"); return; }
                    fuente = new JSONObject().put("tipo", "url").put("url", d.getString("url"));
                } else {
                    ListaM3u.guardar(this, in, largo);
                    fuente = new JSONObject().put("tipo", "archivo").put("nombre", nombreArchivo);
                }
                // (con el código del QR no se pregunta; si no, y ya hay otra lista, la app pregunta antes de cambiarla)
                fuente.put("deQuien", conCodigo ? "" : Permisos.nombre(ruta, cliente.getInetAddress().getHostAddress()));
                responder(out, 200, "{\"ok\":true}");
                abrirConLista(fuente.toString());
                return;
            }
            // Qué se está viendo en cada aparato de casa (para avisar antes de quitarle la conexión)
            if (ruta.startsWith("/viendo")) {
                if (metodo.equals("POST")) {
                    JSONObject d = new JSONObject(new String(leerTodo(in, largo), StandardCharsets.UTF_8));
                    ponerViendo(d.optString("aparato"), d.optString("que"), d.optBoolean("latido"));
                    if (d.has("partido")) marcarPartido(d.optString("aparato"), d.optLong("partido"));
                    responder(out, 200, "{\"ok\":true}");
                } else responder(out, 200, listaViendo(cliente.getInetAddress().isLoopbackAddress() || Permisos.sabe(this, ruta, cliente.getInetAddress().getHostAddress())));
                return;
            }
            // Datos de deportes ya pedidos por algún aparato de casa (para no gastar consultas dos veces)
            if (ruta.startsWith("/deportes")) {
                if (metodo.equals("POST")) {
                    JSONObject d = new JSONObject(new String(leerTodo(in, largo), StandardCharsets.UTF_8));
                    synchronized (DEPORTES) {
                        DEPORTES.put(d.getString("k"), d.toString());
                        while (DEPORTES.size() > 80) DEPORTES.remove(DEPORTES.keySet().iterator().next());
                    }
                    responder(out, 200, "{\"ok\":true}");
                } else {
                    String k = java.net.URLDecoder.decode(ruta.replaceFirst("^/deportes\\?k=", ""), "UTF-8");
                    String v; synchronized (DEPORTES) { v = DEPORTES.get(k); }
                    responder(out, v != null ? 200 : 404, v != null ? v : "{}");
                }
                return;
            }
            // El móvil hace de mando: {"o":"arriba"} o {"texto":"barça"}
            if (metodo.equals("POST") && ruta.startsWith("/mando")) {
                JSONObject d = new JSONObject(new String(leerTodo(in, largo), StandardCharsets.UTF_8));
                boolean ok = true;
                if (d.has("texto")) Mando.escribir(this, d.getString("texto"));
                else ok = Mando.orden(this, d.optString("o"));
                responder(out, ok ? 200 : 400, "{\"ok\":" + ok + "}");
                return;
            }
            if (metodo.equals("POST") && ruta.startsWith("/ver")) {
                JSONObject d = new JSONObject(new String(leerTodo(in, largo), StandardCharsets.UTF_8));
                abrirEnLaTele(d.getString("clave"), d.optDouble("inicio", 0));
                responder(out, 200, "{\"ok\":true}");
                return;
            }
            responder(out, 404, "{}");
        } catch (Exception ignorado) { }
    }

    // --- Qué se ve en cada aparato: { aparato -> {que, t} }. Se olvida a las 4 h (por si no avisó al cerrar).
    /** Datos de deportes que ha pedido algún aparato de casa: nombre → {k, t, datos} (en memoria). */
    private static final java.util.LinkedHashMap<String, String> DEPORTES = new java.util.LinkedHashMap<>();
    private static final java.util.Map<String, JSONObject> viendo = new java.util.HashMap<>();

    /** que = "" para decir que ya no ve nada. */
    static synchronized void ponerViendo(String aparato, String que) { ponerViendo(aparato, que, false); }

    /** latido: ese aparato lo repite cada minuto mientras ve algo; si deja de llegar 3 min, se olvida
     *  (se apagó, se colgó o perdió la Wi‑Fi sin avisar). Los que no lo repiten se olvidan a las 4 h. */
    static synchronized void ponerViendo(String aparato, String que, boolean latido) {
        if (aparato == null || aparato.isEmpty()) return;
        if (que == null || que.isEmpty()) {
            if (viendo.remove(aparato) != null) soltados.put(aparato, System.currentTimeMillis());
            return;
        }
        if (viendo.size() > 20 && !viendo.containsKey(aparato)) return;
        soltados.remove(aparato);
        try { viendo.put(aparato, new JSONObject().put("aparato", aparato).put("que", que).put("t", System.currentTimeMillis()).put("latido", latido)); }
        catch (Exception ignorado) { }
    }

    /** Qué partido (id de ESPN) se ve en ese aparato: los móviles no avisan de sus goles. */
    static synchronized void marcarPartido(String aparato, long partido) {
        if (aparato == null || aparato.isEmpty()) return;
        // Aparte de "viendo": un partido en abierto (gratis) no ocupa la cuenta pero sí se está viendo
        if (partidos.size() > 20 && !partidos.containsKey(aparato)) return;
        if (partido > 0) partidos.put(aparato, new long[]{partido, System.currentTimeMillis()}); else partidos.remove(aparato);
    }
    private static final java.util.Map<String, long[]> partidos = new java.util.HashMap<>();
    /** Quién dejó de ver algo hace poco: el proveedor tarda un rato en soltar esa conexión. */
    private static final java.util.Map<String, Long> soltados = new java.util.HashMap<>();

    private static synchronized String listaViendo(boolean todo) {
        long ahoraMs = System.currentTimeMillis(), limite = ahoraMs - 4 * 3600_000L, limiteLatido = ahoraMs - 3 * 60_000L;
        org.json.JSONArray l = new org.json.JSONArray();
        java.util.Iterator<JSONObject> it = viendo.values().iterator();
        java.util.Set<String> conPartido = new java.util.HashSet<>();
        while (it.hasNext()) {
            JSONObject v = it.next();
            if (v.optLong("t") < (v.optBoolean("latido") ? limiteLatido : limite)) {
                it.remove(); soltados.put(v.optString("aparato"), ahoraMs); continue;
            }
            long[] p = partidos.get(v.optString("aparato"));
            JSONObject copia;
            try { copia = new JSONObject(v.toString()); copia.put("edad", ahoraMs - v.optLong("t")); if (!todo) copia.put("que", "un vídeo"); if (p != null) { copia.put("partido", p[0]); conPartido.add(v.optString("aparato")); } }
            catch (Exception e) { copia = v; }
            l.put(copia);
        }
        // Los que ven un partido sin usar la cuenta (canal en abierto): que = ""
        java.util.Iterator<java.util.Map.Entry<String, long[]>> ip = partidos.entrySet().iterator();
        while (ip.hasNext()) {
            java.util.Map.Entry<String, long[]> e = ip.next();
            if (e.getValue()[1] < limite) { ip.remove(); continue; }
            if (conPartido.contains(e.getKey())) continue;
            Long solto = soltados.get(e.getKey());                // (si antes lo veía con la cuenta: el proveedor aún puede contarla)
            try { l.put(new JSONObject().put("aparato", e.getKey()).put("que", "").put("partido", e.getValue()[0]).putOpt("hace", solto == null ? null : ahoraMs - solto)); } catch (Exception ignorado) { }
        }
        // Los que acaban de dejar de ver algo (5 min): "hace" = milisegundos desde entonces
        long ahora = System.currentTimeMillis();
        java.util.Iterator<java.util.Map.Entry<String, Long>> is = soltados.entrySet().iterator();
        while (is.hasNext()) {
            java.util.Map.Entry<String, Long> e = is.next();
            if (ahora - e.getValue() > 5 * 60_000L) { is.remove(); continue; }
            if (partidos.containsKey(e.getKey())) continue;
            try { l.put(new JSONObject().put("aparato", e.getKey()).put("que", "").put("hace", ahora - e.getValue())); } catch (Exception ignorado) { }
        }
        return l.toString();
    }

    /** La app de esta tele, si está abierta, se apunta aquí para enterarse de cambios de otros aparatos. */
    static volatile Runnable alCambiarPerfiles;
    private static final Object CERROJO_SYNC = new Object();

    private java.io.File archivoSync() { return new java.io.File(getFilesDir(), "sync.json"); }

    private String leerSync() {
        synchronized (CERROJO_SYNC) {
            try {
                java.io.File f = archivoSync();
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
    private String guardarSync(String cuerpo) throws Exception {
        synchronized (CERROJO_SYNC) {
            JSONObject pedido = new JSONObject(cuerpo);
            int actual = new JSONObject(leerSync()).optInt("v", 0);
            if (pedido.optInt("base", 0) != actual) return null;
            JSONObject nuevo = new JSONObject().put("v", actual + 1).put("datos", pedido.getJSONObject("datos"));
            java.io.File tmp = new java.io.File(getFilesDir(), "sync.tmp");
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(tmp)) { o.write(nuevo.toString().getBytes(StandardCharsets.UTF_8)); }
            if (!tmp.renameTo(archivoSync())) throw new Exception("no se pudo guardar");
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

    /** El código que lleva el QR. Vale una vez, y mientras no se use es siempre el mismo. */
    private static String codigo;
    static synchronized String codigo() {
        if (codigo == null) { byte[] b = new byte[8]; new java.security.SecureRandom().nextBytes(b); StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); codigo = s.toString(); }
        return codigo;
    }
    private static synchronized boolean gastar(String c) { if (codigo == null || !codigo.equals(c)) return false; codigo = null; return true; }

    private static String leerLinea(InputStream in) throws Exception {
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) >= 0 && c != '\n'; ) { if (c != '\r') b.append((char) c); if (b.length() > 32_768) throw new Exception("línea demasiado larga"); }
        return new String(b.toString().getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
    }

    private static byte[] leerTodo(InputStream in, long largo) throws Exception {
        byte[] b = new byte[(int) Math.min(largo, 8_000_000)];
        int leidos = 0;
        while (leidos < b.length) { int n = in.read(b, leidos, b.length - leidos); if (n < 0) break; leidos += n; }
        return java.util.Arrays.copyOf(b, leidos);
    }

    /** Pone la app delante para que cargue la lista que ha llegado. */
    private void abrirConLista(String fuente) {
        startActivity(new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("lista", fuente));
    }

    private static void responderHtml(OutputStream out, String html) throws Exception {
        byte[] b = html.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n"
                + "Content-Length: " + b.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(b);
        out.flush();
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

    private static final String PAGINA_SUBIR = "<!DOCTYPE html><html lang=\"es\"><head><meta charset=\"utf-8\">\n"
        + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Mandar la lista a la tele</title>\n"
        + "<style>\n"
        + " body{margin:0;font-family:system-ui,sans-serif;background:#0b0d12;color:#eceef2;padding:24px 18px;max-width:520px;margin:auto}\n"
        + " h1{font-size:22px;margin:0 0 6px} p{color:#8b91a0;font-size:14px;line-height:1.5}\n"
        + " section{background:#15171d;border:1px solid #262a34;border-radius:14px;padding:16px;margin:16px 0}\n"
        + " h2{font-size:16px;margin:0 0 10px} input[type=url]{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #262a34;background:#1c1f27;color:inherit;font-size:15px}\n"
        + " button,label.b{display:inline-block;margin-top:10px;padding:12px 18px;border-radius:10px;border:0;background:#e5484d;color:#fff;font-size:15px;font-weight:600}\n"
        + " #estado{margin-top:14px;font-weight:600} .ok{color:#30a46c} .mal{color:#ff6b6f}\n"
        + "</style></head><body>\n"
        + "<h1>Mandar tu lista a «__NOMBRE__»</h1>\n"
        + "<p>Se carga en la tele al momento. Solo funciona en la misma Wi‑Fi.</p>\n"
        + "<section><h2>Con una dirección (URL)</h2>\n"
        + " <input id=\"url\" type=\"url\" placeholder=\"http://servidor:8080/get.php?username=…\">\n"
        + " <button id=\"mandar-url\">Mandar</button></section>\n"
        + "<section><h2>Con un archivo .m3u</h2>\n"
        + " <label class=\"b\">Elegir archivo<input id=\"archivo\" type=\"file\" accept=\".m3u,.m3u8,*/*\" hidden></label></section>\n"
        + "<div id=\"estado\"></div>\n"
        + "<script>\n"
        + " const estado=(t,c)=>{const e=document.getElementById('estado');e.textContent=t;e.className=c||''};\n"
        + " let v=0;const mandar=o=>fetch('/lista'+location.search,o).then(r=>{if(r.status==401&&v++<40){estado('Acéptalo en la tele con su mando');return setTimeout(()=>mandar(o),1500)}\n"
        + "  v=0;r.ok?estado('✓ Lista mandada. Mira la tele.','ok'):estado('La tele no ha aceptado la lista','mal')}).catch(()=>estado('La tele no responde','mal'));\n"
        + " document.getElementById('mandar-url').onclick=()=>{const u=document.getElementById('url').value.trim();\n"
        + "  if(!/^https?:\\/\\//i.test(u))return estado('La dirección tiene que empezar por http:// o https://','mal');\n"
        + "  estado('Mandando…');mandar({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:u})})};\n"
        + " document.getElementById('archivo').onchange=e=>{const a=e.target.files[0];if(!a)return;estado('Mandando '+a.name+'…');\n"
        + "  mandar({method:'POST',headers:{'Content-Type':'text/plain','X-Nombre':encodeURIComponent(a.name)},body:a})};\n"
        + "</script></body></html>";

    /** Respuesta HTTP con permisos CORS: la web del móvil puede llamar a la tele. */
    private static void responder(OutputStream out, int codigo, String cuerpo) throws Exception {
        byte[] b = cuerpo.getBytes(StandardCharsets.UTF_8);
        String cab = "HTTP/1.1 " + codigo + " OK\r\n"
                + "Content-Type: application/json\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
                + "Access-Control-Allow-Headers: Content-Type, X-Nombre\r\n"
                + "Access-Control-Allow-Private-Network: true\r\n"
                + "Content-Length: " + b.length + "\r\nConnection: close\r\n\r\n";
        out.write(cab.getBytes(StandardCharsets.UTF_8));
        out.write(b);
        out.flush();
    }

    /** Pone la app delante y le pasa qué reproducir. */
    private void abrirEnLaTele(String clave, double inicio) {
        Intent i = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("clave", clave)
                .putExtra("inicio", inicio);
        startActivity(i);
    }

    // ------------------------------------------------------------------
    // Anunciarse en la Wi‑Fi para que los móviles encuentren esta tele
    // ------------------------------------------------------------------
    private android.net.nsd.NsdManager.RegistrationListener anuncio;

    @Override
    public void onDestroy() {
        parar = true;
        try { if (socket != null) socket.close(); } catch (Exception ignorado) { }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}

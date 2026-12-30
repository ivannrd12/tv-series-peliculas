package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Los aparatos de casa conectados con este, y hablar con ellos cifrado. Lo mismo, y explicado, en escritorio/nativo/hogar.js.
 *
 * Lo guardado: { id, nombre, aparatos: { id: { nombre, papel: "tele" | "pc" | "movil", clave, por?, suya?, no?, t } }, fuera: { id: t }, quitados: { id: [ids] } }
 * (La parte de quien recibe, contestar y enseñar el número, está en Puerta.java. Sin nada de Android: se prueba en el PC, HogarTest.java.)
 */
final class Hogar {
    interface Almacen { String leer(); void guardar(String t); }
    static final class Respuesta { final int codigo; final byte[] cuerpo; Respuesta(int c, byte[] b) { codigo = c; cuerpo = b; } String texto() { return new String(cuerpo, StandardCharsets.UTF_8); } }
    static final int VIEJA = 426, SIN_CONECTAR = 401, OTRA_SESION = 440;

    final String papel, id;
    private final Almacen almacen;
    private final String deFabrica;
    private final JSONObject yo;

    /** deFabrica: cómo se llama este aparato mientras no se le ponga otro nombre. */
    Hogar(Almacen a, String papel, String deFabrica) {
        almacen = a; this.papel = papel; this.deFabrica = deFabrica;
        JSONObject o = null;
        try { String s = a.leer(); if (s != null) o = new JSONObject(s); } catch (Exception ignorado) { }
        if (o == null || !o.optString("id").matches("[0-9a-f]{16}")) o = new JSONObject();
        yo = o;
        try {
            if (!yo.has("id")) yo.put("id", Cifra.azar(8));
            for (String k : new String[]{"aparatos", "fuera", "quitados"}) if (yo.optJSONObject(k) == null) yo.put(k, new JSONObject());
        } catch (Exception e) { throw new IllegalStateException(e); }
        id = yo.optString("id");
        guardar();
    }
    private void guardar() { almacen.guardar(yo.toString()); }

    static String limpio(String n) { String t = (n == null ? "" : n).replaceAll("[\\p{Cntrl}<>]", "").replaceAll("\\s+", " ").trim(); return t.substring(0, Math.min(40, t.length())); }
    synchronized String nombre() { String n = yo.optString("nombre"); return n.isEmpty() ? limpio(deFabrica) : n; }
    synchronized void ponerNombre(String n) { try { yo.put("nombre", limpio(n)); } catch (Exception ignorado) { } guardar(); }

    private JSONObject aparatos() { return yo.optJSONObject("aparatos"); }
    synchronized JSONObject de(String x) { return x == null ? null : aparatos().optJSONObject(x); }
    synchronized String nombreDe(String x) { JSONObject o = de(x); return o == null ? "" : o.optString("nombre"); }
    synchronized String claveDe(String x) { JSONObject o = de(x); return o == null ? null : o.optString("clave", null); }
    synchronized String lista() {
        JSONArray l = new JSONArray();
        for (Iterator<String> it = aparatos().keys(); it.hasNext(); ) try {
            String k = it.next(); JSONObject x = de(k);
            l.put(new JSONObject().put("id", k).put("nombre", x.optString("nombre")).put("papel", x.optString("papel")).put("por", nombreDe(x.optString("por"))).put("t", x.optLong("t")).putOpt("no", x.optBoolean("no") ? true : null));
        } catch (Exception ignorado) { }
        return l.toString();
    }
    /** Conectado con el número: clave nueva, y se olvida todo lo de antes. */
    synchronized void conectado(String x, String nombre, String papel, String clave) { escribir(x, nombre, papel, clave, null); }
    synchronized void presentado(String x, String nombre, String papel, String clave, String por) { escribir(x, nombre, papel, clave, por); }
    private void escribir(String x, String nombre, String papel, String clave, String por) {
        try {
            JSONObject o = new JSONObject().put("nombre", limpio(nombre).isEmpty() ? "Un aparato" : limpio(nombre)).put("papel", papel).put("clave", clave).put("t", System.currentTimeMillis()).putOpt("por", por);
            aparatos().put(x, o); yo.optJSONObject("fuera").remove(x);
        } catch (Exception ignorado) { }
        guardar(); soltar(x);
    }
    synchronized void cambiar(String x, String campo, Object v) { JSONObject o = de(x); if (o == null) return; try { if (v == null) o.remove(campo); else o.put(campo, v); } catch (Exception ignorado) { } guardar(); }
    /** Fuera, y que no vuelva a entrar porque otro lo presente. */
    synchronized void olvidar(String x) {
        aparatos().remove(x);
        try {
            JSONObject f = yo.optJSONObject("fuera"); f.put(x, System.currentTimeMillis());
            while (f.length() > 100) { String viejo = null; for (Iterator<String> it = f.keys(); it.hasNext(); ) { String k = it.next(); if (viejo == null || f.optLong(k) < f.optLong(viejo)) viejo = k; } f.remove(viejo); }
        } catch (Exception ignorado) { }
        guardar(); soltar(x);
    }
    private void sinMas(String x) { aparatos().remove(x); guardar(); soltar(x); }
    /** ¿Lo han quitado, aquí o en la tele que lo presentaba? Entonces no vale que lo presente nadie. */
    synchronized boolean estaFuera(String x, String por) {
        if (yo.optJSONObject("fuera").has(x)) return true;
        JSONArray l = yo.optJSONObject("quitados").optJSONArray(por);
        for (int i = 0; l != null && i < l.length(); i++) if (x.equals(l.optString(i))) return true;
        return false;
    }
    /** Lo que se le cuenta a «para»: los demás de casa que reciben cosas, con la clave para que hablen entre ellos, y los que ya no son de fiar. */
    synchronized JSONObject conocidos(String para) throws Exception {
        JSONArray l = new JSONArray(), f = new JSONArray();
        for (Iterator<String> it = aparatos().keys(); it.hasNext(); ) {
            String k = it.next(); JSONObject x = de(k);
            if (!k.equals(para) && !"movil".equals(x.optString("papel"))) l.put(new JSONObject().put("id", k).put("nombre", x.optString("nombre")).put("papel", x.optString("papel")).put("k", Cifra.presentar(x.getString("clave"), id, para, k)));
        }
        for (Iterator<String> it = yo.optJSONObject("fuera").keys(); it.hasNext(); ) f.put(it.next());
        return new JSONObject().put("aparatos", l).put("fuera", f);
    }

    // ------------------------------------------------------------------ pedir algo a otro
    private static final class Sesion { String id, sid; byte[] c, s; long n; }
    private final Map<String, Sesion> sesiones = new HashMap<>();            // base → sesión
    private final Map<String, Object> cerrojos = new HashMap<>();
    private void soltar(String x) { synchronized (sesiones) { sesiones.values().removeIf(s -> s.id.equals(x)); } }

    /** Una petición por la red de casa. */
    static Respuesta traer(String url, byte[] cuerpo, int ms) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(java.net.Proxy.NO_PROXY);
        try {
            c.setConnectTimeout(ms); c.setReadTimeout(ms); c.setUseCaches(false);
            if (cuerpo != null) { c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/octet-stream"); c.getOutputStream().write(cuerpo); }
            int n = c.getResponseCode();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            try (InputStream in = n >= 400 ? c.getErrorStream() : c.getInputStream()) { byte[] b = new byte[16 * 1024]; for (int k; in != null && (k = in.read(b)) > 0; ) { o.write(b, 0, k); if (o.size() > 24_000_000) throw new Exception("demasiado grande"); } }
            return new Respuesta(n, o.toByteArray());
        } finally { c.disconnect(); }
    }
    private static JSONObject json(Respuesta r) { try { return new JSONObject(r.texto()); } catch (Exception e) { return new JSONObject(); } }
    private static final class No extends Exception { final int codigo; No(int c) { super("HTTP " + c); codigo = c; } }

    private Sesion sesion(String base, int ms) throws Exception {
        Object cerrojo; synchronized (sesiones) { Sesion s = sesiones.get(base); if (s != null) return s; cerrojo = cerrojos.computeIfAbsent(base, k -> new Object()); }
        synchronized (cerrojo) {
            synchronized (sesiones) { Sesion s = sesiones.get(base); if (s != null) return s; }
            String suyo = json(traer(base + "/hola", null, ms)).optString("id");
            if (!suyo.matches("[0-9a-f]{16}")) throw new No(VIEJA);
            JSONObject x = de(suyo); if (x == null) throw new No(SIN_CONECTAR);
            String clave = x.getString("clave"), a = Cifra.azar(16);
            Respuesta r = traer(base + "/sesion", Cifra.utf(new JSONObject().put("de", id).put("a", a).put("llamo", Cifra.llamo(clave, id, suyo, a)).putOpt("por", x.opt("por")).toString()), ms);
            if (r.codigo == SIN_CONECTAR) { if (x.has("por")) sinMas(suyo); else if (!x.optBoolean("no")) cambiar(suyo, "no", true); }
            if (r.codigo != 200) throw new No(r.codigo);
            JSONObject d = json(r); String b = d.optString("b"), sid = d.optString("s");
            if (!b.matches("[0-9a-f]{32}") || !sid.matches("[0-9a-f]{32}")) throw new No(502);
            Sesion s = new Sesion(); s.id = suyo; s.sid = sid; s.c = Cifra.sesion(clave, a, b, id, suyo, sid, "c"); s.s = Cifra.sesion(clave, a, b, id, suyo, sid, "s");
            synchronized (sesiones) { sesiones.put(base, s); }
            return s;
        }
    }

    /** Lo que se le pide a «base» (http://192.168.1.20:8738). Con cuerpo es POST. Si no contesta, lanza un error; si no están conectados, 401. */
    Respuesta pedir(String base, String ruta, byte[] cuerpo, int ms) throws Exception {
        for (int vez = 0; ; vez++) {
            Sesion s; try { s = sesion(base, ms); } catch (No e) { return new Respuesta(e.codigo, new byte[0]); }
            long n; synchronized (s) { n = ++s.n; }
            byte[] va = Cifra.cerrar(s.c, n, s.sid, Cifra.juntar(new JSONObject().put("m", cuerpo == null ? "GET" : "POST").put("r", ruta).put("n", nombre()).put("p", papel), cuerpo));
            Respuesta r = traer(base + "/c?s=" + s.sid, va, ms);
            if (r.codigo != 200) {                                   // 440: allí se ha cerrado la app y ha olvidado la sesión; se abre otra
                synchronized (sesiones) { sesiones.remove(base, s); }
                if (r.codigo == OTRA_SESION && vez == 0) continue;
                return new Respuesta(r.codigo, new byte[0]);
            }
            byte[] claro = Cifra.abrir(s.s, s.sid, r.cuerpo);
            if (Cifra.numeroDe(r.cuerpo) != n) throw new Exception("respuesta cambiada");
            Cifra.Partes p = new Cifra.Partes(claro);
            JSONObject x = de(s.id);
            if (x != null && x.has("no")) cambiar(s.id, "no", null);
            String suNombre = limpio(p.cabecera.optString("nombre"));
            if (x != null && !suNombre.isEmpty() && !suNombre.equals(x.optString("nombre"))) cambiar(s.id, "nombre", suNombre);
            return new Respuesta(p.cabecera.optInt("c", 500), p.cuerpo);
        }
    }

    /** A quién conoce esa tele o ese ordenador: así se habla con los demás de casa sin otro número. */
    void presentarse(String base) throws Exception {
        Respuesta r = pedir(base, "/casa", null, 5000); if (r.codigo != 200) return;
        String por; synchronized (sesiones) { Sesion s = sesiones.get(base); if (s == null) return; por = s.id; }
        JSONObject d = new JSONObject(r.texto()); JSONArray l = d.optJSONArray("aparatos"), f = d.optJSONArray("fuera");
        synchronized (this) {
            JSONArray fuera = new JSONArray(); for (int i = 0; f != null && i < f.length() && i < 100; i++) if (f.optString(i).matches("[0-9a-f]{16}")) fuera.put(f.optString(i));
            JSONObject q = yo.optJSONObject("quitados");
            if (!fuera.toString().equals(String.valueOf(q.optJSONArray(por)))) { q.put(por, fuera); guardar(); }
            for (int i = 0; i < fuera.length(); i++) { JSONObject x = de(fuera.optString(i)); if (x != null && por.equals(x.optString("por"))) sinMas(fuera.optString(i)); }
            for (int i = 0; l != null && i < l.length(); i++) {
                JSONObject x = l.optJSONObject(i); if (x == null) continue; String k = x.optString("id");
                if (k.matches("[0-9a-f]{16}") && !k.equals(id) && x.optString("k").matches("[0-9a-f]{64}") && de(k) == null && !estaFuera(k, por)) presentado(k, x.optString("nombre"), "tele".equals(x.optString("papel")) ? "tele" : "pc", x.optString("k"), por);
            }
        }
    }

    // ------------------------------------------------------------------ conectar (el que escribe el número). En un hilo aparte.
    private static final class Enlace { String base, p, id, nombre, papel, pub, pubS; byte[] compartido; }
    private volatile Enlace enlace;

    /** avisar recibe { base, paso, nombre? }: "numero" (allí ya sale: hay que escribirlo) · "hecho" · "mal" (no era ese) · "espera" (demasiados intentos) · "vieja" (allí hay una versión anterior) · "no" (no contesta). */
    void enlazar(String base, Consumer<JSONObject> avisar) {
        dejar();
        Enlace e = new Enlace(); e.base = base; enlace = e;
        try {
            KeyPair mia = Cifra.par(); e.pub = Cifra.publica(mia);
            Respuesta r = traer(base + "/enlazar", Cifra.utf(new JSONObject().put("paso", 1).put("de", id).put("nombre", nombre()).put("papel", papel).put("pub", e.pub).toString()), 6000);
            if (enlace != e) return;
            if (r.codigo != 200) { decir(e, avisar, r.codigo == 404 || r.codigo == 403 ? "vieja" : r.codigo == 429 ? "espera" : "no"); return; }
            JSONObject d = json(r);
            e.id = d.getString("id"); e.nombre = limpio(d.optString("nombre")); e.papel = "tele".equals(d.optString("papel")) ? "tele" : "pc"; e.pubS = d.getString("pub");
            e.compartido = Cifra.secreto(mia.getPrivate(), e.pubS); e.p = d.getString("p");
            if (!e.id.matches("[0-9a-f]{16}")) throw new Exception("id");
            decir(e, avisar, "numero");
        } catch (Exception x) { decir(e, avisar, "no"); }
    }
    void numero(String texto, Consumer<JSONObject> avisar) {
        Enlace e = enlace; String cifras = texto.replaceAll("\\D", "");
        if (e == null || e.p == null || cifras.length() != 6) return;
        try {
            List<String> azares = new ArrayList<>();
            for (int i = 1; i <= 6; i++) {
                char c = cifras.charAt(i - 1); String n = Cifra.azar(16);
                String suyo = mandar(e, new JSONObject().put("paso", 2).put("i", i).put("sobre", Cifra.sobre(n, "c", i, c, e.pub, e.pubS))).optString("sobre");
                String abre = mandar(e, new JSONObject().put("paso", 3).put("i", i).put("abre", n)).optString("abre");
                if (!abre.matches("[0-9a-f]{32}") || !Cifra.iguales(suyo, Cifra.sobre(abre, "s", i, c, e.pub, e.pubS))) throw new No(SIN_CONECTAR);
                azares.add(n); azares.add(abre);
            }
            String clave = Cifra.deEnlace(e.compartido, azares, id, e.id, e.pub, e.pubS);
            if (!Cifra.iguales(mandar(e, new JSONObject().put("paso", 4).put("confirmo", Cifra.confirmo(clave, "c"))).optString("confirmo"), Cifra.confirmo(clave, "s"))) throw new No(SIN_CONECTAR);
            synchronized (sesiones) { sesiones.remove(e.base); }
            conectado(e.id, e.nombre, e.papel, clave);
            try { presentarse(e.base); } catch (Exception ignorado) { }
            decir(e, avisar, "hecho");
        } catch (Exception x) { decir(e, avisar, x instanceof No && ((No) x).codigo == SIN_CONECTAR ? "mal" : "no"); }
    }
    private static JSONObject mandar(Enlace e, JSONObject o) throws Exception { Respuesta r = traer(e.base + "/enlazar", Cifra.utf(o.put("p", e.p).toString()), 6000); if (r.codigo != 200) throw new No(r.codigo); return json(r); }
    private void decir(Enlace e, Consumer<JSONObject> avisar, String paso) {
        if (enlace != e) return;
        if (!paso.equals("numero")) enlace = null;
        try { avisar.accept(new JSONObject().put("base", e.base).put("paso", paso).putOpt("nombre", e.nombre).putOpt("id", e.id)); } catch (Exception ignorado) { }
    }
    void dejar() {
        Enlace e = enlace; enlace = null;
        if (e != null && e.p != null) new Thread(() -> { try { mandar(e, new JSONObject().put("paso", 0)); } catch (Exception ignorado) { } }).start();
    }
}

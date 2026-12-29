package es.ivan.tvsp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLDecoder;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Qué aparatos de casa pueden usar esta tele (mandarle vídeos o una lista, hacer de mando, leer los perfiles…). Lo mismo que nativo/permisos.js.
 *
 * Estar en la misma Wi‑Fi no basta: la primera vez que llega uno, sale la pregunta en la pantalla y se acepta con el mando, una sola vez.
 * Cada aparato lleva una clave suya, al azar (?t=…&n=su nombre). Los que tienen una versión anterior de la app, que no la llevan, y las
 * páginas abiertas en un navegador, valen por su dirección (ip:192.168.1.34).
 */
final class Permisos {
    private Permisos() { }
    enum Es { SI, NO, PREGUNTANDO }

    /** Los que esperan respuesta: clave → nombre. Los que han pulsado algo (mandar un vídeo, el mando…) se preguntan ya; los demás (sincronizar), sin tapar lo que se esté viendo. */
    private static final Map<String, String> esperan = new LinkedHashMap<>();
    private static final java.util.Set<String> ya = new java.util.HashSet<>();
    private static boolean preguntando;

    static String parametro(String ruta, String cual) {
        int q = ruta.indexOf('?');
        if (q >= 0) for (String p : ruta.substring(q + 1).split("&")) if (p.startsWith(cual + "=")) try { return URLDecoder.decode(p.substring(cual.length() + 1), "UTF-8"); } catch (Exception e) { return ""; }
        return "";
    }
    /** Quién es: su clave, o su dirección si no la trae. */
    static String clave(String ruta, String ip) { String t = parametro(ruta, "t"); return t.matches("[0-9a-f]{32}") ? t : "ip:" + ip; }
    static String nombre(String ruta, String ip) {
        String n = parametro(ruta, "n").replaceAll("[\\p{Cntrl}<>]", "").trim();
        return n.isEmpty() || clave(ruta, ip).startsWith("ip:") ? "Un aparato sin identificar (" + ip + ")" : n.substring(0, Math.min(40, n.length()));
    }

    /** ¿Puede? Si aún no se sabe, se pregunta en la pantalla. traer: lo ha pedido alguien pulsando algo, así que la app se pone delante. */
    static Es mirar(Context c, String ruta, String ip, boolean traer) {
        String k = clave(ruta, ip);
        JSONObject p = de(c, k);
        if (p != null) return p.optBoolean("si") ? Es.SI : Es.NO;
        synchronized (esperan) { if (esperan.size() < 6 || esperan.containsKey(k)) { esperan.put(k, nombre(ruta, ip)); if (traer) ya.add(k); } }
        if (traer && Mando.delante() == null) Mando.abrirApp(c);
        new Handler(Looper.getMainLooper()).post(Permisos::preguntar);
        return Es.PREGUNTANDO;
    }

    /** ¿Lo tiene ya? Sin preguntar nada. */
    static boolean sabe(Context c, String ruta, String ip) { JSONObject p = de(c, clave(ruta, ip)); return p != null && p.optBoolean("si"); }

    /** Sale en la pantalla de la app que esté delante; si no hay ninguna, en cuanto se abra. */
    static void preguntar() {
        Activity a = Mando.delante();
        if (a == null || a.isFinishing() || preguntando) return;
        String k, n;
        synchronized (esperan) {
            String cual = null;
            for (String x : esperan.keySet()) if (ya.contains(x) || !(a instanceof ReproductorActivity)) { cual = x; break; }
            if (cual == null) return;
            k = cual; n = esperan.get(cual);
        }
        preguntando = true;
        boolean[] dicho = {false};
        AlertDialog d = Mando.ventana(new AlertDialog.Builder(a).setTitle("¿Dejas que «" + n + "» use esta tele?")
                .setMessage("Podrá mandarle vídeos, usarse de mando y sincronizar los perfiles. Acepta solo si es de tu casa. Se puede cambiar en Ajustes → Aparatos con permiso.")
                .setPositiveButton("Permitir", (x, i) -> { dicho[0] = true; poner(a, k, n, true); })
                .setNegativeButton("No", (x, i) -> { dicho[0] = true; poner(a, k, n, false); })
                .setOnDismissListener(x -> {
                    preguntando = false;
                    synchronized (esperan) { esperan.remove(k); ya.remove(k); }          // (con Atrás no se dice nada: volverá a preguntar cuando lo pida otra vez)
                    preguntar();
                }).show());
        d.getButton(AlertDialog.BUTTON_POSITIVE).requestFocus();
    }

    // ------------------------------------------------------------------ lo guardado: { clave: { n: nombre, si, t } }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("permisos", Context.MODE_PRIVATE); }
    private static JSONObject de(Context c, String k) { try { String s = prefs(c).getString(k, null); return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; } }
    static void poner(Context c, String k, String n, boolean si) {
        try { prefs(c).edit().putString(k, new JSONObject().put("n", n).put("si", si).put("t", System.currentTimeMillis()).toString()).apply(); } catch (Exception ignorado) { }
    }
    static void quitar(Context c, String k) { prefs(c).edit().remove(k).apply(); }
    static String lista(Context c) {
        JSONArray l = new JSONArray();
        for (String k : prefs(c).getAll().keySet()) { JSONObject x = de(c, k); try { if (x != null) l.put(x.put("k", k)); } catch (Exception ignorado) { } }
        return l.toString();
    }
}

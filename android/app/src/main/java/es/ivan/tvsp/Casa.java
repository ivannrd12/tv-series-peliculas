package es.ivan.tvsp;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/**
 * Hablar con las teles y los ordenadores de casa: el Hogar de esta app (Hogar.java) con lo que pone Android. Solo hacen caso a los aparatos conectados, y todo va cifrado.
 */
final class Casa {
    private Casa() { }

    private static Hogar hogar;
    static synchronized Hogar hogar(Context c) {
        if (hogar == null) {
            SharedPreferences p = c.getApplicationContext().getSharedPreferences("hogar", Context.MODE_PRIVATE);
            hogar = new Hogar(new Hogar.Almacen() {
                @Override public String leer() { return p.getString("hogar", null); }
                @Override public void guardar(String t) { p.edit().putString("hogar", t).apply(); }
            }, esTele(c) ? "tele" : "movil", ReceptorService.nombreDelSistema(c));
        }
        return hogar;
    }
    static boolean esTele(Context c) { return ((UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE)).getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION; }

    /** Lo que se le pide a uno de casa, o a esta misma tele (127.0.0.1: no sale de la app). */
    static Hogar.Respuesta pedir(Context c, String base, String ruta, byte[] cuerpo, int ms) throws Exception {
        if (!base.startsWith("http://127.0.0.1:")) return hogar(c).pedir(base, ruta, cuerpo, ms);
        Puerta.Peticion p = new Puerta.Peticion(); p.metodo = cuerpo == null ? "GET" : "POST"; p.ruta = ruta; p.cuerpo = cuerpo == null ? new byte[0] : cuerpo;
        return ReceptorService.hacer(c.getApplicationContext(), p);
    }

    /** Decir en todos qué se ve aquí («que» vacío: nada). En su hilo. sigue: si deja de ser verdad mientras se manda, no se dice más. */
    static void decir(Context c, JSONArray puntos, String que) { decir(c, puntos, que, () -> true); }
    static void decir(Context c, JSONArray puntos, String que, java.util.function.BooleanSupplier sigue) {
        if (puntos == null || puntos.length() == 0) return;
        Context app = c.getApplicationContext();
        new Thread(() -> {
            for (int i = 0; i < puntos.length() && sigue.getAsBoolean(); i++) try { mandar(app, puntos.getString(i), "/viendo", new JSONObject().put("que", que).put("latido", true), 2000); } catch (Exception ignorado) { }
        }, "casa").start();
    }

    /** Manda un JSON y devuelve lo que contesta (200, 401: no están conectados…). */
    static int mandar(Context c, String base, String ruta, JSONObject d, int ms) throws Exception { return pedir(c, base, ruta, d.toString().getBytes(StandardCharsets.UTF_8), ms).codigo; }

    /** Qué se ve en casa, según el primero que conteste, o null (Viendo.java). */
    static JSONArray viendo(Context c, JSONArray puntos, int ms) {
        for (int i = 0; puntos != null && i < puntos.length(); i++) try { Hogar.Respuesta r = pedir(c, puntos.getString(i), "/viendo", null, ms); if (r.codigo == 200) return new JSONArray(r.texto()); } catch (Exception ignorado) { }
        return null;
    }
}

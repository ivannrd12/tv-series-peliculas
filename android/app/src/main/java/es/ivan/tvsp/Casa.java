package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Hablar con las teles y los ordenadores de casa. «firma» dice quién es este aparato (la da la web, Teles.firma): sin ella no hacen caso.
 */
final class Casa {
    private Casa() { }

    static String dir(String base, String ruta, String firma) { return base + ruta + (firma == null || firma.isEmpty() ? "" : "?" + firma); }

    /** Decir en todos qué se ve aquí («que» vacío: nada). En su hilo. sigue: si deja de ser verdad mientras se manda, no se dice más. */
    static void decir(JSONArray puntos, String aparato, String firma, String que) { decir(puntos, aparato, firma, que, () -> true); }
    static void decir(JSONArray puntos, String aparato, String firma, String que, java.util.function.BooleanSupplier sigue) {
        if (puntos == null || puntos.length() == 0) return;
        new Thread(() -> {
            for (int i = 0; i < puntos.length() && sigue.getAsBoolean(); i++) try {
                mandar(dir(puntos.getString(i), "/viendo", firma), new JSONObject().put("aparato", aparato).put("que", que).put("latido", true), 1500);
            } catch (Exception ignorado) { }
        }, "casa").start();
    }

    /** Manda un JSON y devuelve lo que contesta (200, 401…). */
    static int mandar(String url, JSONObject d, int ms) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(ms); c.setReadTimeout(ms); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.getOutputStream().write(d.toString().getBytes(StandardCharsets.UTF_8));
            return c.getResponseCode();
        } finally { c.disconnect(); }
    }
}

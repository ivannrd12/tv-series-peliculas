package es.ivan.tvsp;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * Grabaciones programadas (solo en el móvil).
 *
 * Cada grabación: {id, titulo, canal, clave, urls[], ini, fin (ms), estado, archivo, bytes, motivo, cajas[], aparato}
 *   estado: programada → grabando → lista | cortada | sin espacio | fallo
 *
 * Se programa una alarma EXACTA un minuto antes de que empiece (la guía no siempre es
 * puntual) y GrabacionServicio graba hasta 3 minutos después del final, ni un segundo
 * más: el corte está garantizado (hora fija, tope de duración y vigilancia del espacio).
 * La cuenta IPTV solo admite una conexión: no se dejan programar dos que se solapen.
 */
public class Grabaciones extends BroadcastReceiver {
    static final long ANTES = 60_000, DESPUES = 180_000, MAXIMO = 4 * 3600_000L;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("grabaciones", Context.MODE_PRIVATE); }

    static synchronized JSONArray todas(Context c) {
        try { return new JSONArray(prefs(c).getString("lista", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static synchronized void guardarTodas(Context c, JSONArray l) { prefs(c).edit().putString("lista", l.toString()).apply(); }

    static synchronized JSONObject buscar(Context c, String id) {
        JSONArray l = todas(c);
        for (int i = 0; i < l.length(); i++) if (l.optJSONObject(i).optString("id").equals(id)) return l.optJSONObject(i);
        return null;
    }

    /** Cambia campos de una grabación y la guarda. */
    static synchronized void cambiar(Context c, String id, String clave, Object valor) {
        JSONArray l = todas(c);
        for (int i = 0; i < l.length(); i++) {
            JSONObject g = l.optJSONObject(i);
            if (g.optString("id").equals(id)) { try { g.put(clave, valor); } catch (Exception ignorado) { } }
        }
        guardarTodas(c, l);
    }

    static File carpeta(Context c) {
        File f = new File(c.getExternalFilesDir(Environment.DIRECTORY_MOVIES), "grabaciones");
        //noinspection ResultOfMethodCallIgnored
        f.mkdirs();
        return f;
    }

    /** Programa una grabación. Devuelve "" si todo bien, o el motivo por el que no se puede. */
    static synchronized String programar(Context c, JSONObject d) {
        try {
            long ahora = System.currentTimeMillis();
            long ini = d.getLong("ini") * 1000, fin = d.getLong("fin") * 1000;
            if (fin <= ahora) return "Ese programa ya ha terminado";
            if (fin - ini > MAXIMO) return "Solo se pueden grabar programas de hasta 4 horas";
            JSONArray l = todas(c);
            for (int i = 0; i < l.length(); i++) {
                JSONObject g = l.optJSONObject(i);
                String e = g.optString("estado");
                if (!e.equals("programada") && !e.equals("grabando")) continue;
                if (g.optString("id").equals(d.getString("id"))) return "Ese programa ya se va a grabar";
                boolean solapa = ini - ANTES < g.getLong("fin") + DESPUES && fin + DESPUES > g.getLong("ini") - ANTES;
                if (solapa) return "A esa hora ya se graba «" + g.optString("titulo") + "» (la cuenta solo admite una conexión)";
            }
            JSONObject g = new JSONObject(d.toString());
            g.put("ini", ini).put("fin", fin).put("estado", "programada").put("bytes", 0)
                    .put("archivo", new File(carpeta(c), d.getString("id").replaceAll("[^\\w.-]", "_") + ".ts").getAbsolutePath());
            l.put(g);
            guardarTodas(c, l);
            alarma(c, g);
            return "";
        } catch (Exception e) { return "No se pudo programar la grabación"; }
    }

    /** Borra una grabación: si está programada se cancela, si se está grabando se para, y se borra el archivo. */
    static synchronized void borrar(Context c, String id) {
        JSONObject g = buscar(c, id);
        if (g == null) return;
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(intencion(c, id));
        if ("grabando".equals(g.optString("estado"))) GrabacionServicio.parar(c, "borrada");
        //noinspection ResultOfMethodCallIgnored
        new File(g.optString("archivo")).delete();
        JSONArray l = todas(c), nueva = new JSONArray();
        for (int i = 0; i < l.length(); i++) if (!l.optJSONObject(i).optString("id").equals(id)) nueva.put(l.optJSONObject(i));
        guardarTodas(c, nueva);
    }

    /** Lista para la web, con los bytes del archivo al día. */
    static String lista(Context c) {
        JSONArray l = todas(c);
        for (int i = 0; i < l.length(); i++) {
            JSONObject g = l.optJSONObject(i);
            File f = new File(g.optString("archivo"));
            try { g.put("bytes", f.exists() ? f.length() : 0); } catch (Exception ignorado) { }
        }
        return l.toString();
    }

    /**
     * Volver a poner las alarmas: se pierden al apagar el móvil y cuando Android (o el ahorro de batería) cierra la app del todo.
     * También al abrir la app. Lo que se quedó «grabando» sin que nadie lo grabe: si el programa sigue, se sigue en el mismo
     * archivo; si no, «cortada» (antes se quedaba «grabando» para siempre y avisaba de ello cada vez que se ponía algo).
     */
    static synchronized void reprogramar(Context c) {
        JSONArray l = todas(c);
        long ahora = System.currentTimeMillis();
        for (int i = 0; i < l.length(); i++) {
            JSONObject g = l.optJSONObject(i);
            try {
                if ("grabando".equals(g.optString("estado")) && !GrabacionServicio.viva())
                    g.put("estado", g.getLong("fin") > ahora + 60_000 ? "programada" : "cortada").put("motivo", "Android cerró la app o se apagó el móvil");
                if ("programada".equals(g.optString("estado"))) {
                    if (g.getLong("fin") <= ahora) g.put("estado", "fallo").put("motivo", "La app o el móvil estaban apagados");
                    else alarma(c, g);
                }
            } catch (Exception ignorado) { }
        }
        guardarTodas(c, l);
    }

    private static PendingIntent intencion(Context c, String id) {
        Intent i = new Intent(c, Grabaciones.class).setAction("es.ivan.tvsp.GRABAR." + id).putExtra("id", id);
        return PendingIntent.getBroadcast(c, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Alarma exacta (aunque el móvil esté en reposo) un minuto antes de que empiece. */
    private static void alarma(Context c, JSONObject g) throws Exception {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long t = Math.max(System.currentTimeMillis() + 1000, g.getLong("ini") - ANTES);
        PendingIntent pi = intencion(c, g.getString("id"));
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);       // sin permiso: puede retrasarse unos minutos
    }

    /** Suena la alarma: empezar a grabar. */
    @Override
    public void onReceive(Context c, Intent i) {
        String id = i.getStringExtra("id");
        if (id == null) return;
        try { GrabacionServicio.empezar(c, id); }
        catch (Exception noDeja) { cambiar(c, id, "estado", "fallo"); cambiar(c, id, "motivo", "Android no dejó empezar a grabar"); }
    }
}

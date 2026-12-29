package es.ivan.tvsp;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Móviles: «¿usa alguien mi cuenta IPTV fuera de casa?». Opcional (Ajustes, desactivado
 * por defecto). Cada 15 minutos, aunque la app esté cerrada:
 *   1. Pregunta al proveedor cuántas conexiones hay abiertas (player_api.php, no gasta la conexión).
 *   2. Pregunta a la caja de casa qué se ve en cada aparato (/viendo).
 *   3. Más conexiones que aparatos de casa viendo algo → alguien la usa fuera de casa.
 *      Se vuelve a mirar a los 2 minutos (un aparato que acaba de cerrar aún cuenta un rato)
 *      y, si sigue, notificación. No se repite hasta que la cuenta vuelva a quedar libre.
 *   Si la caja no responde (estás fuera o está apagada) no se sabe dónde: solo historial.
 * Historial: cada vez que se usó la cuenta (desde, hasta, dónde), las últimas 60.
 */
public class VigilaCuenta extends BroadcastReceiver {
    private static final String CANAL = "vigilancia";
    private static final long CADA = 15 * 60_000L, CONFIRMAR = 2 * 60_000L;
    private static final int MAXIMO = 60;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("vigila", Context.MODE_PRIVATE); }

    /** Lo que puede tardar el proveedor en dar por cerrada una conexión. */
    private static final long SOLTAR = 5 * 60_000L;

    /** Lo manda la web al cambiar el ajuste (y al abrir la app): {activa, api, cajas, nombre}. */
    static void configurar(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json);
            SharedPreferences.Editor e = prefs(c).edit()
                    .putBoolean("activa", o.optBoolean("activa"))
                    .putString("api", o.optString("api"))
                    .putString("nombre", o.optString("nombre"));
            if (o.has("firma")) e.putString("firma", o.optString("firma"));
            JSONArray cajas = o.optJSONArray("cajas");
            if (cajas != null && cajas.length() > 0) e.putString("cajas", cajas.toString());   // sin teles a la vista: las de antes
            e.apply();
            if (o.optBoolean("activa")) programar(c, 5_000); else cancelar(c);
        } catch (Exception ignorado) { }
    }

    static void reprogramar(Context c) { if (prefs(c).getBoolean("activa", false)) programar(c, CADA); }

    static String historial(Context c) { return prefs(c).getString("historial", "[]"); }

    static void borrarHistorial(Context c) { prefs(c).edit().remove("historial").remove("actual").apply(); }

    private static PendingIntent alarma(Context c) {
        return PendingIntent.getBroadcast(c, 4711, new Intent(c, VigilaCuenta.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void programar(Context c, long dentro) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        // Sin alarma exacta: Android la puede retrasar un poco para ahorrar batería (da igual aquí)
        am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + dentro, alarma(c));
    }

    private static void cancelar(Context c) {
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(alarma(c));
        prefs(c).edit().remove("sospecha").remove("avisado").apply();
    }

    @Override
    public void onReceive(Context c, Intent i) {
        PendingResult fin = goAsync();
        new Thread(() -> {
            long siguiente = CADA;
            try { siguiente = mirar(c.getApplicationContext()); } catch (Exception ignorado) { }
            if (prefs(c).getBoolean("activa", false)) programar(c, siguiente);
            fin.finish();
        }, "vigila").start();
    }

    /** Una comprobación. Devuelve cuándo hacer la siguiente. */
    private static long mirar(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        String api = p.getString("api", "");
        if (api.isEmpty() || !Cuenta.hay(c)) return CADA;
        JSONObject info = new JSONObject(pedir(Cuenta.completar(c, api), 6000)).optJSONObject("user_info");
        if (info == null) return CADA;
        int enUso = info.optInt("active_cons", 0);

        // ¿Qué se ve en casa? (los móviles de casa también lo apuntan en la caja)
        JSONArray casa = null;
        JSONArray cajas = new JSONArray(p.getString("cajas", "[]"));
        for (int k = 0; k < cajas.length() && casa == null; k++) {
            try { casa = new JSONArray(pedir(Casa.dir(cajas.getString(k), "/viendo", p.getString("firma", "")), 2000)); } catch (Exception ignorado) { }
        }
        String nombre = p.getString("nombre", "");
        boolean yo = ReproductorActivity.usandoCuenta || GrabacionServicio.grabando();

        // Lo que se acaba de cerrar en casa sigue contando unos minutos para el proveedor: eso no es nadie de fuera
        int recientes = !yo && System.currentTimeMillis() - ReproductorActivity.dejoDeUsar < SOLTAR ? 1 : 0;
        for (int k = 0; casa != null && k < casa.length(); k++) {
            JSONObject v = casa.getJSONObject(k);
            if (v.optString("que").isEmpty() && v.has("hace") && v.optLong("hace") < SOLTAR && !v.optString("aparato").equals(nombre)) recientes++;
        }

        int conocidos = 0;
        StringBuilder quien = new StringBuilder();
        if (casa != null) {
            boolean yoEnLista = false;
            for (int k = 0; k < casa.length(); k++) {
                JSONObject v = casa.getJSONObject(k);
                if (v.optString("que").isEmpty()) continue;
                conocidos++;
                if (v.optString("aparato").equals(nombre)) yoEnLista = true;
                if (quien.length() > 0) quien.append(", ");
                quien.append(v.optString("aparato")).append(" · ").append(v.optString("que"));
            }
            if (yo && !yoEnLista) { conocidos++; quien.append(quien.length() > 0 ? ", " : "").append("Este móvil"); }
        } else if (yo) { conocidos = 1; quien.append("Este móvil"); }

        int extra = enUso - conocidos;
        if (casa != null && extra > 0 && extra <= recientes) return CONFIRMAR;      // aún no se sabe: mirar otra vez en un momento
        boolean fuera = casa != null && extra > 0;
        String donde;
        if (enUso <= 0) donde = "";
        else if (fuera) donde = conocidos > 0 ? "Fuera de casa (y en casa: " + quien + ")" : "Fuera de casa";
        else if (casa != null || conocidos >= enUso) donde = quien.length() > 0 ? quien.toString() : "En casa";
        else donde = (quien.length() > 0 ? quien + " y " : "") + "no se sabe dónde (sin conexión con la caja de casa)";

        apuntar(p, donde, fuera);

        // Aviso: dos veces seguidas (2 minutos de margen) y una sola vez por cada uso de fuera
        if (!fuera) { p.edit().remove("sospecha").remove("avisado").apply(); return CADA; }
        if (p.getBoolean("avisado", false)) return CADA;
        if (p.getLong("sospecha", 0) == 0) { p.edit().putLong("sospecha", System.currentTimeMillis()).apply(); return CONFIRMAR; }
        p.edit().putBoolean("avisado", true).remove("sospecha").apply();
        notificar(c, conocidos > 0
                ? "Hay " + enUso + " conexiones abiertas y en casa solo se ven " + conocidos + ". Alguien más está usando tu cuenta."
                : "Nadie de casa está viendo nada, pero tu cuenta tiene una conexión abierta. Alguien la está usando fuera de casa.");
        return CADA;
    }

    /** Historial: si cambia dónde se usa, se cierra lo anterior y se abre lo nuevo. */
    private static void apuntar(SharedPreferences p, String donde, boolean fuera) throws Exception {
        String antes = p.getString("actual", "");
        if (antes.equals(donde)) return;
        long ahora = System.currentTimeMillis();
        JSONArray h = new JSONArray(p.getString("historial", "[]"));
        if (!antes.isEmpty() && h.length() > 0) h.getJSONObject(h.length() - 1).put("hasta", ahora);
        if (!donde.isEmpty()) h.put(new JSONObject().put("desde", ahora).put("hasta", 0).put("donde", donde).put("fuera", fuera));
        JSONArray recorte = new JSONArray();
        for (int k = Math.max(0, h.length() - MAXIMO); k < h.length(); k++) recorte.put(h.get(k));
        p.edit().putString("historial", recorte.toString()).putString("actual", donde).apply();
    }

    private static void notificar(Context c, String texto) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(CANAL, "Uso de la cuenta fuera de casa", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent pi = PendingIntent.getActivity(c, 4712,
                new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CANAL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_telon)
                .setContentTitle("Están usando tu cuenta IPTV fuera de casa")
                .setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto + " Si no es nadie de tu familia, cambia la contraseña con tu proveedor."))
                .setContentIntent(pi).setAutoCancel(true);
        nm.notify(4712, b.build());
    }

    private static String pedir(String url, int espera) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(espera); h.setReadTimeout(espera + 2000);
        h.setRequestProperty("User-Agent", "VLC/3.0.20 LibVLC/3.0.20");
        try (InputStream in = h.getInputStream()) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] t = new byte[8192]; int n;
            while ((n = in.read(t)) > 0 && b.size() < 1_000_000) b.write(t, 0, n);
            return b.toString("UTF-8");
        } finally { h.disconnect(); }
    }
}

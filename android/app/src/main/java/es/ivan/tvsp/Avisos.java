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

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Recordatorios ("Avísame"): la web calcula qué partidos y programas de la guía
 * coinciden con los avisos del usuario y los pasa aquí. Se programa una alarma por
 * cada uno; al sonar sale una notificación que, al tocarla, abre el canal.
 * Funciona con la app cerrada. Las alarmas se borran al apagar el aparato, por eso
 * la lista se guarda y AlEncender las vuelve a programar.
 */
public class Avisos extends BroadcastReceiver {
    /** Cada clase, con su canal: así se pueden callar unos sin callar los otros en los ajustes del móvil. */
    private static final String PARTIDOS = "avisos-partidos", PROGRAMAS = "avisos-programas";
    private static final int MAXIMO = 40;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("avisos", Context.MODE_PRIVATE); }

    /** Sustituye todos los avisos programados por estos: [{id, t (ms), titulo, texto, clave, partido?, logos?}] */
    static void programar(Context c, String json) {
        SharedPreferences p = prefs(c);
        cancelarTodos(c, p.getString("lista", "[]"));
        p.edit().putString("lista", json).apply();
        reprogramar(c);
        Escudos.preparar(c, json);                 // los escudos, ya: al sonar puede no haber internet
    }

    /** Vuelve a poner las alarmas guardadas (al encender el aparato). */
    static void reprogramar(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        try {
            JSONArray l = new JSONArray(prefs(c).getString("lista", "[]"));
            long ahora = System.currentTimeMillis();
            for (int i = 0; i < l.length() && i < MAXIMO; i++) {
                JSONObject a = l.getJSONObject(i);
                long t = a.getLong("t");
                if (t < ahora - 60_000) continue;
                // A su hora (con el móvil dormido, la otra puede retrasarse más de 10 minutos y el partido ya habría empezado)
                try { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(t, ahora + 1000), intencion(c, a)); }
                catch (SecurityException sinPermiso) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(t, ahora + 1000), intencion(c, a)); }
            }
        } catch (Exception ignorado) { }
    }

    private static void cancelarTodos(Context c, String json) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        try {
            JSONArray l = new JSONArray(json);
            for (int i = 0; i < l.length(); i++) am.cancel(intencion(c, l.getJSONObject(i)));
        } catch (Exception ignorado) { }
    }

    private static PendingIntent intencion(Context c, JSONObject a) {
        Intent i = new Intent(c, Avisos.class).setAction("es.ivan.tvsp.AVISO." + a.optString("id"))
                .putExtra("aviso", a.toString());
        return PendingIntent.getBroadcast(c, a.optString("id").hashCode(), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Suena la alarma: notificación (y, si la app está abierta, aviso dentro de ella). */
    @Override
    public void onReceive(Context c, Intent intent) {
        try {
            JSONObject a = new JSONObject(intent.getStringExtra("aviso"));
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            boolean dePartido = a.optLong("partido") > 0;
            String canal = dePartido ? PARTIDOS : PROGRAMAS;
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(new NotificationChannel(canal, dePartido ? "Partidos de tus equipos" : "Programas que has marcado", NotificationManager.IMPORTANCE_HIGH));
                nm.deleteNotificationChannel("avisos");                          // el de antes de la 3.26, que lo mezclaba todo
            }
            Intent abrir = new Intent(c, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra("inicio", 0.0);
            if (dePartido) abrir.putExtra("partido", a.optLong("partido"));
            else if (!a.optString("clave").isEmpty()) abrir.putExtra("clave", a.optString("clave"));
            PendingIntent pi = PendingIntent.getActivity(c, a.optString("id").hashCode(), abrir,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, canal) : new Notification.Builder(c);
            b.setSmallIcon(R.drawable.ic_telon)
                    .setContentTitle(a.optString("titulo"))
                    .setContentText(a.optString("texto"))
                    .setStyle(new Notification.BigTextStyle().bigText(a.optString("texto")))
                    .setContentIntent(pi).setAutoCancel(true)
                    .setCategory(Notification.CATEGORY_REMINDER);
            android.graphics.Bitmap escudos = Escudos.guardados(c, a.optJSONArray("logos"));
            if (escudos != null) b.setLargeIcon(escudos);
            nm.notify(a.optString("id").hashCode(), b.build());
            Runnable dentro = alSonar;
            if (dentro != null) dentro.run();
        } catch (Exception ignorado) { }
    }

    /** La app abierta se apunta para enseñar el aviso también dentro (en la tele las notificaciones casi no se ven). */
    static volatile Runnable alSonar;
}

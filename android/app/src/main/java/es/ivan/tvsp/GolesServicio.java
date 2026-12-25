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
import android.os.PowerManager;

/**
 * Mientras hay partidos que interesan en juego: hace las comprobaciones de Goles.vuelta()
 * cada 2–5 minutos (con una notificación discreta, "Siguiendo los partidos de tus equipos"),
 * y como mucho 3 horas seguidas (luego vuelve a mirar la alarma).
 * Android no deja hacer esto con alarmas cada pocos minutos si el móvil está en reposo;
 * un servicio así sí. En cuanto no queda nada que mirar, se para solo.
 */
public class GolesServicio extends Service {
    private static final int NOTI = 4803;
    private static volatile GolesServicio activo;
    private volatile boolean parar;
    private PowerManager.WakeLock despierto;

    static void empezar(Context c) {
        Intent i = new Intent(c, GolesServicio.class);
        try { if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); }
        catch (Exception noDeja) { Goles.programar(c, 2 * 60_000L); }      // Android no lo deja ahora: con alarma
    }

    static void parar(Context c) { GolesServicio s = activo; if (s != null) { s.parar = true; s.stopSelf(); } }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel("goles-siguiendo", "Siguiendo partidos", NotificationManager.IMPORTANCE_MIN));
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, "goles-siguiendo") : new Notification.Builder(this);
        Notification n = b.setSmallIcon(R.drawable.ic_telon).setContentTitle("Siguiendo los partidos de tus equipos")
                .setContentText("Te avisaré de los goles (Ajustes → Deportes para quitarlo)").setOngoing(true).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTI, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(NOTI, n);
        } catch (Exception noDeja) { Goles.programar(this, 2 * 60_000L); stopSelf(); return START_NOT_STICKY; }      // con alarma
        if (activo != null) return START_NOT_STICKY;
        activo = this;
        despierto = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tvsp:goles");
        new Thread(this::bucle, "goles").start();
        return START_NOT_STICKY;
    }

    private void bucle() {
        // Despierto mientras dura (como la grabación): si no, con la pantalla apagada el móvil
        // se duerme y las comprobaciones llegarían tarde. Como mucho 3 h seguidas.
        despierto.acquire(3 * 3600_000L);
        try {
            while (!parar) {
                long espera;
                try { espera = Goles.vuelta(this); }
                catch (Exception e) { espera = 3 * 60_000L; }    // sin red: probar en un rato
                if (espera < 0) break;
                try { Thread.sleep(espera); } catch (InterruptedException e) { break; }
            }
        } finally { if (despierto.isHeld()) despierto.release(); }
        if (!parar) Goles.reprogramar(this);                     // lo siguiente, con la alarma
        activo = null;
        stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() { parar = true; if (activo == this) activo = null; super.onDestroy(); }
}

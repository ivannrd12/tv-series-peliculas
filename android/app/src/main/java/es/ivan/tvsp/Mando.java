package es.ivan.tvsp;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;

import java.lang.ref.WeakReference;

/**
 * El móvil como mando de la tele.
 *
 * El móvil manda por la Wi‑Fi órdenes sencillas ("arriba", "ok", "vol+", "num:5"…) a
 * ReceptorService (POST /mando). Aquí se convierten en las mismas pulsaciones que haría
 * el mando de verdad y se entregan a la pantalla de la app que esté delante (la web o
 * el reproductor). Así todo funciona igual que con el mando, sin código aparte.
 */
final class Mando {
    private Mando() { }

    /** Pantalla de la app que se está viendo (la apuntan MainActivity y ReproductorActivity). */
    private static WeakReference<Activity> delante = new WeakReference<>(null);

    static void estaDelante(Activity a) { delante = new WeakReference<>(a); new Handler(Looper.getMainLooper()).postDelayed(Permisos::preguntar, 600); }
    static Activity delante() { return delante.get(); }
    static void yaNoEstaDelante(Activity a) { if (delante.get() == a) delante = new WeakReference<>(null); }

    /** Devuelve false si la orden no se entiende. */
    static boolean orden(Context ctx, String o) {
        AudioManager audio = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        switch (o) {                                         // el volumen va aunque la app no esté delante
            case "vol+": audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); return true;
            case "vol-": audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); return true;
            case "silencio": audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI); return true;
        }
        int tecla = tecla(o);
        if (tecla == 0) return false;
        Activity a = delante.get();
        if (a == null || a.isFinishing()) {                  // la app no está delante: abrirla
            abrirApp(ctx);
            return true;
        }
        // La pulsación se entrega a la pantalla de la app que está delante, o a su ventanita
        // (ajustes de audio, elegir tele…) si hay una abierta: igual que el mando de verdad.
        new Handler(Looper.getMainLooper()).post(() -> {
            android.app.Dialog d = ventana.get();
            long t = SystemClock.uptimeMillis();
            KeyEvent abajo = new KeyEvent(t, t, KeyEvent.ACTION_DOWN, tecla, 0);
            KeyEvent arriba = new KeyEvent(t, t + 40, KeyEvent.ACTION_UP, tecla, 0);
            if (d != null && d.isShowing()) { d.dispatchKeyEvent(abajo); d.dispatchKeyEvent(arriba); }
            else { a.dispatchKeyEvent(abajo); a.dispatchKeyEvent(arriba); }
        });
        return true;
    }

    /** La ventanita abierta ahora (para mandarle las teclas). Se apunta al abrirla: Mando.ventana(builder.show()). */
    private static WeakReference<android.app.Dialog> ventana = new WeakReference<>(null);
    static <T extends android.app.Dialog> T ventana(T d) { ventana = new WeakReference<>(d); return d; }

    static void abrirApp(Context ctx) {
        ctx.startActivity(new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
    }

    private static int tecla(String o) {
        if (o.startsWith("num:")) {
            try { int n = Integer.parseInt(o.substring(4)); if (n >= 0 && n <= 9) return KeyEvent.KEYCODE_0 + n; }
            catch (Exception ignorado) { }
            return 0;
        }
        switch (o) {
            case "arriba": return KeyEvent.KEYCODE_DPAD_UP;
            case "abajo": return KeyEvent.KEYCODE_DPAD_DOWN;
            case "izq": return KeyEvent.KEYCODE_DPAD_LEFT;
            case "der": return KeyEvent.KEYCODE_DPAD_RIGHT;
            case "ok": return KeyEvent.KEYCODE_DPAD_CENTER;
            case "atras": return KeyEvent.KEYCODE_BACK;
            case "play": return KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
            case "menu-ok": return KeyEvent.KEYCODE_MENU;
            case "canal+": return KeyEvent.KEYCODE_CHANNEL_UP;
            case "canal-": return KeyEvent.KEYCODE_CHANNEL_DOWN;
            case "anterior": return KeyEvent.KEYCODE_LAST_CHANNEL;
            case "atras10": return KeyEvent.KEYCODE_DPAD_LEFT;          // en el vídeo, ◀ ▶ saltan 10 s
            case "adelante10": return KeyEvent.KEYCODE_DPAD_RIGHT;
        }
        return 0;
    }

    /** "Escribir en la tele": el texto va a la búsqueda de la app. */
    static void escribir(Context ctx, String texto) {
        Activity a = delante.get();
        if (a instanceof MainActivity) new Handler(Looper.getMainLooper()).post(() -> ((MainActivity) a).escribirDesdeMando(texto));
    }
}

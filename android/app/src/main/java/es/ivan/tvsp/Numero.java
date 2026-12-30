package es.ivan.tvsp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import java.lang.ref.WeakReference;

/** El número para conectar otro aparato con esta tele, en la pantalla (Puerta.java). Se queda hasta que se conecta, se cancela o pasan tres minutos. */
final class Numero {
    private static volatile Numero este;
    private final Handler h = new Handler(Looper.getMainLooper());
    private final Context app; private final String nombre, numero; private final Runnable alCancelar;
    private AlertDialog ventana; private WeakReference<Activity> en = new WeakReference<>(null); private boolean fuera;

    Numero(Context app, String nombre, String numero, Runnable alCancelar) {
        this.app = app; this.nombre = nombre; this.numero = numero; this.alCancelar = alCancelar;
        este = this;
        if (Mando.delante() == null) Mando.abrirApp(app);                // lo ha pedido alguien pulsando en su móvil: la app se pone delante
        h.post(this::salir);
        h.postDelayed(() -> ReceptorService.puerta(app).caducar(), 3 * 60_000 + 500);
    }
    /** La pantalla que está delante ha cambiado (Mando.estaDelante): el número, en ella. */
    static void enPantalla() { Numero n = este; if (n != null) n.salir(); }

    private void salir() {
        Activity a = Mando.delante();
        if (fuera || a == null || a.isFinishing() || ventana != null && ventana.isShowing() && en.get() == a) return;
        if (ventana != null) { ventana.setOnCancelListener(null); try { ventana.dismiss(); } catch (Exception ignorado) { } }
        en = new WeakReference<>(a);
        float d = a.getResources().getDisplayMetrics().density;
        android.widget.TextView t = new android.widget.TextView(a);
        t.setText(numero.substring(0, 3) + " " + numero.substring(3)); t.setTextSize(54); t.setLetterSpacing(.1f); t.setTextColor(0xffffffff); t.setGravity(android.view.Gravity.CENTER);
        t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD); t.setPadding(0, (int) (18 * d), 0, (int) (10 * d)); t.setContentDescription("Número " + String.join(" ", numero.split("")));
        ventana = Mando.ventana(new AlertDialog.Builder(a).setTitle("Conectar «" + nombre + "»")
                .setMessage("Escribe este número en él. Si no lo estás conectando tú, cancela.").setView(t)
                .setNegativeButton("Cancelar", (x, i) -> cancelar()).setOnCancelListener(x -> cancelar()).show());
    }
    private void cancelar() { new Thread(alCancelar).start(); }
    void quitar() { fuera = true; if (este == this) este = null; h.post(() -> { if (ventana != null) try { ventana.dismiss(); } catch (Exception ignorado) { } }); }
}

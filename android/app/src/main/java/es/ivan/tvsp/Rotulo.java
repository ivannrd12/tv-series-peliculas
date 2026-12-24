package es.ivan.tvsp;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Lo que sale en la TELE al cambiar de canal: abajo, sobre un degradado negro, el número y el nombre
 * en grande, qué echan, por dónde va (la barra roja) y lo siguiente. También los mensajes («Conectando…»,
 * «−2:35»). Entra y se va con un fundido; no toca el vídeo ni tapa los rótulos del canal.
 */
final class Rotulo {
    private final FrameLayout capa;
    private final LinearLayout canal;
    private final TextView marca, numero, nombre, programa, horas, despues;
    private final FrameLayout barra;
    private final View va;
    private final float dp;

    Rotulo(Activity a, FrameLayout padre) {
        dp = a.getResources().getDisplayMetrics().density;
        capa = new FrameLayout(a);
        capa.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[]{0xF2000000, 0xB3000000, 0x00000000}));
        LinearLayout caja = new LinearLayout(a);
        caja.setOrientation(LinearLayout.VERTICAL);
        caja.setPadding(px(56), px(70), px(56), px(38));

        marca = Letra.nueva(a, false, 14, Color.WHITE);
        marca.setPadding(px(9), px(5), px(9), px(5));
        caja.addView(marca, new LinearLayout.LayoutParams(-2, -2));

        canal = new LinearLayout(a);
        canal.setOrientation(LinearLayout.VERTICAL);
        LinearLayout fila = new LinearLayout(a);
        fila.setGravity(Gravity.BOTTOM);
        numero = Letra.nueva(a, true, 44, 0x99FFFFFF);
        numero.setPadding(0, 0, px(14), 0);
        nombre = Letra.nueva(a, true, 44, Color.WHITE);
        nombre.setMaxLines(2);
        nombre.setEllipsize(TextUtils.TruncateAt.END);
        fila.addView(numero);
        fila.addView(nombre);
        LinearLayout.LayoutParams lf = new LinearLayout.LayoutParams(-1, -2);
        lf.topMargin = px(8);
        canal.addView(fila, lf);
        programa = Letra.nueva(a, false, 20, Color.WHITE);
        programa.setSingleLine(true);
        programa.setEllipsize(TextUtils.TruncateAt.END);
        programa.setPadding(0, px(8), 0, 0);
        canal.addView(programa);
        barra = new FrameLayout(a);
        barra.setBackgroundColor(0x4DFFFFFF);
        va = new View(a);
        va.setBackgroundColor(PanelTactil.ACENTO);
        va.setPivotX(0);
        barra.addView(va, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout tiempo = new LinearLayout(a);
        tiempo.setGravity(Gravity.CENTER_VERTICAL);
        tiempo.setPadding(0, px(12), 0, 0);
        tiempo.addView(barra, new LinearLayout.LayoutParams(px(420), px(4)));
        horas = Letra.nueva(a, false, 15, 0xCCFFFFFF);
        horas.setPadding(px(16), 0, 0, 0);
        tiempo.addView(horas);
        canal.addView(tiempo);
        despues = Letra.nueva(a, false, 15, 0x99FFFFFF);
        despues.setSingleLine(true);
        despues.setEllipsize(TextUtils.TruncateAt.END);
        despues.setPadding(0, px(10), 0, 0);
        canal.addView(despues);
        caja.addView(canal);

        capa.addView(caja, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        capa.setVisibility(View.GONE);
        padre.addView(capa, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
    }

    /** El canal, con lo que echan (ini y fin en ms; 0 si no se sabe). num: 0 = sin número. */
    void ponerCanal(int num, String nom, String prog, long ini, long fin, String luego) {
        canal.setVisibility(View.VISIBLE);
        texto(numero, num > 0 ? String.valueOf(num) : "");
        nombre.setText(nom);
        texto(programa, prog);
        long ya = System.currentTimeMillis();
        boolean hayHoras = ini > 0 && fin > ini && ya < fin;
        ((View) barra.getParent()).setVisibility(hayHoras ? View.VISIBLE : View.GONE);
        if (hayHoras) {
            va.setScaleX(Math.max(0f, Math.min(1f, (ya - ini) / (float) (fin - ini))));
            java.text.SimpleDateFormat h = new java.text.SimpleDateFormat("HH:mm", new java.util.Locale("es"));
            horas.setText(h.format(new java.util.Date(ini)) + " – " + h.format(new java.util.Date(fin)));
        }
        texto(despues, luego == null || luego.isEmpty() ? "" : "Después: " + luego);
        enseñar();
    }

    /** Un mensaje más largo, sin canal: un título y su explicación. */
    void ponerMensaje(String titulo, String detalle) {
        ponerCanal(0, titulo, "", 0, 0, "");
        programa.setSingleLine(false);
        programa.setMaxLines(4);
        texto(programa, detalle);
        ((View) barra.getParent()).setVisibility(View.GONE);
    }

    /** La marca de encima: «En directo» en rojo, «Conectando…», «−2:35». Vacío: se quita. */
    void ponerMarca(String t, boolean roja) {
        texto(marca, t);
        GradientDrawable g = new GradientDrawable();
        g.setColor(roja ? PanelTactil.ACENTO : 0x33FFFFFF);
        g.setCornerRadius(px(4));
        marca.setBackground(g);
        if (capa.getVisibility() != View.VISIBLE) canal.setVisibility(View.GONE);      // solo la marca: sin el canal
        enseñar();
    }

    boolean visible() { return capa.getVisibility() == View.VISIBLE; }

    private void enseñar() {
        capa.animate().cancel();
        if (capa.getVisibility() != View.VISIBLE) { capa.setAlpha(0); capa.setVisibility(View.VISIBLE); }
        capa.animate().alpha(1).setDuration(140).withEndAction(null);
    }

    void esconder() {
        if (capa.getVisibility() != View.VISIBLE) return;
        capa.animate().cancel();
        capa.animate().alpha(0).setDuration(220).withEndAction(() -> { capa.setVisibility(View.GONE); programa.setSingleLine(true); });
    }

    void quitar() { capa.animate().cancel(); capa.setVisibility(View.GONE); }

    private static void texto(TextView t, String s) { t.setText(s == null ? "" : s); t.setVisibility(s == null || s.isEmpty() ? View.GONE : View.VISIBLE); }
    private int px(int v) { return Math.round(v * dp); }
}

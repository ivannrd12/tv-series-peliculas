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
 * «Siguiente capítulo»: la tarjeta que sale abajo a la derecha en los últimos segundos de un capítulo.
 *
 *   Tele:   OK lo pone ya; Atrás la quita (y se ven los créditos hasta el final)
 *   Móvil:  se toca la tarjeta, o la cruz para quitarla
 *
 * La línea roja se va llenando hasta que empieza solo (si está activado en Ajustes; si no, no hay línea).
 */
final class Siguiente {
    /** Cuándo sale: a falta de esto, y solo en vídeos que duren un rato. */
    static final long ANTES = 25_000, MINIMO = 8 * 60_000;

    private final LinearLayout caja;
    private final View va;
    private final FrameLayout linea;
    private final float dp;
    private boolean quitada;

    Siguiente(Activity a, FrameLayout padre, String capitulo, boolean tele, Runnable ponerlo) {
        dp = a.getResources().getDisplayMetrics().density;
        caja = new LinearLayout(a);
        caja.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable fondo = new GradientDrawable();
        fondo.setColor(0xF2141217); fondo.setCornerRadius(px(10));
        caja.setBackground(fondo);
        caja.setClipToOutline(true);

        LinearLayout fila = new LinearLayout(a);
        fila.setGravity(Gravity.CENTER_VERTICAL);
        fila.setPadding(px(18), px(16), px(tele ? 20 : 8), px(16));
        TextView play = new TextView(a);
        GradientDrawable blanco = new GradientDrawable();
        blanco.setColor(Color.WHITE); blanco.setCornerRadius(px(99));
        play.setBackground(blanco);
        android.graphics.drawable.Drawable d = a.getDrawable(R.drawable.ic_play).mutate();
        d.setTint(Color.BLACK); d.setBounds(0, 0, px(22), px(22));
        play.setCompoundDrawables(d, null, null, null);
        play.setPadding(px(11), px(11), px(11), px(11));
        fila.addView(play, new LinearLayout.LayoutParams(px(44), px(44)));

        LinearLayout textos = new LinearLayout(a);
        textos.setOrientation(LinearLayout.VERTICAL);
        textos.setPadding(px(14), 0, px(10), 0);
        TextView arriba = Letra.nueva(a, false, 13, 0xB3FFFFFF), cual = Letra.nueva(a, true, tele ? 26 : 21, Color.WHITE);
        arriba.setText("Siguiente capítulo");
        cual.setText(capitulo);
        cual.setSingleLine(true); cual.setEllipsize(TextUtils.TruncateAt.END);
        cual.setPadding(0, px(6), 0, 0);
        textos.addView(arriba); textos.addView(cual);
        fila.addView(textos, new LinearLayout.LayoutParams(0, -2, 1));
        if (tele) {
            TextView ok = Letra.nueva(a, false, 13, Color.WHITE);
            ok.setText("Pulsa OK");
            fila.addView(ok);
        } else {
            TextView cruz = Letra.nueva(a, false, 22, 0xD9FFFFFF);
            cruz.setText("×"); cruz.setGravity(Gravity.CENTER); cruz.setContentDescription("Quitar");
            cruz.setOnClickListener(v -> descartar());
            fila.addView(cruz, new LinearLayout.LayoutParams(px(44), px(44)));
        }
        caja.addView(fila);

        linea = new FrameLayout(a);
        linea.setBackgroundColor(0x33FFFFFF);
        va = new View(a);
        va.setBackgroundColor(PanelTactil.ACENTO);
        va.setPivotX(0); va.setScaleX(0);
        linea.addView(va, new FrameLayout.LayoutParams(-1, -1));
        caja.addView(linea, new LinearLayout.LayoutParams(-1, px(4)));

        caja.setContentDescription("Siguiente capítulo: " + capitulo);
        caja.setOnClickListener(v -> ponerlo.run());
        if (tele) caja.setFocusable(false);        // el mando lo atiende el reproductor: que no se lleve el foco
        caja.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(px(tele ? 400 : 330), -2, Gravity.BOTTOM | Gravity.END);
        lp.setMargins(0, 0, px(tele ? 48 : 28), px(tele ? 40 : 24));
        padre.addView(caja, lp);
    }

    boolean visible() { return caja.getVisibility() == View.VISIBLE; }

    /** Cada medio segundo. falta: lo que queda de vídeo; solo: ¿empieza él solo al acabar?; subir: está la barra de la tele, que no la tape. */
    void mirar(long falta, long dura, boolean solo, boolean subir, boolean sePuede) {
        if (dura < MINIMO || falta > ANTES || falta < 0) { quitada = false; quitar(); return; }     // (si se vuelve atrás, podrá salir otra vez)
        if (quitada || !sePuede) { quitar(); return; }
        linea.setVisibility(solo ? View.VISIBLE : View.GONE);
        va.animate().scaleX(1 - falta / (float) ANTES).setDuration(500).setInterpolator(new android.view.animation.LinearInterpolator());
        float y = subir ? -px(104) : 0;
        if (!visible()) {
            caja.setAlpha(0); caja.setTranslationX(px(40)); caja.setTranslationY(y); caja.setVisibility(View.VISIBLE);
            caja.animate().alpha(1).translationX(0).setDuration(260).setInterpolator(new android.view.animation.DecelerateInterpolator());
        } else if (caja.getTranslationY() != y && caja.getTranslationX() == 0) caja.animate().translationY(y).setDuration(180);
    }

    /** «No, gracias»: no vuelve a salir en este final. */
    void descartar() { quitada = true; quitar(); }
    private void quitar() { if (visible()) { caja.animate().cancel(); caja.setVisibility(View.GONE); } }

    private int px(int v) { return Math.round(v * dp); }
}

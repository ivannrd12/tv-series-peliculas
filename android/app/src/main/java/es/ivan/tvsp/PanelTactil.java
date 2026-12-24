package es.ivan.tvsp;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/**
 * Controles táctiles del reproductor en el MÓVIL (en la tele no se usa: allí todo va con el mando).
 *
 *   Arriba:  ← volver · título · 📺 mandar a la tele · ⚙ audio/subtítulos/imagen · ⧉ ventana flotante · 🔒 bloquear
 *   Centro:  ⟲ 10 s · ⏯ · ⟳ 10 s
 *   Abajo:   tiempo · línea de tiempo · duración · [● DIRECTO]
 *
 * Toca la pantalla para enseñarlos; se esconden solos a los 3,5 s.
 * Con el candado puesto no responde a nada hasta que tocas el candado abierto.
 */
public class PanelTactil {

    /** Lo que hace cada botón lo decide el reproductor. */
    public interface Acciones {
        void atras();
        void pausa();
        void saltar(long ms);
        void irAlDirecto();
        void buscar(float fraccion);      // soltar la línea de tiempo en un punto (0..1)
        void mandarALaTele();
        void ajustes();
        void ventanaFlotante();
    }

    private static final long OCULTAR = 3500;
    /** El rojo de la app (--acento-boton en web/estilo.css). */
    static final int ACENTO = 0xFFD33B41;

    private final Activity act;
    private final Acciones acc;
    private final FrameLayout capa;           // todos los controles
    private final ImageButton desbloquear;    // único botón visible con el candado puesto
    private final ImageButton playPausa;
    private final TextView titulo, tiempo, duracion, directo;
    private final SeekBar barra;
    private final Handler reloj = new Handler(Looper.getMainLooper());
    private final Runnable ocultar = this::ocultar;
    private boolean bloqueado, arrastrando;

    public PanelTactil(Activity act, FrameLayout padre, boolean esDirecto, boolean hayTeles,
                       boolean hayVentanaFlotante, Acciones acc) {
        this.act = act;
        this.acc = acc;

        capa = new FrameLayout(act);
        // Oscuro arriba y abajo (donde están los botones) y limpio en el centro, como en el resto de la app
        capa.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xCC0B0D12, 0x330B0D12, 0x330B0D12, 0xE60B0D12}));
        capa.setOnClickListener(v -> ocultar());           // tocar fuera de los botones = esconder
        padre.addView(capa, new FrameLayout.LayoutParams(-1, -1));

        // --- Arriba ---
        LinearLayout arriba = fila();
        arriba.addView(boton(R.drawable.ic_atras, v -> acc.atras()));
        titulo = texto(17, Color.WHITE);
        titulo.setSingleLine(true);
        titulo.setEllipsize(android.text.TextUtils.TruncateAt.END);
        arriba.addView(titulo, new LinearLayout.LayoutParams(0, -2, 1));
        if (hayTeles) arriba.addView(boton(R.drawable.ic_tele, v -> acc.mandarALaTele()));
        arriba.addView(boton(androidx.media3.ui.R.drawable.exo_ic_settings, v -> acc.ajustes()));
        if (hayVentanaFlotante) arriba.addView(boton(R.drawable.ic_pip, v -> acc.ventanaFlotante()));
        arriba.addView(boton(R.drawable.ic_candado, v -> bloquear()));
        capa.addView(arriba, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        // --- Centro ---
        LinearLayout centro = new LinearLayout(act);
        centro.setGravity(Gravity.CENTER);
        centro.addView(grande(androidx.media3.ui.R.drawable.exo_ic_rewind, v -> { acc.saltar(-10_000); mostrar(); }));
        playPausa = grande(androidx.media3.ui.R.drawable.exo_icon_pause, v -> { acc.pausa(); mostrar(); });
        playPausa.setBackground(redondo(ACENTO));                 // el botón principal, como en toda la app
        centro.addView(playPausa);
        centro.addView(grande(androidx.media3.ui.R.drawable.exo_ic_forward, v -> { acc.saltar(10_000); mostrar(); }));
        capa.addView(centro, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        // --- Abajo: línea de tiempo ---
        LinearLayout abajo = fila();
        tiempo = texto(13, Color.WHITE);
        abajo.addView(tiempo);
        barra = new SeekBar(act);
        barra.setMax(1000);
        barra.setProgressTintList(android.content.res.ColorStateList.valueOf(ACENTO));
        barra.setThumbTintList(android.content.res.ColorStateList.valueOf(Color.WHITE));
        barra.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(0x99FFFFFF));
        barra.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean delUsuario) { if (delUsuario) mostrar(); }
            @Override public void onStartTrackingTouch(SeekBar s) { arrastrando = true; reloj.removeCallbacks(ocultar); }
            @Override public void onStopTrackingTouch(SeekBar s) {
                arrastrando = false;
                acc.buscar(s.getProgress() / 1000f);
                mostrar();
            }
        });
        abajo.addView(barra, new LinearLayout.LayoutParams(0, -2, 1));
        duracion = texto(13, 0xFFBBBBBB);
        abajo.addView(duracion);
        directo = texto(13, Color.WHITE);
        directo.setText("● DIRECTO");
        directo.setPadding(dp(14), dp(8), dp(14), dp(8));
        directo.setOnClickListener(v -> { acc.irAlDirecto(); mostrar(); });
        if (esDirecto) abajo.addView(directo);
        capa.addView(abajo, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));

        // --- Candado abierto (solo visible con la pantalla bloqueada) ---
        desbloquear = boton(R.drawable.ic_candado_abierto, v -> desbloquear());
        desbloquear.setBackground(redondo(0xAA000000));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(56), dp(56), Gravity.TOP | Gravity.END);
        lp.setMargins(0, dp(16), dp(16), 0);
        padre.addView(desbloquear, lp);
        desbloquear.setVisibility(View.GONE);

        ocultar();
    }

    // ------------------------------------------------------------------

    /** Toque en el vídeo: enseñar/esconder los controles (o el candado si está bloqueado). */
    public void tocar() {
        if (bloqueado) {
            desbloquear.setVisibility(View.VISIBLE);
            reloj.removeCallbacks(ocultar);
            reloj.postDelayed(ocultar, 2500);
        } else if (visible()) ocultar();
        else mostrar();
    }

    public boolean bloqueado() { return bloqueado; }
    public boolean visible() { return capa.getVisibility() == View.VISIBLE; }

    public void mostrar() {
        if (bloqueado) return;
        capa.setVisibility(View.VISIBLE);
        reloj.removeCallbacks(ocultar);
        if (!arrastrando) reloj.postDelayed(ocultar, OCULTAR);
    }

    public void ocultar() {
        capa.setVisibility(View.GONE);
        desbloquear.setVisibility(View.GONE);
    }

    private void bloquear() {
        bloqueado = true;
        ocultar();
        tocar();                                     // enseña un momento el candado para desbloquear
    }

    private void desbloquear() {
        bloqueado = false;
        desbloquear.setVisibility(View.GONE);
        mostrar();
    }

    public void ponerTitulo(String t) { titulo.setText(t); }

    public void ponerReproduciendo(boolean si) {
        playPausa.setImageResource(si ? androidx.media3.ui.R.drawable.exo_icon_pause
                                      : androidx.media3.ui.R.drawable.exo_icon_play);
    }

    /**
     * Actualiza la línea de tiempo.
     * @param fraccion  posición de 0 a 1 (o -1 si no se puede mover: directo sin grabación)
     * @param enDirecto si se está viendo el momento actual (el botón DIRECTO se pone rojo)
     */
    public void ponerTiempo(float fraccion, String izq, String der, boolean enDirecto) {
        if (!arrastrando) barra.setProgress(Math.round(Math.max(0, fraccion) * 1000));
        barra.setEnabled(fraccion >= 0);
        tiempo.setText(izq);
        duracion.setText(der);
        directo.setBackground(redondo(enDirecto ? ACENTO : 0x55FFFFFF));
    }

    public void liberar() { reloj.removeCallbacksAndMessages(null); }

    // ------------------------------------------------------------------
    // Piezas de la pantalla
    // ------------------------------------------------------------------

    private LinearLayout fila() {
        LinearLayout f = new LinearLayout(act);
        f.setGravity(Gravity.CENTER_VERTICAL);
        f.setPadding(dp(8), dp(8), dp(8), dp(8));
        return f;
    }

    private TextView texto(int sp, int color) {
        TextView t = new TextView(act);
        t.setTextColor(color);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setPadding(dp(8), 0, dp(8), 0);
        return t;
    }

    private ImageButton boton(int icono, View.OnClickListener al) {
        ImageButton b = new ImageButton(act);
        b.setImageResource(icono);
        b.setColorFilter(Color.WHITE);
        b.setBackground(null);
        b.setPadding(dp(12), dp(12), dp(12), dp(12));
        b.setOnClickListener(v -> { al.onClick(v); mostrar(); });   // tocar un botón alarga el tiempo visible
        return b;
    }

    private ImageButton grande(int icono, View.OnClickListener al) {
        ImageButton b = boton(icono, al);
        b.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(72), dp(72));
        lp.setMargins(dp(20), 0, dp(20), 0);
        b.setLayoutParams(lp);
        b.setBackground(redondo(0x55000000));
        return b;
    }

    private static GradientDrawable redondo(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(999);
        return g;
    }

    private int dp(int v) {
        return Math.round(v * act.getResources().getDisplayMetrics().density);
    }
}

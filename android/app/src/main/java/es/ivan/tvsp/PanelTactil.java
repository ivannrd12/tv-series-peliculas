package es.ivan.tvsp;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

/**
 * Controles táctiles del reproductor en el MÓVIL (en la tele no se usa: allí todo va con el mando).
 *
 *   Arriba:  volver, el título en grande y el capítulo (o lo que echan)
 *   Centro:  −10 s, pausa, +10 s (al arrastrar la línea de tiempo, en su lugar, a qué momento se va)
 *   Abajo:   la línea de tiempo y, con su nombre, los botones: directo, audio y más, en la tele, ventana y bloquear
 *
 * Doble toque a un lado del vídeo: 10 s atrás o adelante, con su destello.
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
        String tiempoEn(float fraccion);  // qué momento es ese punto ("1:02:10", "−2:30"…)
        void mandarALaTele();
        void ajustes();
        void ventanaFlotante();
        void siguiente();                 // el capítulo que viene
        void partido();                   // los datos del partido que se ve
    }

    private static final long OCULTAR = 3500;
    /** El rojo del telón (--telon en web/estilo.css). */
    static final int ACENTO = 0xFFD90F2F;

    private final Activity act;
    private final Acciones acc;
    private final FrameLayout capa;           // todos los controles
    private final View desbloquear;           // único botón visible con el candado puesto
    private final ImageButton playPausa;
    private final TextView titulo, sub, tiempo, duracion, directo;
    private final TextView partido;            // «Partido»: solo en los canales que dan uno
    private final LinearLayout acciones;       // los botones de abajo
    private final LinearLayout centro, pulso;  // los tres botones · el destello del doble toque
    private final TextView globo, pulsoTexto;  // a qué momento se va al arrastrar · cuánto se ha saltado
    private final ImageView pulsoIcono;
    private long saltado, ultimoSalto;
    private final SeekBar barra;
    private final Handler reloj = new Handler(Looper.getMainLooper());
    private final Runnable ocultar = this::ocultar;
    private boolean bloqueado, arrastrando;

    public PanelTactil(Activity act, FrameLayout padre, boolean esDirecto, boolean hayTeles,
                       boolean hayVentanaFlotante, boolean haySiguiente, Acciones acc) {
        this.act = act;
        this.acc = acc;

        capa = new FrameLayout(act);
        // Oscuro arriba y abajo (donde están los botones) y limpio en el centro, como en el resto de la app
        GradientDrawable sombra = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xD9000000, 0x40000000, 0x40000000, 0xF2000000});
        capa.setBackground(sombra);
        capa.setOnClickListener(v -> ocultar());           // tocar fuera de los botones = esconder
        padre.addView(capa, new FrameLayout.LayoutParams(-1, -1));

        // --- Arriba: volver y qué se está viendo ---
        LinearLayout arriba = fila();
        arriba.setPadding(dp(10), dp(12), dp(16), 0);
        arriba.addView(boton(R.drawable.ic_atras, v -> acc.atras()));
        LinearLayout textos = new LinearLayout(act);
        textos.setOrientation(LinearLayout.VERTICAL);
        textos.setPadding(dp(6), 0, 0, 0);
        titulo = Letra.nueva(act, true, 28, Color.WHITE);
        sub = Letra.nueva(act, false, 14, 0xD9FFFFFF);
        sub.setPadding(0, dp(3), 0, 0);
        for (TextView t : new TextView[]{titulo, sub}) { t.setSingleLine(true); t.setEllipsize(android.text.TextUtils.TruncateAt.END); textos.addView(t); }
        arriba.addView(textos, new LinearLayout.LayoutParams(0, -2, 1));
        capa.addView(arriba, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        // --- Centro ---
        centro = new LinearLayout(act);
        centro.setGravity(Gravity.CENTER);
        centro.addView(grande(R.drawable.ic_menos10, 60, v -> { acc.saltar(-10_000); mostrar(); }));
        playPausa = grande(R.drawable.ic_pausa, 78, v -> { acc.pausa(); mostrar(); });
        playPausa.setBackground(redondo(Color.WHITE));            // el botón principal es blanco, como en toda la app
        playPausa.setColorFilter(Color.BLACK);
        playPausa.setPadding(dp(21), dp(21), dp(21), dp(21));
        centro.addView(playPausa);
        centro.addView(grande(R.drawable.ic_mas10, 60, v -> { acc.saltar(10_000); mostrar(); }));
        capa.addView(centro, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        globo = Letra.nueva(act, true, 54, Color.WHITE);
        globo.setVisibility(View.GONE);
        capa.addView(globo, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        // --- Abajo: la línea de tiempo y, debajo, los botones con su nombre ---
        LinearLayout pie = new LinearLayout(act);
        pie.setOrientation(LinearLayout.VERTICAL);
        pie.setPadding(dp(14), 0, dp(14), dp(10));
        LinearLayout linea = fila();
        tiempo = Letra.nueva(act, false, 14, Color.WHITE);
        tiempo.setPadding(dp(8), 0, dp(4), 0);
        linea.addView(tiempo);
        barra = new SeekBar(act);
        barra.setMax(1000);
        barra.setProgressTintList(android.content.res.ColorStateList.valueOf(ACENTO));
        barra.setThumbTintList(android.content.res.ColorStateList.valueOf(Color.WHITE));
        barra.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(0x99FFFFFF));
        barra.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean delUsuario) { if (delUsuario) { globo.setText(acc.tiempoEn(p / 1000f)); mostrar(); } }
            @Override public void onStartTrackingTouch(SeekBar s) { arrastrar(true, s.getProgress() / 1000f); }
            @Override public void onStopTrackingTouch(SeekBar s) {
                arrastrar(false, 0);
                acc.buscar(s.getProgress() / 1000f);
                mostrar();
            }
        });
        linea.addView(barra, new LinearLayout.LayoutParams(0, -2, 1));
        duracion = Letra.nueva(act, false, 14, 0xCCFFFFFF);
        duracion.setPadding(dp(4), 0, dp(8), 0);
        linea.addView(duracion);
        pie.addView(linea, new LinearLayout.LayoutParams(-1, dp(38)));
        acciones = fila();
        acciones.addOnLayoutChangeListener((v, a, b, c, d, a2, b2, c2, d2) -> { if (c - a != c2 - a2) acciones.post(this::acomodar); });
        directo = letra();
        directo.setPadding(dp(11), dp(7), dp(11), dp(7));
        directo.setOnClickListener(v -> { acc.irAlDirecto(); mostrar(); });
        if (esDirecto) acciones.addView(directo, margen(dp(6)));
        partido = conNombre(R.drawable.ic_balon, "Partido", v -> acc.partido());
        partido.setVisibility(View.GONE);
        if (esDirecto) acciones.addView(partido);
        if (haySiguiente) acciones.addView(conNombre(R.drawable.ic_siguiente, "Siguiente", v -> acc.siguiente()));
        acciones.addView(new View(act), new LinearLayout.LayoutParams(0, 1, 1));
        acciones.addView(conNombre(R.drawable.ic_ajustes, "Audio y más", v -> acc.ajustes()));
        if (hayTeles) acciones.addView(conNombre(R.drawable.ic_transmitir, "Transmitir", v -> acc.mandarALaTele()));
        if (hayVentanaFlotante) acciones.addView(conNombre(R.drawable.ic_pip, "En pequeño", v -> acc.ventanaFlotante()));
        acciones.addView(conNombre(R.drawable.ic_candado, "Bloquear", v -> bloquear()));
        pie.addView(acciones);
        capa.addView(pie, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));

        // --- Candado abierto (solo visible con la pantalla bloqueada) ---
        desbloquear = conNombre(R.drawable.ic_candado_abierto, "Toca para desbloquear", v -> desbloquear());
        desbloquear.setBackground(redondo(0xD9000000));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        lp.setMargins(0, 0, 0, dp(26));
        padre.addView(desbloquear, lp);
        desbloquear.setVisibility(View.GONE);

        // --- Destello del doble toque: hacia dónde y cuánto (se ve aunque los controles estén escondidos) ---
        pulso = new LinearLayout(act);
        pulso.setOrientation(LinearLayout.VERTICAL);
        pulso.setGravity(Gravity.CENTER);
        pulso.setBackground(redondo(0x8C000000));
        pulsoIcono = new ImageView(act);
        pulso.addView(pulsoIcono, new LinearLayout.LayoutParams(dp(44), dp(44)));
        pulsoTexto = Letra.nueva(act, true, 20, Color.WHITE);
        pulsoTexto.setGravity(Gravity.CENTER);
        pulso.addView(pulsoTexto);
        pulso.setVisibility(View.GONE);
        padre.addView(pulso, new FrameLayout.LayoutParams(dp(124), dp(124)));

        capa.setVisibility(View.GONE);
    }

    /** Mientras se arrastra la línea de tiempo, en el centro se ve a qué momento se va. */
    void arrastrar(boolean si, float fraccion) {
        arrastrando = si;
        reloj.removeCallbacks(ocultar);
        centro.setVisibility(si ? View.INVISIBLE : View.VISIBLE);
        globo.setVisibility(si ? View.VISIBLE : View.GONE);
        if (si) globo.setText(acc.tiempoEn(fraccion));
    }

    /** Doble toque: un círculo al lado donde se ha tocado con lo que se lleva saltado (varios seguidos se suman). */
    public void destello(long ms) {
        long ahora = System.currentTimeMillis();
        saltado = ahora - ultimoSalto < 1000 && (saltado > 0) == (ms > 0) ? saltado + ms : ms;
        ultimoSalto = ahora;
        pulsoIcono.setImageResource(ms > 0 ? R.drawable.ic_mas10 : R.drawable.ic_menos10);
        pulsoTexto.setText((ms > 0 ? "+" : "−") + Math.abs(saltado) / 1000 + " s");
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) pulso.getLayoutParams();
        lp.gravity = Gravity.CENTER_VERTICAL | (ms > 0 ? Gravity.END : Gravity.START);
        lp.setMarginStart(dp(84)); lp.setMarginEnd(dp(84));
        pulso.setLayoutParams(lp);
        pulso.animate().cancel();
        pulso.setVisibility(View.VISIBLE);
        pulso.setAlpha(1); pulso.setScaleX(.86f); pulso.setScaleY(.86f);
        pulso.animate().scaleX(1).scaleY(1).setStartDelay(0).setDuration(140).withEndAction(() ->
            pulso.animate().alpha(0).setStartDelay(420).setDuration(220).withEndAction(() -> pulso.setVisibility(View.GONE)));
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
    public boolean visible() { return capa.getVisibility() == View.VISIBLE && capa.getAlpha() > .4f; }

    public void mostrar() {
        if (bloqueado) return;
        capa.animate().cancel();
        if (capa.getVisibility() != View.VISIBLE) { capa.setAlpha(0); capa.setVisibility(View.VISIBLE); }
        capa.animate().alpha(1).setDuration(130).withEndAction(null);
        reloj.removeCallbacks(ocultar);
        if (!arrastrando) reloj.postDelayed(ocultar, OCULTAR);
    }

    public void ocultar() {
        reloj.removeCallbacks(ocultar);
        if (capa.getVisibility() == View.VISIBLE) {
            capa.animate().cancel();
            capa.animate().alpha(0).setDuration(180).withEndAction(() -> capa.setVisibility(View.GONE));
        }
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

    /** abajo: el capítulo, o lo que echan en el canal. */
    public void ponerTitulo(String t, String abajo) {
        titulo.setText(t);
        sub.setText(abajo);
        sub.setVisibility(abajo == null || abajo.isEmpty() ? View.GONE : View.VISIBLE);
    }

    void ponerPartido(boolean si) { partido.setVisibility(si ? View.VISIBLE : View.GONE); acomodar(); }

    /** Los botones de abajo, siempre enteros: si con sus nombres no caben (pantalla estrecha o letra grande en el móvil), se quedan solo los iconos. */
    private void acomodar() {
        int hay = acciones.getWidth() - acciones.getPaddingLeft() - acciones.getPaddingRight();
        if (hay <= 0) return;
        float pide = 0;
        for (int i = 0; i < acciones.getChildCount(); i++) {
            View v = acciones.getChildAt(i);
            if (v.getVisibility() == View.GONE || !(v instanceof TextView)) continue;
            TextView t = (TextView) v;
            boolean delDirecto = t == directo;                               // (cambia de texto: se cuenta el más largo)
            pide += t.getPaint().measureText(delDirecto ? "Volver al directo" : String.valueOf(t.getTag())) + t.getPaddingLeft() + t.getPaddingRight() + (delDirecto ? dp(6) : icono() + t.getCompoundDrawablePadding());
        }
        boolean nombres = pide <= hay;
        for (int i = 0; i < acciones.getChildCount(); i++) {
            View v = acciones.getChildAt(i);
            if (v.getTag() instanceof String) ((TextView) v).setText(nombres ? (String) v.getTag() : "");
        }
    }
    private int icono() { return dp(20); }

    public void ponerReproduciendo(boolean si) {
        playPausa.setImageResource(si ? R.drawable.ic_pausa : R.drawable.ic_play);
        playPausa.setContentDescription(si ? "Pausa" : "Seguir");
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
        directo.setText(enDirecto ? "En directo" : "Volver al directo");
        GradientDrawable g = redondo(enDirecto ? ACENTO : 0x40FFFFFF);
        g.setCornerRadius(dp(6));
        directo.setBackground(g);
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

    private static LinearLayout.LayoutParams margen(int izq) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2); p.leftMargin = izq; return p; }

    /** La letra de los botones de abajo: crece con la del móvil, pero solo un poco (tienen que caber todos). */
    private TextView letra() {
        TextView t = Letra.nueva(act, false, 13, Color.WHITE);
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, 13 * Math.min(1.15f, act.getResources().getConfiguration().fontScale));
        t.setSingleLine(true);
        return t;
    }

    /** Un botón con su icono y su nombre al lado: se entiende sin probar. */
    private TextView conNombre(int icono, String nombre, View.OnClickListener al) {
        TextView t = letra();
        t.setText(nombre);
        t.setTag(nombre);
        t.setContentDescription(nombre);
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setPadding(dp(11), 0, dp(11), 0);
        t.setMinimumHeight(dp(44)); t.setMinHeight(dp(44));                   // (pequeño a la vista, cómodo para el dedo)
        android.graphics.drawable.Drawable d = act.getDrawable(icono).mutate();
        d.setBounds(0, 0, icono(), icono());
        t.setCompoundDrawables(d, null, null, null);
        t.setCompoundDrawablePadding(dp(6));
        t.setOnClickListener(v -> { al.onClick(v); mostrar(); });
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

    private ImageButton grande(int icono, int lado, View.OnClickListener al) {
        ImageButton b = boton(icono, al);
        b.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(lado), dp(lado));
        lp.setMargins(dp(28), 0, dp(28), 0);
        b.setLayoutParams(lp);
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

package es.ivan.tvsp;

import android.content.Context;
import android.graphics.Typeface;
import android.util.TypedValue;
import android.widget.TextView;

/** La letra de la app en las pantallas que no son web (el reproductor): la misma Archivo, en dos cortes. */
final class Letra {
    private Letra() { }
    private static Typeface titulos, texto;

    /** Condensada y gruesa, como en un cartel de cine: nombres de canal y títulos. */
    static Typeface titulos(Context c) { return titulos != null ? titulos : (titulos = leer(c, "titulos", Typeface.DEFAULT_BOLD)); }
    /** La normal. */
    static Typeface texto(Context c) { return texto != null ? texto : (texto = leer(c, "texto", Typeface.DEFAULT)); }

    private static Typeface leer(Context c, String archivo, Typeface siFalla) {
        try { return Typeface.createFromAsset(c.getAssets(), "web/fuentes/" + archivo + ".ttf"); } catch (Exception e) { return siFalla; }
    }

    static TextView nueva(Context c, boolean titulo, int sp, int color) {
        TextView t = new TextView(c);
        t.setTypeface(titulo ? titulos(c) : texto(c));
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setIncludeFontPadding(false);
        return t;
    }
}

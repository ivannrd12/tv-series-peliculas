package es.ivan.tvsp;

import android.animation.TimeInterpolator;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

/**
 * «Datos del partido», a la derecha del vídeo: cómo van, qué ha pasado, los onces y la clasificación.
 *
 * Es una página de la propia app (assets/web/panel.html) con el mismo aspecto que la ficha del partido. Lo que enseña lo
 * prepara la interfaz (web/js/reproduccion/panel.js) y llega por MainActivity → ReproductorActivity.ponerPanel.
 * Se deja cargada unos segundos después de empezar a verse un canal con partido (preparar), para que al abrirla salga al momento; en los aparatos
 * con poca memoria, la primera vez que se abre.
 */
final class PanelPartido {
    private static final String ORIGEN = "https://appassets.androidplatform.net";
    private final Activity act;
    private final FrameLayout raiz;
    private final boolean enTele;
    private WebView web;
    private boolean lista, abierto;
    private String html = "";

    PanelPartido(Activity act, FrameLayout raiz, boolean enTele) { this.act = act; this.raiz = raiz; this.enTele = enTele; }

    boolean abierto() { return abierto; }

    /** Dejarla cargada, sin enseñarla. */
    void preparar(String h) {
        if (web != null || h == null || h.isEmpty()) return;
        android.app.ActivityManager m = (android.app.ActivityManager) act.getSystemService(Activity.ACTIVITY_SERVICE);
        android.app.ActivityManager.MemoryInfo i = new android.app.ActivityManager.MemoryInfo();
        m.getMemoryInfo(i);
        if (m.isLowRamDevice() || i.lowMemory || i.availMem < 350_000_000L) return;
        html = h; crear(); web.setVisibility(View.INVISIBLE);
    }
    private void avisar() { MainActivity.ejecutarEnWeb("window.alMirarPartido && alMirarPartido(" + abierto + ")"); }

    void abrir(String h) {
        if (h == null || h.isEmpty()) return;
        html = h;
        if (web == null) crear();
        if (!abierto) {
            abierto = true;
            web.setVisibility(View.VISIBLE);
            web.setTranslationX(web.getLayoutParams().width);
            TimeInterpolator frenar = new DecelerateInterpolator();
            web.animate().translationX(0).setDuration(enTele ? 160 : 220).setInterpolator(frenar).withLayer().withEndAction(null);      // (withLayer: se mueve una foto de la página, no la página)
            avisar();
        }
        pintar();
    }

    /** Han llegado datos nuevos del canal que se ve ("" = ya no hay partido). */
    void poner(String h) {
        if (h.isEmpty()) { cerrar(); return; }
        if (web != null) { html = h; if (abierto) pintar(); }
    }

    void cerrar() {
        if (!abierto) return;
        abierto = false; avisar();
        WebView w = web;
        if (w == null) return;
        w.animate().translationX(w.getWidth()).setDuration(160).withLayer().withEndAction(() -> { if (!abierto) w.setVisibility(View.GONE); });
        if (lista) w.evaluateJavascript("cerrarPanel()", null);
    }

    /** Mando y teclado con el panel puesto: ▲▼ mueven, ◀▶ cambian de pestaña (◀ en la primera lo cierra) y Atrás lo cierra. */
    boolean tecla(KeyEvent e) {
        if (!abierto) return false;
        int k = e.getKeyCode();
        String t = k == KeyEvent.KEYCODE_DPAD_UP ? "arriba" : k == KeyEvent.KEYCODE_DPAD_DOWN ? "abajo" : k == KeyEvent.KEYCODE_DPAD_LEFT ? "izq" : k == KeyEvent.KEYCODE_DPAD_RIGHT ? "der" : "";
        if (k == KeyEvent.KEYCODE_BACK) { if (e.getAction() == KeyEvent.ACTION_UP) cerrar(); return true; }
        if (t.isEmpty()) return false;
        if (e.getAction() == KeyEvent.ACTION_DOWN && lista) web.evaluateJavascript("teclaPanel('" + t + "')", r -> { if ("\"fuera\"".equals(r)) cerrar(); });
        return true;
    }

    void liberar() { abierto = false; if (web != null) { raiz.removeView(web); web.destroy(); web = null; lista = false; } }

    private void pintar() { if (lista && web != null) web.evaluateJavascript("ponerPanel(" + JSONObject.quote(html) + "," + enTele + ")", null); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void crear() {
        float dp = act.getResources().getDisplayMetrics().density;
        WebViewAssetLoader cargador = new WebViewAssetLoader.Builder().addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(act)).build();
        web = new WebView(act);
        web.setBackgroundColor(Color.rgb(14, 12, 16));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setFocusable(!enTele);                                    // (en la tele, las teclas las reparte el reproductor)
        web.setClickable(true);
        web.addJavascriptInterface(new Object() { @JavascriptInterface public void cerrar() { act.runOnUiThread(PanelPartido.this::cerrar); } }, "PanelNativo");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest p) { return cargador.shouldInterceptRequest(p.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest p) { return !MainActivity.esDeLaApp(p.getUrl()); }
            @Override public void onPageFinished(WebView v, String u) { if (v == web) { lista = true; pintar(); } }
            /** Android ha cerrado la página (falta de memoria): el vídeo sigue; la próxima vez se abre otra. */
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { abierto = false; raiz.removeView(v); v.destroy(); if (v == web) { web = null; lista = false; } return true; }
        });
        int ancho = (int) Math.min(act.getResources().getDisplayMetrics().widthPixels * 0.92f, (enTele ? 480 : 400) * dp);
        // Debajo de los avisos de gol, encima de todo lo demás
        raiz.addView(web, new FrameLayout.LayoutParams(ancho, -1, Gravity.END));
        web.loadUrl(ORIGEN + "/web/panel.html");
    }
}

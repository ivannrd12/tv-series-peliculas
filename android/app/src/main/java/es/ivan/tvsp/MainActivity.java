package es.ivan.tvsp;

import java.util.List;

import java.util.ArrayList;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;
import org.json.JSONArray;

/**
 * Pantalla principal: la interfaz web (carpeta assets/web, ver web/js/nucleo/base.js)
 * dentro de un WebView, servida como https://appassets.androidplatform.net/web/.
 *
 * La web llama a Android con "window.Nativo" (clase Puente, aquí abajo) y Android
 * le contesta llamando a funciones "window.al…" (lista completa en web/js/puente.js).
 * Para ver algo, la web llama a Nativo.reproducir y se abre ReproductorActivity.
 * En la tele, además, arranca ReceptorService (lo que mandan los móviles, el
 * mando desde el móvil y el punto de encuentro de la sincronización).
 */
public class MainActivity extends Activity {

    /** Dirección "falsa" con la que Android sirve los archivos de la app como una web https. */
    private static final String ORIGEN = "https://appassets.androidplatform.net";
    private static final int PEDIR_VIDEO = 1;
    private static final int PEDIR_VOZ = 2;
    private static final int PEDIR_ARCHIVO = 3;
    private static final int PEDIR_CARPETA = 4;
    private android.webkit.ValueCallback<Uri[]> alElegirArchivo;
    private volatile String listaPendiente;

    private WebView web;
    /** La pantalla principal abierta (para que el reproductor le diga cosas a la web), o null. */
    private static MainActivity viva;

    /** ¿Se está viendo esta pantalla? (con el reproductor u otra app encima, no) */
    static volatile boolean delante;
    /** La pantalla principal si se está viendo, o null: solo desde ella deja Android abrir otras pantallas. */
    static MainActivity siDelante() { return delante ? viva : null; }

    /** Ejecutar JavaScript en la web (desde el reproductor u otras partes). Si no está abierta, nada. */
    static void ejecutarEnWeb(String js) {
        MainActivity m = viva;
        if (m != null && m.web != null) m.runOnUiThread(() -> m.web.evaluateJavascript(js, null));
    }
    private SharedPreferences ajustes;
    /** Lo que ha mandado un móvil y falta por reproducir (JSON), o null. */
    private volatile String pendiente;
    private Descargas descargas;

    /** Lo que ocupan las barras del sistema, en píxeles de la web. Se guarda: así la próxima vez ya se pinta bien desde el principio. */
    private void ponerMargenes(int arriba, int abajo) {
        float d = getResources().getDisplayMetrics().density;
        String m = Math.round(arriba / d) + "," + Math.round(abajo / d);
        if (m.equals(margenes)) return;
        margenes = m;
        ajustes.edit().putString("margenes", m).apply();
        if (web != null) web.evaluateJavascript("window.alCambiarMargenes && alCambiarMargenes(" + m + ")", null);
    }
    private volatile String margenes = "";

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        viva = this;
        ajustes = getSharedPreferences("ajustes", MODE_PRIVATE);
        descargas = new Descargas(this);
        Actualizador.limpiar(this);
        if (!ReproductorActivity.abierto()) Grabador.limpiar(new java.io.File(getCacheDir(), "directo"));
        if (!esTele(this)) {
            try { descargas.reanudar(); } catch (Exception ignorado) { }
            Grabaciones.reprogramar(this);           // las que Android cortó o cuyas alarmas quitó al cerrar la app
        }

        // La web va dentro de un marco: el marco deja el hueco de las barras del sistema
        marco = new android.widget.FrameLayout(this);
        marco.setBackgroundColor(0xFF000000);
        setContentView(marco);
        // La imagen va de borde a borde, también por debajo de la barra de estado y de la de botones: lo que
        // ocupan se le dice a la web (--barra-t y --barra-b en estilo.css), que deja ese sitio a sus botones.
        // El teclado sí empuja la pantalla hacia arriba. (En Android 10 y anteriores, como siempre: con hueco.)
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(0);
            getWindow().setNavigationBarColor(0);
        }
        marco.setOnApplyWindowInsetsListener((v, ins) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = ins.getInsets(android.view.WindowInsets.Type.systemBars()
                        | android.view.WindowInsets.Type.displayCutout());
                int teclado = ins.getInsets(android.view.WindowInsets.Type.ime()).bottom;
                v.setPadding(i.left, 0, i.right, teclado);
                ponerMargenes(i.top, teclado > 0 ? 0 : i.bottom);
            } else v.setPadding(ins.getSystemWindowInsetLeft(), ins.getSystemWindowInsetTop(), ins.getSystemWindowInsetRight(), ins.getSystemWindowInsetBottom());
            return ins;
        });

        montarWeb();

        // En el móvil se ve la barra de estado (hora, batería) sobre el fondo oscuro de la app,
        // en vez de dejar una franja negra vacía arriba
        if (!esTele(this)) {
            getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
            getWindow().setStatusBarColor(0xFF000000);
            getWindow().setNavigationBarColor(0xFF000000);
        }
        guardarPendiente(getIntent());
        if (listaPendiente == null) ListaM3u.borrar(this);       // (si la app se cerró a medias de leerla: lleva el usuario y la contraseña)
        if (esTele(this)) {
            ReceptorService.arrancar(this);       // para recibir lo que manden los móviles
            ReceptorService.alCambiarPerfiles = () -> runOnUiThread(() -> { if (web != null)
                web.evaluateJavascript("window.alCambioRemoto && window.alCambioRemoto()", null); });
            pedirPermisoAbrirSola();
        }
        cargarWeb();
    }

    private android.widget.FrameLayout marco;
    private long ultimaCaida;

    /** Crea la web (sin cargarla) y la pone en la pantalla. */
    private void montarWeb() {
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);      // (solo la de pruebas: android/pruebas/emulador.py)
        web = new WebView(this);
        web.setVerticalScrollBarEnabled(false);
        web.setBackgroundColor(0xFF000000);          // mismo fondo oscuro que la web: sin destello blanco
        marco.addView(web);
        WebSettings w = web.getSettings();
        w.setJavaScriptEnabled(true);
        w.setDomStorageEnabled(true);                // localStorage e IndexedDB: lista, perfiles, carátulas…
        w.setDatabaseEnabled(true);
        w.setMediaPlaybackRequiresUserGesture(false);
        // La web es "https" (la de la app) pero la caja, las teles y muchas carátulas van por "http": permitirlo
        w.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        w.setUserAgentString(w.getUserAgentString() + " TVSPApp/1");
        // Tamaño de letra fijo: si no, el tamaño de letra del sistema agranda toda la web y no cabe
        w.setTextZoom(100);
        if (esTele(this)) {
            // En la tele la web elige su ancho (Ajustes → Tamaño de la interfaz) y se ajusta a la pantalla
            w.setUseWideViewPort(true);
            w.setLoadWithOverviewMode(true);
        }

        // Los archivos de assets/web se sirven en https://appassets.androidplatform.net/web/...
        // y la lista M3U guardada en https://appassets.androidplatform.net/datos/lista.m3u
        WebViewAssetLoader cargador = new WebViewAssetLoader.Builder()
                .addPathHandler("/datos/", new WebViewAssetLoader.InternalStoragePathHandler(this, ListaM3u.carpeta(this)))
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest pet) {
                return cargador.shouldInterceptRequest(pet.getUrl());
            }

            /**
             * Android ha cerrado la página por falta de memoria (pasa en las teles justas mientras se ve un vídeo).
             * Sin esto cerraba también la app entera, con el vídeo. Se monta otra y se vuelve a donde se estaba.
             */
            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                Diagnostico.apuntar("Android ha cerrado la página" + (d != null && d.didCrash() ? " (un fallo)" : " (falta de memoria)") + ": se vuelve a cargar");
                String donde = v.getUrl();
                boolean seguidas = System.currentTimeMillis() - ultimaCaida < 20_000;      // dos seguidas: puede ser esa pantalla; a la portada
                ultimaCaida = System.currentTimeMillis();
                marco.removeView(v); v.destroy();
                montarWeb();
                if (donde != null && esDeLaApp(Uri.parse(donde)) && !seguidas) web.loadUrl(donde); else cargarWeb();
                return true;
            }

            /**
             * Enlaces que salen de la app (tráiler de YouTube, "intent://", etc.): se abren con
             * la app que corresponda del sistema, no dentro de la pantalla de la app.
             * Así nunca aparece "ERR_UNKNOWN_URL_SCHEME".
             */
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pet) {
                Uri u = pet.getUrl();
                if (esDeLaApp(u)) return false;
                try {
                    Intent i = "intent".equals(u.getScheme())
                            ? Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME)
                            : new Intent(Intent.ACTION_VIEW, u);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception e) {
                    android.widget.Toast.makeText(MainActivity.this,
                            "No hay ninguna app para abrir esto", android.widget.Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });
        // alert()/confirm() y elegir un archivo (la lista M3U) desde la web
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (alElegirArchivo != null) alElegirArchivo.onReceiveValue(null);
                alElegirArchivo = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(Intent.createChooser(i, "Elige tu lista M3U"), PEDIR_ARCHIVO); }
                catch (Exception e) {
                    alElegirArchivo = null;
                    android.widget.Toast.makeText(MainActivity.this, "Este aparato no tiene explorador de archivos",
                            android.widget.Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }
        });

        // "Nativo" es el puente: desde JavaScript se llama Nativo.reproducir(...), etc.
        web.addJavascriptInterface(new Puente(), "Nativo");
    }

    /** ¿Es una página de la propia app? La dirección entera, sin parecidos: lo que se abre aquí dentro puede usar «Nativo». */
    static boolean esDeLaApp(Uri u) { return "https".equals(u.getScheme()) && "appassets.androidplatform.net".equals(u.getHost()) && u.getPort() == -1; }

    /** ¿Estamos en una tele (Google TV / Android TV) o en un móvil? */
    /** Lo que la web pide a los demás aparatos de casa (varios a la vez, y ninguno espera a los demás). */
    private static final java.util.concurrent.ExecutorService DE_CASA = java.util.concurrent.Executors.newCachedThreadPool();
    static boolean esTele(Context c) {
        UiModeManager ui = (UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
        return (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
    }

    // ------------------------------------------------------------------
    // Lo que llega desde un móvil ("Ver en la tele")
    // ------------------------------------------------------------------

    /** Si la app se abrió (o volvió delante) porque un móvil mandó algo, se apunta. */
    private void guardarPendiente(Intent i) {
        if (i != null && i.hasExtra("lista")) { listaPendiente = i.getStringExtra("lista"); i.removeExtra("lista"); }
        if (i == null || (!i.hasExtra("clave") && !i.hasExtra("partido"))) return;
        try {
            JSONObject p = new JSONObject().put("clave", i.getStringExtra("clave")).put("inicio", i.getDoubleExtra("inicio", 0));
            if (i.getLongExtra("partido", 0) > 0) p.put("partido", i.getLongExtra("partido", 0));      // de la notificación de un partido
            pendiente = p.toString();
        } catch (Exception ignorado) { }
        i.removeExtra("clave"); i.removeExtra("partido");
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        guardarPendiente(i);
        // Si la web ya está cargada, que lo reproduzca ya; si no, lo pedirá ella al arrancar
        web.evaluateJavascript("window.revisarPendiente && window.revisarPendiente()", null);
    }

    /**
     * Para que la tele pueda abrir la app SOLA cuando un móvil le manda algo (con la app
     * cerrada), Android pide el permiso "Mostrar sobre otras apps". Se pide una sola vez.
     */
    private void pedirPermisoAbrirSola() {
        if (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this)
                || ajustes.getBoolean("permiso-pedido", false)) return;
        ajustes.edit().putBoolean("permiso-pedido", true).apply();
        new AlertDialog.Builder(this)
                .setTitle("Recibir desde el móvil")
                .setMessage("Para que, al mandar algo desde el móvil, la app se abra sola en la tele "
                        + "aunque esté cerrada, activa «Mostrar sobre otras apps» en la siguiente pantalla.\n\n"
                        + "Si no lo activas, solo funcionará con la app abierta.")
                .setPositiveButton("Activar", (d, b) -> {
                    try {
                        startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:" + getPackageName())));
                    } catch (Exception e) {      // algunas teles no tienen esa pantalla
                        new AlertDialog.Builder(this).setMessage("Esta tele no permite activarlo. "
                                + "Para recibir desde el móvil, deja la app abierta.").setPositiveButton("Vale", null).show();
                    }
                })
                .setNegativeButton("Ahora no", null)
                .show();
    }

    private static boolean notiPedida;
    /** Android 13+: permiso para las notificaciones. Una vez por arranque: lo piden varias cosas a la vez, y pedirlo cuando
     *  ya se ha dicho que no dos veces solo hace parpadear la app. En la tele no hay notificaciones. */
    private void pedirNotificaciones() {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < 33 || notiPedida || esTele(this) || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
            notiPedida = true;
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 77);
        });
    }

    private void cargarWeb() {
        web.loadUrl(ORIGEN + "/web/index.html");
    }

    // ------------------------------------------------------------------
    // Puente JavaScript <-> Android
    // (estos métodos se ejecutan en otro hilo: lo que toca la pantalla va con runOnUiThread)
    // ------------------------------------------------------------------

    private class Puente {
        /** La web pide reproducir algo: se abre el reproductor de Android con esos datos (JSON). */
        @JavascriptInterface
        public void reproducir(String datosJson) {
            runOnUiThread(() -> {
                String datos = Cuenta.completar(MainActivity.this, datosJson);
                if (Emisor.activo() && !datos.contains("\"bajada\":true")) Emisor.dejar();          // lo que se estaba transmitiendo gasta la misma conexión
                if (ReproductorActivity.abierto()) try {                // el de la ventana flotante: su conexión se suelta antes de pedir la otra
                    JSONObject d = new JSONObject(datos);
                    long iba = ReproductorActivity.cerrarElDeAntes(d.optString("clave"));
                    if (iba > 0) datos = d.put("inicio", iba).toString();
                } catch (Exception raro) { ReproductorActivity.cerrarElDeAntes(""); }
                Intent i = new Intent(MainActivity.this, ReproductorActivity.class);
                i.putExtra("datos", datos);
                startActivityForResult(i, PEDIR_VIDEO);
            });
        }

        /** Descargar la lista M3U de una dirección. Contesta en window.alListaBajada(ok, error). */
        @JavascriptInterface
        public void bajarLista(String url) {
            new Thread(() -> {
                String error = null;
                try { ListaM3u.descargar(MainActivity.this, Cuenta.completar(MainActivity.this, url)); }
                catch (Exception e) { error = e.getMessage() != null ? e.getMessage() : "No se pudo descargar la lista"; }
                final String js = "window.alListaBajada && window.alListaBajada(" + (error == null) + ","
                        + JSONObject.quote(error == null ? "" : error) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        // --- Cuenta IPTV, cifrada (Cuenta.java). La web solo ve "{U}" y "{P}".
        @JavascriptInterface
        public boolean guardarCuenta(String usuario, String clave) {
            try { Cuenta.guardar(MainActivity.this, usuario, clave); return true; } catch (Exception e) { return false; }
        }
        /** La de otra lista ("" y "" la borra): en las direcciones, {U:id} y {P:id}. */
        @JavascriptInterface
        public boolean guardarCuentaDe(String id, String usuario, String clave) {
            try { Cuenta.guardarDe(MainActivity.this, id, usuario, clave); return true; } catch (Exception e) { return false; }
        }
        // --- Actualizar la app (Actualizador.java; web/js/datos/actualizar.js)
        @JavascriptInterface
        public String tipoInstalacion() { return "android"; }
        @JavascriptInterface
        public void actualizar(String json) { Actualizador.empezar(MainActivity.this, json); }
        /** Si hay una a medias (Android pudo cerrar la app): {estado, valor, version} o "". */
        @JavascriptInterface
        public String actualizando() { return Actualizador.estado(MainActivity.this); }
        /** Abrir otra vez la pantalla del permiso o el aviso de Android que se cerró sin contestar. */
        @JavascriptInterface
        public void seguirActualizando() { Actualizador.pulsarSeguir(MainActivity.this); }
        @JavascriptInterface
        public void cancelarActualizar() { Actualizador.cancelar(MainActivity.this); }
        // --- Tus vídeos (móvil): CarpetaVideos.java y web/js/datos/misvideos.js
        @JavascriptInterface
        public void elegirCarpeta() {
            runOnUiThread(() -> {
                try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PEDIR_CARPETA); }
                catch (Exception e) { ejecutarEnWeb("window.alElegirCarpeta && alElegirCarpeta(null)"); }
            });
        }
        @JavascriptInterface
        public void videosDeCarpeta(String id) {
            new Thread(() -> {
                JSONArray l = CarpetaVideos.videos(MainActivity.this, id);
                ejecutarEnWeb("window.alVideosDeCarpeta && alVideosDeCarpeta(" + JSONObject.quote(id) + "," + (l == null ? "null" : l.toString()) + ")");
            }).start();
        }

        // --- Grabaciones (móvil): Grabaciones.java y GrabacionServicio.java
        @JavascriptInterface
        public String programarGrabacion(String json) {
            try { return Grabaciones.programar(MainActivity.this, new JSONObject(json)); }
            catch (Exception e) { return "No se pudo programar la grabación"; }
        }
        @JavascriptInterface
        public String grabaciones() { return Grabaciones.lista(MainActivity.this); }
        @JavascriptInterface
        public void borrarGrabacion(String id) { Grabaciones.borrar(MainActivity.this, id); }
        @JavascriptInterface
        public void pararGrabacion() { GrabacionServicio.parar(MainActivity.this, "parada"); }
        @JavascriptInterface
        public long espacioLibre() { return Grabaciones.carpeta(MainActivity.this).getUsableSpace(); }
        /** Lo que ocupa: { app, datos (con lo descargado y grabado), temporal } en bytes; "" si este Android no lo dice. */
        @JavascriptInterface
        public String ocupa() {
            if (Build.VERSION.SDK_INT < 26) return "";
            try {
                android.app.usage.StorageStats s = getSystemService(android.app.usage.StorageStatsManager.class)
                        .queryStatsForPackage(android.os.storage.StorageManager.UUID_DEFAULT, getPackageName(), android.os.Process.myUserHandle());
                return new JSONObject().put("app", s.getAppBytes()).put("datos", s.getDataBytes() - s.getCacheBytes()).put("temporal", s.getCacheBytes()).toString();
            } catch (Exception e) { return ""; }
        }

        /** Tele: su dirección en la Wi‑Fi, para el QR de «mandar la lista desde el móvil». */
        @JavascriptInterface
        public String miDireccion() { return ReceptorService.miDireccion(); }
        /** Lo que lleva el QR de «mandar la lista»: quien lo escanea está delante de esta tele, así que no hay que preguntar. */
        @JavascriptInterface
        public String codigoLista() { return ReceptorService.codigo(); }
        // --- Los aparatos de casa conectados con este: Hogar.java ---
        @JavascriptInterface
        public String soy() { return Casa.hogar(MainActivity.this).id; }
        /** [{ id, nombre, papel, por, no?, t }] */
        @JavascriptInterface
        public String enlazados() { return Casa.hogar(MainActivity.this).lista(); }
        @JavascriptInterface
        public void olvidarAparato(String id) { Casa.hogar(MainActivity.this).olvidar(id); if (MainActivity.esTele(MainActivity.this)) ReceptorService.puerta(MainActivity.this).olvidarSesiones(id); }
        @JavascriptInterface
        public void ponerNombre(String n) { Casa.hogar(MainActivity.this).ponerNombre(n); ReceptorService.otroNombre(); }
        /** Conectar con una tele o un ordenador: allí sale un número y aquí se escribe. Contesta en window.alEnlazar({ base, paso, nombre }). */
        @JavascriptInterface
        public void enlazar(String base) { new Thread(() -> Casa.hogar(MainActivity.this).enlazar(base, this::alEnlazar)).start(); }
        @JavascriptInterface
        public void enlazarNumero(String n) { new Thread(() -> Casa.hogar(MainActivity.this).numero(n, this::alEnlazar)).start(); }
        @JavascriptInterface
        public void enlazarDejar() { Casa.hogar(MainActivity.this).dejar(); }
        private void alEnlazar(JSONObject o) { runOnUiThread(() -> web.evaluateJavascript("window.alEnlazar && window.alEnlazar(" + o + ")", null)); }
        @JavascriptInterface
        public void presentarse(String base) { new Thread(() -> { try { Casa.hogar(MainActivity.this).presentarse(base); } catch (Exception ignorado) { } }).start(); }
        /** Pedir algo a uno de casa (o a esta misma tele, 127.0.0.1), cifrado. Contesta en window.alRespuestaWeb(id, ok, texto o "HTTP 401"). */
        @JavascriptInterface
        public void casa(String id, String base, String ruta, String cuerpo, int ms) {
            DE_CASA.execute(() -> {
                boolean ok = false; String t;
                try { Hogar.Respuesta r = Casa.pedir(MainActivity.this, base, ruta, cuerpo == null || cuerpo.equals("undefined") || cuerpo.equals("null") ? null : Cifra.utf(cuerpo), ms > 0 ? ms : 5000); ok = r.codigo == 200; t = ok ? r.texto() : "HTTP " + r.codigo; }
                catch (Exception e) { t = e.getMessage() == null ? "no responde" : e.getMessage(); }
                final String js = "window.alRespuestaWeb && window.alRespuestaWeb(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(t) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }

        @JavascriptInterface
        public boolean hayCuenta() { return Cuenta.hay(MainActivity.this); }

        // --- «Datos del partido» en el reproductor (lo prepara reproduccion/panel.js) ---
        @JavascriptInterface
        public void panelPartido(String clave, String html, String partido) {
            long id = 0; try { id = Long.parseLong(partido); } catch (Exception ignorado) { }
            ReproductorActivity.ponerPanel(clave, html == null ? "" : html, id);
        }
        /** Avisos de gol en este móvil (Goles.java): {activo, clave, via, favoritos, cajas, nombre}. */
        @JavascriptInterface
        public void avisosGol(String json) {
            try {
                if (new JSONObject(json).optBoolean("activo")) pedirNotificaciones();
            } catch (Exception ignorado) { }
            Goles.configurar(MainActivity.this, json);
        }
        @JavascriptInterface
        public void avisoPartido(String texto) { ReproductorActivity.avisoPartido(texto); }

        // --- Vigilancia de la cuenta (móviles, opcional): VigilaCuenta.java ---
        @JavascriptInterface
        public void vigilarCuenta(String json) {
            try {
                if (new JSONObject(json).optBoolean("activa")) pedirNotificaciones();
            } catch (Exception ignorado) { }
            VigilaCuenta.configurar(MainActivity.this, json);
        }
        @JavascriptInterface
        public String historialCuenta() { return VigilaCuenta.historial(MainActivity.this); }
        @JavascriptInterface
        public void borrarHistorialCuenta() { VigilaCuenta.borrarHistorial(MainActivity.this); }
        /**
         * Petición web sin las limitaciones del navegador (los servidores IPTV no dejan a una web
         * pedirles nada directamente). Pone el usuario y la contraseña ({U}/{P}).
         * Contesta en window.alRespuestaWeb(id, ok, texto).
         */
        @JavascriptInterface
        public void pedirWeb(String id, String url) { pedirWebCon(id, url, "{}"); }

        /** Igual, con cabeceras propias (para servidores que no son el del proveedor). */
        @JavascriptInterface
        public void pedirWebCon(String id, String url, String cabeceras) {
            new Thread(() -> {
                boolean ok = false; String texto = "";
                try {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection)
                            new java.net.URL(Cuenta.completar(MainActivity.this, url)).openConnection();
                    c.setConnectTimeout(5000); c.setReadTimeout(8000);
                    JSONObject cab = new JSONObject(cabeceras == null || cabeceras.isEmpty() ? "{}" : cabeceras);
                    // Las APIs con clave (fútbol) quieren solo sus cabeceras: sin el "soy VLC" de los canales
                    if (cab.length() == 0) c.setRequestProperty("User-Agent", "VLC/3.0.20 LibVLC/3.0.20");
                    try {
                        for (java.util.Iterator<String> it = cab.keys(); it.hasNext(); ) { String k = it.next(); c.setRequestProperty(k, cab.getString(k)); }
                    } catch (Exception ignorado) { }
                    c.setInstanceFollowRedirects(true);
                    ok = c.getResponseCode() == 200;
                    try (java.io.InputStream in = ok ? c.getInputStream() : c.getErrorStream()) {
                        if (in != null) {
                            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
                            byte[] t = new byte[16384]; int n;
                            while ((n = in.read(t)) > 0 && b.size() < 10_000_000) b.write(t, 0, n);   // un día entero de partidos ocupa varios MB
                            texto = b.toString("UTF-8");
                        }
                    }
                    c.disconnect();
                } catch (Exception e) { texto = e.getMessage() != null ? e.getMessage() : "error"; }
                final String js = "window.alRespuestaWeb && window.alRespuestaWeb(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(texto) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        /** Dejar un texto en una dirección https (los avisos de fallos: web/js/datos/informes.js). Contesta en window.alRespuestaWeb(id, ok, texto). */
        @JavascriptInterface
        public void mandarWeb(String id, String url, String texto) {
            new Thread(() -> {
                boolean ok = false; String r = "";
                try {
                    if (!url.startsWith("https://")) throw new Exception("solo https");
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setConnectTimeout(8000); c.setReadTimeout(10000); c.setRequestMethod("POST"); c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "text/plain; charset=utf-8"); c.setRequestProperty("User-Agent", "Telon/" + version());
                    try (java.io.OutputStream o = c.getOutputStream()) { o.write(texto.getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
                    int n = c.getResponseCode(); ok = n >= 200 && n < 300; r = "HTTP " + n;
                    c.disconnect();
                } catch (Exception e) { r = e.getMessage() != null ? e.getMessage() : "error"; }
                final String js = "window.alRespuestaWeb && window.alRespuestaWeb(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(r) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        /** Modelo y versión de Android (sin el nombre que le haya puesto su dueño). */
        @JavascriptInterface
        public String sistema() { return android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + ", Android " + android.os.Build.VERSION.RELEASE; }

        /** Qué contesta el servidor de un vídeo (solo el principio): MiraInicio.java → window.alMirarInicio(id, json). */
        @JavascriptInterface
        public void mirarInicio(String id, String url, int bytes) {
            new Thread(() -> {
                java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
                JSONObject r = MiraInicio.mirar(Cuenta.completar(MainActivity.this, url), Math.max(1024, Math.min(1_000_000, bytes)), b);
                try { r.put("b64", android.util.Base64.encodeToString(b.toByteArray(), android.util.Base64.NO_WRAP)); } catch (Exception ignorado) { }
                runOnUiThread(() -> web.evaluateJavascript("window.alMirarInicio && window.alMirarInicio(" + JSONObject.quote(id) + "," + r + ")", null));
            }).start();
        }

        /** El menú de compartir de Android, con un texto (el informe de «Comprobar por qué no se ve»). */
        @JavascriptInterface
        public void compartirTexto(String texto) {
            runOnUiThread(() -> {
                try { startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, texto), null)); }
                catch (Exception ignorado) { }
            });
        }

        /** Ya leída la lista descargada: borrar el archivo (lleva el usuario y la contraseña dentro). */
        @JavascriptInterface
        public void borrarListaLeida() { //noinspection ResultOfMethodCallIgnored
            ListaM3u.archivo(MainActivity.this).delete(); }
        /** Solo para lo que tiene que salir del aparato tal cual (mandar la lista a una tele de casa). */
        @JavascriptInterface
        public String completar(String texto) { return Cuenta.completar(MainActivity.this, texto); }

        /** Tele: lista que ha mandado un móvil y falta por cargar ({tipo, url|nombre}) o "". */
        @JavascriptInterface
        public String listaPendiente() {
            String l = listaPendiente;
            listaPendiente = null;
            return l == null ? "" : l;
        }

        /** Nombre de este aparato (el que verán los móviles al mandar algo a esta tele). */
        @JavascriptInterface
        public String nombre() { return Casa.hogar(MainActivity.this).nombre(); }

        /** true en la tele (mando), false en un móvil (táctil). */
        @JavascriptInterface
        public boolean esTele() {
            return MainActivity.esTele(MainActivity.this);
        }

        /** Lo que mandó un móvil y falta por reproducir (se entrega una sola vez). */
        @JavascriptInterface
        public String pendiente() {
            String p = pendiente;
            pendiente = null;
            return p == null ? "" : p;
        }

        // --- Avisos de partidos y programas ---
        @JavascriptInterface
        public void programarAvisos(String json) {
            if (!json.equals("[]")) pedirNotificaciones();
            Avisos.programar(MainActivity.this, json);
        }

        // --- Descargas (móviles) ---
        @JavascriptInterface
        public void descargar(String datosJson) {
            try {
                pedirNotificaciones();                               // (para la del progreso)
                descargas.descargar(new JSONObject(datosJson));       // con {U} y {P}: se ponen al descargar, no se guardan
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this,
                        "Descargando con la Wi‑Fi. Está en Lo mío → Guardado.",
                        android.widget.Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this,
                        "No se pudo descargar", android.widget.Toast.LENGTH_SHORT).show());
            }
        }

        /** Lista de descargas con su estado (JSON). */
        @JavascriptInterface
        public String descargas() { return descargas.lista().toString(); }

        /** Archivo ya descargado de esa película/episodio ("" si no hay). */
        @JavascriptInterface
        public String descargada(String clave) { return descargas.archivo(clave); }

        @JavascriptInterface
        public void borrarDescarga(String clave) { descargas.borrar(clave); }
        /** si: dejarla en pausa; no: que siga por donde iba (también una que dio error). */
        @JavascriptInterface
        public void pausarDescarga(String clave, boolean si) { descargas.pausar(clave, si); }

        /** Botón del micrófono del buscador: escuchar y devolver el texto a la web. */
        @JavascriptInterface
        public void voz() {
            runOnUiThread(MainActivity.this::escucharVoz);
        }

        /** Botón "Salir de la app" del menú: cerrarla del todo (no dejarla en segundo plano). */
        /** Tele: poner nuestro "Seguir viendo" en la pantalla de inicio de Google TV. */
        @JavascriptInterface
        public void seguirViendo(String json) {
            new Thread(() -> {
                try { SeguirViendo.publicar(MainActivity.this, new JSONArray(json)); } catch (Exception ignorado) { }
            }).start();
        }

        /** Ajustes → Diagnóstico de reproducción. */
        @JavascriptInterface
        public String diagnostico() { return Diagnostico.texto(); }

        /** Versión de la app (Ajustes → Versión). */
        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
            catch (Exception e) { return ""; }
        }

        /** «Transmitir»: buscar en la Wi‑Fi las teles y los ordenadores con Telón, y las teles con Google Cast o con DLNA. Contesta en window.alEncontrarTeles. */
        @JavascriptInterface
        public void buscarTeles() {
            new Thread(() -> {
                final JSONArray[] a = {new JSONArray()};
                Thread t = new Thread(() -> a[0] = Descubridor.buscar(MainActivity.this, 3000));
                t.start();
                JSONArray dlna = Dlna.buscar(MainActivity.this, 4000);
                try { t.join(12_000); } catch (InterruptedException ignorado) { }
                String r = Descubridor.juntar(a[0], dlna).toString();
                runOnUiThread(() -> web.evaluateJavascript("window.alEncontrarTeles && window.alEncontrarTeles(" + r + ")", null));
            }).start();
        }

        /** Añadir una tele sin Telón escribiendo su IP. Contesta en window.alAnadirTele(tele o null, ip). */
        @JavascriptInterface
        public void telePorIp(String ip) {
            new Thread(() -> {
                JSONObject c = Descubridor.cast(ip.trim(), 3000), d = Dlna.porIp(ip.trim());
                JSONArray l = Descubridor.juntar(c == null ? new JSONArray() : new JSONArray().put(c), d == null ? new JSONArray() : new JSONArray().put(d));
                final String js = "window.alAnadirTele && window.alAnadirTele(" + (l.length() > 0 ? l.opt(0).toString() : "null") + "," + JSONObject.quote(ip.trim()) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            }).start();
        }

        /** Transmitir a una tele sin Telón (Emisor.java): { tele, clave, titulo, urls, directo, inicio… }. Cómo va, en window.alEmision(estado). */
        @JavascriptInterface
        public void emitir(String datosJson) { Emisor.poner(MainActivity.this, datosJson); }
        /** Transmitir con la pantalla apagada: ¿deja Android a Telón trabajar en segundo plano sin pararlo? "bien", "limitada" o "xiaomi" (que además tiene su propio ajuste). */
        @JavascriptInterface
        public String bateria() {
            boolean bien = ((android.os.PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
            return bien ? "bien" : Build.MANUFACTURER.equalsIgnoreCase("xiaomi") ? "xiaomi" : "limitada";
        }
        /** Lleva a donde se cambia. */
        @JavascriptInterface
        public void abrirBateria() {
            runOnUiThread(() -> {
                List<Intent> l = new ArrayList<>();
                if (Build.MANUFACTURER.equalsIgnoreCase("xiaomi")) l.add(new Intent().setClassName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity").putExtra("package_name", getPackageName()).putExtra("package_label", "Telón"));
                l.add(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                l.add(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                for (Intent i : l) try { startActivity(i); return; } catch (Exception noEsta) { }
            });
        }
        /** Lo que se está transmitiendo ahora ("" si nada). */
        @JavascriptInterface
        public String emision() { return Emisor.estado(); }
        /** seguir, pausa, ir (segundos), mas (segundos), vol (0-100), audio (cuál), parar. */
        @JavascriptInterface
        public void emisionOrden(String orden, double valor) { Emisor.orden(orden, valor); }

        /** "arriba,abajo": lo que ocupan las barras del sistema (index.html). */
        @JavascriptInterface
        public String margenes() { return Build.VERSION.SDK_INT >= 30 ? ajustes.getString("margenes", "") : ""; }

        @JavascriptInterface
        public void salir() {
            runOnUiThread(MainActivity.this::finishAndRemoveTask);
        }
    }

    /** Reconocimiento de voz de Google (en la tele, el mismo que usa el mando). */
    private void escucharVoz() {
        Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "es-ES")
                .putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "¿Qué quieres ver?");
        try { startActivityForResult(i, PEDIR_VOZ); }
        catch (Exception e) {
            android.widget.Toast.makeText(this, "Este aparato no tiene reconocimiento de voz",
                    android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    /** Al cerrar el vídeo: se avisa a la web de por dónde ibas (para "Seguir viendo"). */
    @Override
    protected void onActivityResult(int peticion, int resultado, Intent datos) {
        super.onActivityResult(peticion, resultado, datos);
        if (peticion == PEDIR_CARPETA) {
            String r = "null";
            if (resultado == RESULT_OK && datos != null && datos.getData() != null)
                try { r = CarpetaVideos.recordar(this, datos.getData()).toString(); } catch (Exception ignorado) { }
            ejecutarEnWeb("window.alElegirCarpeta && alElegirCarpeta(" + r + ")");
            return;
        }
        if (peticion == PEDIR_ARCHIVO) {                   // archivo elegido -> a la web
            if (alElegirArchivo != null) {
                Uri u = datos == null || resultado != RESULT_OK ? null : datos.getData();
                alElegirArchivo.onReceiveValue(u == null ? null : new Uri[]{u});
                alElegirArchivo = null;
            }
            return;
        }
        if (peticion == PEDIR_VOZ) {                       // lo que se ha dicho -> al buscador
            java.util.ArrayList<String> oido = datos == null ? null
                    : datos.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
            if (oido != null && !oido.isEmpty())
                web.evaluateJavascript("window.alOirVoz && window.alOirVoz(" + JSONObject.quote(oido.get(0)) + ")", null);
            return;
        }
        if (peticion != PEDIR_VIDEO) return;
        web.postDelayed(() -> { if (delante) Actualizador.alVolver(this); }, 800);      // (esperaba a que se cerrase el vídeo; con la ventana flotante no pasa por onResume)
        if (datos == null) return;
        String js = "window.alSalirDelReproductor && window.alSalirDelReproductor("
                + JSONObject.quote(datos.getStringExtra("clave")) + ","
                + datos.getLongExtra("pos", 0) + ","
                + datos.getLongExtra("dur", 0) + ","
                + datos.getBooleanExtra("terminado", false) + ","
                + (datos.getStringExtra("estado") != null ? datos.getStringExtra("estado") : "null") + ")";
        web.evaluateJavascript(js, null);
    }

    /** El móvil (como mando) escribe algo: va a la búsqueda de la pantalla en la que se esté. */
    void escribirDesdeMando(String texto) {
        web.evaluateJavascript("window.alEscribirDesdeMando && window.alEscribirDesdeMando(" + JSONObject.quote(texto) + ")", null);
    }

    /** Botón de menú del mando (o «Opciones» del móvil como mando): el menú de lo seleccionado. Va antes que la web, que se lo quedaría. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_MENU) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) web.evaluateJavascript("window.alPulsarMenu && window.alPulsarMenu()", null);
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    /** Botón Atrás del mando: primero dentro de la web (pantalla anterior); si no hay, salir. */
    @Override
    public boolean onKeyDown(int tecla, KeyEvent evento) {
        // Botón de búsqueda del mando (si lo manda a la app): buscar con la voz
        if (tecla == KeyEvent.KEYCODE_SEARCH) { escucharVoz(); return true; }
        if (tecla == KeyEvent.KEYCODE_BACK && esTele(this)) {        // en la tele, con el menú abierto Atrás solo lo cierra
            if (evento.getRepeatCount() == 0) web.evaluateJavascript("!!(window.alPulsarAtras && window.alPulsarAtras())", hecho -> {
                if ("true".equals(hecho)) return;
                if (web.canGoBack()) web.goBack(); else onBackPressed();
            });
            return true;
        }
        if (tecla == KeyEvent.KEYCODE_BACK && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(tecla, evento);
    }

    @Override protected void onDestroy() {
        if (viva == this) { viva = null; delante = false; ReceptorService.alCambiarPerfiles = null; }      // (si ya hay otra abierta, son suyos)
        super.onDestroy();
        // En la tele la app sigue viva para recibir del móvil: sin esto, la página cerrada seguía trabajando y ocupando memoria
        marco.removeAllViews();
        web.destroy();
    }
    @Override protected void onPause()  { super.onPause();  delante = false; web.onPause(); Mando.yaNoEstaDelante(this); Avisos.alSonar = null; }
    @Override protected void onResume() {
        super.onResume();
        delante = true;
        Mando.estaDelante(this);
        Avisos.alSonar = () -> runOnUiThread(() -> web.evaluateJavascript("window.alSonarAviso && window.alSonarAviso()", null));
        web.onResume();
        // Al volver del reproductor, a veces la pantalla se quedaba en negro hasta pulsar
        // una tecla: el WebView no se repintaba. Forzar el repintado y darle el foco.
        web.postDelayed(() -> {
            web.requestFocus();
            web.invalidate();
            web.evaluateJavascript("window.alVolverALaApp && window.alVolverALaApp()", null);
            if (delante) Actualizador.alVolver(this);        // ¿una actualización a medias? (permiso dado, aviso de Android cerrado…)
        }, 150);
    }
}

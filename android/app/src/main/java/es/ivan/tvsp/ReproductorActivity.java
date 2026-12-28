package es.ivan.tvsp;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.DecoderCounters;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Reproductor (ExoPlayer / Media3 + FFmpeg para el sonido).
 *
 * EN LA TELE (mando, sin botones en pantalla):
 *   Directos:            ▲ ▼ canal · ◀ ▶ 10 s · OK pausa
 *   Películas y series:  ◀ ▶ 10 s · OK pausa · ▲ ▼ ver la barra
 *   Mantener OK (o botón Menú): ajustes de audio, subtítulos e imagen.
 *
 * EN EL MÓVIL (táctil): PanelTactil con línea de tiempo, ±10 s, DIRECTO, mandar a la tele,
 *   ajustes, ventana flotante y bloqueo. Doble toque a un lado = 10 s; deslizar arriba/abajo = canal.
 *
 * DIRECTO CON PAUSA Y RETROCESO: el Grabador guarda el canal en el aparato y el
 *   reproductor lee de esa grabación (BufferDataSource). Ver Grabador.java.
 */
@OptIn(markerClass = UnstableApi.class)
public class ReproductorActivity extends Activity implements PanelTactil.Acciones {

    private static final String AGENTE = "VLC/3.0.20 LibVLC/3.0.20";
    private static final long SALTO = 10_000;
    private static final long OCULTAR = 3_000;
    private static final long MARGEN_DIRECTO = 8_000;      // saltar a menos de esto del directo es ir al directo
    private final EnDirecto enDirecto = new EnDirecto();

    // gratis: la primera dirección es la emisión oficial gratuita (canal en abierto): no gasta la cuenta
    // libre: es de otra fuente (otra lista, tu servidor): ninguna de sus direcciones gasta la cuenta
    private static class Canal { String clave, nombre, ahora, programa, luego; long ini, fin, iniLuego; boolean gratis, libre; int gi = -1; List<String> urls = new ArrayList<>(); }
    private static class Tele { String nombre, ip, dlna; int puerto; }   // dlna: tele sin nuestra app (Samsung)

    private ExoPlayer player;
    private PlayerView vista;
    private PanelTactil panel;                 // solo en el móvil
    private boolean enTele, enVentana, okLargo;
    private Rotulo rotulo;                     // tele: el faldón con el canal y lo que echan
    private View cabezal;                      // tele, pelis y series: el título, con la barra de tiempo
    private String nombreSolo = "", subtitulo = "";
    private String sig = "";                   // en una serie, el capítulo que viene ("T1 E4, La promesa"); vacío si no hay
    private boolean sigSolo = true, irAlSiguiente;   // ¿se pone solo al acabar? (Ajustes) · se ha pedido ya
    private Siguiente tarjetaSiguiente;
    private static final String EN_DIRECTO = "En directo";
    private TextView estado, marcador, stats;
    private boolean verStats, conRetroceso = true, parado;
    private long inicioFallos;
    private volatile boolean listoAbierto;        // llegó a verse desde que se abrió (también lo mira el hilo de la descarga)
    private final FalloPeli falloPeli = new FalloPeli();       // películas y capítulos: por qué no se abre, y otras vueltas
    private JSONObject sinManera;                 // no se ha podido ver: { causa, http, texto, archivo } (lo cuenta la web al cerrar)
    private volatile boolean esHls;               // lo último que ha contestado el servidor es una lista HLS
    private boolean comoHls;                      // se está abriendo como tal
    private int vaPor = -1;                       // la dirección por la que se ha visto (la app la prueba la primera la próxima vez)
    private int fallosSeguidos;
    // Diagnóstico de cortes: cuántos cortes ha habido en esta sesión y cuándo
    private int cortes;
    private final java.util.ArrayDeque<Long> horasCortes = new java.util.ArrayDeque<>();
    private long ultimoDiagnosticoAuto;
    private long estimacionRed = -1;            // bits/s que estima ExoPlayer (sin pausa/retroceso)
    private long posAlParar;
    private final Handler reloj = new Handler(Looper.getMainLooper());
    private final Runnable ocultarTodo = this::ocultarTodo;
    private final Runnable aplicarSalto = this::aplicarSalto;
    private final Runnable refresco = new Runnable() {
        @Override public void run() { refrescar(); vigilar(); reloj.postDelayed(this, 500); }
    };

    private String clave, titulo, ahora = "";
    private boolean directo, terminado;
    private List<String> urls = new ArrayList<>();
    private boolean libre;                      // de otra fuente: nunca gasta la cuenta
    private final List<JSONObject> subtitulos = new ArrayList<>();       // archivos .srt/.vtt aparte: {u, n}
    private boolean gratis;                     // lo primero que se abre es gratuito
    private int gi = -1;                        // cuál de las direcciones es la emisión gratuita oficial de la cadena (-1: ninguna)
    /** Un canal que aún no se ha visto: lo que contestó el servidor a la primera dirección, si alguna ha dicho que no, y si ya va por la segunda vuelta. */
    private int primerHttp = -1;
    private boolean negado, segundaVuelta, seVeia;
    private String vistoPor = "";
    /** Este móvil está viendo algo con la cuenta ahora (lo consulta VigilaCuenta). */
    static volatile boolean usandoCuenta;
    /** Cuándo dejó de usarla (el proveedor tarda en enterarse). */
    static volatile long dejoDeUsar;
    private int intento;
    private final List<Canal> canales = new ArrayList<>();
    private int canalActual;
    private int canalAbierto = -1, canalPrevio = -1;     // para "canal anterior"
    private final StringBuilder numeroTecleado = new StringBuilder();
    private final List<Tele> teles = new ArrayList<>();

    private Grabador grabador;
    private boolean modoGrabado;
    private long horaInicio, saltoPendiente;
    private int fallosGrabado;
    private String audio = "es", subs = "no";
    private int minutosDirecto = 10;
    /** Lo que ha funcionado y lo que no (para que la app marque lo caído). */
    private final java.util.Set<String> bien = new java.util.LinkedHashSet<>(), fallos = new java.util.LinkedHashSet<>();
    private long desdeActual;                       // byte por el que se abrió la grabación
    private long cargandoDesde, quietoDesde, ultimaPos = -1, ultimoAviso, ultimaReconexion;

    // ------------------------------------------------------------------
    // Arranque
    // ------------------------------------------------------------------

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        enTele = MainActivity.esTele(this);
        actual = this;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        long inicioMs = 0;
        try {
            JSONObject d = new JSONObject(getIntent().getStringExtra("datos"));
            clave = d.getString("clave");
            nombreSolo = d.optString("titulo"); subtitulo = d.optString("sub");
            titulo = nombreSolo + (subtitulo.isEmpty() ? "" : ", " + subtitulo);
            directo = d.optBoolean("directo");
            sig = directo ? "" : d.optString("sig");
            ahora = d.optString("ahora");
            JSONObject aj = d.optJSONObject("ajustes");          // Ajustes de la app
            if (aj != null) {
                audio = aj.optString("audio", "es");
                subs = aj.optString("subs", "no");
                minutosDirecto = aj.optInt("minutos", 10);
                verStats = aj.optBoolean("stats", false);
                conRetroceso = aj.optBoolean("retroceso", true);
                sigSolo = aj.optBoolean("siguiente", true);
            }
            inicioMs = (long) (d.optDouble("inicio", 0) * 1000);
            urls = lista(d.getJSONArray("urls"));
            gratis = d.optBoolean("gratis"); libre = d.optBoolean("libre"); gi = d.optInt("gi", -1);
            JSONArray ss = d.optJSONArray("subtitulos");
            for (int i = 0; ss != null && i < ss.length(); i++) subtitulos.add(ss.getJSONObject(i));
            JSONArray cs = d.optJSONArray("canales");
            for (int i = 0; cs != null && i < cs.length(); i++) {
                JSONObject c = cs.getJSONObject(i);
                Canal k = new Canal();
                k.clave = c.getString("c"); k.nombre = c.getString("n");
                k.urls = lista(c.getJSONArray("u")); k.ahora = c.optString("a"); k.gratis = c.optBoolean("g"); k.libre = c.optBoolean("l"); k.gi = c.optInt("gi", -1);
                k.programa = c.optString("pt"); k.ini = c.optLong("pi") * 1000; k.fin = c.optLong("pf") * 1000; k.luego = c.optString("ps"); k.iniLuego = c.optLong("psi") * 1000;
                if (k.clave.equals(clave)) canalActual = canales.size();
                canales.add(k);
            }
            JSONArray ts = d.optJSONArray("teles");
            for (int i = 0; ts != null && i < ts.length(); i++) {
                JSONObject t = ts.getJSONObject(i);
                Tele k = new Tele();
                k.nombre = t.getString("nombre"); k.ip = t.getString("ip"); k.puerto = t.optInt("puerto", 8738);
                k.dlna = t.optString("dlna", null);
                teles.add(k);
            }
        } catch (Exception e) { finish(); return; }

        // Mientras se ve algo, las descargas de este móvil esperan (una sola conexión en muchas cuentas)
        // Si este móvil estaba grabando y se pone otra cosa de internet, la grabación se para
        // (la cuenta solo admite una conexión; la web ya avisó antes de abrir esto)
        // Ver algo de la cuenta en el móvil para la grabación (una sola conexión). Lo gratuito no.
        if (!enTele && !urls.isEmpty() && conCuenta(0)) GrabacionServicio.parar(this, "video");
        // (lo descargado se ve del propio móvil: no estorba a lo que se esté bajando)
        if (!urls.isEmpty() && urls.get(0).startsWith("http")) DescargaServicio.pausarPorVideo(this, true);
        construirPantalla();
        crearReproductor();
        if (!enTele) prepararMovil();
        if (directo) abrirDirecto();
        else abrirNormal(0, inicioMs);
        reloj.post(refresco);
        if (!directo) reloj.postDelayed(apuntarSitio, 60_000);
        if (enTele) avisar(null, "Mantén OK: audio, subtítulos e imagen");
    }

    private static List<String> lista(JSONArray a) throws Exception {
        List<String> l = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) l.add(a.getString(i));
        return l;
    }

    private void construirPantalla() {
        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        vista = new PlayerView(this);
        vista.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS);
        vista.setShowPreviousButton(false);
        vista.setShowNextButton(false);
        android.view.View linea = vista.findViewById(androidx.media3.ui.R.id.exo_progress);
        if (linea instanceof androidx.media3.ui.DefaultTimeBar) {        // tele: la línea de tiempo, con el rojo de la app
            ((androidx.media3.ui.DefaultTimeBar) linea).setPlayedColor(PanelTactil.ACENTO);
            ((androidx.media3.ui.DefaultTimeBar) linea).setScrubberColor(0xFFFFFFFF);
        }
        vista.setShowRewindButton(false);
        vista.setShowFastForwardButton(false);
        vista.setShowSubtitleButton(false);
        vista.setControllerAutoShow(false);
        vista.setControllerShowTimeoutMs((int) OCULTAR);
        raiz.addView(vista);

        android.widget.ProgressBar girando = vista.findViewById(androidx.media3.ui.R.id.exo_buffering);
        if (girando != null) girando.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(PanelTactil.ACENTO));
        for (int id : new int[]{androidx.media3.ui.R.id.exo_position, androidx.media3.ui.R.id.exo_duration}) {
            TextView t = vista.findViewById(id);
            if (t != null) { t.setTypeface(Letra.texto(this)); t.setTextColor(Color.WHITE); }
        }
        if (enTele && !directo) construirCabezal(raiz);
        rotulo = enTele ? new Rotulo(this, raiz) : null;
        estado = texto(16, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        marcador = texto(enTele ? 18 : 15, Gravity.TOP | Gravity.END);
        raiz.addView(estado, (FrameLayout.LayoutParams) estado.getTag());
        raiz.addView(marcador, (FrameLayout.LayoutParams) marcador.getTag());
        if (verStats) {
            stats = texto(13, Gravity.BOTTOM | Gravity.END);
            stats.setVisibility(View.VISIBLE);
            raiz.addView(stats, (FrameLayout.LayoutParams) stats.getTag());
        }
        construirPanelPartido(raiz);
        reloj.postDelayed(medirRetraso, 15_000);
        setContentView(raiz);
        if (!enTele) {
            panel = new PanelTactil(this, raiz, directo, !teles.isEmpty(),
                    Build.VERSION.SDK_INT >= 26, !sig.isEmpty(), this);
            ponerTituloPanel(); ponerBotonPartido();
        }
        if (!sig.isEmpty()) tarjetaSiguiente = new Siguiente(this, raiz, sig, enTele, this::siguiente);
    }

    /** Tele, pelis y series: el título en grande arriba, que sale y se va con la barra de tiempo. */
    private void construirCabezal(FrameLayout raiz) {
        float dp = getResources().getDisplayMetrics().density;
        android.widget.LinearLayout c = new android.widget.LinearLayout(this);
        c.setOrientation(android.widget.LinearLayout.VERTICAL);
        c.setPadding((int) (56 * dp), (int) (38 * dp), (int) (56 * dp), (int) (60 * dp));
        c.setBackground(new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xD9000000, 0x00000000}));
        TextView t = Letra.nueva(this, true, 42, Color.WHITE), s = Letra.nueva(this, false, 18, 0xD9FFFFFF);
        t.setText(nombreSolo); s.setText(subtitulo); s.setPadding(0, (int) (8 * dp), 0, 0);
        c.addView(t);
        if (!subtitulo.isEmpty()) c.addView(s);
        c.setVisibility(View.GONE);
        raiz.addView(cabezal = c, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        vista.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) v -> cabezal.setVisibility(enVentana ? View.GONE : v));
    }

    private void ponerTituloPanel() {
        Canal c = directo ? canalDeAhora() : null;
        panel.ponerTitulo(directo ? titulo : nombreSolo, c != null ? c.programa : directo ? "" : subtitulo);
    }
    private Canal canalDeAhora() { Canal c = canalActual < canales.size() ? canales.get(canalActual) : null; return c != null && c.clave.equals(clave) ? c : null; }

    private TextView texto(int sp, int gravedad) {
        TextView t = Letra.nueva(this, false, sp, Color.WHITE);
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setColor(0xCC000000); g.setCornerRadius(8 * getResources().getDisplayMetrics().density);
        t.setBackground(g);
        t.setPadding(32, 18, 32, 18);
        t.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, gravedad);
        lp.setMargins(48, 40, 48, 40);
        t.setTag(lp);
        return t;
    }

    private void crearReproductor() {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent(AGENTE).setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(directo ? 15000 : 8000).setReadTimeoutMs(directo ? 60000 : 20000);

        DefaultLoadControl reserva = directo
                ? new DefaultLoadControl.Builder().setBufferDurationsMs(5_000, 30_000, 1_000, 5_000).build()      // empieza a verse con 1 s guardado; tras un parón, espera a tener 5 s
                : new DefaultLoadControl.Builder().setBufferDurationsMs(30_000, 150_000, 2_500, 5_000).build();

        // EXTENSION_RENDERER_MODE_ON: primero los decodificadores de la caja/móvil; si alguno
        // no sabe (Dolby en muchos móviles, MP2…), FFmpeg decodifica ese sonido.
        DefaultRenderersFactory decodificadores = new DefaultRenderersFactory(this)
                .setEnableDecoderFallback(true)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);

        FuentePaciente.Memoria memoria = new FuentePaciente.Memoria();
        androidx.media3.datasource.DataSource.Factory red = directo ? http : () -> new FuentePaciente(http.createDataSource(), memoria);
        player = new ExoPlayer.Builder(this, decodificadores)
                // DefaultDataSource: internet (http) y también archivos del móvil (descargas)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, red)).setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy() {
                    // Una peli que no llega a abrirse: que no insista ExoPlayer por su cuenta (4 veces la misma dirección); lo lleva alFallar
                    @Override public long getRetryDelayMsFor(LoadErrorInfo fallo) {
                        // Un canal que aún no se ha visto y el servidor dice que no: por otra dirección, ya (repetirlo eran 3 s más)
                        if (directo && !listoAbierto && respuestaDe(fallo.exception) >= 400) return C.TIME_UNSET;
                        if (directo || listoAbierto) return super.getRetryDelayMsFor(fallo);
                        // (estaba llegando y se ha cortado: seguir por donde iba)
                        return fallo.errorCount <= 3 && fallo.loadEventInfo.bytesLoaded > 0 && respuestaDe(fallo.exception) == 0 && !(fallo.exception instanceof androidx.media3.common.ParserException) ? 1_000L : C.TIME_UNSET;
                    }
                }))
                .setLoadControl(reserva)
                .setHandleAudioBecomingNoisy(true)                 // al quitar los auriculares, pausa (no sigue por el altavoz)
                .build();
        // En el móvil: con una llamada u otra app con sonido, pausa y luego sigue
        if (!enTele) player.setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true);
        // Idioma del audio y subtítulos según los Ajustes de la app
        androidx.media3.common.TrackSelectionParameters.Builder pistas = player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguage("orig".equals(audio) ? null : audio);
        if (!"no".equals(subs)) pistas.setPreferredTextLanguage(subs);
        player.setTrackSelectionParameters(pistas.build());
        vista.setPlayer(player);
        vista.setUseController(enTele && !directo);    // en el móvil, el panel táctil; en directo, rótulos

        player.addAnalyticsListener(new androidx.media3.exoplayer.analytics.AnalyticsListener() {
            @Override public void onBandwidthEstimate(EventTime t, int ms, long bytes, long estimacion) { estimacionRed = estimacion; }
            @Override public void onLoadError(EventTime t, androidx.media3.exoplayer.source.LoadEventInfo c, androidx.media3.exoplayer.source.MediaLoadData d, java.io.IOException e, boolean cancelada) {
                // ¿Lo que ha contestado es una lista HLS, aunque la dirección diga .mp4?
                List<String> tipo = new ArrayList<>();
                for (java.util.Map.Entry<String, List<String>> x : c.responseHeaders.entrySet()) if ("content-type".equalsIgnoreCase(x.getKey())) tipo = x.getValue();
                esHls = String.valueOf(c.uri.getPath()).endsWith(".m3u8") || String.valueOf(tipo).toLowerCase(Locale.ROOT).contains("mpegurl");
            }
        });
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) { alFallar(error); }
            @Override public void onTracksChanged(Tracks pistas) {
                // El aparato no sabe con esa imagen: ExoPlayer no da error, pone solo el sonido con la pantalla en negro
                if (directo || !pistas.containsType(C.TRACK_TYPE_VIDEO) || pistas.isTypeSupported(C.TRACK_TYPE_VIDEO, true)) return;
                for (Tracks.Group g : pistas.getGroups()) if (g.getType() == C.TRACK_TYPE_VIDEO) falloPeli.formato = formatoVideo(g.getTrackFormat(0));
                player.stop();
                noHayManera(PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED);
            }
            @Override public void onPlaybackStateChanged(int s) {
                if (s == Player.STATE_ENDED && !directo) { terminado = true; finish(); }
                if (s == Player.STATE_ENDED && modoGrabado) pasarCorte();
                // Directo sin grabación: si el servidor cierra la conexión el reproductor "termina"
                // y antes se quedaba parado para siempre. Volver a abrir el mismo canal.
                // (solo si ya se estaba viendo: al abrir un canal el reproductor pasa un instante
                // por "terminado" y antes se tomaba por un corte, abriendo otra conexión de más)
                if (s == Player.STATE_ENDED && directo && !modoGrabado && listoAbierto) {
                    listoAbierto = false;
                    Diagnostico.apuntar("El servidor cerró el canal: volviendo a abrirlo");
                    reloj.postDelayed(() -> { if (player != null && !modoGrabado) abrirNormal(intento, 0); }, 1500);
                }
                if (s == Player.STATE_READY) {
                    if (directo) decirPorDonde();
                    fallosGrabado = 0; listoAbierto = true; bien.add(claveActual()); fallos.remove(claveActual());
                    if (!directo) { falloPeli.olvidar(true); vaPor = intento; }
                }
            }
            @Override public void onIsPlayingChanged(boolean si) {
                if (panel != null) panel.ponerReproduciendo(si);
                actualizarVentanaFlotante();
            }
        });
    }

    // ------------------------------------------------------------------
    // Móvil: pantalla completa, gestos y ventana flotante
    // ------------------------------------------------------------------

    private void prepararMovil() {
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        pantallaCompleta();
        GestureDetector gestos = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent e) { return true; }
            @Override public boolean onSingleTapConfirmed(MotionEvent e) { if (panelAbierto()) cerrarPanelPartido(); else panel.tocar(); return true; }
            @Override public boolean onDoubleTap(MotionEvent e) {          // doble toque: 10 s
                if (panel.bloqueado()) return true;
                long ms = e.getX() < vista.getWidth() / 2f ? -SALTO : SALTO;
                if (!directo || modoGrabado) panel.destello(ms);
                saltar(ms);
                return true;
            }
            @Override public boolean onFling(MotionEvent a, MotionEvent b, float vx, float vy) {
                if (panel.bloqueado() || !directo || canales.size() < 2 || Math.abs(vy) < Math.abs(vx)) return false;
                cambiarCanal(vy < 0 ? 1 : -1);
                return true;
            }
        });
        vista.setOnTouchListener((v, e) -> gestos.onTouchEvent(e));
    }

    /** Esconde las barras de Android (estado y botones): se recuperan deslizando desde el borde. */
    private void pantallaCompleta() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean foco) {
        super.onWindowFocusChanged(foco);
        if (foco && !enTele) pantallaCompleta();
    }

    /** Ventana flotante (Picture in Picture): el vídeo sigue en una ventanita mientras usas otras apps. */
    @Override
    public void ventanaFlotante() {
        if (Build.VERSION.SDK_INT < 26) return;
        try { enterPictureInPictureMode(parametrosVentana()); }
        catch (Exception e) { Toast.makeText(this, "Este móvil no permite ventana flotante", Toast.LENGTH_SHORT).show(); }
    }

    private PictureInPictureParams parametrosVentana() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(player != null && player.isPlaying());
        return b.build();
    }

    private void actualizarVentanaFlotante() {
        if (!enTele && Build.VERSION.SDK_INT >= 31) {
            try { setPictureInPictureParams(parametrosVentana()); } catch (Exception ignorado) { }
        }
    }

    /** Botón Inicio del móvil mientras se ve algo: pasar a ventana flotante (Android 8 a 11). */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!enTele && Build.VERSION.SDK_INT >= 26 && Build.VERSION.SDK_INT < 31 && player != null && player.isPlaying())
            ventanaFlotante();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean si, Configuration c) {
        super.onPictureInPictureModeChanged(si, c);
        enVentana = si;
        if (si) {                                   // en la ventanita: solo el vídeo
            if (panel != null) panel.ocultar();
            ocultarTodo();
            if (rotulo != null) rotulo.quitar();
            estado.setVisibility(View.GONE);
            marcador.setVisibility(View.GONE);
        }
    }

    // ------------------------------------------------------------------
    // Películas / series y directos "normales"
    // ------------------------------------------------------------------

    /** Clave de lo que se está viendo (en directo, el canal actual). */
    private String claveActual() {
        return directo && !canales.isEmpty() ? canales.get(canalActual).clave : clave;
    }

    private void abrirNormal(int i, long posMs) {
        if (soltado || player == null) return;
        listoAbierto = false; esHls = false;
        intento = i;
        apuntarViendo(true);
        if (i == gi) Diagnostico.apuntar("Abriendo " + titulo + " (emisión gratuita oficial: no gasta la cuenta)");
        player.setMediaItem(pieza(i), posMs);
        player.prepare();
        player.play();
        avisar(titulo, null);
    }

    /** Lo que hay que abrir en esa dirección, con sus subtítulos aparte. */
    private MediaItem pieza(int i) {
        String url = urls.get(i);
        MediaItem.Builder item = new MediaItem.Builder().setUri(url);
        if (url.contains(".m3u8") || comoHls) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        else if (directo) item.setMimeType(MimeTypes.VIDEO_MP2T);
        if (!subtitulos.isEmpty()) {
            List<MediaItem.SubtitleConfiguration> l = new ArrayList<>();
            for (JSONObject s : subtitulos) {
                String u = s.optString("u"), n = s.optString("n");
                l.add(new MediaItem.SubtitleConfiguration.Builder(Uri.parse(u)).setLabel(n)
                        .setMimeType(u.endsWith(".vtt") ? MimeTypes.TEXT_VTT : MimeTypes.APPLICATION_SUBRIP)
                        .setLanguage(n.matches("(?i).*(espa|spanish|castell|[._-]es\\b|[._-]spa\\b).*") ? "es" : n.matches("(?i).*(english|[._-]en\\b|[._-]eng\\b).*") ? "en" : null).build());
            }
            item.setSubtitleConfigurations(l);
        }
        return item.build();
    }

    private void alFallar(PlaybackException error) {
        Diagnostico.apuntar("Error del reproductor: " + error.getErrorCodeName());
        long ahoraMs = System.currentTimeMillis();
        if (ahoraMs - inicioFallos > 60_000) { inicioFallos = ahoraMs; fallosSeguidos = 0; }
        fallosSeguidos++;

        if (modoGrabado) {
            // Fallo leyendo lo grabado (un trozo raro del canal): reabrir en el mismo punto,
            // hasta 3 veces por minuto. Si sigue, ver el canal sin pausa/retroceso.
            if (error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED
                    || error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED) {
                // Lo que manda el servidor no se entiende (pasa a veces al empezar): pedirlo
                // otra vez al servidor y seguir desde lo nuevo, en vez de esperar a que corte él
                Diagnostico.apuntar("Lo recibido no se entiende: se vuelve a pedir el canal");
                grabador.reconectar();
            }
            if (fallosSeguidos <= 3) { verDesde(grabador.byteEnHora(horaViendo() + 1_000)); return; }
            Diagnostico.apuntar("Demasiados fallos con pausa/retroceso: se ve sin ella");
            pararGrabador();
            fallosSeguidos = 0;
            abrirNormal(0, 0);
            return;
        }
        if (directo && error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
            player.seekToDefaultPosition(); player.prepare(); return;
        }
        if (!directo) { alFallarPeli(error); return; }
        if (seVeia && fallosSeguidos <= 4) {                   // ya se veía: se ha cortado. La misma, dándole un respiro
            avisar(titulo, "Reconectando…");
            reloj.postDelayed(() -> { if (player != null && !modoGrabado) abrirNormal(intento, 0); }, 1500L * fallosSeguidos);
            return;
        }
        seVeia = false;
        noAbreCanal(respuestaDe(error), error.getErrorCodeName());
    }

    /**
     * Un canal que no se ha llegado a ver por esta dirección: la siguiente (las pone en orden la web: la primera es la que fue la última
     * vez). Si no queda ninguna y el servidor no ha dicho claramente que no, otra vuelta; y si tampoco, se dice por qué.
     */
    private void noAbreCanal(int http, String razon) {
        Diagnostico.apuntar(titulo + ": la dirección " + (intento + 1) + " de " + urls.size() + " no va (" + (http > 0 ? "el servidor contesta " + http : razon) + ")");
        if (primerHttp < 0) primerHttp = http;
        if (http >= 400) negado = true;
        if (intento + 1 < urls.size()) { abrirNormal(intento + 1, 0); avisar(titulo, "Probando de otra forma…"); return; }
        if (!negado && !segundaVuelta) {
            segundaVuelta = true;
            avisar(titulo, "Reconectando…");
            reloj.postDelayed(() -> { if (player != null && !soltado) abrirPorOrden(); }, 2000);
            return;
        }
        reloj.removeCallbacks(ocultarTodo);
        if (!bien.contains(claveActual())) fallos.add(claveActual());
        decirFallo("No se puede reproducir. Comprobando por qué…");
        DiagnosticoCortes.Canal c = datosCanal();
        c.http = Math.max(0, primerHttp); c.nunca = true;
        for (int i = 0; i < urls.size(); i++) if (i != gi) { c.url = urls.get(i); break; }
        DiagnosticoCortes.analizar(this, c, r -> runOnUiThread(() -> decirFallo(r.conclusion)));
    }

    /** Ya hay imagen: la web apunta por qué dirección (la próxima vez se abre directamente por ella). */
    private void decirPorDonde() {
        primerHttp = -1; negado = false; segundaVuelta = false; seVeia = true;
        String c = claveActual(), y = c + "|" + intento;
        if (y.equals(vistoPor)) return;
        vistoPor = y;
        Diagnostico.apuntar("Se ve: " + titulo + " (dirección " + (intento + 1) + " de " + urls.size() + ")");
        MainActivity.ejecutarEnWeb("window.alVerseCanal && alVerseCanal(" + JSONObject.quote(c) + ", " + intento + ")");
        if (intento > 0 && intento == gi) avisar(titulo, "En tu lista ahora no va: es la emisión gratuita de la cadena");
    }

    /** ¿Esa dirección gasta la conexión de la cuenta? (la emisión gratuita, otras fuentes y lo guardado en el aparato, no) */
    private boolean conCuenta(int i) {
        return !(gratis && gi < 0) && i != gi && i >= 0 && i < urls.size() && urls.get(i).startsWith("http");
    }

    /**
     * Una película o un capítulo. Si ya se estaba viendo, se ha cortado: se vuelve a pedir por donde iba. Si no ha
     * llegado a abrirse, la misma en otro servidor de la cuenta, enseguida; si fallan todos, otra vuelta al cabo de unos segundos.
     */
    private void alFallarPeli(PlaybackException error) {
        final long pos = player.getCurrentPosition();
        boolean red = error.errorCode >= 2000 && error.errorCode < 3000;
        if (listoAbierto && red && fallosSeguidos <= 4) {
            avisar(titulo, "Reconectando…");
            reloj.postDelayed(() -> { if (player != null && !parado) abrirNormal(intento, pos); }, 2000L * fallosSeguidos);      // (parado: se ha salido a otra app; al volver lo abre onStart)
            return;
        }
        if (esHls && !comoHls) { comoHls = true; abrirNormal(intento, pos); return; }
        comoHls = false;
        int http = respuestaDe(error);
        falloPeli.apuntar(error.errorCode, http, "certificado".equals(MiraInicio.error(error)));
        Diagnostico.apuntar("No se abre por la dirección " + (intento + 1) + " de " + urls.size() + (http > 0 ? ": el servidor contesta " + http : ""));
        if (intento + 1 < urls.size()) { abrirNormal(intento + 1, pos); avisar(titulo, "Probando en otro servidor…"); return; }
        boolean archivo = !urls.get(0).startsWith("http");
        String porque = falloPeli.texto(!libre, archivo);
        long espera = archivo ? -1 : falloPeli.otraVuelta();
        if (espera > 0) {
            decirFallo(porque + "\nSe vuelve a intentar…");
            reloj.postDelayed(() -> { if (player != null && !parado) { falloPeli.olvidar(false); abrirNormal(0, pos); avisar(titulo, "Volviendo a intentarlo…"); } }, espera);
            return;
        }
        noHayManera(0);
    }

    /** Se cierra el reproductor y la web dice por qué y qué se puede hacer (pantallas/nosve.js). codigo: 0 si ya está apuntado. */
    private void noHayManera(int codigo) {
        if (codigo != 0) { falloPeli.olvidar(true); falloPeli.apuntar(codigo, 0); }
        boolean archivo = !urls.get(0).startsWith("http");
        String porque = falloPeli.texto(!libre, archivo);
        if (falloPeli.delTitulo() && !archivo) fallos.add(claveActual());
        bien.remove(claveActual());
        Diagnostico.apuntar(porque);
        try { sinManera = new JSONObject().put("causa", falloPeli.nombre()).put("http", falloPeli.http()).put("texto", porque).put("archivo", archivo); } catch (Exception ignorado) { }
        finish();
    }

    /** Lo que contestó el servidor (404, 403…), o 0 si el fallo es de otra cosa. */
    private static int respuestaDe(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause())
            if (t instanceof HttpDataSource.InvalidResponseCodeException) return ((HttpDataSource.InvalidResponseCodeException) t).responseCode;
        return 0;
    }

    private static String formatoVideo(Format f) {
        String m = String.valueOf(f.sampleMimeType), c = String.valueOf(f.codecs);
        return m.equals(MimeTypes.VIDEO_H265) ? "HEVC" + (c.matches("h(vc|ev)1\\.2.*") ? " de 10 bits" : "") : m.equals(MimeTypes.VIDEO_DOLBY_VISION) ? "Dolby Vision" : m.equals(MimeTypes.VIDEO_AV1) ? "AV1"
                : m.equals(MimeTypes.VIDEO_H264) ? "H.264" + (c.startsWith("avc1.6E") ? " de 10 bits" : "") : m.equals(MimeTypes.VIDEO_MP4V) ? "MPEG-4 antiguo, DivX o XviD" : m.equals(MimeTypes.VIDEO_VP9) ? "VP9" : m.replace("video/", "");
    }

    // ------------------------------------------------------------------
    // Directo grabado (pausa y retroceso)
    // ------------------------------------------------------------------

    /** Tele: apuntar en su receptor qué se está viendo (lo consultan los móviles de casa). */
    private void apuntarViendo(boolean viendoAlgo) {
        boolean conCuenta = viendoAlgo && conCuenta(intento);                     // lo gratuito no ocupa la cuenta
        if (usandoCuenta && !conCuenta) dejoDeUsar = System.currentTimeMillis();
        usandoCuenta = conCuenta && !enTele;
        if (enTele) ReceptorService.ponerViendo(ReceptorService.nombreTele(this), conCuenta ? titulo : "");
        if (enTele) ReceptorService.marcarPartido(ReceptorService.nombreTele(this), viendoAlgo ? partidoActual : 0);
    }

    private void abrirDirecto() {
        primerHttp = -1; negado = false; segundaVuelta = false; seVeia = false; vistoPor = "";
        abrirPorOrden();
    }
    private void abrirPorOrden() {
        intento = 0;
        decirCanalAWeb();
        if (!canales.isEmpty() && canalAbierto != canalActual) {     // apuntar de dónde se viene
            if (canalAbierto >= 0) canalPrevio = canalAbierto;
            canalAbierto = canalActual;
        }
        if (gratis) {                             // canal en abierto: su emisión oficial, sin grabador
            pararGrabador(); fallosSeguidos = 0;
            if (panel != null) ponerTituloPanel();
            abrirNormal(0, 0);
            avisar(titulo, libre ? EN_DIRECTO : "Emisión gratuita: no gasta tu cuenta");
            return;
        }
        apuntarViendo(true);
        listoAbierto = false;
        pararGrabador();
        fallosSeguidos = 0;
        String original = urls.get(0);
        avisar(titulo, "Conectando…");
        if (panel != null) ponerTituloPanel();
        if (original.contains(".m3u8")) { abrirNormal(0, 0); return; }
        if (!conRetroceso) {                     // Ajustes: directo "tal cual", como VLC (sin pausa ni retroceso)
            Diagnostico.apuntar("Abriendo " + titulo + " (sin pausa/retroceso)");
            abrirNormal(0, 0);
            return;
        }
        Diagnostico.apuntar("Abriendo " + titulo);
        grabador = new Grabador(original, AGENTE, new File(getCacheDir(), "directo"), minutosDirecto);
        grabador.hayOtra = urls.size() > 1 && !segundaVuelta;
        grabador.empezar();
        final Grabador este = grabador;
        final long limite = System.currentTimeMillis() + 45_000;   // da tiempo a los reintentos del grabador
        reloj.post(new Runnable() {
            @Override public void run() {
                if (este != grabador) return;
                if (grabador.fallo() && (grabador.http() > 0 || grabador.hayOtra && !grabador.noEsTs())) {      // no lo da, o no contesta: por otro lado
                    int http = grabador.http();
                    pararGrabador(); noAbreCanal(http, "no contesta");
                } else if (grabador.fallo() || System.currentTimeMillis() > limite) {
                    Diagnostico.apuntar("No se pudo abrir con pausa/retroceso: probando sin ella");
                    pararGrabador(); abrirNormal(0, 0);
                } else if (grabador.bytesGrabados() >= 188 * 600) {
                    modoGrabado = true;
                    enDirecto.alDirecto();
                    verDesde(grabador.primerByte());
                    avisar(titulo, EN_DIRECTO);
                } else reloj.postDelayed(this, 40);
            }
        });
    }

    /** Volver al canal que se estaba viendo antes (zapping de ida y vuelta). */
    public void canalAnterior() {
        if (!directo || canalPrevio < 0 || canalPrevio >= canales.size()) { avisar(null, "No hay canal anterior"); return; }
        irACanal(canalPrevio);
    }

    /** Ir a un canal por su número (el que sale junto al nombre). */
    private void irACanal(int indice) {
        if (indice < 0 || indice >= canales.size() || indice == canalActual) return;
        cambiarCanal(indice - canalActual);
    }

    /** Números del mando: se van juntando ("1", "12"…) y 1,5 s después se cambia. */
    private void teclearNumero(int cifra) {
        if (!directo || canales.size() < 2) return;
        if (numeroTecleado.length() >= 4) numeroTecleado.setLength(0);
        numeroTecleado.append(cifra);
        int n = Integer.parseInt(numeroTecleado.toString());
        String nombre = n >= 1 && n <= canales.size() ? canales.get(n - 1).nombre : "no existe";
        if (rotulo != null) { rotulo.ponerCanal(n, nombre, "", 0, 0, ""); rotulo.ponerMarca("", false); }
        reloj.removeCallbacks(ocultarTodo);
        reloj.postDelayed(ocultarTodo, OCULTAR);
        reloj.removeCallbacks(irAlNumero);
        reloj.postDelayed(irAlNumero, 1500);
    }

    private final Runnable irAlNumero = () -> {
        int n = numeroTecleado.length() > 0 ? Integer.parseInt(numeroTecleado.toString()) : 0;
        numeroTecleado.setLength(0);
        irACanal(n - 1);
    };

    private void verDesde(long desde) {
        desdeActual = desde;
        cargandoDesde = 0; quietoDesde = 0;
        horaInicio = grabador.horaDeByte(desde);
        final Grabador g = grabador;
        MediaItem item = new MediaItem.Builder()
                .setUri(Uri.parse("directo://grabacion?desde=" + desde))
                .setMimeType(MimeTypes.VIDEO_MP2T).build();
        player.setMediaSource(new ProgressiveMediaSource.Factory(() -> new BufferDataSource(g))
                .createMediaSource(item));
        player.prepare();
        player.play();
    }

    private long horaViendo() { return horaInicio + Math.max(0, player.getCurrentPosition()); }

    private long retraso() {
        return modoGrabado ? Math.max(0, System.currentTimeMillis() - horaViendo()) : 0;
    }

    private long horaMasAntigua() { return grabador.horaDeByte(grabador.primerByte()); }

    @Override
    public void irAlDirecto() {
        if (grabador == null) return;
        enDirecto.alDirecto();
        // 6 s por detrás del directo: un colchón para que un pequeño corte de internet no pare la imagen
        verDesde(grabador.byteEnHora(System.currentTimeMillis() - 6_000));
    }

    /** Se ha llegado a una reconexión del canal: seguir a partir de ella. */
    private void pasarCorte() {
        Diagnostico.apuntar("Pasando un corte del canal");
        long corte = grabador.siguienteCorte(desdeActual);
        if (corte == Long.MAX_VALUE) irAlDirecto(); else verDesde(corte);
    }

    /**
     * Vigilante (cada medio segundo). Antes recuperaba demasiado pronto y saltando
     * al directo, y con una conexión lenta empeoraba las cosas. Ahora distingue:
     *  - No llegan datos del canal (Wi‑Fi o servidor): solo se reconecta y se espera.
     *  - Llegan datos pero la imagen no avanza (fallo del reproductor): se reabre
     *    EN EL MISMO SITIO, sin saltar.
     */
    private void vigilar() {
        if (stats != null) pintarStats();
        if (player == null || !directo || !player.getPlayWhenReady()) { cargandoDesde = 0; quietoDesde = 0; return; }
        long ahora = System.currentTimeMillis();
        int estadoP = player.getPlaybackState();

        if (modoGrabado && grabador != null && grabador.fallo()) {   // el grabador se ha rendido
            pararGrabador();
            player.stop();
            reloj.removeCallbacks(ocultarTodo);
            decirFallo("El servidor IPTV no responde. Comprobando por qué…");
            DiagnosticoCortes.analizar(this, datosCanal(), r -> runOnUiThread(() -> decirFallo(r.conclusion)));
            return;
        }
        if (modoGrabado && grabador != null && grabador.msSinDatos() > 75_000 && ahora - ultimaReconexion > 75_000) {
            ultimaReconexion = ahora;
            Diagnostico.apuntar("75 s sin recibir datos del canal: reconectando");
            grabador.reconectar();
            apuntarCorte();
        }

        if (estadoP == Player.STATE_BUFFERING) {
            if (cargandoDesde == 0) cargandoDesde = ahora;
        } else {
            if (cargandoDesde > 0 && ahora - cargandoDesde > 1500)
                Diagnostico.apuntar("Cargando " + (ahora - cargandoDesde) / 1000 + " s" + (modoGrabado
                        ? " (descarga " + grabador.velocidad() * 8 / 1000 + " kb/s)" : ""));
            cargandoDesde = 0;
        }

        long frames = player.getCurrentPosition();
        DecoderCounters dc = player.getVideoDecoderCounters();
        if (dc != null) { dc.ensureUpdated(); frames = dc.renderedOutputBufferCount; }
        if (estadoP == Player.STATE_READY && frames == ultimaPos) {
            if (quietoDesde == 0) quietoDesde = ahora;
        } else quietoDesde = 0;
        ultimaPos = frames;

        if (ahora - ultimoAviso < 15_000) return;               // no insistir: dar tiempo a que arranque
        boolean hayDatos = !modoGrabado || grabador.bytesSinLeer() > 512 * 1024;
        // Sin grabación (no se sabe si llegan datos) se espera más: reabrir es otra conexión a la cuenta
        // Sin grabación no se sabe si llegan datos: se espera mucho (60 s). Reconectar enseguida
        // deja sesiones "fantasma" en el servidor que ocupan la conexión de la cuenta
        boolean atascadoCargando = cargandoDesde > 0 && ahora - cargandoDesde > (modoGrabado ? 10_000 : 60_000) && hayDatos;
        boolean congelado = quietoDesde > 0 && ahora - quietoDesde > 6_000;
        if (!atascadoCargando && !congelado) {
            if (cargandoDesde > 0 && ahora - cargandoDesde > 4_000 && !hayDatos)
                avisar(null, "Esperando señal del canal…");
            return;
        }
        ultimoAviso = ahora;
        Diagnostico.apuntar(congelado ? "Imagen congelada 6 s: reabriendo en el mismo punto"
                : modoGrabado ? "Cargando 10 s con datos ya descargados: reabriendo en el mismo punto"
                : "Cargando 60 s (sin pausa/retroceso): reconectando");
        cargandoDesde = 0; quietoDesde = 0;
        avisar(null, "Recuperando la imagen…");
        apuntarCorte();
        if (!modoGrabado) {                       // soltar la conexión, dar 3 s al servidor y volver a abrir
            player.stop();
            reloj.postDelayed(() -> { if (player != null) abrirNormal(intento, 0); }, 3000);
            return;
        }
        verDesde(grabador.byteEnHora(horaViendo()));
    }

    /** Datos técnicos en pantalla (Ajustes → Mostrar datos técnicos). */
    private void pintarStats() {
        if (!directo || !modoGrabado || grabador == null) { stats.setText(""); return; }
        long v = grabador.velocidad();
        long margen = v > 0 ? grabador.bytesSinLeer() / v : 0;
        long buf = Math.max(0, player.getBufferedPosition() - player.getCurrentPosition()) / 1000;
        stats.setText("↓ " + String.format(java.util.Locale.ROOT, "%.1f", v * 8 / 1e6) + " Mb/s, reserva " + buf
                + " s + " + margen + " s, reconexiones " + grabador.reconexiones + ", cortes " + grabador.cortesReales
                + (grabador.msSinDatos() > 3000 ? ", sin datos " + grabador.msSinDatos() / 1000 + " s" : ""));
    }

    private void saltarDirecto(long ms) {
        if (!modoGrabado) { avisar(titulo, "Este canal no permite retroceder"); return; }
        saltoPendiente += ms;
        long destino = Math.min(System.currentTimeMillis(), Math.max(horaMasAntigua(), horaViendo() + saltoPendiente));
        long atras = System.currentTimeMillis() - destino;
        avisar(null, atras < MARGEN_DIRECTO ? EN_DIRECTO : "−" + reloj(atras));
        reloj.removeCallbacks(aplicarSalto);
        reloj.postDelayed(aplicarSalto, 700);
    }

    private void aplicarSalto() {
        long destino = horaViendo() + saltoPendiente;
        saltoPendiente = 0;
        irA(destino);
    }

    /** Ver la grabación desde la hora "destino" (o el directo si es casi ahora). */
    private void irA(long destino) {
        if (destino >= System.currentTimeMillis() - MARGEN_DIRECTO) { irAlDirecto(); avisar(null, EN_DIRECTO); }
        else { enDirecto.alPasado(); verDesde(grabador.byteEnHora(Math.max(destino, horaMasAntigua()))); }
    }

    private void pararGrabador() {
        modoGrabado = false;
        saltoPendiente = 0;
        reloj.removeCallbacks(aplicarSalto);
        if (grabador != null) { grabador.detener(); grabador = null; }
    }

    /**
     * Cambiar de canal. Se muestra el nombre al momento, pero no se conecta hasta que
     * se deja de pulsar (0,3 s; 0,7 si se van pasando varios): si no, al pasar 5 canales seguidos se abrían 5 conexiones
     * a la cuenta y el servidor acababa rechazando o bloqueando.
     */
    private void cambiarCanal(int paso) {
        canalActual = (canalActual + paso + canales.size()) % canales.size();
        Canal c = canales.get(canalActual);
        clave = c.clave; titulo = c.nombre; urls = c.urls; ahora = c.ahora; gratis = c.gratis; libre = c.libre; gi = c.gi;
        pararGrabador();
        player.stop();
        avisar(titulo, "Conectando…");
        if (panel != null) ponerTituloPanel();
        reloj.removeCallbacks(abrirCanalElegido);
        boolean seguido = System.currentTimeMillis() - ultimoCambio < 1500;
        ultimoCambio = System.currentTimeMillis();
        reloj.postDelayed(abrirCanalElegido, seguido ? 700 : 300);
    }
    private long ultimoCambio;

    private final Runnable abrirCanalElegido = this::abrirDirecto;

    // ------------------------------------------------------------------
    // Acciones (las usan el mando y el panel táctil)
    // ------------------------------------------------------------------

    @Override public void atras() { finish(); }

    @Override
    public void pausa() {
        long ya = System.currentTimeMillis();
        if (player.isPlaying()) { player.pause(); enDirecto.pausa(ya); if (directo) avisar(null, "En pausa"); }
        else {
            if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
            player.play(); enDirecto.sigue(ya);
            if (directo) avisar(null, modoGrabado && enDirecto.mirar(retraso(), ya) ? "−" + reloj(retraso()) : EN_DIRECTO);
        }
    }

    @Override
    public void saltar(long ms) {
        if (directo) saltarDirecto(ms);
        else {
            player.seekTo(Math.max(0, player.getCurrentPosition() + ms));
            if (enTele) mostrarBarra();
        }
    }

    @Override
    public void buscar(float f) {
        if (directo) {
            if (!modoGrabado) return;
            long viejo = horaMasAntigua(), ahoraMs = System.currentTimeMillis();
            irA(viejo + (long) (f * (ahoraMs - viejo)));
        } else {
            long dur = player.getDuration();
            if (dur > 0) player.seekTo((long) (f * dur));
        }
    }

    @Override
    public String tiempoEn(float f) {
        if (directo) return f > .995f ? "En directo" : "−" + reloj((long) ((1 - f) * (System.currentTimeMillis() - horaMasAntigua())));
        return reloj((long) (f * Math.max(0, player.getDuration())));
    }

    private boolean tarjetaVisible() { return tarjetaSiguiente != null && tarjetaSiguiente.visible(); }

    /** El capítulo que viene, ya: se cierra este (guardando por dónde iba) y la web abre el otro. */
    @Override
    public void siguiente() {
        if (sig.isEmpty() || irAlSiguiente) return;
        irAlSiguiente = true;
        finish();
    }

    /** Móvil: mandar lo que se está viendo a una tele de casa y cerrar el reproductor. */
    @Override
    public void mandarALaTele() {
        if (teles.isEmpty()) return;
        if (teles.size() == 1) { mandarA(teles.get(0)); return; }
        String[] nombres = new String[teles.size()];
        for (int i = 0; i < nombres.length; i++) nombres[i] = teles.get(i).nombre;
        int[] iconos = new int[nombres.length];
        java.util.Arrays.fill(iconos, R.drawable.ic_tele);
        Mando.ventana(new AlertDialog.Builder(this).setTitle("Ver en…")
                .setAdapter(conIconos(nombres, iconos), (d, i) -> mandarA(teles.get(i))).show());
    }

    private void mandarA(Tele t) {
        final double inicio = directo ? 0 : player.getCurrentPosition() / 1000.0;
        final String c = clave;
        if (t.dlna != null && !t.dlna.isEmpty()) {           // Samsung: se le pasa el enlace del vídeo
            final List<String> us = new ArrayList<>(directo && !canales.isEmpty() ? canales.get(canalActual).urls : urls);
            final String tit = directo && !canales.isEmpty() ? canales.get(canalActual).nombre : titulo;
            final String cl = directo && !canales.isEmpty() ? canales.get(canalActual).clave : clave;
            Toast.makeText(this, "Enviando a " + t.nombre + "…", Toast.LENGTH_SHORT).show();
            soltarParaOtro();
            new Thread(() -> {
                List<String> cajas = new ArrayList<>();          // las Xiaomi hacen de intermediario
                for (Tele x : teles) if (x.dlna == null || x.dlna.isEmpty()) cajas.add("http://" + x.ip + ":" + x.puerto);
                boolean ok = Dlna.enviar(t.dlna, us, tit, inicio, directo, cajas);
                runOnUiThread(() -> {
                    Toast.makeText(this, ok ? "Viéndose en " + t.nombre
                            : t.nombre + " no puede abrir este vídeo", Toast.LENGTH_LONG).show();
                    if (ok) finish(); else volverTrasSoltar(inicio);
                });
            }).start();
            return;
        }
        soltarParaOtro();
        new Thread(() -> {
            boolean ok = false;
            try {
                HttpURLConnection con = (HttpURLConnection) new URL("http://" + t.ip + ":" + t.puerto + "/ver").openConnection();
                con.setRequestMethod("POST"); con.setDoOutput(true);
                con.setConnectTimeout(4000); con.setReadTimeout(4000);
                con.setRequestProperty("Content-Type", "application/json");
                con.getOutputStream().write(new JSONObject().put("clave", c).put("inicio", inicio)
                        .toString().getBytes(StandardCharsets.UTF_8));
                ok = con.getResponseCode() == 200;
                con.disconnect();
            } catch (Exception ignorado) { }
            final boolean enviado = ok;
            runOnUiThread(() -> {
                Toast.makeText(this, enviado ? "Enviado a " + t.nombre
                        : t.nombre + " no responde. ¿Está encendida?", Toast.LENGTH_SHORT).show();
                if (enviado) finish(); else volverTrasSoltar(inicio);
            });
        }).start();
    }

    /**
     * Antes de mandar a otra tele: soltar la conexión de ESTE aparato. Con cuentas de una
     * sola conexión, si el móvil sigue conectado la tele no puede abrir el canal.
     */
    private void soltarParaOtro() {
        pararGrabador();
        if (player != null) player.stop();
    }

    /** No se pudo mandar: seguir viéndolo aquí. */
    private void volverTrasSoltar(double inicio) {
        if (player == null) return;
        if (directo) abrirDirecto(); else abrirNormal(intento, (long) (inicio * 1000));
    }

    /** Ajustes: pista de audio, subtítulos y cómo se ajusta la imagen (en la tele y en el móvil). */
    @Override
    public void ajustes() {
        boolean conAnterior = directo && canalPrevio >= 0 && canalPrevio < canales.size();
        // Cada opción: texto, icono y lo que hace (en el mismo orden)
        List<String> ops = new ArrayList<>();
        List<Integer> ics = new ArrayList<>();
        List<Runnable> hacer = new ArrayList<>();
        if (enTele && hayPanelPartido()) { ops.add("Datos del partido"); ics.add(R.drawable.ic_balon); hacer.add(this::abrirPanelPartido); }
        if (conAnterior) { ops.add("Canal anterior: " + canales.get(canalPrevio).nombre); ics.add(R.drawable.ic_anterior); hacer.add(this::canalAnterior); }
        ops.add("Audio"); ics.add(R.drawable.ic_audio); hacer.add(() -> elegirPista(C.TRACK_TYPE_AUDIO));
        ops.add("Subtítulos"); ics.add(R.drawable.ic_subtitulos); hacer.add(() -> elegirPista(C.TRACK_TYPE_TEXT));
        ops.add("Imagen"); ics.add(R.drawable.ic_imagen); hacer.add(this::elegirImagen);
        if (directo) { ops.add("¿Por qué se corta?"); ics.add(R.drawable.ic_diagnostico); hacer.add(this::diagnosticar); }
        String[] opciones = ops.toArray(new String[0]);
        int[] iconos = new int[ics.size()];
        for (int k = 0; k < iconos.length; k++) iconos[k] = ics.get(k);
        Mando.ventana(new AlertDialog.Builder(this).setTitle("Ajustes")
                .setAdapter(conIconos(opciones, iconos), (d, j) -> hacer.get(j).run()).show());
    }

    // ---------------- Datos del partido (fútbol) ----------------
    // El contenido lo prepara la web (reproduccion/panel.js) y llega por MainActivity; se ve en PanelPartido.

    /** Último panel de cada canal: clave → HTML ("" = ese canal no tiene partido). */
    private static final java.util.Map<String, String> PANELES = new java.util.HashMap<>();
    /** El reproductor abierto (para que la web le pase datos), o null. */
    private static ReproductorActivity actual;
    /** ¿Hay un vídeo puesto? (también en la ventana flotante) */
    static boolean abierto() { ReproductorActivity r = actual; return r != null && !r.isFinishing(); }
    private PanelPartido panelPartido;
    private TextView avisoGol;
    private String canalAvisadoWeb = "";

    /** Partido (id de ESPN) del canal que se ve ahora, o 0. Lo usan Goles (no avisar de él) y la caja. */
    static volatile long partidoActual;

    static void ponerPanel(String clave, String html, long partido) {
        synchronized (PANELES) { PANELES.put(clave, html); }
        ReproductorActivity r = actual;
        if (r != null && clave.equals(r.clave)) {
            partidoActual = html.isEmpty() ? 0 : partido;
            if (r.enTele) ReceptorService.marcarPartido(ReceptorService.nombreTele(r), partidoActual);
        }
        if (r != null) r.runOnUiThread(() -> { if (!clave.equals(r.clave) || r.panelPartido == null) return; r.panelPartido.poner(html); r.ponerBotonPartido(); });
    }

    static void avisoPartido(String texto) {
        ReproductorActivity r = actual;
        if (r != null) r.runOnUiThread(() -> r.mostrarAvisoGol(texto));
    }

    private boolean hayPanelPartido() {
        String h; synchronized (PANELES) { h = PANELES.get(clave); }
        return directo && h != null && !h.isEmpty();
    }

    private void construirPanelPartido(FrameLayout raiz) {
        panelPartido = new PanelPartido(this, raiz, enTele);
        avisoGol = texto(16, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        avisoGol.setMaxWidth((int) (560 * getResources().getDisplayMetrics().density));
        raiz.addView(avisoGol, (FrameLayout.LayoutParams) avisoGol.getTag());
    }

    private void abrirPanelPartido() {
        String h; synchronized (PANELES) { h = PANELES.get(clave); }
        if (panel != null) panel.ocultar();
        panelPartido.abrir(h);
    }
    /** El botón «Partido» de los controles del móvil: solo si el canal tiene uno. */
    private void ponerBotonPartido() { if (panel != null) panel.ponerPartido(hayPanelPartido()); }
    @Override public void partido() { if (panelAbierto()) cerrarPanelPartido(); else abrirPanelPartido(); }

    private boolean panelAbierto() { return panelPartido != null && panelPartido.abierto(); }
    private void cerrarPanelPartido() { if (panelPartido != null) panelPartido.cerrar(); }

    private final Runnable ocultarAvisoGol = () -> { if (avisoGol != null) avisoGol.setVisibility(View.GONE); };
    private void mostrarAvisoGol(String texto) {
        if (enVentana || avisoGol == null) return;
        avisoGol.setText(texto);
        avisoGol.setVisibility(View.VISIBLE);
        reloj.removeCallbacks(ocultarAvisoGol);
        reloj.postDelayed(ocultarAvisoGol, 10_000);
    }

    /**
     * Cuánto va por detrás de la realidad lo que se ve (ms), o -1 si no se puede saber:
     *   · .ts con pausa/retroceso: hora oficial de la emisión (TDT) + lo que vas atrasado + ~2 s de búfer;
     *   · HLS con hora de programa (EXT-X-PROGRAM-DATE-TIME): lo da ExoPlayer.
     */
    private long retrasoMedido() {
        if (player == null) return -1;
        if (modoGrabado && grabador != null) {
            long r = grabador.retrasoEmision();
            return r < 0 ? -1 : r + retraso() + 2000;
        }
        long o = player.getCurrentLiveOffset();
        return o == C.TIME_UNSET || o < 0 || o > 10 * 60_000L ? -1 : o;
    }

    /** Cada 30 s se lo dice a la web (la clasificación en directo usa ese margen para el resultado propio). */
    private final Runnable medirRetraso = new Runnable() {
        @Override public void run() {
            long r = directo ? retrasoMedido() : -1;
            if (r >= 0) MainActivity.ejecutarEnWeb("window.alRetrasoMedido && alRetrasoMedido(" + r + ")");
            reloj.postDelayed(this, 30_000);
        }
    };

    /** Se ha cambiado de canal dentro del reproductor: que la web prepare los datos del nuevo. */
    private void decirCanalAWeb() {
        if (clave == null || clave.equals(canalAvisadoWeb)) return;
        canalAvisadoWeb = clave;
        cerrarPanelPartido(); ponerBotonPartido();
        partidoActual = 0;
        MainActivity.ejecutarEnWeb("window.alCanalReproductor && alCanalReproductor(" + org.json.JSONObject.quote(clave) + ")");
    }

    // ---------------- Diagnóstico de cortes ----------------

    /** Un corte más. Si van 2 en 5 minutos, se mira solo por qué (como mucho una vez cada 10 min). */
    private void apuntarCorte() {
        cortes++;
        long ahora = System.currentTimeMillis();
        horasCortes.addLast(ahora);
        while (!horasCortes.isEmpty() && ahora - horasCortes.peekFirst() > 5 * 60_000) horasCortes.pollFirst();
        if (horasCortes.size() >= 2 && ahora - ultimoDiagnosticoAuto > 10 * 60_000) {
            ultimoDiagnosticoAuto = ahora;
            DiagnosticoCortes.analizar(this, datosCanal(), r -> runOnUiThread(() -> {
                if (player == null || estado == null) return;
                estado.setText(r.conclusion + (enTele ? "\nMás detalles: botón de ajustes, «¿Por qué se corta?»" : ""));
                estado.setVisibility(View.VISIBLE);
                reloj.removeCallbacks(ocultarTodo);
                reloj.postDelayed(ocultarTodo, 12_000);
            }));
        }
    }

    /** Lo que se sabe ahora mismo del canal, para el diagnóstico. */
    private DiagnosticoCortes.Canal datosCanal() {
        DiagnosticoCortes.Canal c = new DiagnosticoCortes.Canal();
        if (!urls.isEmpty()) c.url = urls.get(Math.max(0, Math.min(intento, urls.size() - 1)));
        c.reconexiones = cortes;
        if (modoGrabado && grabador != null) {
            long v = grabador.velocidadMedia(30_000);
            c.recibe = v > 0 ? v * 8 : -1;
            c.necesita = grabador.bitrate();
        } else {
            c.recibe = estimacionRed;
            Format f = player != null ? player.getVideoFormat() : null;
            if (f != null && f.bitrate > 0) c.necesita = f.bitrate;
        }
        return c;
    }

    /** Ajustes → «¿Por qué se corta?»: mide todo y lo explica en claro. */
    private void diagnosticar() {
        AlertDialog espera = new AlertDialog.Builder(this).setTitle("¿Por qué se corta?")
                .setMessage("Comprobando tu red, internet y el servidor del proveedor…").show();
        Mando.ventana(espera);
        DiagnosticoCortes.analizar(this, datosCanal(), r -> runOnUiThread(() -> {
            if (isFinishing()) return;
            espera.dismiss();
            Mando.ventana(new AlertDialog.Builder(this).setTitle("¿Por qué se corta?")
                    .setMessage(r.texto()).setPositiveButton("Entendido", null).show());
        }));
    }

    /** Lista de opciones con un icono de línea a la izquierda, del mismo color que el texto
     *  (igual que los iconos del resto de la app; nada de emojis de colores). */
    private android.widget.ListAdapter conIconos(String[] textos, int[] iconos) {
        return new android.widget.ArrayAdapter<String>(this, android.R.layout.select_dialog_item, textos) {
            @Override public View getView(int pos, View v, android.view.ViewGroup padre) {
                android.widget.TextView t = (android.widget.TextView) super.getView(pos, v, padre);
                android.graphics.drawable.Drawable d = androidx.core.content.ContextCompat.getDrawable(getContext(), iconos[pos]).mutate();
                int lado = Math.round(24 * getResources().getDisplayMetrics().density);
                d.setBounds(0, 0, lado, lado);
                d.setTint(t.getCurrentTextColor());
                t.setCompoundDrawablesRelative(d, null, null, null);
                t.setCompoundDrawablePadding(Math.round(16 * getResources().getDisplayMetrics().density));
                return t;
            }
        };
    }

    private void elegirPista(int tipo) {
        List<Tracks.Group> grupos = new ArrayList<>();
        List<Integer> indices = new ArrayList<>();
        List<String> nombres = new ArrayList<>();
        int marcada = -1;
        if (tipo == C.TRACK_TYPE_TEXT) { nombres.add("Desactivados"); grupos.add(null); indices.add(-1); }
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() != tipo) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                if (g.isTrackSelected(i)) marcada = nombres.size();
                nombres.add(describir(g.getTrackFormat(i), nombres.size() + 1 - (tipo == C.TRACK_TYPE_TEXT ? 1 : 0)));
                grupos.add(g); indices.add(i);
            }
        }
        if (tipo == C.TRACK_TYPE_TEXT && marcada < 0) marcada = 0;
        if (nombres.isEmpty() || (tipo == C.TRACK_TYPE_TEXT && nombres.size() == 1)) {
            Toast.makeText(this, tipo == C.TRACK_TYPE_AUDIO ? "Solo hay un audio" : "Este vídeo no trae subtítulos",
                    Toast.LENGTH_SHORT).show();
            return;
        }
        Mando.ventana(new AlertDialog.Builder(this).setTitle(tipo == C.TRACK_TYPE_AUDIO ? "Audio" : "Subtítulos")
                .setSingleChoiceItems(nombres.toArray(new String[0]), marcada, (d, n) -> {
                    var p = player.getTrackSelectionParameters().buildUpon();
                    if (grupos.get(n) == null) p.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
                    else p.setTrackTypeDisabled(tipo, false)
                            .setOverrideForType(new TrackSelectionOverride(grupos.get(n).getMediaTrackGroup(), indices.get(n)));
                    player.setTrackSelectionParameters(p.build());
                    d.dismiss();
                }).show());
    }

    /** "Español, Dolby, 5.1" */
    private static String describir(Format f, int n) {
        StringBuilder s = new StringBuilder();
        if (f.label != null) s.append(f.label);
        else if (f.language != null && !f.language.equals("und")) s.append(new Locale(f.language).getDisplayLanguage(new Locale("es")));
        else s.append("Pista ").append(n);
        if (f.sampleMimeType != null) {
            String m = f.sampleMimeType;
            String codec = m.contains("eac3") ? "Dolby+" : m.contains("ac3") ? "Dolby" : m.contains("dts") ? "DTS"
                    : m.contains("aac") ? "AAC" : m.contains("mpeg") ? "MP3/MP2" : "";
            if (!codec.isEmpty()) s.append(", ").append(codec);
        }
        if (f.channelCount == 6) s.append(", 5.1");
        return s.toString();
    }

    private void elegirImagen() {
        String[] modos = {"Ajustar (sin cortar)", "Rellenar la pantalla (recorta bordes)", "Estirar"};
        int[] valores = {AspectRatioFrameLayout.RESIZE_MODE_FIT, AspectRatioFrameLayout.RESIZE_MODE_ZOOM,
                AspectRatioFrameLayout.RESIZE_MODE_FILL};
        int actual = 0;
        for (int i = 0; i < valores.length; i++) if (vista.getResizeMode() == valores[i]) actual = i;
        Mando.ventana(new AlertDialog.Builder(this).setTitle("Imagen")
                .setSingleChoiceItems(modos, actual, (d, i) -> { vista.setResizeMode(valores[i]); d.dismiss(); })
                .show());
    }

    // ------------------------------------------------------------------
    // Mando (tele)
    // ------------------------------------------------------------------

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean abajo = e.getAction() == KeyEvent.ACTION_DOWN;
        // Con «Datos del partido» abierto, las flechas y Atrás son suyos (no cambian de canal)
        if (panelAbierto() && panelPartido.tecla(e)) return true;
        if (!enTele) return super.dispatchKeyEvent(e);
        if (k == KeyEvent.KEYCODE_BACK && tarjetaVisible()) { if (!abajo) tarjetaSiguiente.descartar(); return true; }

        // OK: pulsación corta = pausa; mantenido = ajustes
        if (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER) {
            if (abajo && e.getRepeatCount() == 0) okLargo = false;
            else if (abajo && !okLargo) { okLargo = true; ajustes(); }
            else if (!abajo && !okLargo && tarjetaVisible()) siguiente();
            else if (!abajo && !okLargo) { pausa(); if (directo) avisar(titulo, null); else mostrarBarra(); }
            return true;
        }
        if (k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_SETTINGS) { if (abajo) ajustes(); return true; }
        if (k == KeyEvent.KEYCODE_MEDIA_NEXT && !sig.isEmpty()) { if (abajo) siguiente(); return true; }
        if (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) { if (abajo) pausa(); return true; }

        if (directo) {
            if (!abajo) return k != KeyEvent.KEYCODE_BACK || super.dispatchKeyEvent(e);
            if (k >= KeyEvent.KEYCODE_0 && k <= KeyEvent.KEYCODE_9) { teclearNumero(k - KeyEvent.KEYCODE_0); return true; }
            if (k >= KeyEvent.KEYCODE_NUMPAD_0 && k <= KeyEvent.KEYCODE_NUMPAD_9) { teclearNumero(k - KeyEvent.KEYCODE_NUMPAD_0); return true; }
            switch (k) {
                case KeyEvent.KEYCODE_LAST_CHANNEL: case KeyEvent.KEYCODE_PROG_RED:
                    canalAnterior(); return true;
                case KeyEvent.KEYCODE_DPAD_UP: case KeyEvent.KEYCODE_CHANNEL_UP:
                    if (canales.size() > 1) cambiarCanal(-1); return true;
                case KeyEvent.KEYCODE_DPAD_DOWN: case KeyEvent.KEYCODE_CHANNEL_DOWN:
                    if (canales.size() > 1) cambiarCanal(1); return true;
                case KeyEvent.KEYCODE_DPAD_LEFT: case KeyEvent.KEYCODE_MEDIA_REWIND:
                    saltar(-SALTO); return true;
                case KeyEvent.KEYCODE_DPAD_RIGHT: case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    saltar(SALTO); return true;
            }
            return super.dispatchKeyEvent(e);
        }
        // Películas y series
        if (k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT
                || k == KeyEvent.KEYCODE_MEDIA_REWIND || k == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
            if (abajo) saltar(k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_MEDIA_REWIND ? -SALTO : SALTO);
            return true;
        }
        if (abajo && (k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN)) { mostrarBarra(); return true; }
        return super.dispatchKeyEvent(e);
    }

    // ------------------------------------------------------------------
    // Lo que se ve encima del vídeo
    // ------------------------------------------------------------------

    private void mostrarBarra() {
        vista.showController();
        reloj.removeCallbacks(ocultarTodo);
        reloj.postDelayed(ocultarTodo, OCULTAR);
    }

    private void avisar(String arriba, String abajo) {
        if (enVentana) return;
        if (rotulo != null) {                    // tele: el faldón
            if (arriba != null) pintarCanal();
            if (abajo != null || arriba != null) rotulo.ponerMarca(abajo == null ? "" : abajo, EN_DIRECTO.equals(abajo));
        } else if (abajo != null) { estado.setText(abajo); estado.setVisibility(View.VISIBLE); }
        reloj.removeCallbacks(ocultarTodo);
        reloj.postDelayed(ocultarTodo, OCULTAR);
    }

    /** El faldón con el canal (número, nombre, lo que echan y lo siguiente) o, en una peli o serie, su título. */
    private void pintarCanal() {
        if (!directo) { rotulo.ponerMensaje(nombreSolo, subtitulo); return; }
        Canal c = canalDeAhora();
        String prog = c != null ? c.programa : "", luego = c != null ? c.luego : "";
        long ini = c != null ? c.ini : 0, fin = c != null ? c.fin : 0, ya = System.currentTimeMillis();
        if (c != null && c.iniLuego > 0 && ya >= c.iniLuego) { prog = c.luego; luego = ""; ini = fin = 0; }     // el programa ha cambiado mientras se veía
        else if (fin > 0 && ya >= fin) { prog = ""; ini = fin = 0; }
        rotulo.ponerCanal(canales.size() > 1 ? canalActual + 1 : 0, titulo, prog, ini, fin, luego);
    }

    /** No se puede ver: se queda en pantalla el porqué (no se esconde solo). */
    private void decirFallo(String porque) {
        if (player == null || isFinishing()) return;
        reloj.removeCallbacks(ocultarTodo);
        if (rotulo != null) { rotulo.ponerMensaje(directo ? titulo : nombreSolo, porque); rotulo.ponerMarca("", false); }
        else { estado.setText(titulo + "\n" + porque); estado.setVisibility(View.VISIBLE); }
    }

    private void ocultarTodo() {
        boolean seVe = player != null && player.isPlaying();
        if (seVe || rotulo != null) estado.setVisibility(View.GONE);
        if (rotulo != null) rotulo.esconder();
        vista.hideController();
    }

    /** Cada medio segundo: el "−2:35" de arriba (tele) y la línea de tiempo (móvil). */
    private void refrescar() {
        if (player == null) return;
        if (tarjetaSiguiente != null) {
            long dura = player.getDuration();
            tarjetaSiguiente.mirar(dura - player.getCurrentPosition(), dura, sigSolo,
                    enTele && vista.isControllerFullyVisible(),
                    !enVentana && !terminado && (enTele || !panel.visible() && !panel.bloqueado()));      // (en el móvil, con los controles puestos ya está su botón)
        }
        long r = retraso();
        boolean atrasado = modoGrabado && enDirecto.mirar(r, System.currentTimeMillis());
        marcador.setText("−" + reloj(r));
        marcador.setVisibility(atrasado && !enVentana && (enTele || !panel.visible()) ? View.VISIBLE : View.GONE);
        if (panel == null || !panel.visible()) return;
        if (directo) {
            if (modoGrabado) {
                long viejo = horaMasAntigua(), ahoraMs = System.currentTimeMillis(), total = Math.max(1, ahoraMs - viejo);
                // En directo la imagen siempre va unos segundos por detrás del reloj (lo que
                // tarda en llegar y en cargarse): si se está en directo, la barra va llena
                float f = atrasado ? Math.min(1f, (horaViendo() - viejo) / (float) total) : 1f;
                // Solo cuánto se va por detrás: que se está en directo ya lo dice el botón rojo
                panel.ponerTiempo(f, atrasado ? "−" + reloj(r) : "", "", !atrasado);
            } else panel.ponerTiempo(-1, "", "", true);
        } else {
            long dur = player.getDuration(), pos = player.getCurrentPosition();
            panel.ponerTiempo(dur > 0 ? pos / (float) dur : 0, reloj(pos), dur > 0 ? reloj(dur) : "", false);
        }
    }

    private static String reloj(long ms) {
        long s = ms / 1000;
        return s >= 3600 ? String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
                         : String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60);
    }

    // ------------------------------------------------------------------
    // Salir
    // ------------------------------------------------------------------

    @Override
    public void finish() {
        apuntarViendo(false);
        if (player != null) {
            long dur = player.getDuration();
            Intent r = new Intent();
            r.putExtra("clave", clave);
            r.putExtra("pos", directo ? 0 : player.getCurrentPosition() / 1000);
            r.putExtra("dur", directo || dur == C.TIME_UNSET ? 0 : dur / 1000);
            r.putExtra("terminado", terminado);
            try {
                r.putExtra("estado", new JSONObject()
                        .put("bien", new org.json.JSONArray(bien)).put("fallos", new org.json.JSONArray(fallos)).put("va", vaPor).put("siguiente", irAlSiguiente).put("fallo", sinManera).toString());
            } catch (Exception ignorado) { }
            setResult(RESULT_OK, r);
        }
        super.finish();
        soltarAlSalir();
    }

    private boolean soltado;
    /** Al salir, la conexión de la cuenta se cierra ya. Android no llama a onDestroy hasta que la pantalla de detrás se está quieta, y
     *  con algo moviéndose en ella tarda hasta 10 segundos: todo ese rato la cuenta seguía ocupada. */
    private void soltarAlSalir() {
        if (soltado) return;
        soltado = true;
        if (usandoCuenta) dejoDeUsar = System.currentTimeMillis();
        usandoCuenta = false;
        reloj.removeCallbacksAndMessages(null);
        pararGrabador();
        if (player != null) player.stop();
    }

    /**
     * La app deja de verse (botón de inicio, se apaga la tele, otra app…).
     * ANTES solo se pausaba: la grabación del directo seguía conectada al servidor IPTV
     * para siempre, ocupando la conexión de la cuenta (y reconectando si el servidor la
     * rechazaba). Por eso luego "no funcionaba en ningún sitio". Ahora se suelta todo.
     */
    @Override
    protected void onStop() {
        Mando.yaNoEstaDelante(this);
        super.onStop();
        if (enVentana) { finish(); return; }       // se cerró la ventana flotante: terminar
        if (directo) {                             // un directo en segundo plano no sirve de nada
            if (!isFinishing()) Diagnostico.apuntar("Se dejó de ver la app (inicio, tele apagada…): se cierra el directo");
            else Diagnostico.apuntar("Cerrado el canal");
            finish();
            return;
        }
        if (player != null) {                      // peli/serie: guardar el punto y cerrar la conexión
            guardarSitio();                        // si la tele se apaga y Android cierra la app, no se pierde
            posAlParar = player.getCurrentPosition();
            player.pause();
            player.stop();
            parado = true;
            soltada(true);
        }
    }

    @Override
    protected void onStart() {
        Mando.estaDelante(this);
        super.onStart();
        if (parado && player != null) {            // volver: seguir donde estaba
            parado = false;
            player.seekTo(posAlParar);
            player.prepare();
            soltada(false);
        }
    }

    /** Peli o serie en segundo plano: ya no gasta la conexión de la cuenta (y al volver, sí). Que lo sepan la caja y la web:
     *  antes seguía saliendo «en uso» en todos los aparatos hasta que se cerraba del todo. */
    private void soltada(boolean si) {
        apuntarViendo(!si);
        MainActivity.ejecutarEnWeb("window.alSoltarConexion && alSoltarConexion(" + si + ")");
    }

    /** Por dónde va la peli o el capítulo, a la web (cada minuto y al dejar de verse la app). */
    private void guardarSitio() {
        if (directo || player == null || terminado) return;
        long dur = player.getDuration(), pos = player.getCurrentPosition();
        if (dur == C.TIME_UNSET || dur <= 0 || player.getPlaybackState() == Player.STATE_IDLE) return;
        MainActivity.ejecutarEnWeb("window.alGuardarSitio && alGuardarSitio(" + JSONObject.quote(clave) + "," + pos / 1000 + "," + dur / 1000 + ")");
    }
    private final Runnable apuntarSitio = new Runnable() {
        @Override public void run() { if (player != null && player.isPlaying()) guardarSitio(); reloj.postDelayed(this, 60_000); }
    };

    @Override
    protected void onDestroy() {
        super.onDestroy();
        soltarAlSalir();
        if (actual == this) { actual = null; partidoActual = 0; }
        DescargaServicio.pausarPorVideo(this, false);
        if (panel != null) panel.liberar();
        if (panelPartido != null) panelPartido.liberar();
        if (player != null) player.release();
        player = null;
    }
}

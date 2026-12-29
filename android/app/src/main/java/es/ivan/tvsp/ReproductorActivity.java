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
    private volatile boolean listoAbierto;        // llegó a verse desde que se abrió (también lo mira el hilo de la descarga)
    private final FalloPeli falloPeli = new FalloPeli();       // películas y capítulos: por qué no se abre, y otras vueltas
    private JSONObject sinManera;                 // no se ha podido ver: { causa, http, texto, archivo } (lo cuenta la web al cerrar)
    private boolean comoHls;                      // es una lista HLS, aunque la dirección no lo diga
    private volatile Colchon colchon;             // la película que se está viendo: una conexión, y varios minutos guardados por delante
    private Turno turnoHls;                       // (un HLS de la cuenta: lo pide ExoPlayer)
    private int vaPor = -1;                       // la dirección por la que se ha visto (la app la prueba la primera la próxima vez)
    // Lo que no ha abierto: cuántas veces se ha repetido la misma dirección, por qué vuelta se va y la respuesta que mejor lo explica.
    // Qué hacer lo deciden las reglas de Turno.siguiente: aquí solo se cuenta.
    private int repetidas, vuelta;
    private Enlace.NoDa respuesta;
    private long posPedida, soltadoEnCasa;        // (soltadoEnCasa: cuándo dejó de usar la cuenta el último aparato de casa; lo dice la web)
    private int vez;                              // cuál es este reproductor para la web (puede haberse abierto ya otro cuando este acabe de cerrarse)
    private JSONArray casaPuntos; private String casaAparato = "", casaFirma = "";      // a quién decirle cada minuto que se sigue viendo algo
    private volatile long desfaseUs;              // el sonido, movido a mano (microsegundos; más de 0: suena más tarde)
    private int recargas;                         // veces seguidas que se ha tenido que volver a abrir lo que ya se veía
    private long vistoDesde;                      // desde cuándo se ve sin parar (0: aún no)
    private boolean esperando;                    // hay un aviso puesto de lo que se está esperando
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
        @Override public void run() {
            refrescar(); vigilar(); reloj.postDelayed(this, 500);
            if (directo && ++pulsos % 8 == 0) MainActivity.ejecutarEnWeb("window.alPulso && alPulso()");       // (los datos del partido: con el vídeo delante, Android duerme los relojes de la web)
        }
    };

    private int pulsos;
    private String clave, titulo, ahora = "";
    private boolean directo, terminado;
    private List<String> urls = new ArrayList<>();
    private boolean libre;                      // de otra fuente: nunca gasta la cuenta
    private final List<JSONObject> subtitulos = new ArrayList<>();       // archivos .srt/.vtt aparte: {u, n}
    private boolean gratis;                     // lo primero que se abre es gratuito
    private int gi = -1;                        // cuál de las direcciones es la emisión gratuita oficial de la cadena (-1: ninguna)
    private boolean seVeia;                     // este canal ya se ha llegado a ver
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
    private String audio = "es", subs = "no";
    private int minutosDirecto = 10;
    /** Lo que ha funcionado y lo que no (para que la app marque lo caído). */
    private final java.util.Set<String> bien = new java.util.LinkedHashSet<>(), fallos = new java.util.LinkedHashSet<>();
    private long desdeActual;                       // byte por el que se abrió la grabación
    private long cargandoDesde, quietoDesde, ultimaPos = -1, ultimoAviso;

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
            gratis = d.optBoolean("gratis"); libre = d.optBoolean("libre"); gi = d.optInt("gi", -1); soltadoEnCasa = d.optLong("soltado");
            vez = d.optInt("vez"); desfaseUs = Math.round(d.optDouble("desfase", 0) * 1e6);
            JSONObject casa = d.optJSONObject("casa");
            if (casa != null) { casaPuntos = casa.optJSONArray("puntos"); casaAparato = casa.optString("aparato"); casaFirma = casa.optString("firma"); }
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
        if (!enTele) reloj.postDelayed(latido, LATIDO);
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
        http = new DefaultHttpDataSource.Factory()
                .setUserAgent(Enlace.AGENTE).setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(12_000).setReadTimeoutMs(20_000);

        DefaultLoadControl reserva = directo
                ? new DefaultLoadControl.Builder().setBufferDurationsMs(5_000, 30_000, 1_000, 5_000).build()      // empieza a verse con 1 s guardado; tras un parón, espera a tener 5 s
                : new DefaultLoadControl.Builder().setBufferDurationsMs(20_000, 60_000, 1_000, 3_000).build();       // (lo demás lo guarda Colchon, en el disco)

        // EXTENSION_RENDERER_MODE_ON: primero los decodificadores de la caja/móvil; si alguno
        // no sabe (Dolby en muchos móviles, MP2…), FFmpeg decodifica ese sonido.
        DefaultRenderersFactory decodificadores = new DefaultRenderersFactory(this) {
            // Películas con el sonido descuadrado: el vídeo sigue el reloj del sonido, así que basta con adelantar o atrasar ese reloj
            @Override protected androidx.media3.exoplayer.audio.AudioSink buildAudioSink(android.content.Context c, boolean flotante, boolean velocidad) {
                return new androidx.media3.exoplayer.audio.ForwardingAudioSink(super.buildAudioSink(c, flotante, velocidad)) {
                    @Override public long getCurrentPositionUs(boolean fin) { long p = super.getCurrentPositionUs(fin); return p == CURRENT_POSITION_NOT_SET ? p : p + desfaseUs; }
                };
            }
        }
                .setEnableDecoderFallback(true)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);

        // Las películas se leen del Colchon (una sola conexión); los canales, del Grabador. Por aquí solo salen a internet las emisiones en HLS
        DefaultDataSource.Factory normal = new DefaultDataSource.Factory(this, http);
        player = new ExoPlayer.Builder(this, decodificadores)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(() -> new FuentePeli(colchon, normal.createDataSource())).setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy() {
                    // Si el servidor dice que no, o el Colchon se ha rendido, que no insista ExoPlayer por su cuenta: lo llevan las reglas (noAbre)
                    @Override public long getRetryDelayMsFor(LoadErrorInfo fallo) {
                        return noDa(fallo.exception) != null || !listoAbierto && respuestaDe(fallo.exception) >= 400 ? C.TIME_UNSET : super.getRetryDelayMsFor(fallo);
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
        });
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) { alFallar(error); }
            @Override public void onTracksChanged(Tracks pistas) {
                // El aparato no sabe con esa imagen: ExoPlayer no da error, pone solo el sonido con la pantalla en negro
                if (directo || !pistas.containsType(C.TRACK_TYPE_VIDEO) || pistas.isTypeSupported(C.TRACK_TYPE_VIDEO, true)) return;
                for (Tracks.Group g : pistas.getGroups()) if (g.getType() == C.TRACK_TYPE_VIDEO) falloPeli.formato = formatoVideo(g.getTrackFormat(0));
                player.stop();
                noHayManera(new Enlace.NoDa("formato", 0, "formato"));
            }
            @Override public void onPlaybackStateChanged(int s) {
                if (s == Player.STATE_ENDED && !directo) { terminado = true; finish(); }
                if (s == Player.STATE_ENDED && modoGrabado) pasarCorte();
                // Un canal en HLS que «se acaba» es que lo ha cerrado el servidor (solo si ya se estaba viendo: al abrir, el
                // reproductor pasa un instante por «terminado»)
                if (s == Player.STATE_ENDED && directo && !modoGrabado && listoAbierto) otraVez();
                if (s == Player.STATE_READY) {
                    if (directo) decirPorDonde();
                    listoAbierto = true; bien.add(claveActual()); fallos.remove(claveActual());
                    if (!directo) { deCero(); vaPor = intento; }
                    if (vistoDesde == 0) vistoDesde = System.currentTimeMillis();
                    if (esperando) quitarEspera();
                    if (turnoHls != null) turnoHls.dicho("", urls.get(intento));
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

    /**
     * Abre una película (por el Colchon), un archivo del aparato o un canal en HLS. Lo de antes se cierra primero, y lo que gasta la
     * cuenta espera su turno: nunca hay dos conexiones a la vez.
     */
    private void abrirNormal(int i, long posMs) {
        if (soltado || player == null) return;
        player.stop(); soltarFuente();
        listoAbierto = false;
        intento = i; posPedida = posMs;
        apuntarViendo(true);
        if (i == gi) Diagnostico.apuntar("Abriendo " + titulo + " (emisión gratuita oficial: no gasta la cuenta)");
        decirAbriendo(i);
        String url = urls.get(i);
        if (url.startsWith("http") && !directo && !comoHls && !url.contains(".m3u8")) {
            try {
                final Colchon[] este = new Colchon[1];
                este[0] = colchon = new Colchon(url, turno(i), new File(getCacheDir(), "pelicula"), otraDireccion("") < 0 ? 12_000 : 7_000, (porque, n) -> reloj.post(() -> { if (colchon == este[0]) corte = porque; }));
            } catch (java.io.IOException e) { noHayManera(new Enlace.NoDa(Turno.OTRA, 0, String.valueOf(e.getMessage()))); return; }
        } else if (conCuenta(i)) {                                       // un HLS de la cuenta: a su turno, y sin dejar conexiones guardadas
            http.setDefaultRequestProperties(java.util.Collections.singletonMap("Connection", "close"));
            final Turno t = turnoHls = turno(i); final int vez = ++aperturaHls;
            new Thread(() -> {
                try { if (t.paso(() -> vez == aperturaHls && !soltado)) runOnUiThread(() -> { if (vez == aperturaHls && player != null && !soltado) poner(posMs); }); } catch (InterruptedException ignorado) { }
            }, "turno").start();
            return;
        } else http.setDefaultRequestProperties(java.util.Collections.emptyMap());
        poner(posMs);
    }
    private void poner(long posMs) {
        player.setMediaItem(pieza(intento), posMs);
        player.prepare();
        player.play();
    }
    private DefaultHttpDataSource.Factory http;
    private volatile int aperturaHls;
    private volatile Enlace.NoDa corte;           // una película: el servidor ha cortado y se está volviendo a pedir (mientras, se ve lo guardado)

    /** Se suelta la conexión de lo que se está viendo, sea lo que sea. */
    private void soltarFuente() {
        reloj.removeCallbacks(abrirIntento);
        aperturaHls++; corte = null;
        if (colchon != null) { colchon.cerrar(); colchon = null; }
        if (turnoHls != null) { final Turno t = turnoHls; turnoHls = null; t.cerrando(true); new Handler(Looper.getMainLooper()).postDelayed(t::cerrada, 300); }      // (la cierra ExoPlayer, que tarda un instante)
        pararGrabador();
    }
    /** El turno de quien da esa dirección: tu cuenta, u otra lista o servidor, que tiene el suyo. */
    private Turno turno(int i) { return conCuenta(i) ? Turno.mia() : Turno.de(String.valueOf(Uri.parse(urls.get(i)).getHost())); }
    private void deCero() { repetidas = 0; vuelta = 0; respuesta = null; }

    /**
     * La siguiente dirección donde probar, o -1. Si el servidor ha dicho que no a la cuenta, pedirle el mismo canal en otro formato es
     * llamar otra vez a la misma puerta: solo queda la emisión gratuita.
     */
    private int otraDireccion(String causa) {
        for (int i = intento + 1; i < urls.size(); i++) if (!(directo && Turno.RECHAZADA.equals(causa) && i != gi && intento != gi)) return i;
        return -1;
    }

    /** Lo que hay que abrir en esa dirección, con sus subtítulos aparte. */
    private MediaItem pieza(int i) {
        String url = urls.get(i);
        MediaItem.Builder item = new MediaItem.Builder().setUri(colchon != null ? FuentePeli.para(url) : url);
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
        if (soltado) return;
        if (modoGrabado) {
            // Lo que llega no se entiende (un trozo raro del canal): se abre otra vez en el mismo punto, sin tocar la conexión.
            // Si es de lo que manda el servidor (pasa a veces al empezar), se le pide de nuevo.
            if (error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED || error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED) grabador.reconectar();
            if (recargar() < 5) verDesde(grabador.byteEnHora(horaViendo() + 1_000));
            else noHayManera(new Enlace.NoDa(Turno.NO_ES_VIDEO, 0, error.getErrorCodeName()));
            return;
        }
        if (directo && error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) { player.seekToDefaultPosition(); player.prepare(); return; }
        Enlace.NoDa n = noDa(error);
        if (n != null && Colchon.ES_HLS.equals(n.causa) && !comoHls) { comoHls = true; abrirNormal(intento, posPedida); return; }
        if (n == null) {
            int http = respuestaDe(error);
            // El índice de la película está más allá de donde acaba el archivo: le falta el final
            if (colchon != null && error.errorCode == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE) n = new Enlace.NoDa(INCOMPLETA, 0, "le falta el final");
            else n = new Enlace.NoDa("certificado".equals(MiraInicio.error(error)) ? "certificado" : FalloPeli.de(error.errorCode, http).name().toLowerCase(Locale.ROOT), http, error.getErrorCodeName());
        }
        if (!listoAbierto && !(directo && seVeia)) { noAbre(n); return; }
        posPedida = directo ? 0 : player.getCurrentPosition();
        if (colchon == null) { if (n.causa.equals("formato")) noHayManera(n); else otraVez(); return; }
        if (noDa(error) != null) { noHayManera(n); return; }                     // el servidor: el Colchon ya ha insistido tres minutos
        if (colchon.hastaElFinal()) { seAcaba(); return; }
        // Un trozo del archivo que no se entiende: se sigue un poco más adelante, sin tocar la conexión
        int van = recargar();
        if (van >= 4) { noHayManera(new Enlace.NoDa(DANADA, 0, error.getErrorCodeName())); return; }
        player.seekTo(posPedida + (van - 1) * 4_000L); player.prepare();
    }
    /** Lo que ha dicho el servidor, si el fallo es suyo. */
    private static Enlace.NoDa noDa(Throwable e) { for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof Enlace.NoDa) return (Enlace.NoDa) t; return null; }
    private static final String INCOMPLETA = "incompleta", DANADA = "danada";
    /** Cuántas veces seguidas se ha tenido que volver a abrir, contando esta. (Si entremedias se ha visto 20 segundos, se empieza a contar otra vez.) */
    private int recargar() {
        if (vistoDesde > 0 && System.currentTimeMillis() - vistoDesde > 20_000) recargas = 0;
        vistoDesde = 0; return ++recargas;
    }
    /** El archivo se ha acabado: la película entera, o hasta donde la tiene el proveedor. */
    private void seAcaba() {
        long dur = player.getDuration(), pos = player.getCurrentPosition();
        if (dur > 0 && dur != C.TIME_UNSET && pos < dur * 0.9 && dur - pos > 120_000) { noHayManera(new Enlace.NoDa(INCOMPLETA, 0, "el archivo acaba antes")); return; }
        terminado = true; finish();
    }
    /** Se veía en HLS y se ha cortado: la misma dirección, esperando cada vez más. */
    private void otraVez() {
        long ms = Turno.trasCorte(recargar() - 1);
        listoAbierto = false;
        if (ms < 0) { noHayManera(new Enlace.NoDa(Turno.RED, 0, "cortada")); return; }
        Diagnostico.apuntar("El servidor ha cortado: se vuelve a pedir en " + ms / 100 / 10.0 + " s");
        decirEspera("El servidor ha cortado. Reconectando…"); if (directo) apuntarCorte();
        if (!directo) posPedida = Math.max(posPedida, player.getCurrentPosition());
        reloj.removeCallbacks(abrirIntento); reloj.postDelayed(abrirIntento, Math.max(ms, 1000));
    }

    /** No ha llegado a abrirse por esta dirección: qué se hace lo deciden las reglas (Turno.siguiente). */
    private void noAbre(Enlace.NoDa n) {
        Diagnostico.apuntar(titulo + ": la dirección " + (intento + 1) + " de " + urls.size() + " no va (" + (n.http > 0 ? "el servidor contesta " + n.http : n.causa) + ")");
        if (respuesta == null || Turno.NO_ESTA.equals(respuesta.causa)) respuesta = n;       // la que mejor lo explica: la primera, salvo que solo diga «aquí no está»
        boolean archivo = !urls.get(0).startsWith("http");
        if (turnoHls != null) turnoHls.dicho(n.causa, urls.get(intento));
        int otra = otraDireccion(n.causa);
        Turno.Paso q = archivo || n.causa.equals("formato") ? new Turno.Paso(Turno.Que.DEJAR, 0) : turno(intento).siguiente(n.causa, repetidas, vuelta, otra >= 0, soltadoEnCasa);
        switch (q.que) {
            case DEJAR: noHayManera(respuesta); return;
            case REPETIR: repetidas++; decirEspera(AUN_LA_CUENTA); break;
            case OTRA: intento = otra; repetidas = 0; comoHls = false; decirEspera(directo ? "Probando de otra forma…" : "Probando en otro servidor…"); break;
            case VUELTA: vuelta++; intento = 0; repetidas = 0; comoHls = false; respuesta = null; decirEspera(Turno.RED.equals(n.causa) ? "El servidor no contesta. Otro intento…" : "El servidor está fallando. Otro intento…"); break;
        }
        player.stop(); soltarFuente();
        reloj.postDelayed(abrirIntento, q.ms);
    }
    private static final String AUN_LA_CUENTA = "Tu proveedor aún cuenta la conexión de antes. Esperando a que la suelte…";
    private void decirEspera(String t) { esperando = true; avisar(titulo, t); reloj.removeCallbacks(ocultarTodo); }
    /** Lo primero que se dice al abrir. Si es la app la que espera (muchas aperturas seguidas), se dice por qué y cuánto; si se está insistiendo, se deja lo que ya se ha dicho. */
    private void decirAbriendo(int i) {
        String frenado = conCuenta(i) ? turno(i).aviso() : "";
        if (!frenado.isEmpty()) decirEspera(frenado);
        else if (!esperando) { if (directo && i != gi) decirEspera("Conectando…"); else avisar(titulo, null); }
    }
    /** Ya se ve: el aviso se quita al momento (en la tele, el nombre del canal se queda un poco más). */
    private void quitarEspera() {
        esperando = false;
        estado.setVisibility(View.GONE);
        if (rotulo != null && rotulo.visible()) rotulo.ponerMarca("", false);
        reloj.removeCallbacks(ocultarTodo); reloj.postDelayed(ocultarTodo, 2_000);
    }
    /** Abrir (otra vez) lo que toca. */
    private final Runnable abrirIntento = this::abrirIntento;
    private void abrirIntento() { if (player == null || soltado || parado) return; if (directo) abrirCanal(); else abrirNormal(intento, posPedida); }

    /**
     * No se puede ver, o se ha cortado y el servidor no deja seguir. Un canal se queda en pantalla con el porqué; una película se cierra,
     * guardando por dónde iba, y la web dice por qué y qué se puede hacer (pantallas/nosve.js).
     */
    private void noHayManera(Enlace.NoDa n) {
        final boolean seHaVisto = bien.contains(claveActual());
        if (directo) {
            DiagnosticoCortes.Canal c = datosCanal();
            c.http = n.http; c.nunca = true;
            for (int i = 0; i < urls.size(); i++) if (i != gi) { c.url = urls.get(i); break; }
            player.stop(); soltarFuente(); listoAbierto = false;
            if (!seHaVisto) fallos.add(claveActual());
            decirFallo("No se puede ver. Comprobando por qué…");
            DiagnosticoCortes.analizar(this, c, r -> runOnUiThread(() -> { if (!listoAbierto) decirFallo(r.conclusion); }));
            return;
        }
        boolean archivo = !urls.get(0).startsWith("http");
        falloPeli.apuntar(FalloPeli.deNombre(n.causa), n.http);
        long minuto = Math.max(posPedida, player.getCurrentPosition()) / 60_000;
        String porque = n.causa.equals(INCOMPLETA) && !seHaVisto ? "El archivo de tu proveedor está incompleto: le falta el final, y así no se puede abrir. Prueba con otra versión."
                : n.causa.equals(INCOMPLETA) ? "El archivo de tu proveedor está incompleto: acaba en el minuto " + minuto + "."
                : n.causa.equals(DANADA) ? "El archivo de tu proveedor está estropeado a partir del minuto " + minuto + "."
                : seHaVisto && !falloPeli.delTitulo() && !archivo
                ? "Se ha cortado en el minuto " + minuto + " y el servidor no deja seguir" + (n.http > 0 ? " (error " + n.http + ")" : "") + "." + (Turno.RECHAZADA.equals(n.causa) && !libre ? " Suele ser porque tu cuenta se está usando en otro aparato." : "") + " Se ha guardado por dónde ibas: prueba dentro de un rato."
                : falloPeli.texto(!libre, archivo);
        if (falloPeli.delTitulo() && !archivo) fallos.add(claveActual());
        if (!seHaVisto) bien.remove(claveActual());
        Diagnostico.apuntar(porque);
        try { sinManera = new JSONObject().put("causa", falloPeli.nombre()).put("http", falloPeli.http()).put("texto", porque).put("archivo", archivo); } catch (Exception ignorado) { }
        finish();
    }

    /** Ya hay imagen: la web apunta por qué dirección (la próxima vez se abre directamente por ella). */
    private void decirPorDonde() {
        deCero(); seVeia = true;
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

    /** Móvil: que en casa se siga sabiendo que la cuenta está en uso. La web no puede repetirlo: con el vídeo delante, Android la duerme, y
     *  a los tres minutos sin noticias los demás aparatos daban la conexión por libre. */
    private static final long LATIDO = 50_000;
    private final Runnable latido = new Runnable() {
        @Override public void run() { if (usandoCuenta) Casa.decir(casaPuntos, casaAparato, casaFirma, titulo, () -> usandoCuenta); reloj.postDelayed(this, LATIDO); }
    };

    private void abrirDirecto() {
        deCero(); seVeia = false; vistoPor = ""; comoHls = false; recargas = 0; vistoDesde = 0; esperando = false;
        intento = 0;
        decirCanalAWeb();
        if (!canales.isEmpty() && canalAbierto != canalActual) {     // apuntar de dónde se viene
            if (canalAbierto >= 0) canalPrevio = canalAbierto;
            canalAbierto = canalActual;
        }
        if (panel != null) ponerTituloPanel();
        abrirCanal();
        if (intento == gi) avisar(titulo, "Emisión gratuita: no gasta tu cuenta");
    }
    /** El canal, por la dirección que toca: el Grabador lo descarga y el reproductor lee de ahí; si es HLS, directamente. */
    private void abrirCanal() {
        final String url = urls.get(intento);
        if (url.contains(".m3u8") || comoHls) { abrirNormal(intento, 0); return; }
        player.stop(); soltarFuente();
        listoAbierto = false;
        apuntarViendo(true);
        decirAbriendo(intento);
        Diagnostico.apuntar("Abriendo " + titulo);
        final Grabador este = grabador = new Grabador(url, turno(intento), new File(getCacheDir(), "directo"), conRetroceso ? minutosDirecto : 2);
        este.tope = otraDireccion("") < 0 ? 12_000 : 7_000;
        este.empezar();
        reloj.post(new Runnable() {
            @Override public void run() {
                if (este != grabador) return;
                if (este.fallo()) {
                    Enlace.NoDa n = este.porque();
                    if (este.noEsTs()) { comoHls = true; abrirNormal(intento, 0); }                    // es una lista HLS sin decirlo
                    else noAbre(n != null ? n : new Enlace.NoDa(Turno.OTRA, 0, "no abre"));
                } else if (este.bytesGrabados() >= 188 * 600) {
                    modoGrabado = true;
                    enDirecto.alDirecto();
                    verDesde(este.primerByte());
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
    private Enlace.NoDa corteDicho;
    private boolean diciendoCorte;
    private void vigilar() {
        if (stats != null) pintarStats();
        if (player == null || !player.getPlayWhenReady()) { cargandoDesde = 0; quietoDesde = 0; return; }
        long ahora = System.currentTimeMillis();
        int estadoP = player.getPlaybackState();

        if (modoGrabado && grabador != null && grabador.fallo()) {   // ha insistido tres minutos y el servidor no lo da
            Enlace.NoDa n = grabador.porque();
            noHayManera(n != null ? n : new Enlace.NoDa(Turno.RED, 0, "cortado"));
            return;
        }
        // El servidor ha cortado y se está volviendo a pedir: mientras quede algo guardado ni se nota; si no, se dice qué pasa
        Enlace.NoDa c = directo ? grabador != null ? grabador.corte() : null : corte;
        if (c != null && estadoP == Player.STATE_BUFFERING && c != corteDicho) { corteDicho = c; if (directo) apuntarCorte(); }
        if (c != null && estadoP == Player.STATE_BUFFERING) decirEspera(Turno.RECHAZADA.equals(c.causa) ? AUN_LA_CUENTA : Turno.SERVIDOR.equals(c.causa) ? "El servidor está fallando (error " + c.http + "). Reintentando…" : "El servidor ha cortado. Reconectando…");
        else if (diciendoCorte) ocultarTodo();
        diciendoCorte = c != null && estadoP == Player.STATE_BUFFERING;
        if (!directo) {
            // El archivo se ha acabado antes que la película: ExoPlayer se queda con la última imagen puesta hasta la hora del final
            DecoderCounters v = player.getVideoDecoderCounters(); if (v != null) v.ensureUpdated();
            long pintadas = v == null ? -1 : v.renderedOutputBufferCount;
            if (pintadas < 0 || pintadas != ultimaPos || estadoP != Player.STATE_READY || colchon == null || !colchon.hastaElFinal()) { quietoDesde = 0; ultimaPos = pintadas; }
            else if (quietoDesde == 0) quietoDesde = ahora;
            else if (ahora - quietoDesde > 6_000) { quietoDesde = 0; posPedida = 0; seAcaba(); }
            return;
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
        if (!modoGrabado) { player.stop(); otraVez(); return; }
        apuntarCorte();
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
        if (!modoGrabado || !conRetroceso) { avisar(titulo, conRetroceso ? "Este canal no permite retroceder" : "Retroceder está quitado en Ajustes"); return; }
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
     * se deja de pulsar (0,15 s; 0,6 si se van pasando varios): si no, al pasar 5 canales seguidos se abrían 5 conexiones
     * a la cuenta y el servidor acababa rechazando o bloqueando.
     */
    private void cambiarCanal(int paso) {
        canalActual = (canalActual + paso + canales.size()) % canales.size();
        Canal c = canales.get(canalActual);
        clave = c.clave; titulo = c.nombre; urls = c.urls; ahora = c.ahora; gratis = c.gratis; libre = c.libre; gi = c.gi;
        player.stop(); soltarFuente();
        decirEspera("Conectando…");
        if (panel != null) ponerTituloPanel();
        reloj.removeCallbacks(abrirCanalElegido);
        boolean seguido = System.currentTimeMillis() - ultimoCambio < 1500;
        ultimoCambio = System.currentTimeMillis();
        reloj.postDelayed(abrirCanalElegido, seguido ? 600 : 150);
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
            if (player.getPlaybackState() == Player.STATE_IDLE) {         // se había quedado parado: otra vez
                if (directo) abrirDirecto(); else abrirNormal(intento, Math.max(posPedida, player.getCurrentPosition()));
                return;
            }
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
            if (!modoGrabado || !conRetroceso) return;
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
        Mando.ventana(new AlertDialog.Builder(this).setTitle("Transmitir a…")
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
                boolean ok = Dlna.enviar(t.dlna, us, tit, inicio, directo, cajas, casaFirma);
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
            int r = 0;
            for (int i = 0; i < 40 && !isFinishing(); i++) {               // 401: allí aún no conocen a este móvil y lo está preguntando en su pantalla
                try { r = Casa.mandar(Casa.dir("http://" + t.ip + ":" + t.puerto, "/ver", casaFirma), new JSONObject().put("clave", c).put("inicio", inicio), 4000); } catch (Exception e) { r = 0; }
                if (r != 401) break;
                if (i == 0) runOnUiThread(() -> Toast.makeText(this, "Acéptalo en «" + t.nombre + "»: solo hace falta una vez", Toast.LENGTH_LONG).show());
                android.os.SystemClock.sleep(1500);
            }
            final boolean enviado = r == 200, dicho = r == 401 || r == 403;
            runOnUiThread(() -> {
                Toast.makeText(this, enviado ? "Enviado a " + t.nombre : dicho ? "En «" + t.nombre + "» no lo han aceptado"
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
        if (player != null) player.stop();
        soltarFuente();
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
        if (!directo) { ops.add("Cuadrar el sonido con la imagen"); ics.add(R.drawable.ic_desfase); hacer.add(this::cuadrarSonido); }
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
    /** Va a abrirse otro vídeo y hay uno puesto (en la ventana flotante): se cierra, guardando por dónde iba. Su conexión se suelta aquí mismo;
     *  el siguiente espera su turno como al cambiar de canal. Si no, serían dos vídeos y dos conexiones a la vez.
     *  Devuelve por dónde iba (segundos) si es la misma película o capítulo que se va a abrir, o -1. */
    static long cerrarElDeAntes(String clave) {
        ReproductorActivity r = actual;
        if (r == null || r.isFinishing()) return -1;
        long pos = !r.directo && r.player != null && r.listoAbierto && clave.equals(r.clave) ? r.player.getCurrentPosition() / 1000 : -1;
        r.finish();
        return pos;
    }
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
        if (r != null) r.runOnUiThread(() -> { if (!clave.equals(r.clave) || r.panelPartido == null) return; r.panelPartido.poner(html); r.ponerBotonPartido(); if (!html.isEmpty()) { r.reloj.removeCallbacks(r.dejarListoPanel); r.reloj.postDelayed(r.dejarListoPanel, 4_000); } });
    }

    static void avisoPartido(String texto) {
        ReproductorActivity r = actual;
        if (r != null) r.runOnUiThread(() -> r.mostrarAvisoGol(texto));
    }

    /** Los datos del partido, cargados de antemano: así al abrirlos salen al momento. */
    private final Runnable dejarListoPanel = () -> { String h; synchronized (PANELES) { h = PANELES.get(clave); } if (listoAbierto && panelPartido != null && !enVentana) panelPartido.preparar(h); };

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

    /** Una película que trae la voz descuadrada: se mueve el sonido hasta que cuadra, viendo el vídeo. Se queda guardado para ese título. */
    private void cuadrarSonido() {
        AlertDialog d = Mando.ventana(new AlertDialog.Builder(this).setTitle("Cuadrar el sonido con la imagen").setMessage(textoDesfase())
                .setNeutralButton("A cero", null).setNegativeButton("Sonido antes", null).setPositiveButton("Sonido después", null).show());
        android.view.Window w = d.getWindow();
        if (w != null) { w.setGravity(Gravity.BOTTOM); w.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND); }       // que se vea el vídeo
        int[] botones = {AlertDialog.BUTTON_NEUTRAL, AlertDialog.BUTTON_NEGATIVE, AlertDialog.BUTTON_POSITIVE};
        for (int k = 0; k < 3; k++) {
            final int sentido = k == 0 ? 0 : k == 1 ? -1 : 1;
            View b = d.getButton(botones[k]);
            b.setOnClickListener(v -> { mover(sentido * 50_000L, sentido == 0); d.setMessage(textoDesfase()); });       // (así no se cierra al pulsar)
            b.setOnLongClickListener(v -> { mover(sentido * 500_000L, sentido == 0); d.setMessage(textoDesfase()); return true; });
        }
    }
    private void mover(long us, boolean aCero) {
        desfaseUs = aCero ? 0 : Math.max(-5_000_000L, Math.min(5_000_000L, desfaseUs + us));
        MainActivity.ejecutarEnWeb("window.alAjustarSonido && alAjustarSonido(" + JSONObject.quote(clave) + "," + desfaseUs / 1e6 + ")");
    }
    private String textoDesfase() {
        String t = desfaseUs == 0 ? "El sonido va como viene en el vídeo." : String.format(new Locale("es"), "El sonido va %.2f s más %s.", Math.abs(desfaseUs) / 1e6, desfaseUs > 0 ? "tarde" : "pronto");
        return t + "\nMuévelo hasta que la voz cuadre con los labios. Manteniendo pulsado, de medio en medio segundo.";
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
        else if (estado.getVisibility() == View.VISIBLE) reloj.postDelayed(ocultarTodo, 1_000);      // en cuanto se vea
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
            if (modoGrabado && conRetroceso) {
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
                        .put("bien", new org.json.JSONArray(bien)).put("fallos", new org.json.JSONArray(fallos)).put("va", vaPor).put("siguiente", irAlSiguiente).put("vez", vez).put("fallo", sinManera).toString());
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
        if (player != null) player.stop();
        soltarFuente();
        reloj.removeCallbacksAndMessages(null);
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
            player.stop(); soltarFuente();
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
            abrirNormal(intento, posAlParar);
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

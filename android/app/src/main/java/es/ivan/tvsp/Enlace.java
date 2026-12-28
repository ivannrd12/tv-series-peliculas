package es.ivan.tvsp;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/**
 * UNA conexión de vídeo con el servidor. La abren igual el reproductor (Grabador, Colchon), las grabaciones, las descargas y las
 * comprobaciones, y siempre esperando su turno (Turno). Se puede cerrar en cualquier momento y desde cualquier hilo, también
 * mientras se está conectando: así no queda ninguna abierta sin dueño.
 */
final class Enlace {
    static final String AGENTE = "VLC/3.0.20 LibVLC/3.0.20";

    /** El servidor no lo da. causa: las de Turno; http: lo que contestó (0: no llegó a contestar). */
    static final class NoDa extends IOException {
        final String causa; final int http;
        NoDa(String causa, int http, String m) { super(m); this.causa = causa; this.http = http; }
    }

    private final Turno turno;
    private volatile HttpURLConnection c;
    private volatile boolean cerrado, tarde, datos;
    /** Vigila que conteste y mande algo a tiempo. (El tiempo de espera de HttpURLConnection vale también para después: con uno corto, un
     *  canal que se para un momento se cortaría solo.) */
    private static final ScheduledExecutorService RELOJ = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "reloj-conexion"); t.setDaemon(true); return t; });
    private ScheduledFuture<?> vigia;
    /** Para la tele de otra marca (Relevo), que pide las cosas a su manera. */
    String metodo = "GET", rango;
    volatile InputStream in; int http; String tipo = "", url, trozo; long largo = -1, total = -1; boolean parte, saltable;

    private final String de;
    /** de: qué se pide (la dirección de siempre, aunque ahora se vaya directamente a donde redirige). */
    Enlace(Turno turno, String de) { this.turno = turno; this.de = de; }

    /** ¿Es el error de una conexión que se cierra o no contesta? */
    static NoDa red(Exception e) { return e instanceof NoDa ? (NoDa) e : new NoDa("certificado".equals(MiraInicio.error(e)) ? "certificado" : Turno.RED, 0, String.valueOf(e.getMessage())); }

    /**
     * Espera turno y conecta, siguiendo las redirecciones (también de http a https; cada una se cierra antes de la siguiente).
     * desde: a partir de qué byte (-1: sin pedir trozo). tope: cuánto se espera a que mande algo (ms). Lanza NoDa si no lo da.
     */
    Enlace abrir(String direccion, long desde, int tope, BooleanSupplier sigue) throws NoDa, InterruptedException {
        BooleanSupplier vivo = () -> !cerrado && sigue.getAsBoolean();
        if (!turno.paso(vivo)) throw new InterruptedException();
        String causa = Turno.RED;
        vigia = RELOJ.schedule(() -> { if (!datos && !cerrado) { tarde = true; cerrar(); } }, tope, TimeUnit.MILLISECONDS);
        try {
            url = direccion;
            for (int i = 0; i < 7; i++) {
                HttpURLConnection x = c = (HttpURLConnection) new URL(url).openConnection();
                if (!vivo.getAsBoolean()) throw new InterruptedException();
                x.setInstanceFollowRedirects(false);
                x.setConnectTimeout(tope); x.setReadTimeout(20_000);
                x.setRequestProperty("User-Agent", AGENTE);
                // Android pide por defecto el vídeo comprimido (gzip), y con un directo eso hace que llegue a trompicones
                x.setRequestProperty("Accept-Encoding", "identity");
                x.setRequestProperty("Connection", "close");             // (que no se guarde para luego: al acabar, cerrada)
                if (!metodo.equals("GET")) x.setRequestMethod(metodo);
                if (rango != null || desde >= 0) x.setRequestProperty("Range", rango != null ? rango : "bytes=" + desde + "-");
                http = x.getResponseCode();
                if (cerrado) throw new InterruptedException();
                String va = x.getHeaderField("Location");
                if (http / 100 == 3 && va != null) { url = new URL(new URL(url), va).toString(); x.disconnect(); continue; }
                tipo = String.valueOf(x.getContentType()).toLowerCase(Locale.ROOT); trozo = x.getHeaderField("Content-Range");
                if (http < 200 || http >= 300) { causa = Turno.causa(http); throw new NoDa(causa, http, "HTTP " + http); }
                if (tipo.startsWith("text/html")) { causa = Turno.NO_ES_VIDEO; throw new NoDa(causa, http, "una página web"); }
                parte = http == 206; largo = x.getContentLengthLong(); saltable = "bytes".equalsIgnoreCase(x.getHeaderField("Accept-Ranges"));
                total = trozo != null && trozo.contains("/") ? numero(trozo.substring(trozo.lastIndexOf('/') + 1)) : !parte ? largo : -1;
                in = x.getInputStream();
                return this;
            }
            throw new NoDa(causa, 0, "demasiadas redirecciones");
        } catch (InterruptedException e) { cerrar(); rematar(); if (tarde) { turno.dicho(Turno.RED, de); throw new NoDa(Turno.RED, 0, "no contesta"); } throw e;
        } catch (Exception e) {
            boolean mio = cerrado && !tarde;
            cerrar(); rematar();
            if (mio) throw new InterruptedException();                   // la hemos cerrado nosotros: no es un fallo
            NoDa n = tarde ? new NoDa(Turno.RED, 0, "no contesta") : red(e);
            turno.dicho(n.causa, de);
            throw n;
        }
    }
    private static long numero(String t) { try { return Long.parseLong(t.trim()); } catch (NumberFormatException e) { return -1; } }

    /** Leer. Lo primero que llega dice que la conexión es buena. */
    int leer(byte[] b, int off, int n) throws IOException {
        int k = in.read(b, off, n);
        if (k > 0 && !datos) { datos = true; vigia.cancel(false); turno.dicho("", de); }
        return k;
    }
    boolean cerrado() { return cerrado; }
    /** Quien la estaba abriendo se asegura de que no queda nada: si se cerró a medias de conectar, el cierre pudo llegar antes que el enchufe. */
    private void rematar() {
        HttpURLConnection x = c;
        if (x == null) return;
        turno.cerrando(false);
        try { x.disconnect(); } catch (Exception ignorado) { } finally { turno.cerrada(); }
    }

    /** Se suelta ya. Se puede llamar desde el hilo de la pantalla: el enchufe se cierra en otro. */
    void cerrar() {
        synchronized (this) { if (cerrado) return; cerrado = true; }
        if (vigia != null) vigia.cancel(false);
        HttpURLConnection x = c;
        if (x == null) return;
        turno.cerrando(in != null);                                      // (si llegó a aceptarla, el proveedor la cuenta)
        Thread t = new Thread(() -> { try { x.disconnect(); } catch (Exception ignorado) { } finally { turno.cerrada(); } }, "cerrar-conexion");
        t.start();
    }
}

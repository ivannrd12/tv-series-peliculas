package es.ivan.tvsp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Actualizar la app desde la propia app (web/js/datos/actualizar.js decide cuándo).
 *
 * Seguridad, en este orden; si algo no cuadra no se instala nada (y se vuelve a mirar en cada intento):
 *   1. solo se descarga de las versiones publicadas en el repositorio de la app (ORIGEN);
 *   2. la huella SHA-256 del archivo tiene que ser la que publica GitHub;
 *   3. el APK tiene que ser esta misma app, más nueva y con la misma firma;
 *   4. Android vuelve a comprobar la firma, y Google (Play Protect) mira el archivo.
 *
 * Con pulsar «Actualizar» una vez basta. Los pasos (lo que hay en «fase»), y qué se hace con cada respuesta de Android, en PasoInstalar:
 *   permiso → bajando → (lista) → instalando → (preguntando) → (google: la ha parado su comprobación y se repite sola)
 * La fase se guarda: Android puede cerrar la app a mitad (Android 11 lo hace al dar el permiso). Al volver a ella,
 * alVolver() mira en qué ha quedado y sigue por ahí. El aviso de Android solo puede salir con la app delante:
 * si no lo está, se guarda y sale al volver. Mientras se ve un vídeo no se instala (cerraría la app): se espera.
 * Desde Android 12 una app que se actualiza a sí misma no pregunta nada (salvo que se repita antes de 30 s).
 *
 * Contesta en window.alActualizar(estado, valor): "permiso", "sinpermiso", "bajando" (0-100), "lista", "instalando",
 * "preguntando" ("otra": el aviso se ha cerrado sin contestar), "google" o "repite" (segundos que faltan), "cancelada" o "error" (texto).
 */
public final class Actualizador extends BroadcastReceiver {

    static final String ORIGEN = "https://github.com/ivannrd12/tv-series-peliculas/releases/download/";
    private static final String ACCION = "es.ivan.tvsp.ACTUALIZAR", ARCHIVO = "actualizacion.apk", LEGADO = "android.content.pm.extra.LEGACY_STATUS";
    private static final int NOTI = 4720;
    private static final class Reloj { static final Handler H = new Handler(Looper.getMainLooper()); }      // (aparte: en las pruebas del PC no hay)
    private static boolean trabajando;                    // hay un hilo descargando o preparando la instalación
    private static volatile Intent aviso;                 // el aviso de Android que falta por contestar
    private static volatile boolean avisoEnsenado;
    private static Runnable luego;                        // la próxima vez que se intentará sola
    private static volatile String[] dicho = {"", ""};    // lo último que se le ha dicho a la web

    public Actualizador() { }

    // --- Lo que se guarda: qué se pidió y por dónde va
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("actualizar", Context.MODE_PRIVATE); }
    private static String fase(Context c) {
        SharedPreferences p = prefs(c);
        long hace = System.currentTimeMillis() - p.getLong("desde", 0);
        return hace < 0 || hace > PasoInstalar.CADUCA ? "" : p.getString("fase", "");
    }
    private static void fase(Context c, String f) { prefs(c).edit().putString("fase", f).putLong("desde", System.currentTimeMillis()).commit(); }      // (commit: al instalar, Android cierra la app)
    /** Se acabó (bien o mal). «silenciosa» se queda: Android cuenta sus 30 s aunque se vuelva a pedir. */
    private static synchronized void olvidar(Context c) {
        if (luego != null) Reloj.H.removeCallbacks(luego);
        luego = null; aviso = null; avisoEnsenado = false;
        prefs(c).edit().remove("fase").remove("pedido").remove("sesion").remove("repetidas").commit();
    }

    /** ¿Es una dirección de la que se puede descargar? */
    static boolean direccionBuena(String url) {
        return url != null && url.startsWith(ORIGEN) && !url.contains("..") && url.endsWith(".apk");
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    static String huella(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[64 * 1024];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
        }
        return hex(d.digest());
    }

    // ------------------------------------------------------------------
    // Lo que se pulsa (Puente, en MainActivity)
    // ------------------------------------------------------------------

    /** «Actualizar»: {url, sha256, tam, version}. */
    static void empezar(Context ctx, String json) {
        Context c = ctx.getApplicationContext();
        synchronized (Actualizador.class) {
            if (trabajando) {                                                           // ya está en ello
                if (!prefs(c).contains("pedido")) { prefs(c).edit().putString("pedido", json).commit(); fase(c, "bajando"); decir("bajando", "0"); }      // (la acababa de cancelar)
                else repetirLoDicho();
                return;
            }
        }
        soltarSesion(c); olvidar(c);
        prefs(c).edit().putString("pedido", json).commit();
        fase(c, "bajando");
        seguir(c);
    }

    /** El botón de la ventanita cuando hace falta la persona: abrir otra vez la pantalla del permiso o el aviso de Android, o no esperar más. */
    static void pulsarSeguir(Context ctx) {
        Context c = ctx.getApplicationContext();
        String f = fase(c);
        if (f.equals("permiso") && !puedeInstalar(c)) { pedirPermiso(c); return; }
        if (f.equals("preguntando") && aviso != null) { avisoEnsenado = false; ensenarAviso(c); return; }
        if (!f.isEmpty()) seguir(c);
    }

    static void cancelar(Context ctx) { Context c = ctx.getApplicationContext(); soltarSesion(c); olvidar(c); decir("cancelada", ""); }

    /** Por dónde va, para la web que se acaba de cargar: {estado, valor, version} o "". */
    static String estado(Context c) {
        String f = fase(c);
        if (f.isEmpty()) return "";
        try {
            JSONObject d = new JSONObject(prefs(c).getString("pedido", "{}"));
            return new JSONObject().put("estado", dicho[0].isEmpty() ? f : dicho[0]).put("valor", dicho[1]).put("version", d.optString("version")).toString();
        } catch (Exception e) { return ""; }
    }

    /** La app vuelve a estar delante: ¿había una actualización a medias? */
    static void alVolver(Context ctx) {
        Context c = ctx.getApplicationContext();
        String f = fase(c);
        synchronized (Actualizador.class) { if (f.isEmpty() || trabajando) return; }
        switch (f) {
            case "permiso": if (puedeInstalar(c)) seguir(c); else decir("sinpermiso", ""); return;
            case "google": if (luego == null) seguir(c); return;                       // (si no, ya está puesta en el reloj)
            case "preguntando": if (aviso == null) { seguir(c); return; }              // Android cerró la app con su aviso a medias: se vuelve a pedir
                if (!avisoEnsenado) { ensenarAviso(c); return; }
                break;
            case "instalando": break;
            default: seguir(c); return;                                                // bajando o lista
        }
        // Puede que haya aceptado y se esté instalando (entonces la app se cierra enseguida), o que haya cerrado el aviso sin contestar
        Reloj.H.postDelayed(() -> {
            if (!MainActivity.delante || !fase(c).equals(f)) return;
            if (!sesionViva(c)) resolver(c, PasoInstalar.ABORTADA, 0, "la sesión ya no está");
            else if (f.equals("preguntando")) decir("preguntando", "otra");
        }, 3500);
    }

    // ------------------------------------------------------------------
    // Los pasos
    // ------------------------------------------------------------------

    private static void seguir(Context c) {
        synchronized (Actualizador.class) {
            if (trabajando) return;
            trabajando = true;
            if (luego != null) Reloj.H.removeCallbacks(luego);
            luego = null;
        }
        new Thread(() -> {
            try { preparar(c); }
            catch (Exception e) {
                Diagnostico.apuntar("Actualizar: " + e);
                if (!prefs(c).contains("pedido") || "cancelada".equals(e.getMessage())) return;
                olvidar(c);
                decir("error", e instanceof IOException ? "Se ha cortado la descarga. ¿Hay internet?" : String.valueOf(e.getMessage()));
            } finally { synchronized (Actualizador.class) { trabajando = false; } }
        }, "actualizar").start();
    }

    private static void preparar(Context c) throws Exception {
        JSONObject d = new JSONObject(prefs(c).getString("pedido", ""));
        String url = d.getString("url"), sha = d.getString("sha256").toLowerCase(java.util.Locale.ROOT);
        if (!direccionBuena(url) || !sha.matches("[0-9a-f]{64}")) throw new Exception("La descarga no es de la página oficial de la app");
        // El permiso, antes de descargar: así al volver con él dado ya no hay que tocar nada más
        if (!puedeInstalar(c)) { fase(c, "permiso"); decir("permiso", ""); pedirPermiso(c); return; }
        if (!"google".equals(fase(c))) fase(c, "bajando");
        File f = bajar(c, url, sha, d.optLong("tam"));
        comprobar(c, f);
        if (!prefs(c).contains("pedido")) return;                                       // cancelada
        if (!buenMomento()) { fase(c, "lista"); decir("lista", ""); return; }
        // Pedida otra vez a los pocos segundos de una que no preguntó: Android volvería a sacar su aviso. Se espera lo que falte
        long hace = System.currentTimeMillis() - prefs(c).getLong("silenciosa", 0);
        if (hace >= 0 && hace < PasoInstalar.ENTRE_SILENCIOSAS) { esperar(c, PasoInstalar.espera(true, hace), "repite"); return; }
        fase(c, "instalando"); decir("instalando", "");
        instalar(c, f);
    }

    /** Instalar cierra la app: con ella delante y sin un vídeo puesto (tampoco en la ventana flotante). */
    private static boolean buenMomento() { return MainActivity.delante && !ReproductorActivity.abierto(); }

    private static void esperar(Context c, long ms, String porque) {
        fase(c, "google");
        decir(porque, String.valueOf((ms + 999) / 1000));
        synchronized (Actualizador.class) {
            if (luego != null) Reloj.H.removeCallbacks(luego);
            luego = () -> { if (fase(c).equals("google")) { synchronized (Actualizador.class) { luego = null; } seguir(c); } };
            Reloj.H.postDelayed(luego, ms);
        }
    }

    /** El archivo comprobado: el que ya había o descargado ahora (si se corta, sigue por donde iba). */
    private static File bajar(Context c, String url, String sha, long tam) throws Exception {
        File f = new File(c.getCacheDir(), ARCHIVO), parte = new File(c.getCacheDir(), "actualizacion-" + sha.substring(0, 12) + ".parte");
        if (f.exists() && huella(f).equals(sha)) return f;
        if (tam > 0 && c.getCacheDir().getUsableSpace() < tam * 2 + 50_000_000 - parte.length()) throw new Exception(PasoInstalar.texto(PasoInstalar.SIN_SITIO, 0, null));
        for (int i = 1; ; i++) {
            try {
                descargar(c, url, parte, tam);
                if (huella(parte).equals(sha)) {
                    f.delete();
                    if (!parte.renameTo(f)) throw new Exception("No se ha podido guardar el archivo");
                    return f;
                }
                parte.delete();
                if (i >= 2) throw new Exception("El archivo ha llegado dañado. Vuelve a intentarlo");
            } catch (IOException e) {
                if (i >= 4) throw e;
                Thread.sleep(2000L * i);
            }
            if (!prefs(c).contains("pedido")) throw new Exception("cancelada");
        }
    }

    private static void descargar(Context c, String url, File f, long tam) throws Exception {
        long hecho = f.length(); int antes = -1;
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();       // (GitHub redirige a su almacén, siempre por https)
        h.setConnectTimeout(15_000); h.setReadTimeout(30_000);
        h.setRequestProperty("Accept-Encoding", "identity");
        if (hecho > 0) h.setRequestProperty("Range", "bytes=" + hecho + "-");
        try {
            int cod = h.getResponseCode();
            if (cod == 416) { if (hecho == tam) return; f.delete(); throw new IOException("el trozo guardado no valía"); }
            if (cod >= 500) throw new IOException("GitHub contesta " + cod);
            if (cod != 200 && cod != 206) throw new Exception("GitHub no da el archivo (" + cod + ")");
            if (cod == 200) hecho = 0;
            if (tam <= 0) tam = hecho + h.getContentLength();
            try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(f, hecho > 0)) {
                byte[] b = new byte[64 * 1024];
                for (int n; (n = in.read(b)) > 0; ) {
                    out.write(b, 0, n); hecho += n;
                    int p = tam > 0 ? (int) Math.min(100, hecho * 100 / tam) : 0;
                    if (p != antes) { antes = p; decir("bajando", String.valueOf(p)); if (!prefs(c).contains("pedido")) throw new Exception("cancelada"); }
                }
            }
            if (tam > 0 && hecho < tam) throw new IOException("se ha cortado al " + hecho * 100 / tam + " %");
        } finally { h.disconnect(); }
    }

    /** El archivo es esta app, más nueva y firmada por la misma persona. */
    private static void comprobar(Context c, File f) throws Exception {
        PackageManager pm = c.getPackageManager();
        int que = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo nueva = pm.getPackageArchiveInfo(f.getPath(), que), esta = pm.getPackageInfo(c.getPackageName(), que);
        if (nueva == null || !c.getPackageName().equals(nueva.packageName)) { f.delete(); throw new Exception("El archivo descargado no es esta app"); }
        if (nueva.versionCode <= esta.versionCode) throw new Exception("Ya tienes esta versión o una más nueva");
        Set<Signature> a = firmas(nueva), b = firmas(esta);
        // (algunos Android no saben leer la firma de un archivo suelto: entonces lo comprueba el sistema al instalar)
        if (!a.isEmpty() && !a.equals(b)) throw new Exception("Esta app se instaló con otra firma. Instala la nueva a mano una vez, desde la página de descargas");
    }

    private static Set<Signature> firmas(PackageInfo p) {
        Signature[] s = Build.VERSION.SDK_INT >= 28 ? (p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners()) : p.signatures;
        return s == null ? new HashSet<>() : new HashSet<>(Arrays.asList(s));
    }

    private static boolean puedeInstalar(Context c) { return Build.VERSION.SDK_INT < 26 || c.getPackageManager().canRequestPackageInstalls(); }

    /** La primera vez, Android pide permitir que esta app instale (su propia actualización). Se abre encima de la app: «Atrás» vuelve a ella. */
    private static void pedirPermiso(Context c) {
        MainActivity a = MainActivity.siDelante();
        Uri u = Uri.parse("package:" + c.getPackageName());
        for (Intent i : new Intent[]{new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, u),
                new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES), new Intent(Settings.ACTION_SETTINGS)}) {
            try { if (a != null) a.startActivity(i); else c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; }
            catch (Exception siguiente) { /* esa pantalla no está en este aparato */ }
        }
    }

    private static void instalar(Context c, File f) throws Exception {
        soltarSesion(c);
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        p.setSize(f.length());
        if (Build.VERSION.SDK_INT >= 26) p.setInstallReason(PackageManager.INSTALL_REASON_USER);
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);   // es esta misma app: Android 12+ no pregunta
        if (Build.VERSION.SDK_INT >= 33) p.setPackageSource(PackageInstaller.PACKAGE_SOURCE_OTHER);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app.apk", 0, f.length())) {
                byte[] b = new byte[64 * 1024];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
                s.fsync(out);
            }
            aviso = null; avisoEnsenado = false;
            prefs(c).edit().putInt("sesion", id).putLong("silenciosa", Build.VERSION.SDK_INT >= 31 ? System.currentTimeMillis() : 0).commit();
            Intent i = new Intent(c, Actualizador.class).setAction(ACCION);
            int marcas = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);   // Android rellena el resultado
            s.commit(PendingIntent.getBroadcast(c, id, i, marcas).getIntentSender());
        } catch (Exception e) { try { pi.abandonSession(id); } catch (Exception yaNo) { /* no llegó a crearse */ } throw e; }
    }

    private static boolean sesionViva(Context c) {
        int id = prefs(c).getInt("sesion", -1);
        return id >= 0 && c.getPackageManager().getPackageInstaller().getSessionInfo(id) != null;
    }
    /** Las sesiones que quedaran a medias, fuera (ocupan lo mismo que la app). */
    private static void soltarSesion(Context c) {
        prefs(c).edit().remove("sesion").commit();                                      // (lo que conteste Android de ellas ya no cuenta)
        try {
            PackageInstaller pi = c.getPackageManager().getPackageInstaller();
            for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (Exception yaNo) { /* acabó mientras tanto */ }
        } catch (Exception ignorado) { }
    }

    // ------------------------------------------------------------------
    // Lo que contesta el instalador de Android
    // ------------------------------------------------------------------

    @Override
    public void onReceive(Context ctx, Intent i) {
        if (!ACCION.equals(i.getAction())) return;
        Context c = ctx.getApplicationContext();
        int r = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE), de = i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        String m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        if (r != PackageInstaller.STATUS_SUCCESS && (fase(c).isEmpty() || de >= 0 && de != prefs(c).getInt("sesion", -1))) return;        // de una anterior, o cancelada
        if (r == PackageInstaller.STATUS_PENDING_USER_ACTION) aviso = i.getParcelableExtra(Intent.EXTRA_INTENT);
        else if (r != PackageInstaller.STATUS_SUCCESS) Diagnostico.apuntar("Actualizar: el instalador contesta " + r + " " + m);
        resolver(c, r, i.getIntExtra(LEGADO, 0), m);
    }

    private static void resolver(Context c, int estado, int dentro, String mensaje) {
        SharedPreferences p = prefs(c);
        int repetidas = p.getInt("repetidas", 0);
        switch (PasoInstalar.decidir(estado, dentro, mensaje, repetidas)) {
            case HECHO: terminada(c, false); return;
            case PREGUNTAR:
                p.edit().remove("silenciosa").commit();
                fase(c, "preguntando"); avisoEnsenado = false;
                ensenarAviso(c);
                return;
            case OTRA_VEZ:
                p.edit().putInt("repetidas", repetidas + 1).commit();
                long s = p.getLong("silenciosa", 0), hace = System.currentTimeMillis() - s;
                boolean google = PasoInstalar.google(estado, dentro, mensaje);
                esperar(c, google ? PasoInstalar.esperaGoogle(s > 0, hace, repetidas) : PasoInstalar.espera(s > 0, hace), google ? "google" : "repite");
                return;
            case DIJO_NO: olvidar(c); decir("cancelada", ""); return;
            default:
                olvidar(c);
                if (estado == PasoInstalar.NO_VALE) new File(c.getCacheDir(), ARCHIVO).delete();
                decir("error", PasoInstalar.texto(estado, dentro, mensaje));
        }
    }

    /** El aviso de Android («¿Quieres actualizar esta app?»). Solo con la app delante: desde segundo plano Android no lo deja salir, y sin decir nada. */
    private static void ensenarAviso(Context c) {
        MainActivity a = MainActivity.siDelante();
        Intent ver = aviso;
        if (a == null || ver == null) return;                                           // saldrá en alVolver()
        avisoEnsenado = true;
        decir("preguntando", "");
        a.runOnUiThread(() -> { try { a.startActivity(ver); } catch (Exception e) { resolver(c, PasoInstalar.FALLO, 0, String.valueOf(e)); } });
    }

    /**
     * Ya está instalada (esto lo ejecuta la versión nueva). Se abre sola si Android lo deja: hasta la 9 siempre, y después
     * solo con «Mostrar sobre otras apps» (la tele lo pide al empezar). En el móvil, si no, una notificación para abrirla.
     */
    static synchronized void terminada(Context c, boolean abrirSiempre) {
        boolean pedida = !fase(c).isEmpty();
        olvidar(c);
        new File(c.getCacheDir(), ARCHIVO).delete();
        if (!pedida && !abrirSiempre) return;
        Intent abrir = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(c)) { try { c.startActivity(abrir); return; } catch (Exception ignorado) { } }
        if (MainActivity.esTele(c) || Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel canal = new NotificationChannel("actualizar", "App actualizada", NotificationManager.IMPORTANCE_HIGH);
            canal.setSound(null, null); canal.enableVibration(false);
            nm.createNotificationChannel(canal);
            nm.notify(NOTI, new Notification.Builder(c, "actualizar").setSmallIcon(R.drawable.ic_telon).setContentTitle("Telón ya está actualizada").setContentText("Toca para abrirla")
                    .setContentIntent(PendingIntent.getActivity(c, NOTI, abrir, PendingIntent.FLAG_IMMUTABLE)).setAutoCancel(true).build());
        } catch (Exception ignorado) { }
    }

    private static void decir(String estado, String valor) {
        dicho = new String[]{estado, valor};
        repetirLoDicho();
    }
    private static void repetirLoDicho() {
        MainActivity.ejecutarEnWeb("window.alActualizar && window.alActualizar(" + JSONObject.quote(dicho[0]) + "," + JSONObject.quote(dicho[1]) + ")");
    }

    /** Al abrir la app: si se acaba de actualizar, fuera el archivo descargado (o el de hace días). */
    static void limpiar(Context c) {
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTI); } catch (Exception ignorado) { }
        if (!fase(c).isEmpty()) return;                                                 // a medias: hace falta
        File[] l = c.getCacheDir().listFiles((d, n) -> n.startsWith("actualizacion"));
        for (File f : l == null ? new File[0] : l) {
            try {
                PackageInfo n = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0), e = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
                boolean vieja = System.currentTimeMillis() - f.lastModified() > 7 * 86400_000L;
                if (vieja || f.getName().equals(ARCHIVO) && (n == null || n.versionCode <= e.versionCode)) f.delete();
            } catch (Exception ignorado) { f.delete(); }
        }
    }
}

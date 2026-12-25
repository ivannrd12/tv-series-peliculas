package es.ivan.tvsp;

import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * Descargas de películas y episodios para verlos sin conexión (solo en móviles).
 *
 * ANTES se usaba el gestor de descargas de Android: con los servidores IPTV se quedaba
 * "Esperando la conexión" cuando el servidor cortaba, y en algunos móviles (Xiaomi)
 * sonaba una notificación cada pocos segundos. AHORA descarga nuestra propia
 * DescargaServicio: notificación silenciosa, sigue por donde iba si se corta y
 * reintenta sola mientras haya Wi‑Fi.
 *
 * Cada descarga se apunta en "descargas" (clave -> datos JSON):
 *   {clave, titulo, sub, ext, imagen, url, otras[], archivo, estado, motivo, hecho, total, t (cuándo se pidió), dur (s), foto}
 *   estado: "cola" | "bajando" | "esperando" (motivo: wifi, ver, grabar o corte) | "parada" (a mano) | "lista" | "error" (motivo: la frase que se enseña)
 * Lo tocan a la vez el servicio y la web: siempre por cambiar(), que lee y guarda de una vez (si no, el progreso borraría una pausa).
 */
public class Descargas {

    private final Context ctx;
    private final SharedPreferences prefs;

    public Descargas(Context ctx) {
        this.ctx = ctx;
        this.prefs = ctx.getSharedPreferences("descargas", Context.MODE_PRIVATE);
    }

    /** Empieza a descargar. d = {clave, titulo, sub, url, ext, imagen} */
    public void descargar(JSONObject d) throws Exception {
        String clave = d.getString("clave");
        JSONObject antes = leer(prefs, clave);
        if (antes != null) {                                        // ya está, o se está bajando. Si dio error (o su archivo ya no está), otra vez por donde iba
            if (antes.has("id")) estadoViejo(antes);
            boolean falta = "lista".equals(antes.optString("estado")) && archivo(clave).isEmpty();
            if (!falta && !"error".equals(antes.optString("estado"))) return;
            if (!antes.has("id")) {
                cambiar(prefs, clave, x -> { x.put("url", d.getString("url")).put("otras", d.optJSONArray("otras")).put("estado", "cola").put("motivo", ""); if (falta) x.put("hecho", 0); });
                DescargaServicio.arrancar(ctx);
                return;
            }
        }
        // (el número del final: dos títulos que solo cambian en los signos, «¿Qué?» y «¡Qué!», no pueden compartir archivo)
        String nombre = clave.replaceAll("[^A-Za-z0-9._-]", "_") + "-" + Integer.toHexString(clave.hashCode()) + "." + d.optString("ext", "mp4");
        File carpeta = ctx.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (carpeta != null) carpeta.mkdirs();
        d.put("archivo", new File(carpeta, nombre).getAbsolutePath());
        d.put("estado", "cola");
        d.put("hecho", 0);
        d.put("total", 0);
        d.put("t", System.currentTimeMillis());
        prefs.edit().putString(clave, d.toString()).apply();
        DescargaServicio.arrancar(ctx);
    }

    /** Dejarla en pausa, o que siga por donde iba (también una que dio error). */
    public void pausar(String clave, boolean si) {
        boolean falta = archivo(clave).isEmpty();
        cambiar(prefs, clave, d -> { if (falta) d.put("estado", si ? "parada" : "cola").put("motivo", ""); });
        if (si) DescargaServicio.soltar(clave); else DescargaServicio.arrancar(ctx);
    }

    // --- Leer y guardar una descarga de una vez (el servicio y la web escriben a la vez)
    interface Cambio { void hacer(JSONObject d) throws Exception; }
    static JSONObject leer(SharedPreferences p, String clave) {
        String s = p.getString(clave, null);
        try { return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }
    /** Devuelve cómo queda, o null si ya no está. */
    static synchronized JSONObject cambiar(SharedPreferences p, String clave, Cambio que) {
        JSONObject d = leer(p, clave);
        if (d == null) return null;
        try { que.hacer(d); } catch (Exception ignorado) { }
        p.edit().putString(clave, d.toString()).apply();
        return d;
    }
    private static synchronized void quitar(SharedPreferences p, String clave) { p.edit().remove(clave).apply(); }

    /** Al abrir la app: si quedó alguna a medias (p. ej. tras reiniciar el móvil), seguir. */
    public void reanudar() {
        for (String k : prefs.getAll().keySet()) {
            try {
                JSONObject d = new JSONObject(prefs.getString(k, "{}"));
                String e = d.optString("estado");
                if (!d.has("id") && (e.equals("cola") || e.equals("bajando") || e.equals("esperando"))) {
                    DescargaServicio.arrancar(ctx);
                    return;
                }
            } catch (Exception ignorado) { }
        }
    }

    /** Todas las descargas con su estado y progreso (para la web). */
    public JSONArray lista() {
        JSONArray salida = new JSONArray();
        for (String clave : prefs.getAll().keySet()) {
            try {
                JSONObject d = new JSONObject(prefs.getString(clave, "{}"));
                if (d.has("id")) estadoViejo(d);                    // descargas de versiones anteriores
                else {
                    long hecho = d.optLong("hecho"), total = d.optLong("total");
                    String e = d.optString("estado");
                    if (e.equals("lista") && !new File(d.optString("archivo")).exists()) { e = "error"; d.put("motivo", "El archivo ya no está en el móvil"); }
                    if (e.equals("cola")) d.put("motivo", "cola"); else if (e.equals("parada")) d.put("motivo", "mano");
                    d.put("estado", e.equals("cola") || e.equals("esperando") || e.equals("parada") ? "pausada" : e);
                    d.put("progreso", total > 0 ? (double) hecho / total : 0);
                    d.put("mb", Math.round((total > 0 ? total : hecho) / 1048576.0));
                }
                String foto = d.optString("foto");                 // su carátula, guardada con ella: se ve sin internet
                if (!foto.isEmpty()) d.put("foto", "/datos/caratulas/" + foto);
                d.remove("url"); d.remove("otras"); d.remove("archivo");
                salida.put(d);
            } catch (Exception ignorado) { }
        }
        return salida;
    }

    /** Descargas hechas con el gestor de Android (versiones anteriores de la app). */
    private void estadoViejo(JSONObject d) throws Exception {
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(d.getLong("id")))) {
            if (c == null || !c.moveToFirst()) { d.put("estado", "error"); return; }
            int s = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long hecho = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            if (s != DownloadManager.STATUS_SUCCESSFUL) {
                // A medias con el sistema viejo: se cancela y sale "Error · reintentar",
                // que al tocarlo la vuelve a descargar con el sistema nuevo
                dm.remove(d.getLong("id"));
                d.put("estado", "error");
                return;
            }
            d.put("estado", "lista");
            d.put("progreso", total > 0 ? (double) hecho / total : 0);
            d.put("mb", Math.round((total > 0 ? total : hecho) / 1048576.0));
        }
    }

    /** Archivo descargado de "clave" (para reproducirlo sin internet) o "" si no está listo. */
    public String archivo(String clave) {
        try {
            JSONObject d = new JSONObject(prefs.getString(clave, "{}"));
            if (d.has("id")) estadoViejo(d);
            File f = new File(d.optString("archivo"));
            return "lista".equals(d.optString("estado")) && f.exists() ? Uri.fromFile(f).toString() : "";
        } catch (Exception e) { return ""; }
    }

    /** Cancela o borra una descarga (y su archivo). */
    public void borrar(String clave) {
        try {
            JSONObject d = new JSONObject(prefs.getString(clave, "{}"));
            if (d.has("id")) ((DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE)).remove(d.getLong("id"));
            quitar(prefs, clave);                                    // el servicio lo ve y deja de bajarla
            DescargaServicio.soltar(clave);
            if (d.has("archivo")) new File(d.getString("archivo")).delete();
            if (d.has("foto")) new File(caratulas(ctx), d.getString("foto")).delete();
        } catch (Exception ignorado) {
            quitar(prefs, clave);
        }
    }

    /** Las carátulas de lo descargado (la web las pide en /datos/caratulas/). */
    static File caratulas(Context c) {
        File f = new File(ListaM3u.carpeta(c), "caratulas");
        f.mkdirs();
        return f;
    }
}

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
 *   {clave, titulo, sub, ext, imagen, url, archivo, estado, hecho, total}
 *   estado: "cola" | "bajando" | "esperando" (sin Wi‑Fi / reintentando) | "lista" | "error"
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
        if (prefs.contains(clave)) return;                          // ya está (o se está bajando)
        String nombre = clave.replaceAll("[^A-Za-z0-9._-]", "_") + "." + d.optString("ext", "mp4");
        File carpeta = ctx.getExternalFilesDir(Environment.DIRECTORY_MOVIES);
        if (carpeta != null) carpeta.mkdirs();
        d.put("archivo", new File(carpeta, nombre).getAbsolutePath());
        d.put("estado", "cola");
        d.put("hecho", 0);
        d.put("total", 0);
        prefs.edit().putString(clave, d.toString()).apply();
        DescargaServicio.arrancar(ctx);
    }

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
                    d.put("estado", e.equals("cola") ? "bajando" : e.equals("esperando") ? "pausada" : e);
                    d.put("progreso", total > 0 ? (double) hecho / total : 0);
                    d.put("mb", Math.round((total > 0 ? total : hecho) / 1048576.0));
                }
                d.remove("url"); d.remove("otras");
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
            prefs.edit().remove(clave).apply();                      // el servicio lo ve y deja de bajarla
            if (d.has("archivo")) new File(d.getString("archivo")).delete();
        } catch (Exception ignorado) {
            prefs.edit().remove(clave).apply();
        }
    }
}

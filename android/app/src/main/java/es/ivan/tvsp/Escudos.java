package es.ivan.tvsp;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;

/**
 * Los escudos de las notificaciones de deportes: uno, o los dos de un partido juntos en la
 * misma imagen. Se guardan en el aparato al programar el aviso, para que salgan también sin
 * internet. (En el ordenador: escritorio/nativo/escudos.js.)
 */
final class Escudos {
    private Escudos() { }
    private static final int LADO = 256;

    private static File archivo(Context c, String url) {
        File d = new File(c.getCacheDir(), "escudos");
        d.mkdirs();
        return new File(d, Integer.toHexString(url.hashCode()) + ".img");
    }

    /** Descarga (en segundo plano) los escudos de una lista de avisos [{logos: [url, url]}] que falten. */
    static void preparar(Context c, String json) {
        Context a = c.getApplicationContext();
        new Thread(() -> {
            try {
                JSONArray l = new JSONArray(json);
                Set<String> urls = new HashSet<>();
                for (int i = 0; i < l.length(); i++) {
                    JSONArray x = l.getJSONObject(i).optJSONArray("logos");
                    for (int k = 0; x != null && k < x.length(); k++) urls.add(x.getString(k));
                }
                for (String u : urls) bajar(a, u);
                File[] viejos = new File(a.getCacheDir(), "escudos").listFiles();          // los que hace dos meses que no hacen falta
                if (viejos != null) for (File v : viejos) if (System.currentTimeMillis() - v.lastModified() > 60L * 86_400_000) v.delete();
            } catch (Exception ignorado) { }
        }, "escudos").start();
    }

    private static void bajar(Context c, String url) {
        File f = archivo(c, url);
        if (!url.startsWith("https:") || (f.length() > 0 && System.currentTimeMillis() - f.lastModified() < 30L * 86_400_000)) return;
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
            h.setConnectTimeout(5000); h.setReadTimeout(5000);
            h.setRequestProperty("User-Agent", "TVSP/3 (https://github.com/ivannrd12/tv-series-peliculas)");   // Wikipedia pide que cada programa se identifique
            File tmp = new File(f.getPath() + ".parte");
            try (InputStream in = h.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] t = new byte[16384]; int n, total = 0;
                while ((n = in.read(t)) > 0 && (total += n) < 3_000_000) out.write(t, 0, n);
            } finally { h.disconnect(); }
            tmp.renameTo(f);
        } catch (Exception sinRed) { }
    }

    /** Baja los que falten y da la imagen (no llamar desde el hilo principal). */
    static Bitmap traer(Context c, String... urls) {
        JSONArray l = new JSONArray();
        for (String u : urls) if (u != null && !u.isEmpty()) { bajar(c, u); l.put(u); }
        return guardados(c, l);
    }

    /** La imagen con los escudos ya guardados (uno entero; dos, en diagonal), o null si no hay ninguno. */
    static Bitmap guardados(Context c, JSONArray urls) {
        if (urls == null) return null;
        Bitmap[] b = new Bitmap[2];
        int n = 0;
        for (int i = 0; i < urls.length() && n < 2; i++) {
            try {
                String f = archivo(c, urls.optString(i)).getPath();
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true; BitmapFactory.decodeFile(f, o);
                o.inSampleSize = Math.max(o.outWidth, o.outHeight) > 400 ? 2 : 1;      // los de 500 px, a la mitad: sobra (los de Wikipedia ya son pequeños)
                o.inJustDecodeBounds = false;
                Bitmap x = BitmapFactory.decodeFile(f, o);
                if (x != null) b[n++] = x;
            } catch (Exception siguiente) { }
        }
        if (n == 0) return null;
        Bitmap res = Bitmap.createBitmap(LADO, LADO, Bitmap.Config.ARGB_8888);
        Canvas lienzo = new Canvas(res);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        float lado = n == 1 ? LADO : 150;
        for (int i = 0; i < n; i++) {
            float k = lado / Math.max(b[i].getWidth(), b[i].getHeight()), w = b[i].getWidth() * k, h = b[i].getHeight() * k;
            float x = (i == 0 ? 0 : LADO - lado) + (lado - w) / 2, y = (i == 0 ? 0 : LADO - lado) + (lado - h) / 2;
            lienzo.drawBitmap(b[i], new Rect(0, 0, b[i].getWidth(), b[i].getHeight()), new RectF(x, y, x + w, y + h), p);
        }
        return res;
    }
}

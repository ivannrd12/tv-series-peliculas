package es.ivan.tvsp;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * La lista M3U de cada persona, guardada en la app: files/datos/lista.m3u.
 * La web la lee en https://appassets.androidplatform.net/datos/lista.m3u
 * (la web no puede descargarla ella misma: los servidores IPTV no lo permiten
 * desde una página, pero la app sí).
 */
public class ListaM3u {

    private static final String AGENTE = "VLC/3.0.20 LibVLC/3.0.20";
    /** Más grande que esto no es una lista: que no llene el aparato. */
    static final long MAXIMO = 200_000_000;

    static File carpeta(Context c) {
        File d = new File(c.getFilesDir(), "datos");
        d.mkdirs();
        return d;
    }

    static File archivo(Context c) { return new File(carpeta(c), "lista.m3u"); }

    static void borrar(Context c) { for (String n : new String[]{"lista.m3u", "lista.tmp"}) new File(carpeta(c), n).delete(); }

    /** Descarga la lista de "url" (como VLC, siguiendo redirecciones). Lanza un error legible si falla. */
    static void descargar(Context ctx, String url) throws Exception {
        HttpURLConnection c = null;
        for (int i = 0; i < 6; i++) {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15_000);
            c.setReadTimeout(60_000);
            c.setRequestProperty("User-Agent", AGENTE);
            int cod = c.getResponseCode();
            if (cod / 100 == 3 && c.getHeaderField("Location") != null) {
                url = new URL(new URL(url), c.getHeaderField("Location")).toString();
                c.disconnect();
                continue;
            }
            if (cod == 401 || cod == 403) throw new Exception("El servidor no deja descargar la lista (usuario o contraseña incorrectos, o cuenta caducada)");
            if (cod != 200) throw new Exception("El servidor de la lista respondió con un error (" + cod + ")");
            break;
        }
        guardar(ctx, c.getInputStream());
        c.disconnect();
    }

    /** Guarda lo que llega (descarga o lo que manda el móvil) como la lista de la app. */
    static long guardar(Context ctx, InputStream in) throws Exception {
        File tmp = new File(carpeta(ctx), "lista.tmp");
        long total = 0;
        try (InputStream i = in; OutputStream out = new FileOutputStream(tmp)) {
            byte[] b = new byte[64 * 1024];
            for (int n; (n = i.read(b)) > 0 && total <= MAXIMO; ) { out.write(b, 0, n); total += n; }
        }
        if (total > MAXIMO) { tmp.delete(); throw new Exception("Eso es demasiado grande para ser una lista"); }
        if (total < 10) { tmp.delete(); throw new Exception("La lista está vacía"); }
        File fin = archivo(ctx);
        fin.delete();
        if (!tmp.renameTo(fin)) throw new Exception("No se pudo guardar la lista");
        return total;
    }

    /** Guarda exactamente "largo" bytes del flujo (lo que manda otro aparato). */
    static void guardar(Context ctx, InputStream in, long largo) throws Exception {
        if (largo > MAXIMO) throw new Exception("Eso es demasiado grande para ser una lista");
        File tmp = new File(carpeta(ctx), "lista.tmp");
        long falta = largo;
        try (OutputStream out = new FileOutputStream(tmp)) {
            byte[] b = new byte[64 * 1024];
            while (falta > 0) {
                int n = in.read(b, 0, (int) Math.min(b.length, falta));
                if (n < 0) break;
                out.write(b, 0, n);
                falta -= n;
            }
        }
        if (falta > 0) { tmp.delete(); throw new Exception("La lista llegó incompleta"); }
        File fin = archivo(ctx);
        fin.delete();
        if (!tmp.renameTo(fin)) throw new Exception("No se pudo guardar la lista");
    }
}

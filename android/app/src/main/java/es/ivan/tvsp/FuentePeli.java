package es.ivan.tvsp;

import android.net.Uri;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSourceException;
import androidx.media3.datasource.DataSpec;

import java.io.IOException;

/**
 * «Fuente de datos» de ExoPlayer para una película: en vez de abrir una conexión en cada salto, lee del Colchon. La dirección es
 * peli://… (la de verdad, y cuántas conexiones hacen falta, lo sabe él). Lo demás (archivos, HLS, subtítulos) va por donde siempre.
 */
@OptIn(markerClass = UnstableApi.class)
final class FuentePeli extends BaseDataSource {
    static final String ESQUEMA = "peli";

    private final Colchon colchon;
    private final DataSource normal;
    private Colchon.Sitio sitio;
    private Uri uri;
    private long quedan = C.LENGTH_UNSET;
    private boolean porNormal, abierta;

    FuentePeli(Colchon colchon, DataSource normal) { super(true); this.colchon = colchon; this.normal = normal; }

    /** La dirección que se le da a ExoPlayer (con el nombre del archivo: por la extensión sabe de qué clase es). */
    static String para(String url) { String n = String.valueOf(Uri.parse(url).getLastPathSegment()); return ESQUEMA + "://telon/" + Uri.encode(n); }

    @Override public long open(DataSpec que) throws IOException {
        uri = que.uri;
        if (porNormal = !ESQUEMA.equals(que.uri.getScheme())) return normal.open(que);
        transferInitializing(que);
        if (colchon == null) throw new java.io.InterruptedIOException();
        sitio = colchon.abrir(que.position);
        long total = colchon.total();
        if (total >= 0 && que.position > total) throw new DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE);
        quedan = que.length != C.LENGTH_UNSET ? que.length : total >= 0 ? total - que.position : C.LENGTH_UNSET;
        abierta = true; transferStarted(que);
        return quedan;
    }
    @Override public int read(byte[] b, int off, int n) throws IOException {
        if (porNormal) return normal.read(b, off, n);
        if (n == 0) return 0;
        if (quedan == 0) return C.RESULT_END_OF_INPUT;
        int k = colchon.leer(sitio, b, off, quedan == C.LENGTH_UNSET ? n : (int) Math.min(n, quedan));
        if (k < 0) return C.RESULT_END_OF_INPUT;
        if (quedan != C.LENGTH_UNSET) quedan -= k;
        bytesTransferred(k);
        return k;
    }
    @Override public Uri getUri() { return porNormal ? normal.getUri() : uri; }
    @Override public java.util.Map<String, java.util.List<String>> getResponseHeaders() { return porNormal ? normal.getResponseHeaders() : java.util.Collections.emptyMap(); }
    @Override public void close() throws IOException {
        if (porNormal) { normal.close(); return; }
        if (sitio != null) colchon.dejar(sitio);
        sitio = null;
        if (abierta) { abierta = false; transferEnded(); }
    }
}

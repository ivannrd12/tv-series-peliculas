package es.ivan.tvsp;

import android.net.Uri;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSpec;

import java.io.IOException;

/**
 * "Fuente de datos" para ExoPlayer que, en vez de descargar de internet, lee de lo
 * que va grabando el Grabador. La dirección lleva el byte por el que empezar:
 *   directo://grabacion?desde=123456
 * Para retroceder o ir al directo basta con abrirla con otro "desde".
 */
@OptIn(markerClass = UnstableApi.class)
public class BufferDataSource extends BaseDataSource {

    private final Grabador grabador;
    private Uri uri;
    private long pos, desde;

    public BufferDataSource(Grabador grabador) {
        super(true);
        this.grabador = grabador;
    }

    @Override
    public long open(DataSpec spec) {
        uri = spec.uri;
        desde = Long.parseLong(uri.getQueryParameter("desde"));
        pos = desde + spec.position;
        grabador.marcarEnUso(pos);
        transferStarted(spec);
        return C.LENGTH_UNSET;               // un directo no tiene final conocido
    }

    @Override
    public int read(byte[] destino, int off, int largo) throws IOException {
        if (largo == 0) return 0;
        try {
            // Se lee hasta el siguiente corte (reconexión): ahí se "acaba" y el reproductor se reabre
            int n = grabador.leer(pos, desde, destino, off, largo);
            if (n < 0) return C.RESULT_END_OF_INPUT;
            pos += n;
            grabador.marcarEnUso(pos);
            bytesTransferred(n);
            return n;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        } catch (Exception e) {
            throw new IOException(e);
        }
    }

    @Override public Uri getUri() { return uri; }

    @Override public void close() { uri = null; }
}

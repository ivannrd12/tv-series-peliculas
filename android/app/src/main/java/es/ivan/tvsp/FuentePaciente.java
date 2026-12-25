package es.ivan.tvsp;

import android.net.Uri;

import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.util.List;
import java.util.Map;

/**
 * Para las películas: muchos mp4 y mkv llevan el índice al final del archivo, así que para abrirlos hay que cortar la
 * descarga, pedir el final y volver al principio. El proveedor que solo deja una conexión tarda un momento en enterarse
 * de que la anterior se ha cerrado y contesta que no a la siguiente. No es que la película falle: se espera y se pide otra vez.
 * Solo si ese servidor ya había empezado a darla (si dice que no a la primera, se prueba otro: alFallarPeli).
 */
@OptIn(markerClass = UnstableApi.class)
final class FuentePaciente implements DataSource {
    /** Cuánto se espera antes de cada nuevo intento (ms). */
    private static final long[] ESPERAS = { 1_500, 3_000, 5_000, 6_000 };

    /** abierta: la última dirección que ha dado algo (la comparten las fuentes de un mismo reproductor). */
    static final class Memoria { volatile Uri abierta; }

    private final HttpDataSource fuente;
    private final Memoria memoria;
    FuentePaciente(HttpDataSource fuente, Memoria memoria) { this.fuente = fuente; this.memoria = memoria; }

    @Override public long open(DataSpec que) throws IOException {
        for (int i = 0; ; i++) {
            try {
                long n = fuente.open(que);
                memoria.abierta = que.uri;
                return n;
            } catch (HttpDataSource.InvalidResponseCodeException e) {
                int http = e.responseCode;
                boolean espera = http >= 400 && http < 500 && http != 404 && http != 410 && http != 416 || http == 509 || http > 530;
                if (!espera || i >= ESPERAS.length || !que.uri.equals(memoria.abierta)) throw e;
                fuente.close();
                Diagnostico.apuntar("El proveedor aún cuenta la conexión anterior (" + http + "): se espera un momento");
                try { Thread.sleep(ESPERAS[i]); } catch (InterruptedException x) { Thread.currentThread().interrupt(); throw new InterruptedIOException(); }
            }
        }
    }
    @Override public int read(byte[] b, int desde, int cuanto) throws IOException { return fuente.read(b, desde, cuanto); }
    @Override public Uri getUri() { return fuente.getUri(); }
    @Override public Map<String, List<String>> getResponseHeaders() { return fuente.getResponseHeaders(); }
    @Override public void addTransferListener(TransferListener l) { fuente.addTransferListener(l); }
    @Override public void close() throws IOException { fuente.close(); }
}

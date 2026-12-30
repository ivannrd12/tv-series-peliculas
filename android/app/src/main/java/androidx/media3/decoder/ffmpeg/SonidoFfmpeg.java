package androidx.media3.decoder.ffmpeg;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.decoder.DecoderInputBuffer;
import androidx.media3.decoder.SimpleDecoderOutputBuffer;

import java.io.IOException;
import java.nio.ByteBuffer;

/**
 * El descodificador de sonido (Dolby, DTS, MP2…) que ya lleva el reproductor, para usarlo suelto al transmitir (es.ivan.tvsp.Sonido).
 * Está en el paquete de Media3 porque ellos no lo dejan usar desde fuera. Se le da lo que llega y va sacando sonido sin comprimir (16 bits).
 */
@OptIn(markerClass = UnstableApi.class)
public final class SonidoFfmpeg {
    public interface Sale { void sonido(byte[] pcm, long us, int canales, int hz) throws IOException; }
    private final FfmpegAudioDecoder d; private int dentro;

    public static boolean puede(Format f) { return f.sampleMimeType != null && FfmpegLibrary.isAvailable() && FfmpegLibrary.supportsFormat(f.sampleMimeType); }
    public SonidoFfmpeg(Format f) throws IOException { try { d = new FfmpegAudioDecoder(f, 16, 16, f.maxInputSize > 0 ? f.maxInputSize : 5760, false); } catch (FfmpegDecoderException e) { throw new IOException(e); } }

    public void meter(byte[] b, long us, Sale sale) throws IOException {
        try {
            DecoderInputBuffer in;
            for (int i = 0; (in = d.dequeueInputBuffer()) == null; i++) { sacar(sale); if (i > 2000) throw new IOException("el sonido se ha atascado"); Thread.sleep(1); }
            in.clear(); in.ensureSpaceForWrite(b.length); in.data.put(b); in.timeUs = us; in.flip();
            d.queueInputBuffer(in); dentro++;
            sacar(sale);
        } catch (FfmpegDecoderException e) { throw new IOException(e); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IOException(e); }
    }
    /** Lo que haya ya hecho. */
    public void sacar(Sale sale) throws IOException {
        try {
            for (SimpleDecoderOutputBuffer o; (o = d.dequeueOutputBuffer()) != null; ) {
                dentro = Math.max(0, dentro - 1);
                ByteBuffer x = o.data;
                if (!o.isEndOfStream() && x != null && x.remaining() > 0) { byte[] b = new byte[x.remaining()]; x.get(b); sale.sonido(b, o.timeUs, d.getChannelCount(), d.getSampleRate()); }
                o.release();
            }
        } catch (FfmpegDecoderException e) { throw new IOException(e); }
    }
    /** Esperar a que acabe con lo que se le ha dado. */
    public void acabar(Sale sale) throws IOException {
        for (int i = 0; i < 300 && dentro > 0; i++) { sacar(sale); try { Thread.sleep(1); } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; } }
    }
    public void vaciar() { d.flush(); dentro = 0; }
    public void cerrar() { d.release(); }
}

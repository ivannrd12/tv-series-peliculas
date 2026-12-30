package es.ivan.tvsp;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;

import androidx.annotation.OptIn;
import androidx.media3.common.Format;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.decoder.ffmpeg.SonidoFfmpeg;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/**
 * Convierte el sonido de un canal o de una película a AAC estéreo, que es lo que entienden todas las teles con Google Cast. Solo se usa si viene en otra cosa
 * (Dolby, DTS, MP2…). Para el móvil es poco trabajo: el sonido es cien veces más pequeño que la imagen.
 *   lo que llega ──(FFmpeg, el del reproductor)──▶ sin comprimir ──(el codificador del móvil)──▶ AAC
 */
@OptIn(markerClass = UnstableApi.class)
final class Sonido implements Remontador.Conversor {
    private static final int[] HZ = {96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000};
    private final SonidoFfmpeg de; private MediaCodec a; private final int hz; private final Fmp4.Audio formato = new Fmp4.Audio();
    private final List<Fmp4.Muestra> hechas = new ArrayList<>();
    private byte[] cola = new byte[0];                               // lo que no llega para un pedazo (1024 muestras)
    private long colaUs = -1;                                        // cuándo suena lo primero de la cola
    private static final int PEDAZO = 1024 * 4;

    static Remontador.Conversor para(Format f) throws IOException { return SonidoFfmpeg.puede(f) ? new Sonido(f) : null; }

    private Sonido(Format f) throws IOException {
        de = new SonidoFfmpeg(f); int h = f.sampleRate, i = 0; while (i < HZ.length && HZ[i] != h) i++;
        if (i == HZ.length) { de.cerrar(); throw new IOException("sonido a " + h); }
        hz = h; formato.hz = h; formato.canales = 2; formato.config = new byte[]{(byte) (2 << 3 | i >> 1), (byte) ((i & 1) << 7 | 2 << 3)};
        abrir();
    }
    private void abrir() throws IOException {
        MediaFormat m = MediaFormat.createAudioFormat("audio/mp4a-latm", hz, 2);
        m.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC); m.setInteger(MediaFormat.KEY_BIT_RATE, 192_000); m.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, PEDAZO * 2);
        a = MediaCodec.createEncoderByType("audio/mp4a-latm"); a.configure(m, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE); a.start();
    }
    @Override public Fmp4.Audio formato() { return formato; }
    @Override public void meter(byte[] b, long us) throws IOException { de.meter(b, us, this::sinComprimir); recoger(); }
    @Override public List<Fmp4.Muestra> sacar(boolean fin) throws IOException {
        if (fin) { de.acabar(this::sinComprimir); recoger(); for (int i = 0; i < 20; i++) { try { Thread.sleep(2); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; } recoger(); } }
        List<Fmp4.Muestra> l = new ArrayList<>(hechas); hechas.clear(); return l;
    }
    /** Tras un salto: lo que hubiera a medias no vale. */
    @Override public void vaciar() { de.vaciar(); cola = new byte[0]; colaUs = -1; hechas.clear(); try { a.stop(); a.release(); abrir(); } catch (Exception e) { Diagnostico.apuntar("Transmitir: el sonido no vuelve a empezar (" + e + ")"); } }
    @Override public void cerrar() { try { de.cerrar(); } catch (Exception ignorado) { } try { a.stop(); a.release(); } catch (Exception ignorado) { } }

    private void sinComprimir(byte[] pcm, long us, int canales, int h) throws IOException {
        byte[] e = estereo(pcm, canales);
        long sigue = colaUs < 0 ? us : colaUs + cola.length / 4 * 1_000_000L / hz, dif = us - sigue;
        if (colaUs < 0) colaUs = us;
        else if (dif > 60_000 && dif < 1_000_000) cola = Fmp4.pegar(cola, new byte[(int) (dif * hz / 1_000_000) * 4]);          // (falta un trocito: silencio, para que no se adelante)
        else if (Math.abs(dif) >= 1_000_000) { cola = new byte[0]; colaUs = us; }
        cola = cola.length == 0 ? e : Fmp4.pegar(cola, e);
        int p = 0;
        for (; cola.length - p >= PEDAZO; p += PEDAZO) { codificar(cola, p, colaUs); colaUs += 1024 * 1_000_000L / hz; }
        // (la cuenta en muestras no se pierde por redondear: cada vez se ajusta un poco a lo que dice el proveedor)
        if (p > 0) cola = java.util.Arrays.copyOfRange(cola, p, cola.length);
        long de = us + (long) e.length / 4 * 1_000_000L / hz - (long) cola.length / 4 * 1_000_000L / hz; if (Math.abs(de - colaUs) < 30_000) colaUs = de;
    }
    private void codificar(byte[] b, int off, long us) throws IOException {
        int i; for (int vez = 0; (i = a.dequeueInputBuffer(5000)) < 0; vez++) { recoger(); if (vez > 400) throw new IOException("el codificador de sonido se ha atascado"); }
        ByteBuffer x = a.getInputBuffer(i); x.clear(); x.put(b, off, PEDAZO); a.queueInputBuffer(i, 0, PEDAZO, us, 0); recoger();
    }
    private void recoger() {
        MediaCodec.BufferInfo n = new MediaCodec.BufferInfo();
        for (int i; (i = a.dequeueOutputBuffer(n, 0)) != MediaCodec.INFO_TRY_AGAIN_LATER; ) {
            if (i < 0) continue;
            if (n.size > 0 && (n.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) { ByteBuffer x = a.getOutputBuffer(i); byte[] b = new byte[n.size]; x.position(n.offset); x.get(b); hechas.add(new Fmp4.Muestra(b, n.presentationTimeUs, true)); }
            a.releaseOutputBuffer(i, false);
        }
    }

    /** De los canales que sea a dos. En un 5.1, el centro (las voces) y los de atrás van a los dos lados; el de graves no se cuenta. */
    static byte[] estereo(byte[] b, int c) {
        if (c == 2) return b;
        int n = b.length / 2 / c; byte[] r = new byte[n * 4];
        for (int i = 0, p = 0; i < n; i++, p += c * 2) {
            double l, d;
            if (c == 1) l = d = s(b, p);
            else {
                double centro = s(b, p + 4) * 0.7; l = s(b, p) + centro; d = s(b, p + 2) + centro;
                int atras = c == 4 ? 3 : c == 5 ? 3 : 4;             // (4: uno solo detrás; 5: sin graves; 6 o más: el cuarto son los graves)
                if (c == 4) { double x = s(b, p + 6) * 0.5; l += x; d += x; } else for (int k = atras; k + 1 < c; k += 2) { l += s(b, p + k * 2) * 0.5; d += s(b, p + k * 2 + 2) * 0.5; }
                l *= 0.65; d *= 0.65;
            }
            poner(r, i * 4, l); poner(r, i * 4 + 2, d);
        }
        return r;
    }
    private static int s(byte[] b, int p) { return (short) (b[p] & 0xff | b[p + 1] << 8); }
    private static void poner(byte[] r, int p, double x) { int v = (int) Math.max(-32768, Math.min(32767, Math.round(x))); r[p] = (byte) v; r[p + 1] = (byte) (v >> 8); }
}

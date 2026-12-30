package es.ivan.tvsp;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.DataReader;
import androidx.media3.common.Format;
import androidx.media3.common.util.ParsableByteArray;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.extractor.DefaultExtractorInput;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.ExtractorInput;
import androidx.media3.extractor.ExtractorOutput;
import androidx.media3.extractor.PositionHolder;
import androidx.media3.extractor.SeekMap;
import androidx.media3.extractor.TrackOutput;
import androidx.media3.extractor.avi.AviExtractor;
import androidx.media3.extractor.mkv.MatroskaExtractor;
import androidx.media3.extractor.mp4.FragmentedMp4Extractor;
import androidx.media3.extractor.mp4.Mp4Extractor;
import androidx.media3.extractor.text.SubtitleParser;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.extractor.ts.TsExtractor;

import java.io.EOFException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Abre un canal (.ts) o una película (.mkv, .mp4, .avi…) y va sacando sus imágenes y su sonido, sin convertir nada: lo que leen los reproductores por dentro.
 * El trabajo de entender cada formato es de ExoPlayer (Media3); aquí solo se le da de leer y se recoge lo que saca. Lo usa Remontador.java.
 */
@OptIn(markerClass = UnstableApi.class)
final class Desmontador implements ExtractorOutput {
    /** De dónde se lee: el canal que se está guardando, la película (Colchon) o un archivo. */
    interface Entrada {
        /** Empezar en este byte. Devuelve cuántos quedan (-1: no se sabe). */
        long abrir(long pos) throws IOException;
        /** -1: se ha acabado (o el canal se ha cortado aquí). */
        int leer(byte[] b, int off, int n) throws IOException;
        void cerrar();
    }
    interface Recoge { void muestra(Pista p, byte[] datos, long us, boolean clave); }

    static final class Pista { int tipo; Format formato; }

    final List<Pista> pistas = new ArrayList<>();
    SeekMap indice;
    private boolean pistasListas, fin;
    private final Entrada entrada; private final Recoge recoge; private final boolean soloTs, iComoClave;
    private Extractor ex; private ExtractorInput in;
    private final PositionHolder sitio = new PositionHolder();

    /** iComoClave: hay canales que nunca mandan una imagen «de empezar» como es debido; entonces vale cualquiera que esté entera. */
    Desmontador(Entrada e, boolean soloTs, boolean iComoClave, Recoge r) { entrada = e; this.soloTs = soloTs; this.iComoClave = iComoClave; recoge = r; }

    /** Averigua qué es y lee hasta saber qué pistas tiene. false: no se entiende. */
    boolean preparar(long desde) throws IOException {
        DefaultTsPayloadReaderFactory ts = new DefaultTsPayloadReaderFactory(iComoClave ? DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES : 0);
        Extractor deTs = new TsExtractor(TsExtractor.MODE_SINGLE_PMT, TsExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA, SubtitleParser.Factory.UNSUPPORTED, new androidx.media3.common.util.TimestampAdjuster(0), ts, TsExtractor.DEFAULT_TIMESTAMP_SEARCH_BYTES);
        List<Extractor> todos = soloTs ? Arrays.asList(deTs) : Arrays.asList(new MatroskaExtractor(SubtitleParser.Factory.UNSUPPORTED, MatroskaExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA),
                new Mp4Extractor(SubtitleParser.Factory.UNSUPPORTED, Mp4Extractor.FLAG_EMIT_RAW_SUBTITLE_DATA), new FragmentedMp4Extractor(SubtitleParser.Factory.UNSUPPORTED, FragmentedMp4Extractor.FLAG_EMIT_RAW_SUBTITLE_DATA),
                new AviExtractor(AviExtractor.FLAG_EMIT_RAW_SUBTITLE_DATA, SubtitleParser.Factory.UNSUPPORTED), deTs);
        abrir(desde);
        for (Extractor x : todos) {
            try { if (x.sniff(in)) { ex = x; break; } } catch (EOFException corto) { } finally { in.resetPeekPosition(); }
        }
        if (ex == null) return false;
        ex.init(this);
        while (!listas() && leer()) { }
        return listas();
    }
    /** ¿Se sabe ya cómo es cada pista? El sonido de algunos canales no llega nunca: con la imagen clara, se le esperan unos megas más. */
    private boolean listas() {
        if (!pistasListas || indice == null) return false;
        boolean todas = true;
        for (Pista p : pistas) if (p.formato == null) { if (p.tipo == C.TRACK_TYPE_VIDEO) return false; todas = false; }
        if (imagenEn < 0) imagenEn = leidos;
        return todas || leidos - imagenEn > 4_000_000;
    }
    private long leidos, imagenEn = -1;
    private int contar(byte[] b, int off, int n) throws IOException { int k = entrada.leer(b, off, n); if (k > 0) leidos += k; return k; }

    private void abrir(long pos) throws IOException { entrada.cerrar(); long n = entrada.abrir(pos); in = new DefaultExtractorInput((DataReader) this::contar, pos, n < 0 ? C.LENGTH_UNSET : pos + n); }

    /** Lee un poco más. false: se ha acabado. */
    boolean leer() throws IOException {
        if (fin) return false;
        int r = ex.read(in, sitio);
        if (r == Extractor.RESULT_SEEK) abrir(sitio.position);
        else if (r == Extractor.RESULT_END_OF_INPUT) fin = true;
        return !fin;
    }
    /** A la imagen «de empezar» que haya en ese momento, o justo antes. */
    void ir(long us) throws IOException {
        long pos = indice.getSeekPoints(us).first.position;
        for (Salida s : salidas) s.vaciar();
        fin = false; ex.seek(pos, us); abrir(pos);
    }
    void cerrar() { entrada.cerrar(); }

    // ------------------------------------------------------------------ lo que saca ExoPlayer

    private final List<Salida> salidas = new ArrayList<>();
    @Override public TrackOutput track(int id, int tipo) {
        for (Salida s : salidas) if (s.id == id) return s;
        Salida s = new Salida(id, tipo); salidas.add(s);
        if (tipo == C.TRACK_TYPE_VIDEO || tipo == C.TRACK_TYPE_AUDIO) pistas.add(s.p);
        return s;
    }
    @Override public void endTracks() { pistasListas = true; }
    @Override public void seekMap(SeekMap m) { indice = m; }

    private final class Salida implements TrackOutput {
        final int id; final Pista p = new Pista(); private final boolean util;
        private byte[] b = new byte[0]; private int n;
        Salida(int id, int tipo) { this.id = id; p.tipo = tipo; util = tipo == C.TRACK_TYPE_VIDEO || tipo == C.TRACK_TYPE_AUDIO; }
        void vaciar() { n = 0; }
        @Override public void format(Format f) { p.formato = f; }
        private void cabe(int mas) { if (n + mas > b.length) b = Arrays.copyOf(b, Math.max(n + mas, Math.max(64 * 1024, b.length * 2))); }
        @Override public int sampleData(DataReader de, int largo, boolean puedeAcabar, int parte) throws IOException {
            largo = Math.min(largo, 256 * 1024); cabe(largo);
            int k = de.read(b, n, largo);
            if (k == C.RESULT_END_OF_INPUT) { if (puedeAcabar) return k; throw new EOFException(); }
            if (util) n += k;
            return k;
        }
        @Override public void sampleData(ParsableByteArray de, int largo, int parte) { cabe(largo); de.readBytes(b, n, largo); if (util) n += largo; }
        @Override public void sampleMetadata(long us, int marcas, int largo, int sobra, CryptoData cifra) {
            if (!util) return;
            int fin = n - sobra;
            if (fin - largo >= 0) recoge.muestra(p, Arrays.copyOfRange(b, fin - largo, fin), us, (marcas & C.BUFFER_FLAG_KEY_FRAME) != 0);
            System.arraycopy(b, fin, b, 0, sobra); n = sobra;
        }
    }
}

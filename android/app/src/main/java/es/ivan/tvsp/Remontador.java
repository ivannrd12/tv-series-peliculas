package es.ivan.tvsp;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.extractor.SeekMap;
import androidx.media3.extractor.SeekPoint;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Cambia el envoltorio de lo que se ve para que lo entienda una tele con Google Cast: de lo que manda el proveedor (.ts, .mkv…) a trozos de unos segundos (HLS).
 * La imagen no se toca, así que el móvil casi no trabaja y no se pierde calidad. El sonido solo se convierte (a AAC, Sonido.java) si viene en algo que esas teles
 * no siempre entienden: Dolby, DTS o MP2.
 *
 *   película   se conocen de antemano los sitios donde se puede cortar (cortes): la tele ve la lista entera y salta a donde quiera. ir(n) y siguiente().
 *   canal      se corta según llega. Si el proveedor corta y vuelve, se sigue contando el tiempo donde iba.
 */
@OptIn(markerClass = UnstableApi.class)
final class Remontador implements Desmontador.Recoge {
    /** Por qué no se puede: para decirlo tal cual. */
    static final class NoSePuede extends IOException { NoSePuede(String m) { super(m); } }
    /** Convierte el sonido. meter: lo que llega; saca pedazos de AAC con su hora en microsegundos. */
    interface Conversor { Fmp4.Audio formato(); void meter(byte[] b, long us) throws IOException; List<Fmp4.Muestra> sacar(boolean fin) throws IOException; void vaciar(); void cerrar(); }
    interface Taller { Conversor para(Format f) throws IOException; }

    /** cabecera: solo si cambia (salto: y además no era lo primero). suelto: si no empieza por una imagen IDR, sus piezas, sin escribir todavía (Enderezar.java). */
    static final class Trozo { byte[] datos, cabecera; double dura; boolean salto; Suelto suelto; }
    static final class Suelto { Fmp4.Video v; Fmp4.Audio a; List<Fmp4.Muestra> vi, so; boolean corte; }

    private static final int CORTE = 1_900_000, LARGO = 6_000_000;   // lo que dura cada trozo, como poco: en un canal y en una película (microsegundos)
    private final Desmontador.Entrada entrada; private final boolean directo; private final String idioma; private final Taller taller;
    private Desmontador d; private Desmontador.Pista pv, pa; private Conversor conv; private int cualAudio;
    private Fmp4.Video v; private Fmp4.Audio a; private Fmp4 mp4; private Ts ts; private final boolean enTs;
    private boolean iComoClave, primero = true, cambia;

    /** Los momentos donde empieza cada trozo de una película (µs), o null si hay que cortar sobre la marcha. */
    long[] cortes; long duracion = -1;
    private int n;

    private static final class Img { byte[] b; long us; boolean clave; }
    private final ArrayDeque<Img> imgs = new ArrayDeque<>(); private Img ultima;
    private final ArrayDeque<Fmp4.Muestra> sons = new ArrayDeque<>();     // (su t, en µs hasta que se escriben)
    private long enCola, sonHasta = Long.MIN_VALUE, base, finUs, margen = -1, sonSig = Long.MIN_VALUE, cuadro = 40_000;
    private long desdeUs = Long.MIN_VALUE;                           // tras un salto: lo de antes no vale
    private boolean conBase, trasCorte;

    Remontador(Desmontador.Entrada e, boolean directo, String idioma, int audio, boolean enTs, Taller taller) { entrada = e; this.directo = directo; this.idioma = idioma == null ? "" : idioma; cualAudio = audio; this.enTs = enTs; this.taller = taller; }

    /** Nombres de los idiomas que tiene, en orden. */
    List<String> audios = new ArrayList<>(); int audioPuesto;
    boolean hevc() { return v != null && v.hevc; }
    String codecs() { return new Fmp4(v, a).codecs(); }
    int ancho() { return v == null ? 0 : v.ancho; } int alto() { return v == null ? 0 : v.alto; }

    /** Canal: por qué byte se empieza a leer (lo de hace un momento, si ya lleva rato guardándose). */
    void desde(long pos) { byteInicial = pos; }
    private long byteInicial;

    /** Lee hasta saber qué hay dentro. desde: segundo por el que se empieza (películas sin lista de cortes). */
    void preparar(double desde) throws IOException {
        abrir(byteInicial);
        if (!directo) {
            SeekMap m = d.indice; duracion = m.getDurationUs() == C.TIME_UNSET ? -1 : m.getDurationUs();
            if (m.isSeekable() && duracion > 0) cortes = buscarCortes(m, duracion);
            if (cortes == null && desde > 1 && m.isSeekable()) { d.ir((long) (desde * 1e6)); vaciar(); }
        }
        while (imgs.isEmpty() || !imgs.peek().clave || v.sps.isEmpty()) if (!leer()) throw new NoSePuede("no ha llegado ninguna imagen");
    }
    private void abrir(long pos) throws IOException {
        for (int vez = 0; ; vez++) {
            d = new Desmontador(entrada, directo, iComoClave, this); pv = pa = null; vaciar();
            if (!d.preparar(pos)) throw new NoSePuede(directo ? "el canal no manda un vídeo que se entienda" : "no se entiende el formato del vídeo");
            elegir();
            if (iComoClave || !directo) return;
            // Un canal que en 8 segundos no manda ninguna imagen «de empezar»: vale cualquiera entera (se lee otra vez lo mismo, que está guardado)
            long ini = Long.MIN_VALUE; boolean hay = false;
            while (!hay && d.leer()) { for (Img i : imgs) { hay |= i.clave; if (ini == Long.MIN_VALUE) ini = i.us; } if (ultima != null && ini != Long.MIN_VALUE && ultima.us - ini > 8_000_000) break; }
            if (hay || vez > 0 || imgs.isEmpty()) return;
            iComoClave = true;
        }
    }
    private void elegir() throws IOException {
        List<Desmontador.Pista> l = new ArrayList<>();
        for (Desmontador.Pista p : d.pistas) if (p.tipo == C.TRACK_TYPE_VIDEO && pv == null) pv = p; else if (p.tipo == C.TRACK_TYPE_AUDIO && p.formato != null) l.add(p);
        if (pv == null || pv.formato == null) throw new NoSePuede("no trae imagen");
        String que = String.valueOf(pv.formato.sampleMimeType);
        if (!que.equals(MimeTypes.VIDEO_H264) && !que.equals(MimeTypes.VIDEO_H265)) throw new NoSePuede("la imagen viene en un formato antiguo (" + que.replaceFirst("^video/(x-)?", "") + ") que tu tele no entiende");
        audios.clear(); int mejor = -1, vale = -1;
        for (int i = 0; i < l.size(); i++) {
            Format f = l.get(i).formato; String id = f.language == null ? "" : f.language.toLowerCase(java.util.Locale.ROOT);
            audios.add(f.label != null && !f.label.isEmpty() ? f.label : id);
            int nota = (!idioma.isEmpty() && (id.startsWith(idioma) || idioma.equals("es") && id.startsWith("spa")) ? 4 : 0) + ((f.selectionFlags & C.SELECTION_FLAG_DEFAULT) != 0 ? 1 : 0);
            if (nota > vale) { vale = nota; mejor = i; }
        }
        if (cualAudio >= 0 && cualAudio < l.size()) mejor = cualAudio;
        audioPuesto = mejor; pa = mejor < 0 ? null : l.get(mejor);
        Fmp4.Video nv = new Fmp4.Video(); nv.hevc = que.equals(MimeTypes.VIDEO_H265); nv.ancho = pv.formato.width; nv.alto = pv.formato.height; nv.pixel = pv.formato.pixelWidthHeightRatio > 0 ? pv.formato.pixelWidthHeightRatio : 1;
        for (byte[] b : pv.formato.initializationData) guardarParametros(nv, Fmp4.piezas(b));
        Fmp4.Audio na = null;
        if (pa != null) {
            Format f = pa.formato;
            if (MimeTypes.AUDIO_AAC.equals(f.sampleMimeType) && !f.initializationData.isEmpty()) {
                na = new Fmp4.Audio(); na.config = f.initializationData.get(0); na.hz = f.sampleRate; na.canales = f.channelCount; int tipo = (na.config[0] & 0xff) >> 3; na.muestras = tipo == 5 || tipo == 29 ? 2048 : 1024;
                if (conv != null) { conv.cerrar(); conv = null; }
            } else {
                if (conv != null) conv.cerrar();
                conv = taller == null ? null : taller.para(f);
                if (conv == null) { pa = null; Diagnostico.apuntar("Transmitir: el sonido (" + f.sampleMimeType + ") no se puede convertir en este móvil"); } else na = conv.formato();
            }
        }
        boolean igual = v != null && v.hevc == nv.hevc && v.ancho == nv.ancho && v.alto == nv.alto && iguales(v.sps, nv.sps) && iguales(v.pps, nv.pps) && (a == null ? na == null : na != null && a.hz == na.hz && Arrays.equals(a.config, na.config));
        if (!igual) { v = nv; a = na; cambia = true; }
    }
    private static boolean iguales(List<byte[]> a, List<byte[]> b) { if (a.size() != b.size()) return false; for (int i = 0; i < a.size(); i++) if (!Arrays.equals(a.get(i), b.get(i))) return false; return true; }
    /** Los datos de la imagen (sps, pps…) que vengan entre estas piezas. Devuelve si son distintos de los que había. */
    private static boolean guardarParametros(Fmp4.Video v, List<byte[]> l) {
        List<byte[]> vps = new ArrayList<>(), sps = new ArrayList<>(), pps = new ArrayList<>();
        for (byte[] p : l) { int t = Fmp4.tipo(p, v.hevc); List<byte[]> donde = t == (v.hevc ? 33 : 7) ? sps : t == (v.hevc ? 34 : 8) ? pps : v.hevc && t == 32 ? vps : null; if (donde != null && !contiene(donde, p)) donde.add(p); }
        boolean otro = false;
        if (!vps.isEmpty() && !iguales(vps, v.vps)) { v.vps = vps; otro = true; }
        if (!sps.isEmpty() && !iguales(sps, v.sps)) { v.sps = sps; otro = true; }
        if (!pps.isEmpty() && !contieneTodo(v.pps, pps)) { if (otro || v.pps.isEmpty()) v.pps = pps; else { v.pps = new ArrayList<>(v.pps); for (byte[] p : pps) if (!contiene(v.pps, p)) v.pps.add(p); } otro = true; }
        return otro;
    }
    private static boolean contiene(List<byte[]> l, byte[] p) { for (byte[] x : l) if (Arrays.equals(x, p)) return true; return false; }
    private static boolean contieneTodo(List<byte[]> l, List<byte[]> q) { for (byte[] p : q) if (!contiene(l, p)) return false; return true; }

    /** Dónde se puede cortar una película, cada 6 segundos o en cuanto se pueda. null: tiene muy pocos sitios (o no se saben). */
    private static long[] buscarCortes(SeekMap m, long dura) {
        List<Long> l = new ArrayList<>(); long t = m.getSeekPoints(0).first.timeUs; l.add(t);
        while (t < dura && l.size() < 20_000) {
            SeekMap.SeekPoints p = m.getSeekPoints(t + LARGO); SeekPoint s = p.first.timeUs > t ? p.first : p.second;
            if (s.timeUs <= t) break;
            if (s.timeUs - t < LARGO - 1000 && p.second.timeUs > s.timeUs && p.second.timeUs - t <= 2 * LARGO) s = p.second;
            if (s.timeUs - t > 25_000_000) return null;
            if (dura - s.timeUs < 1_000_000) break;                  // (un trocito al final no vale la pena)
            l.add(t = s.timeUs);
        }
        if (l.size() < 2 && dura > 25_000_000) return null;
        long[] r = new long[l.size()]; for (int i = 0; i < r.length; i++) r[i] = l.get(i);
        return dura - r[r.length - 1] > 25_000_000 ? null : r;
    }

    // ------------------------------------------------------------------ lo que va llegando

    // Hay canales que cambian de reloj sin cortar (al empezar la publicidad, al dar la vuelta un canal de reposiciones…): sus horas saltan de golpe. Lo de después se pone a continuación
    // de lo de antes, moviendo lo mismo la imagen y el sonido, que no saltan a la vez.
    private long muevoImg, muevoSon, vaImg = Long.MIN_VALUE, vaSon = Long.MIN_VALUE;
    private static boolean sigue(long us, long va) { return va == Long.MIN_VALUE || us > va - 1_000_000 && us < va + 10_000_000; }
    private static boolean aLaVez(long us, long otro) { return otro != Long.MIN_VALUE && Math.abs(us - otro) < 3_000_000; }
    private long horaImg(long us) {
        if (!directo) return us;
        if (!sigue(us + muevoImg, vaImg)) { muevoImg = aLaVez(us + muevoSon, vaSon) ? muevoSon : vaImg + cuadro - us; Diagnostico.apuntar("Transmitir: el canal ha cambiado de reloj"); }
        us += muevoImg; vaImg = Math.max(vaImg, us); return us;
    }
    private long horaSon(long us) {
        if (!directo) return us;
        if (!sigue(us + muevoSon, vaSon)) muevoSon = aLaVez(us + muevoImg, vaImg) ? muevoImg : Math.max(vaSon + 21_333, vaImg == Long.MIN_VALUE ? vaSon : vaImg - 1_000_000) - us;
        us += muevoSon; vaSon = Math.max(vaSon, us); return us;
    }

    private void vaciar() { muevoImg = muevoSon = 0; vaImg = vaSon = Long.MIN_VALUE; imgs.clear(); sons.clear(); ultima = null; enCola = 0; sonHasta = Long.MIN_VALUE; sonSig = Long.MIN_VALUE; if (conv != null) conv.vaciar(); }
    private boolean leer() throws IOException {
        if (fallo != null) { IOException f = fallo; fallo = null; throw f; }
        return d.leer();
    }
    private IOException fallo;

    @Override public void muestra(Desmontador.Pista p, byte[] b, long us, boolean clave) {
        if (p == pv || pv == null && p.tipo == C.TRACK_TYPE_VIDEO) {
            us = horaImg(us);
            if (ultima != null && ultima.us == us && !imgs.isEmpty()) { ultima.b = Fmp4.pegar(ultima.b, b); ultima.clave |= clave; enCola += b.length; return; }          // (la otra mitad de la misma imagen: canales entrelazados)
            Img i = new Img(); i.b = b; i.us = us; i.clave = clave; imgs.add(i); ultima = i; enCola += b.length;
        } else if (p == pa) {
            us = horaSon(us);
            try { if (conv == null) { Fmp4.Muestra m = new Fmp4.Muestra(b, us, true); sons.add(m); sonHasta = Math.max(sonHasta, us); } else { conv.meter(b, us); recoger(false); } }
            catch (IOException e) { fallo = e; }
        }
    }
    private void recoger(boolean fin) throws IOException { for (Fmp4.Muestra m : conv.sacar(fin)) { sons.add(m); sonHasta = Math.max(sonHasta, m.t); } }

    // ------------------------------------------------------------------ los trozos

    /** Película: el siguiente que se pida será el n. */
    void ir(int cual) throws IOException {
        if (cual == n && !primero) return;
        n = cual; desdeUs = cortes[n]; vaciar(); d.ir(cortes[n]);
        // (el punto que da el índice puede quedar un poco después si no es exacto: siguiente() descarta lo que sobre por delante)
    }
    int va() { return n; }

    /** Hace el siguiente trozo. null: se ha acabado (película), o el canal se ha cortado aquí (hay que seguir con otraVez). */
    Trozo siguiente() throws IOException {
        if (cortes != null && n >= cortes.length) return null;
        long ini, fin = cortes != null ? n + 1 < cortes.length ? cortes[n + 1] - 50_000 : Long.MAX_VALUE : Long.MIN_VALUE;
        long minimo = cortes != null ? cortes[n] - 50_000 : Long.MIN_VALUE;
        // 1 · la imagen con la que empieza
        while (true) {
            while (!imgs.isEmpty() && (!imgs.peek().clave || imgs.peek().us < minimo) && (imgs.size() > 1 || imgs.peek() != ultima)) enCola -= imgs.poll().b.length;
            if (!imgs.isEmpty() && imgs.peek().clave && imgs.peek().us >= minimo) break;
            if (!leer()) return null;
        }
        ini = imgs.peek().us;
        if (cortes == null) fin = ini + (directo ? CORTE : LARGO);
        // 2 · hasta la siguiente en la que se pueda cortar, y su sonido
        Img tope = null; boolean acabado = false; int vistas = 0;
        while (true) {
            if (tope == null && imgs.size() != vistas) { int k = 0; for (Img i : imgs) { if (k++ < Math.max(1, vistas - 1)) continue; if (i.clave && i != ultima && i.us >= fin) { tope = i; break; } } vistas = imgs.size(); }
            if (tope != null && (pa == null || sonHasta >= tope.us || ultima.us - tope.us > 5_000_000) || enCola > 60_000_000) break;
            if (!leer()) { acabado = true; break; }
        }
        if (acabado && conv != null) recoger(true);
        if (acabado && directo && imgs.size() > 1) { imgs.pollLast(); ultima = null; }        // (el canal se ha cortado: la última imagen está a medias)
        // 3 · se escribe
        List<Img> l = new ArrayList<>();
        while (!imgs.isEmpty() && imgs.peek() != tope) { Img i = imgs.poll(); enCola -= i.b.length; l.add(i); }
        if (imgs.isEmpty()) ultima = null;
        long finSon = tope != null ? tope.us : Long.MAX_VALUE;
        if (tope != null) for (Img i : imgs) { finSon = Math.min(finSon, i.us); }
        return escribir(l, ini, tope == null ? -1 : tope.us, tope == null ? Long.MAX_VALUE : tope.us);
    }

    private Trozo escribir(List<Img> l, long ini, long finImg, long finSon) {
        List<Fmp4.Muestra> vi = new ArrayList<>(), so = new ArrayList<>();
        long[] orden = new long[l.size()]; int k = 0; long tope = Long.MIN_VALUE;
        for (Img i : l) { orden[k++] = i.us; tope = Math.max(tope, i.us); }
        Arrays.sort(orden);
        // El trozo empieza justo donde dice la lista que empieza: hay reproductores (Shaka, el de Google) que los comparan y, si no casan, lo recolocan y se pierde lo que va hasta la siguiente imagen de empezar
        if (cortes != null && Math.abs(ini - cortes[n]) < 60_000) ini = cortes[n];
        if (cortes != null && finImg >= 0 && n + 1 < cortes.length && Math.abs(finImg - cortes[n + 1]) < 60_000) finImg = cortes[n + 1];
        if (!conBase) { base = directo || cortes == null ? finUs - ini : 0; conBase = true; }
        if (orden.length > 3) cuadro = Math.max(5_000, Math.min(200_000, (orden[orden.length - 1] - orden[0]) / (orden.length - 1)));
        if (margen < 0) {                                          // lo que más se retrasa una imagen y lo que más se adelanta, entre llegar y verse
            long tarda = cuadro, pronto = cuadro; k = 0; for (Img i : l) { tarda = Math.max(tarda, orden[k] - i.us); pronto = Math.max(pronto, i.us - orden[k++]); }
            margen = Math.min(tarda + pronto, 1_000_000);
        }
        for (Img i : l) if (i.clave) { List<byte[]> p = Fmp4.piezas(i.b); if (guardarParametros(v, p)) cambia = true; }
        if (finImg < 0) finImg = tope + cuadro;
        finUs = finImg + base;
        // (con imágenes adelantadas aquí y no en el siguiente, este trae más de las que caben en su rato: se aprietan un poco, para que no pise al siguiente)
        long ancho = orden[orden.length - 1] - orden[0] + cuadro; double aprieta = ancho > finImg - ini && finImg > ini ? (finImg - ini) / (double) ancho : 1;
        // cuándo hay que tener cada una (d): los mismos momentos, ordenados, desde que empieza el trozo; y cuándo se ve (t), con el margen para que d nunca pase de t
        k = 0;
        for (Img i : l) { Fmp4.Muestra m = new Fmp4.Muestra(Fmp4.conLargos(i.b, v.hevc), en90(i.us + base + margen), i.clave); m.d = Math.min(m.t, en90(Math.round((orden[k++] - orden[0]) * aprieta) + ini + base)); vi.add(m); }
        for (int i = vi.size() - 2; i >= 0; i--) if (vi.get(i).d >= vi.get(i + 1).d) vi.get(i).d = vi.get(i + 1).d - 1;
        if (!vi.isEmpty() && vi.get(0).d < en90(ini + base)) {       // (se adelanta más de lo que se vio al principio: se mueve un pelo cuándo se ve, pero el trozo empieza donde tiene que empezar)
            long d = en90(ini + base); for (Fmp4.Muestra m : vi) { m.d = Math.max(m.d, d); m.t = Math.max(m.t, m.d); d = m.d + 1; }
        }
        for (int i = 0; i < vi.size(); i++) vi.get(i).dura = (int) Math.max(1, (i + 1 < vi.size() ? vi.get(i + 1).d : en90(finUs)) - vi.get(i).d);
        if (a != null) while (!sons.isEmpty() && sons.peek().t < finSon) {
            Fmp4.Muestra m = sons.poll(); long us = m.t;
            if (primero && us < ini - 1_000_000 || desdeUs != Long.MIN_VALUE && us < ini - 30_000 || us + base + margen < 0) continue;
            long t = Math.round((us + base + margen) * (double) a.hz / 1e6), dif = sonSig == Long.MIN_VALUE ? 0 : t - sonSig;
            if (sonSig != Long.MIN_VALUE) { if (dif < -a.hz / 20) continue; if (dif < a.hz / 20) t = sonSig; }          // (las horas vienen redondeadas: seguidas mientras no haya un salto de verdad)
            m.t = m.d = t; m.dura = a.muestras; sonSig = t + a.muestras; so.add(m);
        }
        for (int i = 0; i + 1 < so.size(); i++) so.get(i).dura = (int) (so.get(i + 1).t - so.get(i).t);
        Trozo r = new Trozo(); r.dura = Math.max(0.04, (finImg - ini) / 1e6);
        if (cambia || mp4 == null) {
            r.salto = !primero; cambia = false; mp4 = new Fmp4(v, a); ts = new Ts(v, a);
            if (!enTs) r.cabecera = mp4.cabecera(cortes != null ? duracion / 1e6 : 0);
        }
        if (!v.hevc && !vi.isEmpty() && !Enderezar.esIdr(vi.get(0).datos)) {
            Suelto s = r.suelto = new Suelto(); s.a = a; s.vi = vi; s.so = so; s.corte = trasCorte;
            s.v = new Fmp4.Video(); s.v.ancho = v.ancho; s.v.alto = v.alto; s.v.pixel = v.pixel; s.v.sps = v.sps; s.v.pps = v.pps;
        } else r.datos = enTs ? ts.fragmento(vi, so) : mp4.fragmento(vi, so);
        primero = trasCorte = false; desdeUs = Long.MIN_VALUE; n++;
        return r;
    }
    private static long en90(long us) { return Math.round(us * 0.09); }

    /** El canal se cortó y ha vuelto (los relojes de dentro son otros): se sigue leyendo desde aquí, contando el tiempo donde iba. */
    void otraVez(long pos) throws IOException {
        double sonido = sonSig == Long.MIN_VALUE || a == null ? -1 : sonSig / (double) a.hz;
        conBase = false; trasCorte = true; abrir(pos);
        if (sonido >= 0 && a != null) sonSig = Math.round(sonido * a.hz);
    }
    void cerrar() { if (conv != null) conv.cerrar(); entrada.cerrar(); }
}

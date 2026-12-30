package es.ivan.tvsp;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Escribe un vídeo en trozos (MP4 fragmentado): el formato que entienden las teles con Google Cast. No convierte nada: la imagen va tal cual venía del
 * proveedor, solo cambia el envoltorio. Lo usa Emisor.java, que saca las muestras del canal o de la película (Remontador.java).
 *
 *   cabecera(...)     lo que va una vez, al principio: qué hay dentro (moov)
 *   fragmento(...)    un trozo: unas cuantas imágenes y su sonido (moof + mdat)
 */
final class Fmp4 {
    static final int VIDEO = 90_000;                                 // la imagen cuenta el tiempo en 90 000 por segundo; el sonido, en sus muestras por segundo

    /** Una imagen o un pedazo de sonido. t: cuándo sale (en la unidad de su pista); d: cuándo hay que tenerla ya (dts). */
    static final class Muestra { byte[] datos; long t, d; int dura; boolean clave; Muestra(byte[] b, long t, boolean clave) { datos = b; this.t = t; d = t; this.clave = clave; } }

    /** La imagen: H.264 o H.265, con sus datos de siempre (sps, pps y, en H.265, vps), sin el 00 00 01 de delante. */
    static final class Video { boolean hevc; int ancho, alto; float pixel = 1; List<byte[]> vps = new ArrayList<>(), sps = new ArrayList<>(), pps = new ArrayList<>(); }
    /** El sonido: AAC. config: su AudioSpecificConfig; muestras: las que trae cada pedazo. */
    static final class Audio { int hz, canales, muestras = 1024; byte[] config; }

    private final Video v; private final Audio a;
    private int num;
    Fmp4(Video v, Audio a) { this.v = v; this.a = a; }

    // ------------------------------------------------------------------ cajas
    private static final class Caja {
        final ByteArrayOutputStream o = new ByteArrayOutputStream();
        Caja(String tipo) { n32(0); for (char c : tipo.toCharArray()) o.write(c); }
        Caja n8(int x) { o.write(x); return this; }
        Caja n16(int x) { return n8(x >> 8).n8(x); }
        Caja n32(long x) { return n16((int) (x >> 16)).n16((int) x); }
        Caja n64(long x) { return n32(x >> 32).n32(x); }
        Caja b(byte[] x) { o.write(x, 0, x.length); return this; }
        Caja ceros(int n) { for (int i = 0; i < n; i++) o.write(0); return this; }
        Caja c(byte[] otra) { return b(otra); }
        byte[] fin() { byte[] b = o.toByteArray(); int n = b.length; b[0] = (byte) (n >> 24); b[1] = (byte) (n >> 16); b[2] = (byte) (n >> 8); b[3] = (byte) n; return b; }
    }
    private static Caja c(String t) { return new Caja(t); }
    private static Caja llena(String t, int version, int marcas) { return c(t).n32((long) version << 24 | marcas); }
    private static Caja matriz(Caja x) { return x.n32(0x10000).ceros(12).n32(0x10000).ceros(12).n32(0x40000000); }

    /** segundos: lo que dura lo que queda (0: es un directo, no se sabe). */
    byte[] cabecera(double segundos) {
        long d = (long) (segundos * 1000);
        Caja moov = c("moov").c(matriz(llena("mvhd", 0, 0).n32(0).n32(0).n32(1000).n32(d).n32(0x10000).n16(0x100).ceros(10)).ceros(24).n32(3).fin());
        if (v != null) moov.c(pista(1, true)); if (a != null) moov.c(pista(2, false));
        Caja mvex = c("mvex"); if (d > 0) mvex.c(llena("mehd", 0, 0).n32(d).fin());
        for (int id = 1; id <= 2; id++) if (id == 1 ? v != null : a != null) mvex.c(llena("trex", 0, 0).n32(id).n32(1).n32(0).n32(0).n32(0).fin());
        byte[] tipo = c("ftyp").b(ascii("iso6")).n32(0).b(ascii("iso6cmfcmp41")).fin(), m = moov.c(mvex.fin()).fin();
        return pegar(tipo, m);
    }
    private byte[] pista(int id, boolean video) {
        byte[] tkhd = matriz(llena("tkhd", 0, 3).n32(0).n32(0).n32(id).n32(0).n32(0).ceros(8).n16(0).n16(0).n16(video ? 0 : 0x100).n16(0)).n32(video ? (long) Math.round(v.ancho * v.pixel) << 16 : 0).n32(video ? (long) v.alto << 16 : 0).fin();
        byte[] mdhd = llena("mdhd", 0, 0).n32(0).n32(0).n32(video ? VIDEO : a.hz).n32(0).n16(0x55c4).n16(0).fin();
        byte[] hdlr = llena("hdlr", 0, 0).n32(0).b(ascii(video ? "vide" : "soun")).ceros(12).b(ascii("Telon")).n8(0).fin();
        byte[] dinf = c("dinf").c(llena("dref", 0, 0).n32(1).c(llena("url ", 0, 1).fin()).fin()).fin();
        byte[] stbl = c("stbl").c(llena("stsd", 0, 0).n32(1).c(video ? imagen() : sonido()).fin()).c(llena("stts", 0, 0).n32(0).fin()).c(llena("stsc", 0, 0).n32(0).fin()).c(llena("stsz", 0, 0).n32(0).n32(0).fin()).c(llena("stco", 0, 0).n32(0).fin()).fin();
        byte[] minf = c("minf").c(video ? llena("vmhd", 0, 1).ceros(8).fin() : llena("smhd", 0, 0).ceros(4).fin()).c(dinf).c(stbl).fin();
        return c("trak").c(tkhd).c(c("mdia").c(mdhd).c(hdlr).c(minf).fin()).fin();
    }
    private byte[] imagen() {
        return c(v.hevc ? "hvc1" : "avc1").ceros(6).n16(1).ceros(16).n16(v.ancho).n16(v.alto).n32(0x480000).n32(0x480000).n32(0).n16(1).ceros(32).n16(0x18).n16(0xffff).c(v.hevc ? hvcC() : avcC())
                .c(c("pasp").n32(Math.round(v.pixel * 10_000)).n32(10_000).fin()).fin();        // (los canales antiguos tienen los puntos más anchos que altos)
    }
    private byte[] avcC() {
        byte[] s = v.sps.get(0);
        Caja x = c("avcC").n8(1).n8(s[1]).n8(s[2]).n8(s[3]).n8(0xff).n8(0xe0 | v.sps.size());
        for (byte[] n : v.sps) x.n16(n.length).b(n);
        x.n8(v.pps.size()); for (byte[] n : v.pps) x.n16(n.length).b(n);
        if ((s[1] & 0xff) == 100) x.n8(0xfd).n8(0xf8).n8(0xf8).n8(0);        // (perfil High: 4:2:0 de 8 bits)
        return x.fin();
    }
    private byte[] hvcC() {
        Hevc h = new Hevc(v.sps.get(0));
        Caja x = c("hvcC").n8(1).b(h.perfil).n16(0xf000).n8(0xfc).n8(0xfc | h.color).n8(0xf8 | h.bits).n8(0xf8 | h.bitsColor).n16(0).n8(h.capas << 3 | (h.anidadas ? 4 : 0) | 3).n8(3);
        int[] tipos = {32, 33, 34}; int i = 0;
        for (List<byte[]> l : new ArrayList<List<byte[]>>() {{ add(v.vps); add(v.sps); add(v.pps); }}) { x.n8(0x80 | tipos[i++]).n16(l.size()); for (byte[] n : l) x.n16(n.length).b(n); }
        return x.fin();
    }
    private byte[] sonido() {
        byte[] dsi = trozo(5, a.config), dec = trozo(4, pegar(new byte[]{0x40, 0x15, 0, 0, 0, 0, 2, 0x71, 0, 0, 2, 0x71, 0}, dsi)), es = trozo(3, pegar(new byte[]{0, 2, 0}, dec, trozo(6, new byte[]{2})));
        return c("mp4a").ceros(6).n16(1).ceros(8).n16(a.canales).n16(16).n32(0).n32((long) Math.min(a.hz, 65_535) << 16).c(llena("esds", 0, 0).b(es).fin()).fin();
    }
    private static byte[] trozo(int tipo, byte[] b) { return pegar(new byte[]{(byte) tipo, (byte) 0x80, (byte) 0x80, (byte) 0x80, (byte) b.length}, b); }

    /** Cómo se llaman, para la lista HLS y para la tele: «avc1.640028,mp4a.40.2». */
    String codecs() {
        String i = "", s = "";
        if (v != null && !v.hevc) { byte[] p = v.sps.get(0); i = String.format(Locale.ROOT, "avc1.%02x%02x%02x", p[1], p[2], p[3]); }
        else if (v != null) {
            byte[] p = new Hevc(v.sps.get(0)).perfil; int comp = 0; for (int k = 0; k < 32; k++) if ((p[1 + k / 8] >> (7 - k % 8) & 1) != 0) comp |= 1 << k;
            StringBuilder t = new StringBuilder("hvc1." + (p[0] & 31) + "." + Integer.toHexString(comp) + "." + ((p[0] & 32) != 0 ? "H" : "L") + (p[11] & 0xff));
            int fin = 10; while (fin >= 5 && p[fin] == 0) fin--; for (int k = 5; k <= fin; k++) t.append('.').append(Integer.toHexString(p[k] & 0xff)); i = t.toString();
        }
        if (a != null) s = "mp4a.40." + (a.config.length > 0 ? (a.config[0] & 0xff) >> 3 : 2);
        return i + (i.isEmpty() || s.isEmpty() ? "" : ",") + s;
    }

    // ------------------------------------------------------------------ fragmentos

    /** Imágenes (en orden de llegada, con su «d» puesta) y el sonido que les toca. */
    byte[] fragmento(List<Muestra> imagenes, List<Muestra> sonidos) {
        List<Muestra> vi = v == null ? new ArrayList<>() : imagenes, so = a == null ? new ArrayList<>() : sonidos;
        num++;
        int largoV = 0; for (Muestra m : vi) largoV += m.datos.length;
        // (el sitio de los datos se cuenta desde el principio del moof: se escribe una vez para saber lo que ocupa, y otra ya con él)
        int cab = moof(vi, so, 0, 0).length + 8;
        byte[] moof = moof(vi, so, cab, cab + largoV);
        int total = largoV; for (Muestra m : so) total += m.datos.length;
        byte[] r = new byte[moof.length + 8 + total]; System.arraycopy(moof, 0, r, 0, moof.length);
        int p = moof.length, n = total + 8; r[p] = (byte) (n >> 24); r[p + 1] = (byte) (n >> 16); r[p + 2] = (byte) (n >> 8); r[p + 3] = (byte) n; r[p + 4] = 'm'; r[p + 5] = 'd'; r[p + 6] = 'a'; r[p + 7] = 't'; p += 8;
        for (Muestra m : vi) { System.arraycopy(m.datos, 0, r, p, m.datos.length); p += m.datos.length; }
        for (Muestra m : so) { System.arraycopy(m.datos, 0, r, p, m.datos.length); p += m.datos.length; }
        return r;
    }
    private byte[] moof(List<Muestra> vi, List<Muestra> so, int sitioV, int sitioS) {
        Caja m = c("moof").c(llena("mfhd", 0, 0).n32(num).fin());
        if (!vi.isEmpty()) {
            Caja t = llena("trun", 1, 0xf01).n32(vi.size()).n32(sitioV);
            for (Muestra x : vi) t.n32(x.dura).n32(x.datos.length).n32(x.clave ? 0x02000000 : 0x01010000).n32(x.t - x.d);
            m.c(c("traf").c(llena("tfhd", 0, 0x20000).n32(1).fin()).c(llena("tfdt", 1, 0).n64(vi.get(0).d).fin()).c(t.fin()).fin());
        }
        if (!so.isEmpty()) {
            Caja t = llena("trun", 0, 0x301).n32(so.size()).n32(sitioS);
            for (Muestra x : so) t.n32(x.dura).n32(x.datos.length);
            m.c(c("traf").c(llena("tfhd", 0, 0x20020).n32(2).n32(0x02000000).fin()).c(llena("tfdt", 1, 0).n64(so.get(0).d).fin()).c(t.fin()).fin());
        }
        return m.fin();
    }

    // ------------------------------------------------------------------ las piezas de H.264 y H.265 («NAL»)

    /** Parte un trozo con 00 00 01 (o 00 00 00 01) delante de cada pieza. */
    static List<byte[]> piezas(byte[] b) {
        List<byte[]> l = new ArrayList<>(); int ini = -1, n = b.length;
        for (int i = 0; i + 2 < n; ) {
            if (b[i] == 0 && b[i + 1] == 0 && b[i + 2] == 1) { if (ini >= 0) meter(l, b, ini, i); ini = i + 3; i += 3; } else i++;
        }
        if (ini >= 0) meter(l, b, ini, n);
        return l;
    }
    private static void meter(List<byte[]> l, byte[] b, int ini, int fin) { while (fin > ini && b[fin - 1] == 0) fin--; if (fin > ini) l.add(java.util.Arrays.copyOfRange(b, ini, fin)); }
    static int tipo(byte[] nal, boolean hevc) { return hevc ? nal[0] >> 1 & 63 : nal[0] & 31; }

    /** Una imagen: de «00 00 01 pieza» a «largo pieza», sin las piezas que ya van en la cabecera ni los separadores. */
    static byte[] conLargos(byte[] b, boolean hevc) {
        List<byte[]> l = piezas(b); int n = 0;
        l.removeIf(x -> { int t = tipo(x, hevc); return hevc ? t == 35 || t >= 32 && t <= 34 : t == 9 || t == 7 || t == 8; });
        for (byte[] x : l) n += x.length + 4;
        byte[] r = new byte[n]; int p = 0;
        for (byte[] x : l) { r[p] = (byte) (x.length >> 24); r[p + 1] = (byte) (x.length >> 16); r[p + 2] = (byte) (x.length >> 8); r[p + 3] = (byte) x.length; System.arraycopy(x, 0, r, p + 4, x.length); p += 4 + x.length; }
        return r;
    }

    /** Lo que hace falta saber de un H.265, leído de su sps. */
    static final class Hevc {
        final byte[] perfil = new byte[12]; int color = 1, bits, bitsColor, capas; boolean anidadas;
        private final byte[] b; private int p;
        Hevc(byte[] sps) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();           // sin los 03 que se meten para que no parezca un 00 00 01
            for (int i = 0; i < sps.length; i++) if (!(i > 1 && sps[i] == 3 && sps[i - 1] == 0 && sps[i - 2] == 0)) o.write(sps[i]);
            b = o.toByteArray(); p = 16 + 4;
            int sub = leer(3); capas = sub + 1; anidadas = leer(1) == 1;
            for (int i = 0; i < 12; i++) perfil[i] = (byte) leer(8);
            int[] hay = new int[8]; for (int i = 0; i < sub; i++) hay[i] = leer(2);
            if (sub > 0) for (int i = sub; i < 8; i++) leer(2);
            for (int i = 0; i < sub; i++) p += ((hay[i] & 2) != 0 ? 88 : 0) + ((hay[i] & 1) != 0 ? 8 : 0);
            golomb(); color = golomb(); if (color == 3) leer(1);
            golomb(); golomb(); if (leer(1) == 1) for (int i = 0; i < 4; i++) golomb();
            bits = golomb(); bitsColor = golomb();
        }
        private int leer(int n) { int r = 0; for (int i = 0; i < n; i++, p++) r = r << 1 | (p / 8 < b.length ? b[p / 8] >> (7 - p % 8) & 1 : 0); return r; }
        private int golomb() { int n = 0; while (n < 31 && p / 8 < b.length && leer(1) == 0) n++; return (1 << n) - 1 + leer(n); }
    }

    private static byte[] ascii(String t) { return t.getBytes(java.nio.charset.StandardCharsets.US_ASCII); }
    static byte[] pegar(byte[]... l) { return Cifra.pegar(l); }
}

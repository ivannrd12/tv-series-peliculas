package es.ivan.tvsp;

import java.io.ByteArrayOutputStream;
import java.util.List;

/**
 * Escribe un trozo en el formato de la tele de siempre (.ts, H.264 y AAC). Lo normal es Fmp4; este es para los canales que nunca mandan una imagen «de empezar»
 * como es debido, que en fMP4 no arrancan en todas las teles, y para probar otra cosa si la tele no ha podido con el otro.
 */
final class Ts {
    private static final int PMT = 0x1000, VIDEO = 0x100, AUDIO = 0x101;
    private static final long BASE = 90_000;                         // (que nada quede antes de cero)
    private final Fmp4.Video v; private final Fmp4.Audio a;
    private int cPat, cPmt, cV, cA;                                  // cada flujo lleva sus paquetes numerados del 0 al 15
    private ByteArrayOutputStream o;
    Ts(Fmp4.Video v, Fmp4.Audio a) { this.v = v; this.a = a; }

    byte[] fragmento(List<Fmp4.Muestra> imagenes, List<Fmp4.Muestra> sonidos) {
        o = new ByteArrayOutputStream(1 << 20);
        tabla(0, new byte[]{0, (byte) 0xb0, 13, 0, 1, (byte) 0xc1, 0, 0, 0, 1, (byte) (0xe0 | PMT >> 8), (byte) PMT}, cPat++);
        boolean s = a != null, i = v != null; int reloj = i ? VIDEO : AUDIO;
        ByteArrayOutputStream p = new ByteArrayOutputStream();
        for (int x : new int[]{2, 0xb0, 13 + (i ? 5 : 0) + (s ? 5 : 0), 0, 1, 0xc1, 0, 0, 0xe0 | reloj >> 8, reloj & 0xff, 0xf0, 0}) p.write(x);
        if (i) for (int x : new int[]{0x1b, 0xe0 | VIDEO >> 8, VIDEO & 0xff, 0xf0, 0}) p.write(x);
        if (s) for (int x : new int[]{0x0f, 0xe0 | AUDIO >> 8, AUDIO & 0xff, 0xf0, 0}) p.write(x);
        tabla(PMT, p.toByteArray(), cPmt++);
        int k = 0;
        for (Fmp4.Muestra m : imagenes) {
            while (s && k < sonidos.size() && sonidos.get(k).t * 90_000 / a.hz <= m.d) k = sonido(sonidos, k);
            imagen(m);
        }
        while (s && k < sonidos.size()) k = sonido(sonidos, k);
        return o.toByteArray();
    }
    private void imagen(Fmp4.Muestra m) {
        ByteArrayOutputStream e = new ByteArrayOutputStream(m.datos.length + 200);
        poner(e, new byte[]{0, 0, 0, 1, 9, (byte) 0xf0});
        if (m.clave) { for (byte[] n : v.sps) { poner(e, UNO); poner(e, n); } for (byte[] n : v.pps) { poner(e, UNO); poner(e, n); } }
        for (int i = 0; i + 4 <= m.datos.length; ) {                 // de «largo pieza» a «00 00 00 01 pieza»
            int n = (m.datos[i] & 0xff) << 24 | (m.datos[i + 1] & 0xff) << 16 | (m.datos[i + 2] & 0xff) << 8 | m.datos[i + 3] & 0xff;
            poner(e, UNO); e.write(m.datos, i + 4, n); i += 4 + n;
        }
        cV = paquetes(VIDEO, pes(0xe0, m.t + BASE, m.d + BASE, e.toByteArray()), cV, m.d + BASE - 9000, m.clave);
    }
    /** Varios pedazos juntos (cada uno es muy pequeño). */
    private int sonido(List<Fmp4.Muestra> l, int k) {
        ByteArrayOutputStream e = new ByteArrayOutputStream(); long t = l.get(k).t * 90_000 / a.hz + BASE, sig = l.get(k).t;
        for (int j = 0; j < 6 && k < l.size() && l.get(k).t == sig; j++, k++) { byte[] b = l.get(k).datos; poner(e, adts(a, b.length)); poner(e, b); sig += a.muestras; }
        cA = paquetes(AUDIO, pes(0xc0, t, t, e.toByteArray()), cA, v == null ? t - 9000 : -1, true);
        return k;
    }
    private static final byte[] UNO = {0, 0, 0, 1};
    private static void poner(ByteArrayOutputStream e, byte[] b) { e.write(b, 0, b.length); }

    static byte[] adts(Fmp4.Audio a, int n) {
        int hz = (a.config[0] & 7) << 1 | (a.config[1] & 0xff) >> 7, canales = (a.config[1] & 0x7f) >> 3, tipo = (a.config[0] & 0xff) >> 3;
        if (tipo == 5 || tipo == 29) tipo = 2;                       // (la parte de alta calidad se la encuentra sola quien lo lee)
        n += 7;
        return new byte[]{(byte) 0xff, (byte) 0xf1, (byte) (tipo - 1 << 6 | hz << 2 | canales >> 2), (byte) ((canales & 3) << 6 | n >> 11), (byte) (n >> 3), (byte) ((n & 7) << 5 | 0x1f), (byte) 0xfc};
    }
    private static byte[] pes(int quien, long t, long d, byte[] datos) {
        boolean dos = t != d; int cab = dos ? 10 : 5, largo = datos.length + 3 + cab;
        ByteArrayOutputStream e = new ByteArrayOutputStream(datos.length + 20);
        for (int x : new int[]{0, 0, 1, quien, quien == 0xe0 || largo > 65535 ? 0 : largo >> 8, quien == 0xe0 || largo > 65535 ? 0 : largo & 0xff, 0x84, dos ? 0xc0 : 0x80, cab}) e.write(x);
        hora(e, dos ? 3 : 2, t); if (dos) hora(e, 1, d);
        poner(e, datos);
        return e.toByteArray();
    }
    private static void hora(ByteArrayOutputStream e, int marca, long t) { e.write(marca << 4 | (int) (t >> 29 & 14) | 1); e.write((int) (t >> 22)); e.write((int) (t >> 14) | 1); e.write((int) (t >> 7)); e.write((int) (t << 1) | 1); }

    /** En paquetes de 188 bytes. reloj: el que lleva el primero (-1: ninguno). */
    private int paquetes(int pid, byte[] b, int cuenta, long reloj, boolean clave) {
        for (int p = 0; p < b.length; ) {
            boolean primero = p == 0; int extra = primero && reloj >= 0 ? 8 : primero && clave ? 2 : 0;
            int cabe = 184 - extra, n = Math.min(cabe, b.length - p), sobra = cabe - n;
            if (sobra > 0 && extra == 0) extra = sobra; else extra += sobra;             // el último se rellena
            o.write(0x47); o.write((primero ? 0x40 : 0) | pid >> 8); o.write(pid); o.write((extra > 0 ? 0x30 : 0x10) | cuenta++ & 15);
            if (extra > 0) {
                o.write(extra - 1);
                if (extra > 1) {
                    boolean r = primero && reloj >= 0; int puesto = 2;
                    o.write((primero && clave ? 0x40 : 0) | (r ? 0x10 : 0));
                    if (r) { o.write((int) (reloj >> 25)); o.write((int) (reloj >> 17)); o.write((int) (reloj >> 9)); o.write((int) (reloj >> 1)); o.write((int) (reloj & 1) << 7 | 0x7e); o.write(0); puesto = 8; }
                    for (; puesto < extra; puesto++) o.write(0xff);
                }
            }
            o.write(b, p, n); p += n;
        }
        return cuenta;
    }
    private void tabla(int pid, byte[] t, int cuenta) {
        int crc = -1;
        for (byte x : t) { crc ^= (x & 0xff) << 24; for (int i = 0; i < 8; i++) crc = crc < 0 ? crc << 1 ^ 0x04c11db7 : crc << 1; }
        o.write(0x47); o.write(0x40 | pid >> 8); o.write(pid); o.write(0x10 | cuenta & 15); o.write(0);
        o.write(t, 0, t.length); o.write(crc >> 24); o.write(crc >> 16); o.write(crc >> 8); o.write(crc);
        for (int i = 5 + t.length + 4; i < 188; i++) o.write(0xff);
    }
}

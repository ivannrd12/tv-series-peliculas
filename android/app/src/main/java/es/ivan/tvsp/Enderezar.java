package es.ivan.tvsp;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Muchos canales (y algunas películas) nunca mandan una imagen IDR, la que en H.264 dice «se puede empezar aquí»: mandan otra que está igual de entera, pero sin decirlo.
 * Las teles la entienden en su antena; los reproductores de una página web, que es lo que llevan por dentro las teles con Google Cast, se niegan a empezar.
 *
 * Aquí se cambia lo que dice la cabecera de esa primera imagen, y el número y el orden de las siguientes para que casen con ella. Los puntos no se tocan.
 * Solo hace falta donde la tele empieza (o salta): por eso no se hace al preparar los trozos, sino al dárselos (Emision.java).
 */
final class Enderezar {
    private int bitsNum, tipoPoc, bitsPoc, color = 1; private boolean deltaCero, soloCuadros, planos, vale;
    private static final class Pps { boolean cabac, ordenAbajo, pesosP, repetidas, filtro; int pesosB, refs0, refs1; }
    private final Pps[] pps = new Pps[256];
    private boolean activo; private int num0, poc0;
    private int va, ultimo;                                          // cuántas imágenes de las que sirven de referencia van desde la primera, y el número de la última
    private int quitadas;                                            // cuántas de esas se han quitado (las que se ven antes que la primera)

    Enderezar(Fmp4.Video v) {
        try { leerSps(new Bits(sin03(v.sps.get(0)))); for (byte[] p : v.pps) leerPps(new Bits(sin03(p))); vale = !v.hevc; } catch (RuntimeException raro) { vale = false; }
    }

    /** ¿Lleva una imagen IDR? */
    static boolean esIdr(byte[] muestra) { int[] p = {0}; for (int n; (n = pieza(muestra, p)) > 0; p[0] += n) { int t = muestra[p[0]] & 31; if (t == 5) return true; if (t == 1) return false; } return false; }

    /**
     * Las imágenes de un trozo, listas para dárselas a la tele. empieza: es el primero que pide, o ha saltado. Si no, sigue como el anterior.
     * Al empezar se quitan las que van detrás de la primera pero se ven antes: necesitan otras que la tele no tiene.
     */
    List<Fmp4.Muestra> pasar(List<Fmp4.Muestra> l, boolean empieza) {
        if (!vale || l.isEmpty()) return l;
        List<Fmp4.Muestra> r = new ArrayList<>(l.size());
        try {
            if (empieza) {
                activo = false; Trozo p = primera(l.get(0).datos);
                if (p == null || p.tipo % 5 != 2) return l;          // (no está entera: no hay nada que hacer)
                num0 = ultimo = p.num; poc0 = p.poc; va = quitadas = 0; activo = true;
            }
            if (!activo) return l;
            long t0 = l.get(0).t; boolean primera = empieza, quitando = empieza;
            for (Fmp4.Muestra m : l) {
                if (quitando && !primera) { if (m.t < t0) { Trozo x = primera(m.datos); if (x != null && x.ref) quitadas = Math.max(quitadas, x.num - num0 & (1 << bitsNum) - 1); continue; } quitando = false; }
                Fmp4.Muestra n = new Fmp4.Muestra(activo ? cambiar(m.datos, primera) : m.datos, m.t, m.clave); n.d = m.d; n.dura = m.dura; r.add(n); primera = false;
            }
            if (r.size() < l.size()) for (int i = 0; i + 1 < r.size(); i++) r.get(i).dura = (int) Math.max(1, r.get(i + 1).d - r.get(i).d);
            return r;
        } catch (RuntimeException raro) { activo = false; return l; }
    }

    // ------------------------------------------------------------------ una imagen

    /** Lo primero de la cabecera de un trozo de imagen. */
    private static final class Trozo { int tipo, num, poc = -1; boolean campo, abajo, ref; }

    private Trozo primera(byte[] b) { int[] p = {0}; for (int n; (n = pieza(b, p)) > 0; p[0] += n) if ((b[p[0]] & 31) == 1) return leer(sin03(Arrays.copyOfRange(b, p[0], p[0] + Math.min(n, 64)))); return null; }
    private Trozo leer(byte[] y) {
        Bits b = new Bits(y); Trozo s = new Trozo(); s.ref = (y[0] >> 5 & 3) != 0; b.p = 8;
        b.ue(); s.tipo = b.ue(); Pps q = pps(b.ue()); if (planos) b.u(2);
        s.num = b.u(bitsNum); if (!soloCuadros && (s.campo = b.u(1) == 1)) s.abajo = b.u(1) == 1;
        if (tipoPoc == 0) s.poc = b.u(bitsPoc);
        return s;
    }
    private Pps pps(int n) { if (n > 255 || pps[n] == null) throw new IllegalStateException("pps"); return pps[n]; }

    private byte[] cambiar(byte[] b, boolean primera) {
        ByteArrayOutputStream o = new ByteArrayOutputStream(b.length + 32); int[] p = {0}; Boolean abajo = null; boolean deCero = false;
        for (int n; (n = pieza(b, p)) > 0; p[0] += n) {
            byte[] x = Arrays.copyOfRange(b, p[0], p[0] + n); int t = x[0] & 31;
            if (t == 5) activo = false;                              // (ha llegado una de verdad: desde aquí ya no hay nada que cambiar)
            if (t == 1 && activo) {
                byte[] y = sin03(x); Trozo s = leer(y); if (abajo == null) abajo = s.abajo;
                va += s.num - ultimo & (1 << bitsNum) - 1; ultimo = s.num;
                x = con03(escribir(y, primera && s.abajo == abajo)); deCero |= otraCuenta;                              // (en los canales entrelazados una imagen son dos mitades: solo la primera es de empezar)
            }
            o.write(x.length >> 24); o.write(x.length >> 16); o.write(x.length >> 8); o.write(x.length); o.write(x, 0, x.length);
        }
        if (deCero) activo = false;
        return o.toByteArray();
    }
    private boolean otraCuenta;                                      // (esta imagen dice «desde aquí se cuenta de cero»: las siguientes ya casan)

    /** El número nuevo de la imagen que iba la «u» desde la primera; -1: la tele no la tiene (es de antes, o se ha quitado). */
    private int nuevo(int u) { return u == 0 ? 0 : u <= quitadas ? -1 : u - quitadas; }

    /**
     * Copia un trozo cambiando su cabecera: el número y el orden, y lo que dice de otras imágenes (cuántas hacia atrás están, y cuáles ya no hacen falta).
     * de: es la de empezar, y se escribe como una IDR.
     */
    private byte[] escribir(byte[] y, boolean de) {
        Bits b = new Bits(y); Pone o = new Pone(y.length + 16); otraCuenta = false;
        int ref = y[0] >> 5 & 3; if (de && ref == 0) throw new IllegalStateException("no se guarda");
        o.u(8, de ? y[0] & 0xe0 | 5 : y[0] & 0xff); b.p = 8;
        o.ue(b.ue()); int tipo = b.ue(); o.ue(tipo); tipo %= 5; int cual = b.ue(); o.ue(cual); Pps q = pps(cual);
        if (tipo > 2 || de && tipo != 2) throw new IllegalStateException("tipo");
        boolean entera = tipo == 2, bi = tipo == 1, campo = false; if (planos) o.u(2, b.u(2));
        int mio = nuevo(va); if (mio < 0) throw new IllegalStateException("quitada");
        b.u(bitsNum); o.u(bitsNum, mio & (1 << bitsNum) - 1);
        if (!soloCuadros) { campo = b.u(1) == 1; o.u(1, campo ? 1 : 0); if (campo) o.u(1, b.u(1)); }
        if (de) o.ue(0);                                             // idr_pic_id
        if (tipoPoc == 0) { o.u(bitsPoc, b.u(bitsPoc) - poc0 & (1 << bitsPoc) - 1); if (q.ordenAbajo && !campo) o.se(b.se()); }
        else if (tipoPoc == 1 && !deltaCero) { o.se(b.se()); if (q.ordenAbajo && !campo) o.se(b.se()); }
        if (q.repetidas) o.ue(b.ue());
        if (bi) o.u(1, b.u(1));
        int n0 = q.refs0, n1 = q.refs1;
        if (!entera) {
            int otras = b.u(1); o.u(1, otras); if (otras == 1) { o.ue((n0 = b.ue() + 1) - 1); if (bi) o.ue((n1 = b.ue() + 1) - 1); }
            for (int l = 0; l < (bi ? 2 : 1); l++) {                 // las referencias, en otro orden
                int hay = b.u(1); o.u(1, hay); if (hay == 0) continue;
                int viejo = yo(va, campo), nuevo = yo(mio, campo);
                for (int k; ; ) {
                    k = b.ue(); if (k == 3) { o.ue(3); break; } if (k > 3) throw new IllegalStateException("orden"); int v = b.ue(); if (k == 2) { o.ue(2); o.ue(v); continue; }
                    viejo += k == 0 ? -v - 1 : v + 1; int a = traducir(viejo, campo); if (a == Integer.MIN_VALUE || a == nuevo) a = nuevo + (k == 0 ? -v - 1 : v + 1);
                    o.ue(a < nuevo ? 0 : 1); o.ue(Math.abs(a - nuevo) - 1); nuevo = a;
                }
            }
            if (q.pesosP && !bi || q.pesosB == 1 && bi) {
                boolean c = color != 0 && !planos; o.ue(b.ue()); if (c) o.ue(b.ue());
                for (int l = 0; l < (bi ? 2 : 1); l++) for (int i = 0; i < (l == 0 ? n0 : n1); i++) { int h = b.u(1); o.u(1, h); if (h == 1) { o.se(b.se()); o.se(b.se()); } if (c) { h = b.u(1); o.u(1, h); if (h == 1) for (int k = 0; k < 4; k++) o.se(b.se()); } }
            }
        }
        if (ref != 0) {                                              // qué imágenes dejan de hacer falta
            int lista = b.u(1); o.u(de ? 2 : 1, de ? 0 : lista);
            if (lista == 1) for (int k; ; ) {
                k = b.ue(); if (k > 6) throw new IllegalStateException("marcas"); if (k == 0) { if (!de) o.ue(0); break; } if (k == 5) otraCuenta = true;
                int v = k == 1 || k == 3 ? b.ue() : -1, w = k == 2 || k == 3 || k == 4 || k == 6 ? b.ue() : -1; if (de) continue;
                if (v >= 0) { int a = traducir(yo(va, campo) - v - 1, campo); if (a == Integer.MIN_VALUE) continue; v = yo(mio, campo) - a - 1; }                // (la tele no la tiene: no hay nada que quitar)
                o.ue(k); if (v >= 0) o.ue(v); if (w >= 0) o.ue(w);
            }
        }
        if (q.cabac && !entera) o.ue(b.ue());
        o.se(b.se()); if (q.filtro) { int f = b.ue(); o.ue(f); if (f != 1) { o.se(b.se()); o.se(b.se()); } }
        // lo demás son los puntos: tal cual
        if (q.cabac) { while (o.n % 8 != 0) o.bit(1); int i = (b.p + 7) / 8; o.bytes(y, i, y.length - i); }
        else { int fin = y.length * 8 - 1; while (fin > b.p && (y[fin / 8] >> 7 - fin % 8 & 1) == 0) fin--; o.copiar(y, b.p, fin + 1); while (o.n % 8 != 0) o.bit(0); }
        return o.fin();
    }
    /** Cómo se nombra una imagen al hablar de ella: su número, o si se va por mitades, el doble (y uno más, la mitad del mismo lado). */
    private static int yo(int num, boolean campo) { return campo ? num * 2 + 1 : num; }
    private int traducir(int viejo, boolean campo) { int u = campo ? viejo >> 1 : viejo; if (u < 0 || u > va) return Integer.MIN_VALUE; int a = nuevo(u); return a < 0 ? Integer.MIN_VALUE : campo ? a * 2 + (viejo & 1) : a; }

    // ------------------------------------------------------------------ lo que dice el canal de sí mismo

    private void leerSps(Bits b) {
        b.p = 8; int perfil = b.u(8); b.u(16); b.ue();
        if (perfil == 100 || perfil == 110 || perfil == 122 || perfil == 244 || perfil == 44 || perfil == 83 || perfil == 86 || perfil == 118 || perfil == 128) {
            color = b.ue(); if (color == 3) planos = b.u(1) == 1;
            b.ue(); b.ue(); b.u(1);
            if (b.u(1) == 1) for (int i = 0; i < (color == 3 ? 12 : 8); i++) if (b.u(1) == 1) for (int k = 0, va = 8, sig = 8; k < (i < 6 ? 16 : 64); k++) { if (sig != 0) sig = va + b.se() + 256 & 255; if (sig != 0) va = sig; }
        }
        bitsNum = b.ue() + 4; tipoPoc = b.ue();
        if (tipoPoc == 0) bitsPoc = b.ue() + 4;
        else if (tipoPoc == 1) { deltaCero = b.u(1) == 1; b.se(); b.se(); for (int n = b.ue(); n > 0; n--) b.se(); }
        b.ue(); b.u(1); b.ue(); b.ue(); soloCuadros = b.u(1) == 1;
        if (bitsNum > 16 || bitsPoc > 16) throw new IllegalStateException("sps");
    }
    private void leerPps(Bits b) {
        b.p = 8; int n = b.ue(); b.ue(); Pps q = new Pps(); q.cabac = b.u(1) == 1; q.ordenAbajo = b.u(1) == 1;
        if (b.ue() > 0) return;                                      // (varios grupos de trozos: nadie lo usa)
        q.refs0 = b.ue() + 1; q.refs1 = b.ue() + 1; q.pesosP = b.u(1) == 1; q.pesosB = b.u(2); b.se(); b.se(); b.se(); q.filtro = b.u(1) == 1; b.u(1); q.repetidas = b.u(1) == 1; pps[n] = q;
    }

    // ------------------------------------------------------------------ bits

    /** La siguiente pieza de «largo pieza largo pieza…»: deja p en su principio y devuelve lo que ocupa (0: no hay más). */
    private static int pieza(byte[] b, int[] p) { int i = p[0]; if (i + 5 > b.length) return 0; p[0] = i + 4; int n = (b[i] & 0xff) << 24 | (b[i + 1] & 0xff) << 16 | (b[i + 2] & 0xff) << 8 | b[i + 3] & 0xff; return n <= 0 || p[0] + n > b.length ? 0 : n; }
    static byte[] sin03(byte[] x) { byte[] r = new byte[x.length]; int n = 0, ceros = 0; for (byte c : x) { if (ceros >= 2 && c == 3) { ceros = 0; continue; } r[n++] = c; ceros = c == 0 ? ceros + 1 : 0; } return n == x.length ? r : Arrays.copyOf(r, n); }
    static byte[] con03(byte[] x) {
        byte[] r = new byte[x.length + x.length / 2 + 4]; int n = 0, ceros = 0;
        for (byte c : x) { if (ceros >= 2 && (c & 0xff) <= 3) { r[n++] = 3; ceros = 0; } r[n++] = c; ceros = c == 0 ? ceros + 1 : 0; }
        if (n > 0 && r[n - 1] == 0) r[n++] = 3;
        return Arrays.copyOf(r, n);
    }
    private static final class Bits {
        final byte[] b; int p; Bits(byte[] b) { this.b = b; }
        int u(int n) { int r = 0; for (int i = 0; i < n; i++, p++) r = r << 1 | b[p / 8] >> 7 - p % 8 & 1; return r; }
        int ue() { int n = 0; while (u(1) == 0) if (++n > 31) throw new IllegalStateException("bits"); return n == 0 ? 0 : (1 << n) - 1 + u(n); }
        int se() { int x = ue(); return (x & 1) != 0 ? (x + 1) / 2 : -(x / 2); }
    }
    private static final class Pone {
        byte[] b; int n; Pone(int cabe) { b = new byte[cabe]; }
        void bit(int x) { if (n / 8 >= b.length) b = Arrays.copyOf(b, b.length * 2); if (x != 0) b[n / 8] |= (byte) (1 << 7 - n % 8); n++; }
        void u(int cuantos, int v) { for (int i = cuantos - 1; i >= 0; i--) bit(v >> i & 1); }
        void ue(int v) { int k = 31 - Integer.numberOfLeadingZeros(v + 1); u(k, 0); u(k + 1, v + 1); }
        void se(int v) { ue(v > 0 ? 2 * v - 1 : -2 * v); }
        void copiar(byte[] de, int desde, int hasta) {
            while (desde < hasta && n % 8 != 0) { bit(de[desde / 8] >> 7 - desde % 8 & 1); desde++; }
            int s = desde % 8, i = desde / 8; if (b.length < n / 8 + (hasta - desde) / 8 + 2) b = Arrays.copyOf(b, n / 8 + (hasta - desde) / 8 + 64);
            for (; hasta - desde >= 16; desde += 8, i++, n += 8) b[n / 8] = (byte) ((de[i] & 0xff) << s | (de[i + 1] & 0xff) >> 8 - s);
            for (; desde < hasta; desde++) bit(de[desde / 8] >> 7 - desde % 8 & 1);
        }
        void bytes(byte[] de, int desde, int cuantos) { int i = n / 8; b = Arrays.copyOf(b, i + cuantos); System.arraycopy(de, desde, b, i, cuantos); n += cuantos * 8; }
        byte[] fin() { return Arrays.copyOf(b, (n + 7) / 8); }
    }
}

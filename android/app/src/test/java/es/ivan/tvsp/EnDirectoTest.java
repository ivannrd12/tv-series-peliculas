package es.ivan.tvsp;

import static org.junit.Assert.*;
import org.junit.Test;

public class EnDirectoTest {
    @Test public void elRetrasoNormalNoParpadea() {
        EnDirecto d = new EnDirecto(); d.alDirecto();
        long t = 1_000_000;
        for (int i = 0; i < 600; i++) assertFalse(d.mirar(6_000 + (i % 7) * 2_500, t += 500));      // de 6 a 21 s, subiendo y bajando
    }
    @Test public void unTironSueltoNoCuentaPeroQuedarseLejosSi() {
        EnDirecto d = new EnDirecto(); d.alDirecto();
        assertFalse(d.mirar(50_000, 1_000)); assertFalse(d.mirar(9_000, 3_000)); assertFalse(d.mirar(50_000, 9_000));
        assertFalse(d.mirar(50_000, 13_000)); assertTrue(d.mirar(50_000, 14_100));
    }
    @Test public void loQueSeEligeManda() {
        EnDirecto d = new EnDirecto(); d.alDirecto();
        d.alPasado(); assertTrue(d.mirar(7_000, 1_000)); assertTrue(d.mirar(3_000, 1_500));             // atrás, aunque sea poco: no vuelve solo
        d.alDirecto(); assertFalse(d.mirar(15_000, 2_000));
    }
    @Test public void pausarUnMomentoNoEsQuedarseAtras() {
        EnDirecto d = new EnDirecto(); d.alDirecto();
        d.pausa(1_000); d.sigue(5_000); assertFalse(d.mirar(11_000, 5_500));
        d.pausa(10_000); d.sigue(18_000); assertTrue(d.mirar(17_000, 18_500));
    }
}

package es.ivan.tvsp;

import org.json.JSONObject;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECFieldFp;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.List;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Las cuentas de «los aparatos de casa»: conectar dos con un número de 6 cifras y cifrar todo lo que se dicen.
 * Lo mismo, y explicado, en escritorio/nativo/cifra.js. Las dos dan los resultados de pruebas/datos/cifra.json.
 */
final class Cifra {
    private Cifra() { }
    private static final SecureRandom AZAR = new SecureRandom();

    static byte[] utf(String t) { return t.getBytes(StandardCharsets.UTF_8); }
    static String hex(byte[] b) { StringBuilder s = new StringBuilder(b.length * 2); for (byte x : b) s.append(Character.forDigit(x >> 4 & 15, 16)).append(Character.forDigit(x & 15, 16)); return s.toString(); }
    static byte[] bytes(String h) {
        if (h == null || h.length() % 2 != 0) throw new IllegalArgumentException("hex");
        byte[] b = new byte[h.length() / 2];
        for (int i = 0; i < b.length; i++) { int x = Character.digit(h.charAt(2 * i), 16), y = Character.digit(h.charAt(2 * i + 1), 16); if (x < 0 || y < 0) throw new IllegalArgumentException("hex"); b[i] = (byte) (x << 4 | y); }
        return b;
    }
    static String azar(int n) { byte[] b = new byte[n]; AZAR.nextBytes(b); return hex(b); }
    /** Seis cifras. */
    static String numero() { return String.format(java.util.Locale.ROOT, "%06d", AZAR.nextInt(1_000_000)); }

    static byte[] hmac(byte[] clave, byte[] texto) {
        try { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(clave, "HmacSHA256")); return m.doFinal(texto); } catch (Exception e) { throw new IllegalStateException(e); }
    }
    static byte[] sha256(byte[] b) { try { return MessageDigest.getInstance("SHA-256").digest(b); } catch (Exception e) { throw new IllegalStateException(e); } }
    /** HKDF‑SHA256 a 32 bytes. */
    static byte[] hkdf(byte[] secreto, byte[] sal, String info) { return hmac(hmac(sal.length > 0 ? sal : new byte[32], secreto), pegar(utf(info), new byte[]{1})); }
    static byte[] pegar(byte[]... l) { int n = 0; for (byte[] b : l) n += b.length; ByteBuffer r = ByteBuffer.allocate(n); for (byte[] b : l) r.put(b); return r.array(); }
    static boolean iguales(String a, String b) { return a != null && b != null && MessageDigest.isEqual(utf(a), utf(b)); }

    // ------------------------------------------------------------------ conectar
    static KeyPair par() throws Exception { KeyPairGenerator g = KeyPairGenerator.getInstance("EC"); g.initialize(new ECGenParameterSpec("secp256r1"), AZAR); return g.generateKeyPair(); }
    static String publica(KeyPair p) { return hex(p.getPublic().getEncoded()); }
    private static final BigInteger P = new BigInteger("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff", 16), B = new BigInteger("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b", 16);
    static byte[] secreto(PrivateKey mia, String publica) throws Exception {
        ECPublicKey k = (ECPublicKey) KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(bytes(publica)));
        // (que sea un punto de esta curva de verdad: con uno inventado se podría ir sacando la clave)
        BigInteger x = k.getW().getAffineX(), y = k.getW().getAffineY();
        if (!(k.getParams().getCurve().getField() instanceof ECFieldFp) || !((ECFieldFp) k.getParams().getCurve().getField()).getP().equals(P)
                || !y.multiply(y).mod(P).equals(x.pow(3).subtract(x.multiply(BigInteger.valueOf(3))).add(B).mod(P))) throw new Exception("clave rara");
        KeyAgreement a = KeyAgreement.getInstance("ECDH"); a.init(mia); a.doPhase(k, true);
        return a.generateSecret();
    }
    static String sobre(String n, String quien, int i, char cifra, String pubC, String pubS) { return hex(hmac(bytes(n), utf("telon1|" + quien + "|" + i + "|" + cifra + "|" + pubC + "|" + pubS))); }
    static String deEnlace(byte[] compartido, List<String> azares, String idC, String idS, String pubC, String pubS) {
        StringBuilder t = new StringBuilder(); for (String a : azares) t.append(a);
        return hex(hkdf(compartido, sha256(utf(t.toString())), "telon1 enlace|" + idC + "|" + idS + "|" + pubC + "|" + pubS));
    }
    static String confirmo(String clave, String quien) { return hex(hmac(bytes(clave), utf("telon1 confirmo|" + quien))); }
    static String presentar(String claveSY, String idS, String idX, String idY) { return hex(hkdf(bytes(claveSY), new byte[0], "telon1 presentar|" + idS + "|" + idX + "|" + idY)); }

    // ------------------------------------------------------------------ hablar
    static String llamo(String clave, String idC, String idS, String a) { return hex(hmac(bytes(clave), utf("telon1 llamo|" + idC + "|" + idS + "|" + a))); }
    static byte[] sesion(String clave, String a, String b, String idC, String idS, String sid, String sentido) { return hkdf(bytes(clave), utf(a + b), "telon1 sesion|" + idC + "|" + idS + "|" + sid + "|" + sentido); }
    private static Cipher gcm(int modo, byte[] clave, long n, String sid) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(modo, new SecretKeySpec(clave, "AES"), new GCMParameterSpec(128, ByteBuffer.allocate(12).putInt(0).putLong(n).array()));
        c.updateAAD(utf(sid));
        return c;
    }
    static byte[] cerrar(byte[] clave, long n, String sid, byte[] claro) throws Exception { return pegar(ByteBuffer.allocate(8).putLong(n).array(), gcm(Cipher.ENCRYPT_MODE, clave, n, sid).doFinal(claro)); }
    static long numeroDe(byte[] b) throws Exception { if (b.length < 24) throw new Exception("corto"); return ByteBuffer.wrap(b).getLong(); }
    /** Si alguien lo ha tocado, o no es para nosotros, falla. */
    static byte[] abrir(byte[] clave, String sid, byte[] b) throws Exception { return gcm(Cipher.DECRYPT_MODE, clave, numeroDe(b), sid).doFinal(b, 8, b.length - 8); }

    /** Lo que va dentro: una línea con los datos y, detrás, el contenido tal cual. */
    static byte[] juntar(JSONObject cabecera, byte[] cuerpo) { return pegar(utf(cabecera + "\n"), cuerpo == null ? new byte[0] : cuerpo); }
    static final class Partes {
        final JSONObject cabecera; final byte[] cuerpo;
        Partes(byte[] b) throws Exception { int i = 0; while (i < b.length && b[i] != '\n') i++; cabecera = new JSONObject(new String(b, 0, i, StandardCharsets.UTF_8)); cuerpo = java.util.Arrays.copyOfRange(b, Math.min(b.length, i + 1), b.length); }
    }

    // ------------------------------------------------------------------ la lista, desde el navegador de un móvil sin Telón (web/subir.html)
    private static final String LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    static String claveCorta() { StringBuilder s = new StringBuilder(); for (int i = 0; i < 10; i++) s.append(LETRAS.charAt(AZAR.nextInt(LETRAS.length()))); return s.toString(); }
    static byte[][] deCorta(String corta) { byte[] k = utf("telon1 lista|" + corta); for (int i = 0; i < 2000; i++) k = sha256(k); return new byte[][]{hmac(k, utf("cifrar")), hmac(k, utf("sellar"))}; }
    /** De lo que llega (16 bytes al azar + AES‑256‑CTR + sello de 32) guardado en un archivo, lo de dentro. Así una lista grande no hace falta tenerla entera en la memoria: primero se mira el sello. */
    static java.io.InputStream abrirLista(String corta, java.io.File f) throws Exception {
        byte[][] k = deCorta(corta);
        long dentro = f.length() - 32; if (dentro < 17) throw new Exception("corto");
        Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(k[1], "HmacSHA256"));
        byte[] b = new byte[64 * 1024], sello = new byte[32];
        try (java.io.DataInputStream in = new java.io.DataInputStream(new java.io.BufferedInputStream(new java.io.FileInputStream(f)))) {
            for (long q = dentro; q > 0; ) { int n = in.read(b, 0, (int) Math.min(b.length, q)); if (n < 0) throw new Exception("corto"); m.update(b, 0, n); q -= n; }
            in.readFully(sello);
        }
        if (!MessageDigest.isEqual(m.doFinal(), sello)) throw new SecurityException("sello");
        java.io.InputStream in = new java.io.FileInputStream(f);
        byte[] iv = new byte[16]; new java.io.DataInputStream(in).readFully(iv);
        Cipher c = Cipher.getInstance("AES/CTR/NoPadding"); c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(k[0], "AES"), new IvParameterSpec(iv));
        final long[] quedan = {dentro - 16};
        return new javax.crypto.CipherInputStream(new java.io.FilterInputStream(in) {
            @Override public int read() throws java.io.IOException { if (quedan[0] <= 0) return -1; quedan[0]--; return super.read(); }
            @Override public int read(byte[] d, int o, int l) throws java.io.IOException { if (quedan[0] <= 0) return -1; int n = super.read(d, o, (int) Math.min(l, quedan[0])); if (n > 0) quedan[0] -= n; return n; }
        }, c);
    }
}

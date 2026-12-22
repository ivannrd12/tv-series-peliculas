package es.ivan.tvsp;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * El usuario y la contraseña de la cuenta IPTV, guardados CIFRADOS.
 *
 * La web guarda las direcciones de los canales con "{U}" y "{P}" en lugar del usuario
 * y la contraseña (ver web/js/datos/cuenta.js). Solo justo antes de usarlas (reproducir,
 * descargar, mandar a una tele DLNA, bajar la lista) se ponen aquí los de verdad.
 *
 * La clave para cifrar la guarda el almacén de claves de Android (AndroidKeyStore):
 * no se puede sacar del aparato, ni siquiera copiando los datos de la app.
 */
final class Cuenta {
    private Cuenta() { }

    private static final String ALIAS = "tvsp-cuenta";
    private static String usuario = null, clave = null;          // ya descifrados (solo en memoria)

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("cuenta", Context.MODE_PRIVATE); }

    static synchronized void guardar(Context c, String u, String p) throws Exception {
        String claro = new JSONObject().put("u", u).put("p", p).toString();
        Cipher cifra = Cipher.getInstance("AES/GCM/NoPadding");
        cifra.init(Cipher.ENCRYPT_MODE, llave());
        byte[] cifrado = cifra.doFinal(claro.getBytes(StandardCharsets.UTF_8));
        prefs(c).edit()
                .putString("iv", Base64.encodeToString(cifra.getIV(), Base64.NO_WRAP))
                .putString("datos", Base64.encodeToString(cifrado, Base64.NO_WRAP)).apply();
        usuario = u; clave = p;
    }

    static synchronized boolean hay(Context c) { return cargar(c); }

    static synchronized void borrar(Context c) { prefs(c).edit().clear().apply(); usuario = clave = null; }

    /** Cambia "{U}" y "{P}" por el usuario y la contraseña (también dentro de un JSON). */
    static synchronized String completar(Context c, String texto) {
        if (texto == null || !texto.contains("{U}") && !texto.contains("{P}") || !cargar(c)) return texto;
        return texto.replace("{U}", seguro(usuario)).replace("{P}", seguro(clave));
    }

    /** Para meterlo dentro de un JSON o una URL sin romperlos ("abc" y no "\"abc\""). */
    private static String seguro(String s) {
        String q = JSONObject.quote(s);
        return q.substring(1, q.length() - 1);
    }

    private static boolean cargar(Context c) {
        if (usuario != null) return true;
        SharedPreferences p = prefs(c);
        String iv = p.getString("iv", null), datos = p.getString("datos", null);
        if (iv == null || datos == null) return false;
        try {
            Cipher cifra = Cipher.getInstance("AES/GCM/NoPadding");
            cifra.init(Cipher.DECRYPT_MODE, llave(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            JSONObject j = new JSONObject(new String(cifra.doFinal(Base64.decode(datos, Base64.NO_WRAP)), StandardCharsets.UTF_8));
            usuario = j.getString("u"); clave = j.getString("p");
            return true;
        } catch (Exception e) { return false; }
    }

    private static SecretKey llave() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }
}

package es.ivan.tvsp;

import org.json.JSONObject;

import java.security.KeyPair;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Quien recibe: enseña el número para conectar otro aparato y abre lo que mandan los ya conectados. Lo que no venga cifrado por uno de ellos no pasa de aquí.
 * Lo mismo, y explicado, en escritorio/nativo/puerta.js.
 */
final class Puerta {
    /** El número en la pantalla. ensenar devuelve algo que luego se le da a quitar. */
    interface Pantalla { Object ensenar(String nombre, String numero, Runnable alCancelar); void quitar(Object puesto); }
    static final class Peticion { String metodo, ruta, deId, deNombre; byte[] cuerpo; }
    interface Hacer { Hogar.Respuesta hacer(Peticion p) throws Exception; }

    private final Hogar hogar;
    private final Pantalla pantalla;
    Puerta(Hogar h, Pantalla p) { hogar = h; pantalla = p; }

    private static final Hogar.Respuesta no(int codigo) { return new Hogar.Respuesta(codigo, Cifra.utf("{}")); }
    private static Hogar.Respuesta si(JSONObject o) { return new Hogar.Respuesta(200, Cifra.utf(o.toString())); }

    // ------------------------------------------------------------------ conectar
    private static final long VALE = 3 * 60_000;
    private static final class Curso { String p, de, nombre, papel, pubC, pubS, numero = Cifra.numero(), suyo = "", n; byte[] compartido; int i = 1; final List<String> azares = new ArrayList<>(); final long hasta = System.currentTimeMillis() + VALE; Object puesto; }
    private Curso curso;                                             // el único que se está conectando ahora
    private final ArrayDeque<Long> malos = new ArrayDeque<>();       // cuándo han fallado los últimos: con cinco en diez minutos se deja de contestar un rato

    private synchronized void fin(Curso e, boolean mal) { if (curso != e) return; curso = null; if (mal) malos.addLast(System.currentTimeMillis()); pantalla.quitar(e.puesto); }
    /** Si se ha pasado el rato, se quita el número (lo llama quien enseña la pantalla). */
    synchronized void caducar() { if (curso != null && System.currentTimeMillis() > curso.hasta) fin(curso, false); }

    synchronized Hogar.Respuesta enlazar(JSONObject d) throws Exception {
        caducar();
        Curso e = curso; int paso = d.optInt("paso", -1);
        if (paso == 1) {
            long ya = System.currentTimeMillis(); String de = d.optString("de");
            while (!malos.isEmpty() && ya - malos.peekFirst() > 10 * 60_000) malos.pollFirst();
            if (malos.size() >= 5 || e != null && !e.de.equals(de)) return no(429);
            if (!de.matches("[0-9a-f]{16}") || de.equals(hogar.id)) return no(400);
            if (e != null) fin(e, e.i > 1 || !e.suyo.isEmpty());
            Curso n = new Curso(); KeyPair mia = Cifra.par();
            n.pubC = d.optString("pub"); n.pubS = Cifra.publica(mia);
            try { n.compartido = Cifra.secreto(mia.getPrivate(), n.pubC); } catch (Exception x) { return no(400); }
            n.p = Cifra.azar(16); n.de = de; n.nombre = Hogar.limpio(d.optString("nombre")); if (n.nombre.isEmpty()) n.nombre = "Un aparato"; n.papel = papel(d.optString("papel"), "movil");
            curso = n; n.puesto = pantalla.ensenar(n.nombre, n.numero, () -> fin(n, false));
            return si(new JSONObject().put("p", n.p).put("id", hogar.id).put("nombre", hogar.nombre()).put("papel", hogar.papel).put("pub", n.pubS));
        }
        if (e == null || !Cifra.iguales(d.optString("p"), e.p)) return no(410);
        if (paso == 0) { fin(e, false); return si(new JSONObject()); }
        if (paso == 2 && d.optInt("i") == e.i && e.i <= 6 && e.suyo.isEmpty() && d.optString("sobre").matches("[0-9a-f]{64}")) {
            e.suyo = d.optString("sobre"); e.n = Cifra.azar(16);
            return si(new JSONObject().put("sobre", Cifra.sobre(e.n, "s", e.i, e.numero.charAt(e.i - 1), e.pubC, e.pubS)));
        }
        if (paso == 3 && d.optInt("i") == e.i && !e.suyo.isEmpty() && d.optString("abre").matches("[0-9a-f]{32}")) {
            String abre = d.optString("abre");
            if (!Cifra.iguales(e.suyo, Cifra.sobre(abre, "c", e.i, e.numero.charAt(e.i - 1), e.pubC, e.pubS))) { fin(e, true); return no(401); }      // esa cifra no es: este número ya no vale
            e.azares.add(abre); e.azares.add(e.n); e.suyo = ""; e.i++;
            return si(new JSONObject().put("abre", e.n));
        }
        if (paso == 4 && e.i == 7) {
            String clave = Cifra.deEnlace(e.compartido, e.azares, e.de, hogar.id, e.pubC, e.pubS);
            boolean bien = Cifra.iguales(d.optString("confirmo"), Cifra.confirmo(clave, "c"));
            fin(e, !bien); if (!bien) return no(401);
            malos.clear(); olvidarSesiones(e.de); hogar.conectado(e.de, e.nombre, e.papel, clave);
            return si(new JSONObject().put("confirmo", Cifra.confirmo(clave, "s")));
        }
        fin(e, true); return no(400);
    }
    private static String papel(String p, String si_no) { return p.matches("tele|pc|movil") ? p : si_no; }

    // ------------------------------------------------------------------ hablar
    private static final class Sesion { String id; byte[] c, s; long max; final Set<Long> vistos = new HashSet<>(); }
    private final Map<String, Sesion> sesiones = new LinkedHashMap<String, Sesion>(16, .75f, true) { @Override protected boolean removeEldestEntry(Map.Entry<String, Sesion> x) { return size() > 64; } };
    void olvidarSesiones(String id) { synchronized (sesiones) { sesiones.values().removeIf(s -> s.id.equals(id)); } }

    Hogar.Respuesta sesion(JSONObject d) throws Exception {
        String de = d.optString("de"), a = d.optString("a"), por = d.optString("por"), llamo = d.optString("llamo");
        if (!de.matches("[0-9a-f]{16}") || !a.matches("[0-9a-f]{32}")) return no(400);
        JSONObject x = hogar.de(de); String presentada = por.matches("[0-9a-f]{16}") && !hogar.estaFuera(de, por) ? hogar.claveDe(por) : null, clave = null;
        for (String k : new String[]{x == null ? null : x.optString("clave", null), x == null ? null : x.optString("suya", null), presentada == null ? null : Cifra.presentar(presentada, por, de, hogar.id)})
            if (clave == null && k != null && Cifra.iguales(llamo, Cifra.llamo(k, de, hogar.id, a))) clave = k;
        if (clave == null) return no(401);
        if (x == null) hogar.presentado(de, "", "movil", clave, por); else if (!clave.equals(x.optString("clave")) && !clave.equals(x.optString("suya"))) hogar.cambiar(de, "suya", clave);
        String sid = Cifra.azar(16), b = Cifra.azar(16);
        Sesion s = new Sesion(); s.id = de; s.c = Cifra.sesion(clave, a, b, de, hogar.id, sid, "c"); s.s = Cifra.sesion(clave, a, b, de, hogar.id, sid, "s");
        synchronized (sesiones) { sesiones.put(sid, s); }
        return si(new JSONObject().put("s", sid).put("b", b));
    }

    /** Una petición cifrada → la respuesta, cifrada. null: no se entiende (sesión olvidada, algo repetido o cambiado por el camino): se contesta 440. */
    byte[] atender(String sid, byte[] b, Hacer hacer) throws Exception {
        Sesion s; synchronized (sesiones) { s = sesiones.get(sid); }
        if (s == null) return null;
        byte[] claro; long n; try { n = Cifra.numeroDe(b); claro = Cifra.abrir(s.c, sid, b); } catch (Exception e) { return null; }
        synchronized (s) {
            if (n <= s.max - 500 || !s.vistos.add(n)) return null;
            s.max = Math.max(s.max, n); if (s.vistos.size() > 1000) s.vistos.removeIf(v -> v <= s.max - 500);
        }
        JSONObject yo = hogar.de(s.id); if (yo == null) { olvidarSesiones(s.id); return null; }
        Cifra.Partes p = new Cifra.Partes(claro); String nombre = Hogar.limpio(p.cabecera.optString("n")), papel = papel(p.cabecera.optString("p"), yo.optString("papel"));
        if (!nombre.isEmpty() && !nombre.equals(yo.optString("nombre"))) hogar.cambiar(s.id, "nombre", nombre);
        if (!papel.equals(yo.optString("papel"))) hogar.cambiar(s.id, "papel", papel);
        Peticion q = new Peticion(); q.metodo = p.cabecera.optString("m"); q.ruta = p.cabecera.optString("r"); q.cuerpo = p.cuerpo; q.deId = s.id; q.deNombre = hogar.nombreDe(s.id);
        Hogar.Respuesta r = q.ruta.equals("/casa") ? si(hogar.conocidos(s.id)) : hacer.hacer(q);
        return Cifra.cerrar(s.s, n, sid, Cifra.juntar(new JSONObject().put("c", r.codigo).put("nombre", hogar.nombre()), r.cuerpo));
    }
}

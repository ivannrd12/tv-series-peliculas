package es.ivan.tvsp;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * Móviles: avisos de gol de tus equipos favoritos, con la app cerrada y fuera de casa.
 * Opcional, por aparato (Ajustes → Deportes), desactivado por defecto.
 *
 * Qué avisa:
 *   · goles de los partidos de tus favoritos, y el resultado final;
 *   · goles de otros partidos de su liga que CAMBIAN el puesto o la zona de tu equipo
 *     (con la clasificación rehecha con los resultados en juego).
 * Qué no avisa:
 *   · nada de un partido que se está viendo en este móvil o en un aparato de casa
 *     (lo dice la caja en /viendo): lo estás viendo, así que nada de spoilers.
 *
 * Datos: los públicos de ESPN (sin clave ni límite), como la app (deportes.js):
 *   · cada día: partidos de hoy de las competiciones que sigues y la clasificación de las
 *     ligas de tus favoritos;
 *   · solo mientras hay algo que mirar: cada medio minuto si juega tu equipo, cada 2 si solo
 *     juegan rivales que le pueden mover (a 3 puntos o menos).
 * El bucle va en GolesServicio (servicio con notificación) mientras dura; fuera de esos ratos,
 * una alarma lo despierta a la hora del siguiente partido.
 */
public class Goles extends BroadcastReceiver {
    static final String CANAL = "goles";
    private static final TimeZone MADRID = TimeZone.getTimeZone("Europe/Madrid");

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("goles", Context.MODE_PRIVATE); }

    // ------------------------------------------------------------------ configuración

    /** Lo manda la web: {activo, goles, final, rivales, favoritos:[{id,n}], ligas:[{slug,tabla}], cajas:[...], nombre}. */
    static void configurar(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json);
            SharedPreferences.Editor e = prefs(c).edit()
                    .putBoolean("activo", o.optBoolean("activo"))
                    .putBoolean("goles", o.optBoolean("goles", true)).putBoolean("final", o.optBoolean("final", true))
                    .putBoolean("rivales", o.optBoolean("rivales", true))
                    .putString("ligas", o.optJSONArray("ligas") != null ? o.getJSONArray("ligas").toString() : "[]")
                    .putString("favoritos", o.optJSONArray("favoritos") != null ? o.getJSONArray("favoritos").toString() : "[]")
                    .putString("nombre", o.optString("nombre"));
            if (o.has("firma")) e.putString("firma", o.optString("firma"));
            JSONArray cajas = o.optJSONArray("cajas");
            if (cajas != null && cajas.length() > 0) e.putString("cajas", cajas.toString());
            e.remove("dia");                                    // favoritos nuevos: volver a mirar el día
            e.apply();
            if (o.optBoolean("activo")) programar(c, 5_000); else { cancelar(c); GolesServicio.parar(c); }
        } catch (Exception ignorado) { }
    }

    static void reprogramar(Context c) { if (prefs(c).getBoolean("activo", false)) programar(c, 10_000); }

    private static PendingIntent alarma(Context c) {
        return PendingIntent.getBroadcast(c, 4801, new Intent(c, Goles.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void programar(Context c, long dentro) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        long cuando = System.currentTimeMillis() + Math.max(1000, dentro);
        try { am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, alarma(c)); }
        catch (SecurityException sinPermiso) { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, alarma(c)); }
    }

    private static void cancelar(Context c) { ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(alarma(c)); }

    /** La alarma: preparar el día y, si hay algo que mirar ya, arrancar el servicio. */
    @Override
    public void onReceive(Context c, Intent i) {
        PendingResult fin = goAsync();
        new Thread(() -> {
            try {
                Context a = c.getApplicationContext();
                if (!prefs(a).getBoolean("activo", false)) return;
                prepararDia(a);
                long espera = siguienteVentana(a);
                if (espera <= 0) GolesServicio.empezar(a);
                else programar(a, espera);
            } catch (Exception e) { programar(c, 30 * 60_000L); }
            finally { fin.finish(); }
        }, "goles").start();
    }

    // ------------------------------------------------------------------ el día

    /**
     * Una vez al día: los partidos que interesan (los de tus favoritos y los de sus ligas)
     * y la clasificación de esas ligas.
     */
    static void prepararDia(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        String hoy = hoy();
        if (hoy.equals(p.getString("dia", ""))) return;
        Set<Integer> favs = idsFavoritos(p, "soccer");               // (para las tablas: solo fútbol)
        Set<String> todosFavs = clavesFavoritos(p);
        JSONArray ligas = new JSONArray(p.getString("ligas", "[]"));
        if (todosFavs.isEmpty() || ligas.length() == 0) { p.edit().putString("dia", hoy).putString("partidos", "[]").putString("tablas", "{}").apply(); return; }
        // Partidos de hoy de cada competición que se sigue
        List<JSONObject> todos = new ArrayList<>();
        for (int k = 0; k < ligas.length(); k++) {
            String slug = ligas.getJSONObject(k).getString("slug"), dep = ligas.getJSONObject(k).optString("dep", "soccer");
            String fam = ligas.getJSONObject(k).optString("fam", dep);       // (NBA y WNBA repiten números de equipo)
            // ESPN va por el día de EE. UU.: la NBA de esta madrugada es de su "ayer" (se pide también)
            String[] fechas = "soccer".equals(dep) ? new String[]{hoy} : new String[]{ayer(), hoy};
            long desde = System.currentTimeMillis() / 1000 - 5 * 3600;
            for (String f : fechas) {
                try {
                    JSONArray evs = espn("/site/v2/sports/" + dep + "/" + slug + "/scoreboard?dates=" + f.replace("-", "")).optJSONArray("events");
                    for (int j = 0; evs != null && j < evs.length(); j++) {
                        JSONObject pt = partido(evs.getJSONObject(j), slug).put("dep", dep).put("fam", fam);
                        if (f.equals(hoy) || pt.optLong("ini") > desde) todos.add(pt);
                    }
                } catch (Exception siguiente) { }
            }
        }
        // Clasificación de las ligas (con tabla) en las que juega algún favorito
        JSONObject tablas = new JSONObject();
        for (int k = 0; k < ligas.length(); k++) {
            JSONObject l = ligas.getJSONObject(k);
            if (!l.optBoolean("tabla") || !"soccer".equals(l.optString("dep", "soccer"))) continue;   // tablas: solo fútbol
            try {
                JSONArray t = tabla(espn("/v2/sports/soccer/" + l.getString("slug") + "/standings"));
                boolean conFav = false;
                for (int j = 0; j < t.length(); j++) conFav |= favs.contains(t.getJSONObject(j).getInt("id"));
                if (conFav) tablas.put(l.getString("slug"), t);
            } catch (Exception siguiente) { }
        }
        // Partidos que interesan: los de favoritos y los de sus ligas con algún rival a 3 puntos o menos
        JSONArray interesan = new JSONArray();
        for (JSONObject f : todos) {
            int l = f.getJSONObject("l").getInt("id"), v = f.getJSONObject("v").getInt("id");
            String dep = f.optString("fam", f.getString("dep"));
            boolean fav = todosFavs.contains(dep + ":" + l) || todosFavs.contains(dep + ":" + v);
            JSONArray t = tablas.optJSONArray(f.getString("liga"));
            if (fav ? !p.getBoolean("goles", true) && !p.getBoolean("final", true) : !p.getBoolean("rivales", true)) continue;
            if (!fav && (t == null || !puedeMover(t, favs, l, v))) continue;
            interesan.put(f.put("fav", fav));
        }
        p.edit().putString("dia", hoy).putString("partidos", interesan.toString()).putString("tablas", tablas.toString())
                .putString("marcadores", "{}").apply();
    }

    /** ¿Alguno de los dos equipos está a 3 puntos o menos de un favorito de esa tabla? */
    static boolean puedeMover(JSONArray t, Set<Integer> favs, int l, int v) throws Exception {
        Map<Integer, Integer> pts = new HashMap<>();
        for (int k = 0; k < t.length(); k++) pts.put(t.getJSONObject(k).getInt("id"), t.getJSONObject(k).getInt("pts"));
        for (int f : favs) {
            Integer pf = pts.get(f);
            if (pf == null) continue;
            for (int e : new int[]{l, v}) { Integer pe = pts.get(e); if (pe != null && Math.abs(pe - pf) <= 3) return true; }
        }
        return false;
    }

    /** Cuánto falta para que haya algo que mirar (0 = ya). Si hoy no queda nada: mañana a las 8. */
    static long siguienteVentana(Context c) throws Exception {
        JSONArray ps = new JSONArray(prefs(c).getString("partidos", "[]"));
        long ahora = System.currentTimeMillis() / 1000, menor = Long.MAX_VALUE;
        for (int k = 0; k < ps.length(); k++) {
            JSONObject f = ps.getJSONObject(k);
            long ini = f.getLong("ini") - 5 * 60, fin = f.getLong("ini") + duracion(f) * 60;
            if (ahora >= ini && ahora <= fin) return 0;
            if (ini > ahora) menor = Math.min(menor, ini - ahora);
        }
        Calendar m = Calendar.getInstance(MADRID);
        m.add(Calendar.DAY_OF_YEAR, 1); m.set(Calendar.HOUR_OF_DAY, 8); m.set(Calendar.MINUTE, 0);
        long mañana = m.getTimeInMillis() / 1000 - ahora;
        return Math.min(menor, mañana) * 1000;
    }

    // ------------------------------------------------------------------ una vuelta

    /**
     * Una comprobación (la hace GolesServicio). Devuelve cuánto esperar a la siguiente,
     * o -1 si ya no hay nada que mirar (el servicio se para y queda la alarma).
     */
    static long vuelta(Context c) throws Exception {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("activo", false)) return -1;
        prepararDia(c);
        JSONArray ps = new JSONArray(p.getString("partidos", "[]"));
        long ahora = System.currentTimeMillis() / 1000;
        List<JSONObject> enVentana = new ArrayList<>();
        boolean favJugando = false;
        for (int k = 0; k < ps.length(); k++) {
            JSONObject f = ps.getJSONObject(k);
            if (ahora >= f.getLong("ini") - 5 * 60 && ahora <= f.getLong("ini") + duracion(f) * 60) {
                enVentana.add(f);
                favJugando |= f.getBoolean("fav");
            }
        }
        if (enVentana.isEmpty()) { programar(c, Math.max(60_000, siguienteVentana(c))); return -1; }

        // Lo que se está viendo en este móvil o en casa: de eso no se avisa
        Set<Long> viendo = partidosViendo(c);
        // Solo queda mirar lo que nadie está viendo
        Map<String, String> ligas = new HashMap<>();                            // competición → deporte
        boolean algoQueAvisar = false;
        for (JSONObject f : enVentana) if (!viendo.contains(f.getLong("id"))) { ligas.put(f.getString("liga"), f.optString("dep", "soccer")); algoQueAvisar = true; }
        if (!algoQueAvisar) return 2 * 60_000L;                            // todo lo que interesa se está viendo

        // Marcadores de hoy de esas competiciones (en juego y ya terminados)
        Map<Long, int[]> marc = new HashMap<>();
        Map<Long, Integer> minuto = new HashMap<>();
        Set<Long> terminados = new HashSet<>();
        for (Map.Entry<String, String> lg : ligas.entrySet()) {
            String slug = lg.getKey();
            JSONArray evs = espn("/site/v2/sports/" + lg.getValue() + "/" + slug + "/scoreboard").optJSONArray("events");
            for (int k = 0; evs != null && k < evs.length(); k++) {
                JSONObject f = partido(evs.getJSONObject(k), slug);
                String estado = f.getString("estado");
                if (estado.equals("pre")) continue;
                long id = f.getLong("id");
                marc.put(id, new int[]{f.getInt("gl"), f.getInt("gv")});
                minuto.put(id, f.optInt("min"));
                if (estado.equals("post")) terminados.add(id);
            }
        }
        comparar(c, enVentana, marc, minuto, terminados, viendo);
        return favJugando ? 30_000L : 2 * 60_000L;                         // (el marcador de una competición son unos pocos KB)
    }

    /** Compara con lo de la vuelta anterior y avisa de lo que toca. */
    private static void comparar(Context c, List<JSONObject> partidos, Map<Long, int[]> marc, Map<Long, Integer> minuto, Set<Long> terminados, Set<Long> viendo) throws Exception {
        SharedPreferences p = prefs(c);
        JSONObject antes = new JSONObject(p.getString("marcadores", "{}"));
        JSONObject tablas = new JSONObject(p.getString("tablas", "{}"));
        Set<Integer> favs = idsFavoritos(p, "soccer");
        JSONObject ahora = new JSONObject();
        for (JSONObject f : partidos) {
            long id = f.getLong("id");
            String k = String.valueOf(id);
            int[] m = marc.get(id);
            JSONArray prev = antes.optJSONArray(k);
            if (m == null) { if (prev != null) ahora.put(k, prev); continue; }        // sin datos ahora: guardar lo de antes
            boolean fin = terminados.contains(id);
            if (prev != null && prev.optBoolean(3)) { ahora.put(k, prev); continue; } // ya se avisó el final
            ahora.put(k, new JSONArray().put(m[0]).put(m[1]).put(minuto.getOrDefault(id, 0)).put(fin));
            // El final (con el resultado de verdad), si se le estaba siguiendo y era de un favorito
            if (fin && prev != null && f.getBoolean("fav") && !viendo.contains(id)) {
                if (p.getBoolean("final", true)) notificar(c, id, new String[]{f.getJSONObject("l").optString("l"), f.getJSONObject("v").optString("l")}, "Final: " + f.getJSONObject("l").getString("n") + " " + m[0] + "-" + m[1] + " " + f.getJSONObject("v").getString("n"), "");
                continue;
            }
            if (prev == null || viendo.contains(id)) continue;                       // la primera vez solo se apunta
            if (!"soccer".equals(f.optString("dep", "soccer"))) continue;            // otros deportes: solo el final
            int g0 = prev.getInt(0), g1 = prev.getInt(1);
            if (m[0] == g0 && m[1] == g1) continue;
            boolean marcoLocal = m[0] > g0;
            if (m[0] < g0 || m[1] < g1) continue;                                    // gol anulado: sin aviso
            String quien = f.getJSONObject(marcoLocal ? "l" : "v").getString("n");
            String marcador = f.getJSONObject("l").getString("n") + " " + m[0] + "-" + m[1] + " " + f.getJSONObject("v").getString("n")
                    + " (" + minuto.getOrDefault(id, 0) + "')";
            String[] escudo = {f.getJSONObject(marcoLocal ? "l" : "v").optString("l")};
            if (f.getBoolean("fav")) {
                if (!p.getBoolean("goles", true)) continue;
                boolean delFav = favs.contains(f.getJSONObject(marcoLocal ? "l" : "v").getInt("id"));
                notificar(c, id, escudo, (delFav ? "⚽ ¡Gol del " : "⚽ Gol del ") + quien + (delFav ? "!" : ""), marcador);
            } else {
                JSONArray t = tablas.optJSONArray(f.getString("liga"));
                if (t == null) continue;
                String cambio = cambioFavoritos(t, partidos, marc, f, prev, favs);
                if (cambio != null) notificar(c, id, escudo, "⚽ Gol del " + quien + ": " + cambio, marcador);
            }
        }
        p.edit().putString("marcadores", ahora.toString()).apply();
    }

    /** Si el gol (de "antes" a lo de ahora en el partido f) cambia el puesto o la zona de un favorito. */
    static String cambioFavoritos(JSONArray t, List<JSONObject> partidos, Map<Long, int[]> marc, JSONObject f, JSONArray antes, Set<Integer> favs) throws Exception {
        Map<Long, int[]> conAntes = new HashMap<>(marc);
        conAntes.put(f.getLong("id"), new int[]{antes.getInt(0), antes.getInt(1)});
        List<Fila> t1 = enVivo(t, partidos, conAntes), t2 = enVivo(t, partidos, marc);
        List<String> res = new ArrayList<>();
        for (Fila a : t1) {
            if (!favs.contains(a.id)) continue;
            Fila b = null;
            for (Fila x : t2) if (x.id == a.id) b = x;
            if (b == null || a.pos == b.pos) continue;
            String za = zona(a.zona), zb = zona(b.zona);
            boolean sube = b.pos < a.pos;
            String z = za.equals(zb) ? "" : sube ? (!zb.isEmpty() ? " y entra en " + zb : " y sale " + de(za))
                    : (!za.isEmpty() ? " y sale " + de(za) : " y entra en " + zb);
            res.add("el " + b.n + (sube ? " sube" : " baja") + " al " + b.pos + ".º" + z);
        }
        return res.isEmpty() ? null : String.join("; ", res);
    }

    /** Fila de la clasificación (para rehacerla con los resultados en juego). */
    static final class Fila { int id, pos, pts, dg, antes; String n, zona; }

    /** Como tablaEnVivo() de la web: suma los partidos en juego, reordena y la zona va con el puesto. */
    static List<Fila> enVivo(JSONArray t, List<JSONObject> partidos, Map<Long, int[]> marc) throws Exception {
        List<Fila> filas = new ArrayList<>();
        Map<Integer, Fila> por = new HashMap<>();
        Map<Integer, String> zonas = new HashMap<>();
        for (int k = 0; k < t.length(); k++) {
            JSONObject r = t.getJSONObject(k);
            Fila f = new Fila();
            f.id = r.getInt("id"); f.n = r.getString("n"); f.pos = f.antes = r.getInt("pos");
            f.pts = r.getInt("pts"); f.dg = r.optInt("dg"); f.zona = r.optString("zona");
            zonas.put(f.pos, f.zona);
            filas.add(f); por.put(f.id, f);
        }
        for (JSONObject p : partidos) {
            int[] m = marc.get(p.getLong("id"));
            if (m == null) continue;
            Fila l = por.get(p.getJSONObject("l").getInt("id")), v = por.get(p.getJSONObject("v").getInt("id"));
            if (l == null || v == null) continue;
            l.dg += m[0] - m[1]; v.dg += m[1] - m[0];
            if (m[0] > m[1]) l.pts += 3; else if (m[0] < m[1]) v.pts += 3; else { l.pts++; v.pts++; }
        }
        filas.sort((a, b) -> a.pts != b.pts ? b.pts - a.pts : a.dg != b.dg ? b.dg - a.dg : a.antes - b.antes);
        for (int k = 0; k < filas.size(); k++) { filas.get(k).pos = k + 1; String z = zonas.get(k + 1); if (z != null) filas.get(k).zona = z; }
        return filas;
    }

    /** "de el playoff" → "del playoff". */
    private static String de(String z) { return z.startsWith("el ") ? "del " + z.substring(3) : "de " + z; }

    /** Descripción de la API → zona en español ("" = zona media). */
    static String zona(String d) {
        d = d == null ? "" : d.toLowerCase();
        if (d.contains("champions")) return "puestos de Champions";
        if (d.contains("europa league")) return "puestos de Europa League";
        if (d.contains("conference")) return "puestos de Conference";
        if (d.contains("relegation") || d.contains("descenso")) return "el descenso";
        if (d.contains("round of 16") || d.contains("top 8") || d.contains("para octavos")) return "puestos de octavos";
        if (d.contains("knockout")) return "el playoff de octavos";
        if (d.contains("eliminat") || d.contains("eliminad")) return "la eliminación";
        if (d.contains("play-off") || d.contains("playoff") || d.contains("play off")) return "el playoff de ascenso";
        if (d.contains("promotion") || d.contains("ascenso")) return "el ascenso directo";
        return "";
    }

    // ------------------------------------------------------------------ qué se está viendo

    /** Partidos que se ven ahora: en este móvil y en los aparatos de casa (si se alcanza la caja). */
    private static Set<Long> partidosViendo(Context c) {
        Set<Long> s = new HashSet<>();
        if (ReproductorActivity.partidoActual > 0) s.add(ReproductorActivity.partidoActual);
        try {
            JSONArray cajas = new JSONArray(prefs(c).getString("cajas", "[]"));
            for (int k = 0; k < cajas.length(); k++) {
                try {
                    JSONArray l = new JSONArray(pedir(Casa.dir(cajas.getString(k), "/viendo", prefs(c).getString("firma", "")), null, 1500));
                    for (int j = 0; j < l.length(); j++) { long id = l.getJSONObject(j).optLong("partido"); if (id > 0) s.add(id); }
                    break;
                } catch (Exception siguiente) { }
            }
        } catch (Exception ignorado) { }
        return s;
    }

    // ------------------------------------------------------------------ API y avisos

    private static JSONObject espn(String ruta) throws Exception {
        return new JSONObject(pedir("https://site.api.espn.com/apis" + ruta + (ruta.contains("?") ? "&" : "?") + "lang=es&region=es", null, 8000));
    }

    /** Un partido de ESPN → {id, ini, liga, estado, l:{id,n}, v:{id,n}, gl, gv, min}. Como espnPartido() de la web. */
    static JSONObject partido(JSONObject e, String slug) throws Exception {
        JSONObject comp = e.getJSONArray("competitions").getJSONObject(0);
        JSONArray cs = comp.getJSONArray("competitors");
        JSONObject l = null, v = null;
        for (int k = 0; k < cs.length(); k++) { JSONObject x = cs.getJSONObject(k); if ("home".equals(x.optString("homeAway"))) l = x; else v = x; }
        java.text.SimpleDateFormat iso = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm", java.util.Locale.ROOT);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        long ini = iso.parse(e.getString("date").substring(0, 16)).getTime() / 1000;
        JSONObject st = e.optJSONObject("status");
        String reloj = st != null ? st.optString("displayClock", "") : "";
        int min = 0; try { min = Integer.parseInt(reloj.replaceAll("[^0-9].*$", "")); } catch (Exception ignorado) { }
        return new JSONObject().put("id", Long.parseLong(e.getString("id"))).put("ini", ini).put("liga", slug)
                .put("estado", st != null && st.optJSONObject("type") != null ? st.getJSONObject("type").optString("state", "pre") : "pre")
                .put("l", equipo(l)).put("v", equipo(v)).put("gl", l == null ? 0 : l.optInt("score")).put("gv", v == null ? 0 : v.optInt("score"))
                .put("min", min);
    }
    private static JSONObject equipo(JSONObject x) throws Exception {
        JSONObject t = x == null ? new JSONObject() : x.optJSONObject("team");
        if (t == null) t = new JSONObject();
        return new JSONObject().put("id", t.optInt("id")).put("n", t.optString("shortDisplayName", t.optString("displayName", "?"))).put("l", t.optString("logo"));
    }

    /** Clasificación de ESPN → [{id, n, pos, pts, dg, zona}]. Como espnTabla() de la web. */
    static JSONArray tabla(JSONObject j) throws Exception {
        JSONObject s = j.optJSONArray("children") != null && j.getJSONArray("children").length() > 0
                ? j.getJSONArray("children").getJSONObject(0).optJSONObject("standings") : j.optJSONObject("standings");
        JSONArray res = new JSONArray(), es = s == null ? null : s.optJSONArray("entries");
        for (int k = 0; es != null && k < es.length(); k++) {
            JSONObject x = es.getJSONObject(k);
            Map<String, Double> st = new HashMap<>();
            JSONArray a = x.optJSONArray("stats");
            for (int i = 0; a != null && i < a.length(); i++) { JSONObject q = a.getJSONObject(i); st.put(q.optString("name", q.optString("type")), q.optDouble("value", 0)); }
            JSONObject t = x.optJSONObject("team");
            res.put(new JSONObject().put("id", t == null ? 0 : t.optInt("id")).put("n", t == null ? "?" : t.optString("shortDisplayName", t.optString("displayName")))
                    .put("pos", st.getOrDefault("rank", 0d).intValue()).put("pts", st.getOrDefault("points", 0d).intValue())
                    .put("dg", st.getOrDefault("pointDifferential", 0d).intValue())
                    .put("zona", x.optJSONObject("note") != null ? x.getJSONObject("note").optString("description") : ""));
        }
        return res;
    }

    private static String pedir(String url, Map<String, String> cabeceras, int espera) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(espera); h.setReadTimeout(espera + 4000);
        if (cabeceras != null) for (Map.Entry<String, String> e : cabeceras.entrySet()) h.setRequestProperty(e.getKey(), e.getValue());
        try (InputStream in = h.getResponseCode() < 400 ? h.getInputStream() : h.getErrorStream()) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] t = new byte[16384]; int n;
            while (in != null && (n = in.read(t)) > 0 && b.size() < 10_000_000) b.write(t, 0, n);
            return b.toString("UTF-8");
        } finally { h.disconnect(); }
    }

    static void notificar(Context c, long partido, String[] escudos, String titulo, String texto) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CANAL, "Goles de tus equipos", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent pi = PendingIntent.getActivity(c, (int) (partido % 1_000_000), new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("partido", partido),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CANAL) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_telon).setContentTitle(titulo).setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto)).setContentIntent(pi).setAutoCancel(true);
        android.graphics.Bitmap im = Escudos.traer(c, escudos);
        if (im != null) b.setLargeIcon(im);
        // Un aviso por partido (el siguiente gol sustituye al anterior)
        nm.notify("partido", (int) (partido % Integer.MAX_VALUE), b.build());
    }

    // ------------------------------------------------------------------ pequeños

    /** Ids de los favoritos de un deporte (los ids de ESPN se repiten entre deportes). */
    private static Set<Integer> idsFavoritos(SharedPreferences p, String dep) {
        Set<Integer> s = new HashSet<>();
        try {
            JSONArray a = new JSONArray(p.getString("favoritos", "[]"));
            for (int k = 0; k < a.length(); k++) if (dep.equals(a.getJSONObject(k).optString("dep", "soccer"))) s.add(a.getJSONObject(k).getInt("id"));
        } catch (Exception ignorado) { }
        return s;
    }
    /** "deporte:id" de todos los favoritos. */
    private static Set<String> clavesFavoritos(SharedPreferences p) {
        Set<String> s = new HashSet<>();
        try { JSONArray a = new JSONArray(p.getString("favoritos", "[]"));
            for (int k = 0; k < a.length(); k++) s.add(a.getJSONObject(k).optString("dep", "soccer") + ":" + a.getJSONObject(k).getInt("id")); }
        catch (Exception ignorado) { }
        return s;
    }
    /** Minutos que se vigila un partido desde que empieza (los de baloncesto, NFL… duran más). */
    private static int duracion(JSONObject f) { return "soccer".equals(f.optString("dep", "soccer")) ? 135 : 210; }

    private static String ayer() {
        Calendar m = Calendar.getInstance(MADRID);
        m.add(Calendar.DAY_OF_MONTH, -1);
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", m.get(Calendar.YEAR), m.get(Calendar.MONTH) + 1, m.get(Calendar.DAY_OF_MONTH));
    }

    private static String hoy() {
        Calendar m = Calendar.getInstance(MADRID);
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", m.get(Calendar.YEAR), m.get(Calendar.MONTH) + 1, m.get(Calendar.DAY_OF_MONTH));
    }
}

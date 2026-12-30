package es.ivan.tvsp;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;

/**
 * Qué se está viendo en cada aparato de casa (lo mismo que nativo/viendo.js).
 *
 * Cada aparato lo dice al abrir algo de la cuenta, lo repite cada minuto («latido») y lo dice al cerrar. Se distinguen por su id, no por el nombre: dos iPhone pueden
 * llamarse igual. Sin latido durante 3 minutos se olvida (se apagó, se colgó o perdió la Wi‑Fi sin avisar); los que no lo repiten, a las 4 horas.
 */
final class Viendo {
    private Viendo() { }
    private static final class Algo { String que; long t; boolean latido; }
    private static final Map<String, Algo> viendo = new HashMap<>();
    private static final Map<String, String> nombres = new HashMap<>();
    /** Qué partido (id de ESPN) se ve en cada uno: los móviles no avisan de sus goles. Aparte: uno en abierto (gratis) no ocupa la cuenta pero sí se está viendo. */
    private static final Map<String, long[]> partidos = new HashMap<>();
    /** Quién dejó de ver algo hace poco: el proveedor tarda un rato en soltar esa conexión. */
    private static final Map<String, Long> soltados = new HashMap<>();

    private static boolean cabe(Map<String, ?> m, String id) { return id != null && !id.isEmpty() && (m.containsKey(id) || m.size() <= 20); }

    /** que = "" para decir que ya no ve nada. */
    static synchronized void poner(String id, String nombre, String que, boolean latido) {
        if (!cabe(viendo, id)) return;
        nombres.put(id, nombre);
        if (que == null || que.isEmpty()) { if (viendo.remove(id) != null) soltados.put(id, System.currentTimeMillis()); return; }
        soltados.remove(id);
        Algo a = new Algo(); a.que = que.substring(0, Math.min(200, que.length())); a.latido = latido; a.t = System.currentTimeMillis();
        viendo.put(id, a);
    }
    static synchronized void partido(String id, String nombre, long cual) {
        if (!cabe(partidos, id)) return;
        nombres.put(id, nombre);
        if (cual > 0) partidos.put(id, new long[]{cual, System.currentTimeMillis()}); else partidos.remove(id);
    }

    private static JSONObject de(String id) throws Exception { String n = nombres.get(id); return new JSONObject().put("id", id).put("aparato", n == null || n.isEmpty() ? "Otro aparato" : n); }
    /** [{ id, aparato, que, edad, partido? }] lo que se ve; { que: "", hace } lo que se ha dejado de ver hace menos de 5 min; { que: "", partido } un partido por una emisión gratuita. */
    static synchronized String lista() throws Exception {
        long ahora = System.currentTimeMillis(), limite = ahora - 4 * 3600_000L;
        JSONArray l = new JSONArray(); Set<String> conPartido = new HashSet<>();
        for (Iterator<Map.Entry<String, Algo>> it = viendo.entrySet().iterator(); it.hasNext(); ) {
            Map.Entry<String, Algo> e = it.next(); Algo v = e.getValue();
            if (v.t < (v.latido ? ahora - 3 * 60_000L : limite)) { it.remove(); soltados.put(e.getKey(), ahora); continue; }
            long[] p = partidos.get(e.getKey());
            JSONObject o = de(e.getKey()).put("que", v.que).put("edad", ahora - v.t);
            if (p != null) { o.put("partido", p[0]); conPartido.add(e.getKey()); }
            l.put(o);
        }
        partidos.values().removeIf(p -> p[1] < limite); soltados.values().removeIf(t -> ahora - t > 5 * 60_000L);
        for (Map.Entry<String, long[]> e : partidos.entrySet()) {
            if (conPartido.contains(e.getKey())) continue;
            Long solto = soltados.get(e.getKey());                   // (si antes lo veía con la cuenta: el proveedor aún puede contarla)
            l.put(de(e.getKey()).put("que", "").put("partido", e.getValue()[0]).putOpt("hace", solto == null ? null : ahora - solto));
        }
        for (Map.Entry<String, Long> e : soltados.entrySet()) if (!partidos.containsKey(e.getKey())) l.put(de(e.getKey()).put("que", "").put("hace", ahora - e.getValue()));
        return l.toString();
    }
}

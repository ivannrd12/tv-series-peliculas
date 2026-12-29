/* =============================================================================
   nativo/viendo.js — Qué se está viendo en cada aparato de casa (lo mismo que ponerViendo de ReceptorService.java).

   Cada aparato lo dice al abrir algo de la cuenta, lo repite cada minuto («latido») y lo dice al cerrar.
     lista() → [{ aparato, que, edad, partido? }]     lo que se ve ahora (edad: ms desde la última vez que lo dijo)
               { aparato, que: "", hace }             lo que se ha dejado de ver hace menos de 5 minutos
               { aparato, que: "", partido }          un partido por una emisión gratuita: no ocupa la cuenta
   ============================================================================= */
const LATIDO = 3 * 60_000, SIN_LATIDO = 4 * 3600_000, SOLTADO = 5 * 60_000;
const viendo = new Map(), soltados = new Map(), partidos = new Map();

function poner(aparato, que, latido) {
  aparato = String(aparato || "").slice(0, 60);
  if (!aparato || (viendo.size > 20 && !viendo.has(aparato))) return;
  if (!que) { if (viendo.delete(aparato)) soltados.set(aparato, Date.now()); return; }
  soltados.delete(aparato);
  viendo.set(aparato, { que: String(que).slice(0, 200), latido, t: Date.now() });
}
function partido(aparato, id) { aparato = String(aparato || "").slice(0, 60); if (!aparato || (partidos.size > 20 && !partidos.has(aparato))) return; if (id > 0) partidos.set(aparato, { id, t: Date.now() }); else partidos.delete(aparato); }

function lista() {
  const ahora = Date.now(), l = [];
  for (const [a, v] of viendo) if (ahora - v.t > (v.latido ? LATIDO : SIN_LATIDO)) { viendo.delete(a); soltados.set(a, ahora); }        // se apagó o se colgó sin avisar
  for (const [a, p] of partidos) if (ahora - p.t > SIN_LATIDO) partidos.delete(a);
  for (const [a, t] of soltados) if (ahora - t > SOLTADO) soltados.delete(a);
  for (const [a, v] of viendo) l.push({ aparato: a, que: v.que, edad: ahora - v.t, ...(partidos.has(a) ? { partido: partidos.get(a).id } : {}) });
  for (const [a, p] of partidos) if (!viendo.has(a)) l.push({ aparato: a, que: "", partido: p.id, ...(soltados.has(a) ? { hace: ahora - soltados.get(a) } : {}) });
  for (const [a, t] of soltados) if (!partidos.has(a)) l.push({ aparato: a, que: "", hace: ahora - t });
  return l;
}
module.exports = { poner, partido, lista };

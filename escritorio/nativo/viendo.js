/* =============================================================================
   nativo/viendo.js — Qué se está viendo en cada aparato de casa (lo mismo que Viendo.java).

   Cada aparato lo dice al abrir algo de la cuenta, lo repite cada minuto («latido») y lo dice al cerrar. Se distinguen por su id, no por el
   nombre: dos iPhone pueden llamarse igual.
     lista() → [{ id, aparato, que, edad, partido? }]     lo que se ve ahora (edad: ms desde la última vez que lo dijo)
               { id, aparato, que: "", hace }             lo que se ha dejado de ver hace menos de 5 minutos
               { id, aparato, que: "", partido }          un partido por una emisión gratuita: no ocupa la cuenta
   ============================================================================= */
const LATIDO = 3 * 60_000, SIN_LATIDO = 4 * 3600_000, SOLTADO = 5 * 60_000;
const viendo = new Map(), soltados = new Map(), partidos = new Map(), nombres = new Map();

const cabe = (m, id) => id && (m.has(id) || m.size <= 20);
function poner(id, nombre, que, latido) {
  if (!cabe(viendo, id)) return;
  nombres.set(id, nombre);
  if (!que) { if (viendo.delete(id)) soltados.set(id, Date.now()); return; }
  soltados.delete(id);
  viendo.set(id, { que: String(que).slice(0, 200), latido, t: Date.now() });
}
function partido(id, nombre, cual) { if (!cabe(partidos, id)) return; nombres.set(id, nombre); if (cual > 0) partidos.set(id, { cual, t: Date.now() }); else partidos.delete(id); }

function lista() {
  const ahora = Date.now(), l = [], de = id => ({ id, aparato: nombres.get(id) || "Otro aparato" });
  for (const [a, v] of viendo) if (ahora - v.t > (v.latido ? LATIDO : SIN_LATIDO)) { viendo.delete(a); soltados.set(a, ahora); }        // se apagó o se colgó sin avisar
  for (const [a, p] of partidos) if (ahora - p.t > SIN_LATIDO) partidos.delete(a);
  for (const [a, t] of soltados) if (ahora - t > SOLTADO) soltados.delete(a);
  for (const [a, v] of viendo) l.push({ ...de(a), que: v.que, edad: ahora - v.t, ...(partidos.has(a) ? { partido: partidos.get(a).cual } : {}) });
  for (const [a, p] of partidos) if (!viendo.has(a)) l.push({ ...de(a), que: "", partido: p.cual, ...(soltados.has(a) ? { hace: ahora - soltados.get(a) } : {}) });
  for (const [a, t] of soltados) if (!partidos.has(a)) l.push({ ...de(a), que: "", hace: ahora - t });
  return l;
}
module.exports = { poner, partido, lista };

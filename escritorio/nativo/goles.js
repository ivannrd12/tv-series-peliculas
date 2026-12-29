/* =============================================================================
   nativo/goles.js — Avisos de gol de tus equipos (lo mismo que Goles.java en el móvil).

   Qué avisa:
     · goles de los partidos de tus favoritos, y el resultado final;
     · goles de otros partidos de su liga que CAMBIAN el puesto o la zona de tu equipo
       (con la clasificación rehecha con los resultados en juego);
     · (cada cosa se elige en Avisos: goles, final, rivales; las notificaciones llevan los escudos)
     · en otros deportes (NBA…), solo el resultado final de tus favoritos.
   Qué no avisa: nada de un partido que se está viendo aquí o en un aparato de casa.

   Datos de ESPN (gratis, sin clave). Cada día: partidos de hoy de tus competiciones y
   la clasificación de las ligas de tus favoritos; mientras hay algo que mirar, cada
   minuto si juega tu equipo y cada 2 si solo juegan rivales que le pueden mover.
   Funciona con la app abierta o en la bandeja (junto al reloj).
   ============================================================================= */
const almacen = require("./almacen");
const registro = require("./registro");
const red = require("./red");

let cfg = almacen.leer("goles-config", { activo: false });
let dia = almacen.leer("goles-dia", { dia: "", partidos: [], tablas: {}, marcadores: {} });
let temporizador = null;
let notificar = () => {}, partidoQueSeVe = () => 0;

function configurar(o) { notificar = o.notificar || notificar; partidoQueSeVe = o.partidoQueSeVe || partidoQueSeVe; }

const quiere = que => cfg[que] !== false;              // (configuraciones guardadas por versiones anteriores: todo)

/** Nativo.avisosGol(json): {activo, goles, final, rivales, favoritos:[{id,n,dep}], ligas:[{slug,tabla,dep,fam}], cajas, nombre} */
function avisosGol(json) {
  try { cfg = JSON.parse(json); } catch (e) { return; }
  almacen.guardar("goles-config", cfg);
  dia.dia = "";                                     // favoritos o competiciones nuevos: volver a mirar el día
  programar(3000);
}

const hoy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });    // 2026-12-22
const espn = async ruta => JSON.parse((await red.obtener("https://site.api.espn.com/apis" + ruta + (ruta.includes("?") ? "&" : "?") + "lang=es&region=es", { cabeceras: { accept: "application/json" } })).texto);
const clavesFav = () => new Set((cfg.favoritos || []).map(f => `${f.dep || "soccer"}:${f.id}`));
const idsFav = dep => new Set((cfg.favoritos || []).filter(f => (f.dep || "soccer") === dep).map(f => f.id));
const duracion = p => (p.dep === "soccer" ? 135 : 210) * 60;

/** Un partido de ESPN (como espnPartido de la web). */
function partido(e, slug, dep) {
  const c = (e.competitions || [])[0] || {};
  const eq = lado => { const x = (c.competitors || []).find(k => k.homeAway === lado) || {}; return { id: +x.team?.id || 0, n: x.team?.shortDisplayName || x.team?.displayName || "?", l: x.team?.logo || "", g: +x.score || 0 }; };
  const l = eq("home"), v = eq("away");
  return { id: +e.id, ini: Math.round(new Date(e.date) / 1000), liga: slug, dep, estado: e.status?.type?.state || "pre",
    l: { id: l.id, n: l.n, l: l.l }, v: { id: v.id, n: v.n, l: v.l }, gl: l.g, gv: v.g, min: parseInt(e.status?.displayClock, 10) || 0 };
}

/** Clasificación de fútbol de ESPN → [{id, n, pos, pts, dg, zona}] */
function tabla(j) {
  const s = (j.children && j.children[0] && j.children[0].standings) || j.standings || {};
  return (s.entries || []).map(x => {
    const st = Object.fromEntries((x.stats || []).map(k => [k.name || k.type, +k.value || 0]));
    return { id: +x.team?.id || 0, n: x.team?.shortDisplayName || x.team?.displayName || "?", pos: st.rank || 0, pts: st.points || 0,
      dg: st.pointDifferential || 0, zona: x.note?.description || "" };
  });
}

async function prepararDia() {
  if (dia.dia === hoy()) return;
  const favs = clavesFav(), ligas = cfg.ligas || [];
  if (!favs.size || !ligas.length) { dia = { dia: hoy(), partidos: [], tablas: {}, marcadores: {} }; return; }
  const todos = [], tablas = {};
  const fecha = hoy().replace(/-/g, "");
  // ESPN va por el día de EE. UU.: la NBA de esta madrugada es de su "ayer" (se pide también)
  const ayer = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }).replace(/-/g, "");
  const desde = Date.now() / 1000 - 5 * 3600;
  await Promise.all(ligas.map(async l => {
    const dep = l.dep || "soccer";
    for (const f of dep === "soccer" ? [fecha] : [ayer, fecha]) {
      try { for (const e of (await espn(`/site/v2/sports/${dep}/${l.slug}/scoreboard?dates=${f}`)).events || []) { const p = { ...partido(e, l.slug, dep), fam: l.fam || dep }; if (f === fecha || p.ini > desde) todos.push(p); } }
      catch (e) { /* esa competición no contesta: las demás sí */ }
    }
    if (l.tabla && (l.dep || "soccer") === "soccer") {
      try { const t = tabla(await espn(`/v2/sports/soccer/${l.slug}/standings`)); if (t.some(r => idsFav("soccer").has(r.id))) tablas[l.slug] = t; }
      catch (e) { /* sin tabla */ }
    }
  }));
  const fav = p => favs.has(`${p.fam}:${p.l.id}`) || favs.has(`${p.fam}:${p.v.id}`);
  const partidos = todos.filter(p => (fav(p) && (quiere("goles") || quiere("final"))) || (!fav(p) && quiere("rivales") && tablas[p.liga] && puedeMover(tablas[p.liga], idsFav("soccer"), p.l.id, p.v.id)))
    .map(p => ({ ...p, fav: fav(p) }));
  dia = { dia: hoy(), partidos, tablas, marcadores: {} };
  almacen.guardar("goles-dia", dia);
  registro.apuntar(`Avisos de gol: ${partidos.length} partidos que interesan hoy`);
}

/** ¿Alguno de los dos está a 3 puntos o menos de un favorito? (si no, su gol no puede mover a tu equipo) */
function puedeMover(t, favs, l, v) {
  const pts = new Map(t.map(r => [r.id, r.pts]));
  return [...favs].some(f => pts.has(f) && [l, v].some(e => pts.has(e) && Math.abs(pts.get(e) - pts.get(f)) <= 3));
}

/** Como tablaEnVivo de la web: suma los partidos en juego, reordena y la zona va con el puesto. */
function enVivo(t, partidos, marc) {
  const filas = t.map(r => ({ ...r, antes: r.pos })), por = new Map(filas.map(r => [r.id, r]));
  const zonas = new Map(t.map(r => [r.pos, r.zona]));
  for (const p of partidos) {
    const m = marc[p.id]; if (!m) continue;
    const l = por.get(p.l.id), v = por.get(p.v.id); if (!l || !v) continue;
    l.dg += m[0] - m[1]; v.dg += m[1] - m[0];
    if (m[0] > m[1]) l.pts += 3; else if (m[0] < m[1]) v.pts += 3; else { l.pts++; v.pts++; }
  }
  return filas.sort((a, b) => b.pts - a.pts || b.dg - a.dg || a.antes - b.antes).map((r, i) => ({ ...r, pos: i + 1, zona: zonas.get(i + 1) ?? r.zona }));
}

function zona(d = "") {
  d = d.toLowerCase();
  if (d.includes("champions")) return "puestos de Champions";
  if (d.includes("europa league")) return "puestos de Europa League";
  if (d.includes("conference")) return "puestos de Conference";
  if (/relegation|descenso/.test(d)) return "el descenso";
  if (/round of 16|top 8|para octavos/.test(d)) return "puestos de octavos";
  if (d.includes("knockout")) return "el playoff de octavos";
  if (/elimina[td]/.test(d)) return "la eliminación";
  if (/play-?off|play off/.test(d)) return "el playoff de ascenso";
  if (/promotion|ascenso/.test(d)) return "el ascenso directo";
  return "";
}
const de = z => (z.startsWith("el ") ? "del " + z.slice(3) : "de " + z);

function cambioFavoritos(t, partidos, marc, p, antes) {
  const t1 = enVivo(t, partidos, { ...marc, [p.id]: antes }), t2 = enVivo(t, partidos, marc);
  const res = [];
  for (const a of t1) {
    if (!idsFav("soccer").has(a.id)) continue;
    const b = t2.find(x => x.id === a.id);
    if (!b || a.pos === b.pos) continue;
    const za = zona(a.zona), zb = zona(b.zona), sube = b.pos < a.pos;
    const z = za === zb ? "" : sube ? (zb ? ` y entra en ${zb}` : ` y sale ${de(za)}`) : (za ? ` y sale ${de(za)}` : ` y entra en ${zb}`);
    res.push(`el ${b.n} ${sube ? "sube" : "baja"} al ${b.pos}.º${z}`);
  }
  return res.length ? res.join("; ") : null;
}

/** Partidos que se están viendo: aquí y en los aparatos de casa (lo dice la caja). */
async function viendo() {
  const s = new Set();
  const aqui = partidoQueSeVe(); if (aqui) s.add(aqui);
  for (const c of cfg.cajas || []) {
    try { for (const v of JSON.parse((await red.obtener(c + "/viendo" + (cfg.firma ? "?" + cfg.firma : ""), { cabeceras: { accept: "application/json" }, espera: 1500 })).texto)) if (v.partido) s.add(+v.partido); break; }
    catch (e) { /* esa caja no contesta */ }
  }
  return s;
}

/** Una vuelta. Devuelve cuánto esperar a la siguiente (ms). */
async function vuelta() {
  if (!cfg.activo) return null;
  await prepararDia();
  const ahora = Date.now() / 1000;
  const enVentana = dia.partidos.filter(p => ahora >= p.ini - 300 && ahora <= p.ini + duracion(p));
  if (!enVentana.length) {
    const prox = dia.partidos.map(p => p.ini - 300).filter(t => t > ahora).sort((a, b) => a - b)[0];
    return prox ? (prox - ahora) * 1000 : 30 * 60_000;            // sin nada hoy: mirar cada media hora (cambia el día)
  }
  const vistos = await viendo();
  const ligas = new Map(enVentana.filter(p => !vistos.has(p.id)).map(p => [p.liga, p.dep]));
  if (!ligas.size) return 2 * 60_000;
  const marc = {}, minuto = {}, terminados = new Set();
  for (const [slug, dep] of ligas) {
    try {
      for (const e of (await espn(`/site/v2/sports/${dep}/${slug}/scoreboard`)).events || []) {
        const p = partido(e, slug, dep);
        if (p.estado === "pre") continue;
        marc[p.id] = [p.gl, p.gv]; minuto[p.id] = p.min;
        if (p.estado === "post") terminados.add(p.id);
      }
    } catch (e) { /* sin red: otra vez será */ }
  }
  comparar(enVentana, marc, minuto, terminados, vistos);
  return enVentana.some(p => p.fav) ? 30_000 : 2 * 60_000;
}

function comparar(partidos, marc, minuto, terminados, vistos) {
  const antes = dia.marcadores || {}, ahora = {};
  for (const p of partidos) {
    const m = marc[p.id], prev = antes[p.id];
    if (!m) { if (prev) ahora[p.id] = prev; continue; }
    if (prev && prev[3]) { ahora[p.id] = prev; continue; }                  // ya se avisó el final
    const fin = terminados.has(p.id);
    ahora[p.id] = [m[0], m[1], minuto[p.id] || 0, fin];
    const marcador = `${p.l.n} ${m[0]}-${m[1]} ${p.v.n}`;
    const ambos = [p.l.l, p.v.l].filter(Boolean);
    if (fin && prev && p.fav && !vistos.has(p.id)) { if (quiere("final")) notificar("Final: " + marcador, "", null, ambos); continue; }
    if (!prev || vistos.has(p.id) || p.dep !== "soccer") continue;           // otros deportes: solo el final
    if (m[0] === prev[0] && m[1] === prev[1]) continue;
    if (m[0] < prev[0] || m[1] < prev[1]) continue;                          // gol anulado
    const local = m[0] > prev[0], quien = local ? p.l : p.v;
    const texto = `${marcador} (${minuto[p.id] || 0}')`;
    if (p.fav) {
      if (!quiere("goles")) continue;
      const delFav = idsFav("soccer").has(quien.id);
      notificar(`⚽ ${delFav ? "¡" : ""}Gol del ${quien.n}${delFav ? "!" : ""}`, texto, null, [quien.l].filter(Boolean));
    } else if (dia.tablas[p.liga]) {
      const c = cambioFavoritos(dia.tablas[p.liga], partidos, marc, p, [prev[0], prev[1]]);
      if (c) notificar(`⚽ Gol del ${quien.n}: ${c}`, texto, null, [quien.l].filter(Boolean));
    }
  }
  dia.marcadores = ahora;
  almacen.guardar("goles-dia", dia);
}

function programar(espera) {
  clearTimeout(temporizador);
  if (!cfg.activo) return;
  temporizador = setTimeout(async () => {
    let siguiente = 2 * 60_000;
    try { siguiente = await vuelta(); } catch (e) { registro.apuntar("Avisos de gol: " + e.message); }
    if (siguiente != null) programar(Math.min(siguiente, 30 * 60_000));
  }, espera);
}

const empezar = () => programar(5000);
const activo = () => !!cfg.activo;
/** Segundos hasta el próximo partido que interesa hoy (0: ya se juega; -1: no queda ninguno). Para el iPhone. */
function falta() {
  const ahora = Date.now() / 1000, f = dia.partidos.filter(p => ahora <= p.ini + duracion(p) && !(dia.marcadores?.[p.id]?.[3])).map(p => Math.max(0, p.ini - 300 - ahora));
  return dia.dia === hoy() && f.length ? Math.min(...f) : -1;
}
/** Mirar ahora mismo, sin esperar a que toque (iPhone: cuando iOS deja un momento). */
const ahora = () => vuelta().catch(() => null);

module.exports = { configurar, avisosGol, empezar, activo, falta, ahora, _prueba: { enVivo, cambioFavoritos, zona, puedeMover, partido, tabla } };

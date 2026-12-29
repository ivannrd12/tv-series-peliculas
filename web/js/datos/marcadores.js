/* =============================================================================
   datos/marcadores.js — Cómo van los partidos: el resultado, el minuto, los goles, las
   tarjetas, los cuartos, las estadísticas y las alineaciones. Sin pantallas (envivo.js).

   Marcadores.de(id)      lo último que se sabe de un partido:
       { id, liga, estado "pre|in|post", goles: [1, 0], tiempo: "67'", parciales: [[1,0],[0,0]], sucesos, datos, mejores }
   Marcadores.pedir(liga) los de hoy de una competición (ESPN; vale 9 s: ellos lo renuevan cada 1 a 10)
   Marcadores.detalle(f)  todo lo de un partido (cambios, estadísticas, once): es grande, se pide menos

   Lo que se está viendo en pantalla se pone al día solo: cualquier elemento con data-marcador="<id>" se
   rellena cada 15 s mientras se juegue (y si no hay ninguno a la vista, no se pide nada).
   Con Ajustes → Deportes → «Ver los resultados» apagado, no se enseña ningún resultado en ningún sitio.
   ============================================================================= */

const Marcadores = {
  CADA: 15e3, VALE: 9e3,
  _de: new Map(),
  /** ¿Se enseñan los resultados? */
  se: () => Ajustes.valores.resultados !== false,
  de(id) { return this.se() ? this._de.get(+id) || null : null; },
  guardar(m) { const ya = this._de.get(m.id); this._de.set(m.id, ya?.cambios && !m.cambios ? { ...m, cambios: ya.cambios } : m); return m; },

  /** Los partidos de hoy de una competición con su resultado al momento. */
  async pedir(liga, vale = this.VALE) {
    const l = Baloncesto.tiene(liga) ? (await Baloncesto.conResultado(liga)).map(p => ({ ...p, tiempo: tiempoDeJuego(p) }))
      : await Deportes.dato("vivo:" + liga, vale, async () => ((await Deportes.pedirJson(`/site/v2/sports/${deporteDe(liga)}/${liga}/scoreboard`)).events || []).map(e => espnMarcador(e, liga)));
    for (const m of l) this.guardar(m);
    return l;
  },

  /** ¿Puede estar jugándose ahora? (por la hora; si ya se sabe que ha acabado, no) */
  enJuego(f, ahora = Date.now() / 1000) {
    if (!f || f.propio || f.raro || f.sinHora || f.liga === "all" || f.ini > ahora + 60) return false;
    const m = this._de.get(f.id), e = m?.estado || f.estado;
    return e !== "post" && f.ini > ahora - (e === "in" ? 6 : f.deporte === "soccer" ? 3 : 4.5) * 3600;
  },

  // ------------------------------------------------------------- lo que hay en pantalla
  _reloj: 0,
  /** Mirar si hay algo a la vista que poner al día, y ponerlo. Se llama al pintar una pantalla y luego se repite sola. */
  async alDia() {
    clearTimeout(this._reloj);
    if (!Deportes.activo() || !this.se() || !estado.perfil) return;
    this.pintar();                                                                    // lo que ya se sepa, al momento
    const ligas = new Set();
    for (const e of document.querySelectorAll("[data-marcador]")) { const f = Deportes.partido(+e.dataset.marcador); if (f && (this.enJuego(f) || (!this._de.has(f.id) && f.ini < Date.now() / 1000 && !f.propio && f.liga !== "all"))) ligas.add(f.liga); }
    if (!ligas.size) { this._reloj = setTimeout(() => this.alDia(), 60e3); return; }          // (puede que empiece alguno mientras se mira)
    if (!document.hidden && !reproductorAbierto()) { await Promise.all([...ligas].slice(0, 10).map(l => this.pedir(l).then(() => this.pintar()).catch(() => {}))); Eventos.lanzar("marcadores"); }
    clearTimeout(this._reloj); this._reloj = setTimeout(() => this.alDia(), this.CADA);
  },
  pintar(raiz = document) {
    for (const e of raiz.querySelectorAll("[data-marcador]")) {
      const m = this.de(+e.dataset.marcador), html = m && m.estado !== "pre" ? marcadorHTML(m, e.dataset.forma || "") : "";
      if (!html || e._html === html) continue;
      const antes = e._goles, goles = m.goles.join("-");
      e._html = html; e._goles = goles; e.innerHTML = html; e.classList.add("con-marcador"); e.classList.toggle("acabado", m.estado === "post");
      if (antes && antes !== goles) { e.classList.remove("cambia"); void e.offsetWidth; e.classList.add("cambia"); }          // ¡gol!
    }
  },

  // ------------------------------------------------------------- un partido, entero
  /** Todo lo de un partido: se junta lo rápido (marcador, goles y tarjetas) con lo grande (cambios, estadísticas, once y mejores), que se pide menos. */
  async detalle(f, { prisa = false, vale } = {}) {
    if (f.propio) return null;
    const [, r] = await Promise.all([this.pedir(f.liga, vale).catch(() => []), !prisa || Date.now() - (this._resumen?.[f.id] || 0) > (vale ? 25e3 : 55e3) ? Deportes.resumen(f).then(x => { (this._resumen ||= {})[f.id] = Date.now(); return x; }).catch(() => null) : null]);
    const m = this._de.get(f.id), v = r?.vivo;
    if (!m) return v?.goles ? this.guardar({ ...f, ...v }) : null;
    return this.guardar({ ...m, sucesos: masCompletos(v?.sucesos, m.sucesos), datos: v?.datos?.length ? v.datos : m.datos, mejores: v?.mejores?.length ? v.mejores : m.mejores || [], ultimas: v?.ultimas || m.ultimas || [], cambios: true });
  },
};
/** Los del resumen traen cambios y asistencias, pero llegan más tarde: si al marcador ya le consta algo más, lo suyo. */
function masCompletos(a = [], b = []) {
  const cuenta = l => l.filter(x => x.t !== "cambio").length;
  return !a?.length || cuenta(b || []) > cuenta(a) ? [...(b || []), ...(a || []).filter(x => x.t === "cambio")].sort((x, y) => x.orden - y.orden) : a;
}

// ============================================================================= Lo que dice ESPN

/** "67'", "Descanso", "3.er cuarto, 8:32", "Final"… */
function tiempoDeJuego(m) {
  if (m.raro) return m.raro;
  if (m.estado === "post") return "Final";
  if (m.estado !== "in") return "";
  const n = m.periodo || 0, reloj = m.min || "", d = deporteDe(m.liga);
  if (/HALFTIME/.test(m.fase || "")) return "Descanso";
  if (d === "soccer") return /SHOOTOUT|PENAL/.test(m.fase || "") ? "Penaltis" : /END_OF_EXTRATIME|END_OF_REGULATION/.test(m.fase || "") ? "Prórroga" : reloj || "En juego";
  const orden = n === 1 ? "1.er" : n === 3 ? "3.er" : `${n}.º`;
  if (d === "baseball") return n ? `${n}.ª entrada` : "En juego";
  const de = d === "hockey" ? 3 : m.liga === "mens-college-basketball" ? 2 : 4, parte = n > de ? (n > de + 1 ? `${n - de}.ª prórroga` : "Prórroga") : `${orden} ${d === "hockey" || de === 2 ? "tiempo" : "cuarto"}`;
  if (/END_PERIOD/.test(m.fase || "") || /^0?:?0(0|\.0)$/.test(reloj)) return n ? `Fin del ${parte}` : "En juego";
  return n ? parte + (reloj ? `, ${reloj}` : "") : reloj || "En juego";
}
/** Lo mismo en muy corto, para una tarjeta: "3.º 8:32". */
const tiempoCorto = m => m.estado === "in" && !/^(Descanso|Penaltis|\d)/.test(m.tiempo) && deporteDe(m.liga) !== "soccer" && m.periodo ? (/^Fin/.test(m.tiempo) ? `Fin ${m.periodo}.º` : `${/prórroga/i.test(m.tiempo) ? "Pr." : m.periodo + ".º"}${m.min ? " " + m.min : ""}`) : m.tiempo;

/** De la lista de una competición: el partido con lo que está pasando. */
function espnMarcador(e, slug) {
  const p = espnPartido(e, slug), c = e.competitions?.[0] || {}, st = e.status || {}, eq = lado => (c.competitors || []).find(k => k.homeAway === lado) || {}, l = eq("home"), v = eq("away");
  const m = { ...p, periodo: st.period || 0, fase: st.type?.name || "", pen: l.shootoutScore !== undefined && v.shootoutScore !== undefined ? [+l.shootoutScore, +v.shootoutScore] : null };
  m.tiempo = tiempoDeJuego(m);
  const a = l.linescores || [], b = v.linescores || [];
  m.parciales = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i]?.displayValue ?? a[i]?.value ?? "", b[i]?.displayValue ?? b[i]?.value ?? ""]);
  m.sucesos = (c.details || []).map(espnSuceso).filter(Boolean);
  m.datos = espnDatos([l, v].map(x => x.statistics || []), slug);
  m.mejores = espnMejores([l, v].map(x => [+x.team?.id || 0, x.leaders || []]));
  return m;
}

/**
 * Un gol, una tarjeta, un cambio…: { t: "gol" | "penalti" | "propia" | "fallado" | "amarilla" | "roja" | "cambio", min, eq (a quién le vale), n (quién), n2 (asistencia, o el que se va), tanda, orden }.
 * Vale para «details» (la lista) y «keyEvents» (el resumen).
 */
function espnSuceso(x) {
  const tipo = String(x.type?.type || ""), quien = (x.athletesInvolved || (x.participants || []).map(p => p.athlete)).filter(Boolean).map(a => a.displayName || a.fullName || ""), texto = normalizar(x.type?.text);
  const t = x.ownGoal || tipo === "own-goal" || /autogol/.test(texto) ? "propia" : x.redCard || /red-card/.test(tipo) || /roja/.test(texto) ? "roja" : x.yellowCard || /yellow-card/.test(tipo) || /amarilla/.test(texto) ? "amarilla"
    : tipo === "substitution" || /sustitucion/.test(texto) ? "cambio" : /penalt.*(missed|saved|fallad|parad|atajad)/.test(tipo + texto) ? "fallado" : x.scoringPlay || /^(goal|penalty---scored)/.test(tipo) ? (x.penaltyKick || /penal/.test(tipo + texto) ? "penalti" : "gol") : "";
  if (!t) return null;
  return { t, min: x.clock?.displayValue || "", eq: +x.team?.id || 0, n: quien[0] || "", n2: ["gol", "cambio"].includes(t) ? quien[1] || "" : "", tanda: !!x.shootout, orden: (x.period?.number || 0) * 1e5 + (+x.clock?.value || 0) };
}

/** Las estadísticas que se enseñan, por deporte: [clave de ESPN, cómo se llama, ¿es un porcentaje?] */
const QUE_DATOS = {
  soccer: [["possessionPct", "Posesión", 1], ["totalShots", "Tiros"], ["shotsOnTarget", "Tiros a puerta"], ["wonCorners", "Córners"], ["foulsCommitted", "Faltas"], ["offsides", "Fueras de juego"], ["yellowCards", "Amarillas"], ["redCards", "Rojas"], ["saves", "Paradas"], ["accuratePasses", "Pases buenos"]],
  basketball: [["fieldGoalPct", "Tiros de campo", 1], ["threePointFieldGoalPct,threePointPct", "Triples", 1], ["freeThrowPct", "Tiros libres", 1], ["totalRebounds,rebounds", "Rebotes"], ["assists", "Asistencias"], ["steals", "Robos"], ["blocks", "Tapones"], ["totalTurnovers,turnovers", "Pérdidas"], ["pointsInPaint", "Puntos en la pintura"], ["fouls", "Faltas"], ["largestLead", "Mayor ventaja"]],
  football: [["totalYards", "Yardas totales"], ["netPassingYards", "Yardas de pase"], ["rushingYards", "Yardas de carrera"], ["firstDowns", "Primeros downs"], ["thirdDownEff", "Terceros downs"], ["turnovers", "Pérdidas"], ["totalPenaltiesYards", "Castigos"], ["possessionTime", "Posesión"]],
  hockey: [["shotsTotal", "Tiros"], ["hits", "Golpes"], ["powerPlayGoals", "Goles en superioridad"], ["faceoffPercent", "Saques ganados", 1], ["blockedShots", "Tiros bloqueados"], ["penaltyMinutes", "Minutos de castigo"], ["saves", "Paradas"]],
  baseball: [["hits", "Hits"], ["runs", "Carreras"], ["errors", "Errores"], ["avg", "Promedio"]],
};
/** [local, visitante], cada uno la lista de estadísticas de ESPN → [{ n, v: ["58,9 %", "41,1 %"], x: [58.9, 41.1] }] */
function espnDatos([a, b], slug) {
  const de = l => Object.fromEntries((l || []).flatMap(x => x.stats ? x.stats : [x]).map(x => [x.name, x.displayValue ?? x.value])), A = de(a), B = de(b);
  return (QUE_DATOS[deporteDe(slug)] || []).map(([claves, n, pct]) => {
    const k = claves.split(",").find(c => A[c] !== undefined && B[c] !== undefined);
    if (!k) return null;
    const num = t => { const s = String(t), r = /^(\d+):(\d+)$/.exec(s); return r ? +r[1] * 60 + +r[2] : parseFloat(s) || 0; }, ver = t => pct ? `${String(Math.round(num(t))).replace(".", ",")} %` : String(t).replace(".", ",");
    return { n, v: [ver(A[k]), ver(B[k])], x: [num(A[k]), num(B[k])] };
  }).filter(d => d && (d.x[0] || d.x[1]));
}

/** Los mejores de cada equipo: [{ n: "Puntos", eq: [{ n, v }, { n, v }] }] (en hockey, quién ha marcado) */
const QUE_MEJORES = { points: "Puntos", rebounds: "Rebotes", assists: "Asistencias", goals: "Goles", passingYards: "Pase", rushingYards: "Carrera", receivingYards: "Recepción", sacks: "Placajes al quarterback" };
function espnMejores([[, a], [, b]]) {
  const uno = l => l?.athlete ? { n: l.athlete.displayName || l.athlete.fullName || "?", v: String(l.displayValue ?? l.value ?? "").replace(/ INT\./, "").replace(/YDS?/g, "yardas").replace(/\bCAR\b/, "carreras").replace(/\bREC\b/, "recepciones") } : null, de = (l, k) => (l.find(x => x.name === k)?.leaders || []).map(uno).filter(Boolean);
  return Object.entries(QUE_MEJORES).map(([k, n]) => { const x = de(a, k), y = de(b, k); return !x.length && !y.length ? null : { n, eq: [x, y].map(l => k === "goals" ? l.slice(0, 5) : l.slice(0, 1)) }; }).filter(Boolean);
}

/** Del resumen de un partido (el grande), lo que está pasando. */
function espnVivo(j, f) {
  const d = deporteDe(f.liga), ids = [f.local.id, f.visit.id], por = (l, k = "team") => ids.map(id => (l || []).find(x => +x[k]?.id === id)), res = {};
  const c = j.header?.competitions?.[0], g = ids.map(id => (c?.competitors || []).find(x => +(x.team?.id || x.id) === id));
  if (g[0] && g[1] && g[0].score !== undefined) {
    const st = c.status || {};
    Object.assign(res, { goles: g.map(x => +x.score || 0), estado: st.type?.state || f.estado, periodo: st.period || 0, fase: st.type?.name || "", min: st.displayClock || "", parciales: (g[0].linescores || []).map((x, i) => [x.displayValue ?? "", g[1].linescores?.[i]?.displayValue ?? ""]) });
    res.tiempo = tiempoDeJuego({ ...f, ...res });
  }
  res.sucesos = d === "soccer" ? (j.keyEvents || []).map(espnSuceso).filter(Boolean)
    : (j.scoringPlays || (d === "baseball" ? (j.plays || []).filter(p => p.scoringPlay) : [])).map(p => ({ t: "anota", min: `${p.period?.number || ""}.º ${p.clock?.displayValue || ""}`.trim(), eq: +p.team?.id || 0, n: limpiarJugada(p.text), que: p.scoringType?.displayName || "", r: [p.homeScore, p.awayScore], orden: 0 }));
  res.datos = espnDatos(por(j.boxscore?.teams).map(t => t?.statistics || []), f.liga);
  res.mejores = espnMejores(por(j.leaders).map((t, i) => [ids[i], t?.leaders || []]));
  // En baloncesto se anota demasiado para decirlo todo: las últimas canastas
  if (d === "basketball") res.ultimas = (j.plays || []).filter(p => p.scoringPlay).slice(-8).reverse().map(p => ({ min: `${p.period?.number || ""}.º ${p.clock?.displayValue || ""}`, eq: +p.team?.id || 0, n: quienAnota(p.text), que: p.scoreValue === 3 ? "triple" : p.scoreValue === 1 ? "tiro libre" : "canasta", r: [p.homeScore, p.awayScore] }));
  return res;
}
const quienAnota = t => String(t || "").split(/ anota | makes | convierte | encesta /)[0].slice(0, 40);
/** "Eddy Pineiro 21 Yd Gol de Campo" y "Xavier Brown 4 Yd Run (Will Bettridge Kick)" → en español y sin el punto extra */
const limpiarJugada = t => String(t || "").replace(/\s*\([^)]*\)\s*$/, "").replace(/(\d+) Yds? /i, "$1 yardas, ").replace(/pass from/i, "a pase de").replace(/\bField Goal\b/i, "gol de campo").replace(/\bRun\b/, "carrera").replace(/Interception Return/i, "intercepción").replace(/Fumble (Return|Recovery)/i, "balón suelto").replace(/Gol de Campo/, "gol de campo");

/** Los que salen de titulares. En fútbol vienen en «rosters»; en baloncesto y béisbol, en las estadísticas de cada jugador. */
function espnAlineaciones(j) {
  const puesto = p => p.position?.abbreviation || "", lin = p => [p.jersey || p.athlete?.jersey || "", p.athlete?.displayName || "?", puesto(p) || p.athlete?.position?.abbreviation || "", p.position?.name || p.athlete?.position?.name || ""];
  const de = (j.rosters || []).filter(r => (r.roster || []).some(p => p.starter)).map(r => ({ equipo: +r.team?.id || 0, formacion: r.formation || "", entrenador: r.coach?.[0]?.displayName || "", titulares: r.roster.filter(p => p.starter).map(lin), suplentes: r.roster.filter(p => !p.starter).map(lin) }));
  if (de.length) return de;
  return (j.boxscore?.players || []).map(t => {
    const vistos = new Set(), todos = (t.statistics || []).flatMap(g => (g.athletes || []).map(a => { const i = (g.names || g.labels || []).indexOf("PTS"); return { ...a, pts: i >= 0 ? a.stats?.[i] : undefined }; })).filter(a => a.athlete?.id && !vistos.has(a.athlete.id) && vistos.add(a.athlete.id));
    const poner = a => [...lin(a), a.pts];
    return { equipo: +t.team?.id || 0, formacion: "", entrenador: "", titulares: todos.filter(a => a.starter).map(poner), suplentes: todos.filter(a => !a.starter && !a.didNotPlay).map(poner) };
  }).filter(t => t.titulares.length >= 5);
}

/** El once sobre el campo: [[portero], [defensas]…], cada línea de izquierda a derecha. null si no cuadra con la formación (entonces, en lista). */
function onceEnElCampo(a) {
  const lineas = String(a.formacion || "").split("-").map(Number).filter(n => n > 0 && n < 7);
  if (a.titulares.length !== 11 || lineas.reduce((x, y) => x + y, 0) !== 10) return null;
  const fila = p => /goalkeeper/i.test(p) ? 0 : /back|defender/i.test(p) ? 1 : /defensive mid/i.test(p) ? 2 : /attacking mid/i.test(p) ? 4 : /midfield/i.test(p) ? 3 : /forward|striker|winger/i.test(p) ? (/^(forward|striker)$/i.test(p) ? 6 : 5) : -1;
  const lado = p => { const c = /center/i.test(p) || /attacking|defensive/i.test(p) && !/ (left|right)$/i.test(p); return /left/i.test(p) ? (c ? -1 : -2) : /right/i.test(p) ? (c ? 1 : 2) : 0; };
  const l = a.titulares.map((t, i) => ({ t, i, f: fila(t[3] || ""), x: lado(t[3] || "") }));
  if (l.some(x => x.f < 0) || l.filter(x => !x.f).length !== 1) return null;
  const campo = l.filter(x => x.f).sort((x, y) => x.f - y.f || x.i - y.i), res = [l.filter(x => !x.f).map(x => x.t)];
  for (const n of lineas) res.push(campo.splice(0, n).sort((x, y) => x.x - y.x || x.i - y.i).map(x => x.t));
  return res;
}

for (const e of ["deportes", "perfil"]) Eventos.escuchar(e, () => setTimeout(() => Marcadores.alDia(), 400));
document.addEventListener("visibilitychange", () => { if (!document.hidden) Marcadores.alDia(); });

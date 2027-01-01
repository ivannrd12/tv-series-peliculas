/* =============================================================================
   datos/baloncesto.js — Las competiciones que ESPN no tiene: Liga Endesa (y su Copa y su Supercopa),
   Euroliga y EuroCup. Todo público, gratis y sin clave, pedido desde el aparato de cada uno.

   Fuentes:
     acb.com            la página del calendario lleva dentro la temporada entera (equipos, horas y resultados)
     EuroLeague         su API pública: todos los partidos de la temporada
   (Su otra API, api2.acb.com, pide una clave que no es nuestra; y la gratuita de TheSportsDB no deja publicar una app.)
   Con una sola petición por competición sale todo: los partidos de un día, los próximos, la clasificación (se
   calcula aquí), el balance, la forma y los enfrentamientos. deportes.js pregunta aquí si Baloncesto.tiene(slug),
   y lo que se devuelve tiene la misma forma que lo de ESPN (espnPartido, espnTabla…).

   Los equipos son los de clubes.js, con su mismo id: un favorito de antes («e:club:3») vale igual, y el partido
   de la guía y el de aquí son el mismo. Si una fuente cambia o no contesta, se sigue con lo último guardado (que es
   el calendario entero, y se conserva tres semanas) y con lo que diga la guía: nada se rompe.
   ============================================================================= */

/** Un equipo en cada fuente → su id en TABLA_CLUBES. */
const CLUBES_ACB = { 9: 1, 2: 2, 14: 3, 13: 4, 3: 5, 8: 6, 549: 7, 4: 8, 28: 9, 12: 10, 10: 11, 16: 12, 591: 13, 25: 14, 22: 15, 658: 16, 57: 17, 657: 18 };
const CLUBES_EURO = { MAD: 1, BAR: 2, PAM: 4, BAS: 5, BGS: 7, TNF: 9, MAN: 11, PAN: 31, OLY: 32, ULK: 33, IST: 34, ZAL: 35, TEL: 36, HTA: 37, MIL: 38, VIR: 39, MUN: 40, PAR: 41, RED: 42, ASV: 43, PRS: 44, DUB: 45, BES: 46,
  ARI: 48, TRT: 49, BAH: 50, BLK: 51, BOS: 52, BUD: 53, LJU: 54, BOU: 55, TRN: 56, JER: 57, LEM: 58, LKB: 59, LLI: 60, MRO: 61, NAP: 62, KLA: 63, NIN: 64, PAO: 65, ULM: 66, RIG: 67, BCR: 68, RTK: 69, SIA: 70, FRA: 71, WRO: 72, BUR: 73, TTK: 74, CLU: 75, VNC: 76 };

/** Un balón con dos letras, para las competiciones cuyo logo no da su fuente. */
const balon = (co, t) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="200" height="200"><circle cx="50" cy="50" r="48" fill="#${co}"/><path d="M50 2v96M2 50h96M17 16c18 20 18 48 0 68M83 16c-18 20-18 48 0 68" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="4"/><text x="50" y="${t.length > 2 ? 61 : 63}" font-family="Archivo,Arial,sans-serif" font-weight="800" font-size="${t.length > 2 ? 32 : 38}" text-anchor="middle" fill="#fff">${t}</text></svg>`);
const LOGO_ACB = balon("e3500a", "ACB");

/** Lo que se guarda de una temporada: { eq: [{id, n, a, co, co2}], p: [[id, ini, estado, jornada (0 = no es de la liga regular), local, visitante, tantos, tantos, fase, grupo]] } (local y visitante: su puesto en eq). */
const Baloncesto = {
  LIGAS: {
    "acb": { url: () => "https://acb.com/es/liga/calendario", leer: t => leerAcb(t), logo: LOGO_ACB },
    // Copa y Supercopa se juegan en unos días sueltos: fuera de esos meses ni se pregunta
    "acb.copa": { url: () => "https://acb.com/es/liga/calendario?competicion=2", leer: t => leerAcb(t), meses: [0, 1, 2], logo: LOGO_ACB },
    "acb.supercopa": { url: () => "https://acb.com/es/liga/calendario?competicion=3", leer: t => leerAcb(t), meses: [7, 8, 9], logo: LOGO_ACB },
    "euroliga": { url: a => `https://api-live.euroleague.net/v2/competitions/E/seasons/E${a}/games?limit=500`, leer: t => leerEuroliga(JSON.parse(t), 0), logo: balon("f26a21", "EL") },
    "eurocup": { url: a => `https://api-live.euroleague.net/v2/competitions/U/seasons/U${a}/games?limit=500`, leer: t => leerEuroliga(JSON.parse(t), 1), logo: balon("0a64b4", "EC") },
  },
  CABECERAS: { "User-Agent": "Mozilla/5.0 (compatible; TVSP/3)", "Accept-Language": "es" },
  tiene: slug => Object.hasOwn(Baloncesto.LIGAS, slug),
  logo: slug => Baloncesto.LIGAS[slug]?.logo || "",
  /** El año en que empieza la temporada de una fecha (cambia en agosto). */
  ano: (d = new Date()) => d.getFullYear() - (d.getMonth() < 7 ? 1 : 0),

  // ------------------------------------------------------------- la temporada entera, guardada
  _fallo: {},                                     // slug → cuándo falló: no se insiste hasta pasados 10 min
  guardada(slug) {
    const k = "temp:" + slug;
    if (Deportes._mem[k]) return Deportes._mem[k];
    const x = leerJSON("dep:" + k); return x && (Deportes._mem[k] = x);
  },
  /** Cuánto vale lo guardado: con un partido en juego, 5 min; si hoy se juega, media hora; si no, 6 h. */
  vale(slug) {
    const ahora = Date.now() / 1000, l = (this.guardada(slug)?.datos.p || []).filter(p => p[2] === "pre" || p[2] === "in");
    return l.some(p => p[1] < ahora + 900 && p[1] > ahora - 3.5 * 3600) ? 5 * 60e3 : l.some(p => Math.abs(p[1] - ahora) < 14 * 3600) ? 30 * 60e3 : 6 * 3600e3;
  },
  async temporada(slug, vale = this.vale(slug)) {
    const L = this.LIGAS[slug];
    if (L.meses && !L.meses.includes(new Date().getMonth())) return this.guardada(slug)?.datos || { eq: [], p: [] };
    const t = await Deportes.dato("temp:" + slug, vale, async () => {
      if (Date.now() - (this._fallo[slug] || 0) < 10 * 60e3) throw new Error("no contesta");
      try {
        for (let vez = 0; ; vez++) {
          try { return L.leer(await this.pedir(L.url(this.ano()))); }
          catch (e) { if (vez || !/sin datos/.test(e.message)) throw e; await new Promise(ok => setTimeout(ok, 1500)); }     // (a veces la página llega sin datos: una vez más)
        }
      } catch (e) { this._fallo[slug] = Date.now(); throw e; }
    });
    // Mientras no hay Copa (o Supercopa), su página puede traer los partidos de la Liga: esos ya están, con el mismo número, y no se repiten
    if (L.meses && t.p.length) { const liga = new Set((await this.temporada("acb").catch(() => null))?.p.map(p => p[0]) || []); if (t.p.some(p => liga.has(p[0]))) t.p = t.p.filter(p => !liga.has(p[0])); }
    return this.alDia(t, slug);
  },
  /** Los equipos que no están en la tabla (un recién ascendido) se apuntan; y todos, con el escudo que lleven hoy. */
  alDia(t, slug) {
    for (const e of t.eq) { if (e.id >= 5000) Clubes.apuntar({ ...e, l: "club:" + e.id, sig: siglas(e.n), liga: COMPETICIONES[slug][0], nombres: [e.n, ...e.a].map(x => Clubes_llave(x)) }); Escudos.poner("club:" + e.id, e.u); }
    return t;
  },
  pedir: url => EN_APP && Nativo.pedirWebCon ? pedirSinNavegador(url, Baloncesto.CABECERAS) : pedirSinNavegador(url),

  // ------------------------------------------------------------- con la forma de ESPN
  /** Un partido guardado → como los de espnPartido (juego: para saber que es baloncesto). */
  partido(slug, t, p) {
    const [id, ini, estado, jornada, l, v, gl, gv, fase] = p, eq = i => { const e = t.eq[i], c = Clubes.porId.get(e.id); return { id: e.id, n: c?.n || e.n, a: e.a, l: "club:" + e.id, co: c?.co || e.co, co2: c?.co2 || e.co2, juego: "baloncesto" }; };
    return { id, ini, estado, liga: slug, deporte: "club", juego: "baloncesto", comp: COMPETICIONES[slug][0], ronda: jornada ? `regular-season ${jornada}` : fase || "", local: eq(l), visit: eq(v), goles: [gl, gv], min: "" };
  },
  /** Los de un día, contado como los de ESPN (el de Nueva York): así vale igual desde cualquier sitio. */
  async partidosDia(slug, dia) { const t = await this.temporada(slug), mitad = Date.parse(dia + "T17:00:00Z") / 1000; return t.p.filter(p => Math.abs(p[1] - mitad) < 86400 && diaDeESPN(p[1]) === dia).map(p => this.partido(slug, t, p)); },
  async clasificacion(slug) { return tablaBaloncesto(await this.temporada(slug), slug); },
  /** Los equipos: los de la temporada o, sin red, los que dice la tabla de clubes. */
  async equiposLiga(slug) {
    const t = await this.temporada(slug).catch(() => null), l = t?.eq.length ? t.eq.map(e => Clubes.porId.get(e.id)).filter(Boolean) : [...Clubes.porId.values()].filter(c => c.deporte === "baloncesto" && c.liga.split(", ").includes(COMPETICIONES[slug][0]));
    return l.map(c => ({ id: c.id, n: c.n, l: c.l }));
  },
  /** Los partidos de un equipo, por fecha. */
  async deEquipo(slug, id) { const t = await this.temporada(slug); return t.p.filter(p => t.eq[p[4]].id === id || t.eq[p[5]].id === id).sort((a, b) => a[1] - b[1]).map(p => this.partido(slug, t, p)); },
  async proximos(slug, id) { const ahora = Date.now() / 1000; return (await this.deEquipo(slug, id)).filter(p => (p.estado === "pre" || p.estado === "in") && p.ini > ahora - 2.5 * 3600).slice(0, 8); },
  async jugados(slug, id) { return { campo: null, partidos: (await this.deEquipo(slug, id)).filter(p => p.estado === "post").reverse().slice(0, 6) }; },
  async infoEquipo(slug, id) {
    const c = Clubes.porId.get(id), r = (await this.clasificacion(slug).catch(() => [])).find(x => x.id === id);
    return { co: c?.co || "", co2: c?.co2 || "", casa: r?.casa || "", fuera: r?.fuera || "", campo: null };
  },
  /** Forma de los dos y las veces que se han visto esta temporada (en esta competición y en las demás que ya se tengan). No hay quintetos. */
  async resumen(f) {
    const racha = {}, eq = [f.local.id, f.visit.id];
    for (const id of eq) racha[id] = (await this.deEquipo(f.liga, id)).filter(p => p.estado === "post" && p.id !== f.id).slice(-5).map(p => (p.goles[0] > p.goles[1]) === (p.local.id === id) ? "W" : "L").join("");
    const h2h = Object.keys(this.LIGAS).flatMap(s => { const t = this.guardada(s)?.datos; return !t ? [] : t.p.filter(p => p[2] === "post" && p[0] !== f.id && eq.includes(t.eq[p[4]].id) && eq.includes(t.eq[p[5]].id)).map(p => this.partido(s, t, p)); });
    return { racha, h2h: h2h.sort((a, b) => b.ini - a.ini).slice(0, 5).map(p => ({ ini: p.ini, comp: p.comp, local: p.local, visit: p.visit, goles: p.goles })), alineaciones: [] };
  },
  /** Los de hoy que se están jugando o ya han acabado, con su resultado (sus páginas lo renuevan cada minuto o dos). */
  async conResultado(slug) { const ahora = Date.now() / 1000, t = await this.temporada(slug, 55e3); return t.p.filter(p => p[6] + p[7] > 0 && p[1] > ahora - 14 * 3600 && ["in", "post"].includes(p[2])).map(p => this.partido(slug, t, p)); },
  /** Un partido por su número, de lo guardado (sin pedir nada): así se abre la ficha de cualquiera de la temporada. */
  porNumero(id) { for (const s of Object.keys(this.LIGAS)) { const t = this.guardada(s)?.datos, p = t?.p.find(x => x[0] === id); if (p) return this.partido(s, t, p); } return null; },
  /** En cuáles de estas competiciones puede jugar un club: {slug: {n, tabla}} (la Copa y la Supercopa, en sus meses). */
  deClub(id) {
    const c = Clubes.porId.get(id), mes = new Date().getMonth();
    if (c?.deporte !== "baloncesto") return {};
    const suyas = Object.keys(this.LIGAS).filter(s => { const L = this.LIGAS[s], n = COMPETICIONES[s.split(".")[0]][0];
      return L.meses ? L.meses.includes(mes) && c.liga.includes(n) : c.liga.split(", ").includes(n) || this.guardada(s)?.datos.eq.some(e => e.id === id); });
    return Object.fromEntries(suyas.map(s => [s, { n: COMPETICIONES[s][0], tabla: !!COMPETICIONES[s][2] }]));
  },
};

// ============================================================================= Fuentes
// Lo único que sabe cómo responde cada una. Si cambian algo, se arregla aquí (y mientras, se sigue con la guía).

/** Los datos que lleva dentro una página hecha con Next.js (self.__next_f.push([1,"…"])), en un solo texto. */
function textoNext(html) {
  const abre = 'self.__next_f.push([1,"', trozos = [];
  for (let i = html.indexOf(abre); i >= 0; i = html.indexOf(abre, i)) {
    let fin = i + abre.length;
    for (;; fin++) { fin = html.indexOf('"', fin); if (fin < 0) return trozos.join(""); let b = fin; while (html[b - 1] === "\\") b--; if ((fin - b) % 2 === 0) break; }     // la comilla que cierra: sin \ delante
    try { trozos.push(JSON.parse(html.slice(i + abre.length - 1, fin + 1))); } catch (e) { /* un trozo raro: los demás valen */ }
    i = fin;
  }
  return trozos.join("");
}
/** La lista JSON que sigue a una marca ('"rounds":['), entera; null si no está o está cortada. */
function listaTras(texto, marca, desde = 0) {
  const i = texto.indexOf(marca, desde), ini = i + marca.length - 1;
  if (i < 0) return null;
  for (let k = ini, nivel = 0; k < texto.length; k++) {
    const c = texto[k];
    if (c === '"') { for (k++; k < texto.length && texto[k] !== '"'; k++) if (texto[k] === "\\") k++; }
    else if (c === "[" || c === "{") nivel++;
    else if ((c === "]" || c === "}") && !--nivel) { try { return JSON.parse(texto.slice(ini, k + 1)); } catch (e) { return null; } }
  }
  return null;
}

/** acb.com/es/liga/calendario → la temporada. Los equipos van una vez, y cada partido los nombra ("$30:props:data:teams:14"). */
function leerAcb(html) {
  const texto = textoNext(html), rounds = listaTras(texto, '"rounds":[');
  let teams = [];                                                    // (puede haber otras listas con ese nombre, en los filtros: la que más equipos tenga)
  for (let i = texto.indexOf('"teams":['); i >= 0; i = texto.indexOf('"teams":[', i + 1)) { const l = (listaTras(texto, '"teams":[', i) || []).filter(t => t?.fullName || t?.shortName); if (l.length > teams.length) teams = l; }
  if (!rounds || (rounds.length && !teams.length)) throw new Error("la página de la ACB ha llegado sin datos");
  const raiz = { rounds, teams }, eq = [], sitio = new Map(), p = [];
  // Una referencia de Next: el camino hasta el objeto, contado desde "teams" o "rounds"
  const ver = (x, n = 0) => { if (typeof x !== "string") return x; const c = x.split(":"), i = c.findIndex(y => y === "teams" || y === "rounds"); if (x[0] !== "$" || i < 0 || n > 4) return null; let o = raiz; for (const y of c.slice(i)) o = ver(o, n + 1)?.[y]; return ver(o, n + 1); };
  const equipo = x => {
    const t = ver(x), nombre = t?.fullName || t?.shortName;
    if (!nombre) return -1;
    const id = CLUBES_ACB[t.clubId] || Clubes.buscar(nombre, "baloncesto")[0]?.id || 5000 + (+t.clubId || numeroDe(Clubes_llave(nombre)) % 4000);
    if (!sitio.has(id)) {
      const hex = c => /^#[0-9a-f]{6}$/i.test(c || "") ? c.slice(1).toLowerCase() : "", neg = t.secondaryLogo;
      sitio.set(id, eq.push({ id, n: nombre, a: [...new Set([t.shortName, t.fullName])].filter(y => y && y !== nombre), co: hex(t.primaryColorHex), co2: hex(t.textColorHex), u: neg && (t.contrastRequired || /neg|oscur/i.test(neg)) ? neg : t.logo || neg || "" }) - 1);
    }
    return sitio.get(id);
  };
  for (const r of rounds.map(x => ver(x)).filter(Boolean)) for (const m of (ver(r.matches) || []).map(x => ver(x)).filter(Boolean)) {
    const ini = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(m.startDateTime || "") ? m.startDateTime : m.startDateTime + "Z") / 1000, l = equipo(m.homeTeam), v = equipo(m.awayTeam), st = String(m.matchStatus || "").toUpperCase();
    if (!m.id || !ini || l < 0 || v < 0 || l === v || st === "UNSCHEDULED") continue;                // (los de las eliminatorias que aún no tienen fecha)
    const estado = /^(FINALIZED|FINISHED|ENDED)$/.test(st) ? "post" : st === "POSTPONED" ? "PST" : /^(CANCELL?ED|SUSPENDED)$/.test(st) ? "CANC" : !/^NOT_/.test(st) && /LIVE|PROGRESS|PLAYING|STARTED|HALF|QUARTER|OVERTIME/.test(st) ? "in" : "pre";
    p.push([1_300_000_000 + (+m.id % 9_000_000), ini, estado, +r.roundNumber || 0, l, v, +m.homeTeamScore || 0, +m.awayTeamScore || 0, "", ""]);
  }
  // La liga regular son dos vueltas: lo que venga después (o un cruce repetido) es de los playoffs
  const max = 2 * (eq.length - 1), vistos = new Set();
  p.sort((a, b) => a[1] - b[1]);
  if (eq.length >= 12) for (const x of p) { const k = x[4] + "-" + x[5]; if (x[3] > max || vistos.has(k)) { x[3] = 0; x[8] = "Playoff por el título"; } vistos.add(k); }
  else for (const r of rounds.map(x => ver(x)).filter(Boolean)) { const fase = { 4: "Cuartos de final", 2: "Semifinales", 1: "Final" }[(ver(r.matches) || []).length] || ""; for (const x of p) if (x[3] === +r.roundNumber && !x[8]) { x[8] = fase; } }
  if (eq.length < 12) for (const x of p) x[3] = 0;
  return { eq, p };
}

/** api-live.euroleague.net → lo mismo (cual: 0 = Euroliga, 1 = EuroCup). */
function leerEuroliga(j, cual) {
  if (!Array.isArray(j?.data)) throw new Error("la Euroliga ha contestado otra cosa");
  const eq = [], sitio = new Map(), p = [];
  const equipo = c => {
    if (!c?.code || c.isVirtual) return -1;                          // «Ganador de…»: aún no se sabe quién
    const id = CLUBES_EURO[c.code] || 10_000 + parseInt(String(c.code).replace(/[^a-z0-9]/gi, "").slice(0, 4), 36);
    if (!sitio.has(id)) sitio.set(id, eq.push({ id, n: c.abbreviatedName || c.name || c.code, a: [...new Set([c.name, c.editorialName].filter(Boolean))], co: "", co2: "", u: id > 30 ? c.images?.crest || "" : "" }) - 1);
    return sitio.get(id);
  };
  for (const m of j.data) {
    const ini = Date.parse(m.utcDate || "") / 1000, l = equipo(m.local?.club), v = equipo(m.road?.club), liga = (m.phaseType?.code || "RS") === "RS", grupo = String(m.group?.rawName || m.group?.name || "");
    if (!m.gameCode || !ini || l < 0 || v < 0) continue;
    p.push([1_310_000_000 + cual * 1_000_000 + (+m.season?.year % 100 || 0) * 10_000 + +m.gameCode, ini, m.played ? "post" : /cancel/i.test(m.gameStatus) ? "CANC" : /postpon/i.test(m.gameStatus) ? "PST" : /live|playing/i.test(m.gameStatus) ? "in" : "pre",
      liga ? +m.round || 0 : 0, l, v, +m.local.score || 0, +m.road.score || 0, liga ? "" : m.phaseType?.name || m.roundName || "", liga && /^(group )?[a-h]$/i.test(grupo) ? "Grupo " + grupo.slice(-1).toUpperCase() : ""]);
  }
  return { eq, p: p.sort((a, b) => a[1] - b[1]) };
}

/**
 * La clasificación, contada de los partidos ya jugados: por victorias (en %, mientras haya aplazados) y, a igualdad, por lo que
 * hayan hecho entre ellos si ya han jugado todos los partidos que tienen entre sí; si no, por la diferencia de puntos general.
 */
function tablaBaloncesto(t, slug) {
  const filas = t.eq.map(e => { const c = Clubes.porId.get(e.id); return { id: e.id, n: c?.n || e.n, l: "club:" + e.id, g: 0, p: 0, gf: 0, gc: 0, cg: 0, cp: 0, fg: 0, fp: 0, serie: [], grupo: "" }; });
  const liga = t.p.filter(p => p[3]), hechos = liga.filter(p => p[2] === "post");
  for (const p of liga) for (const i of [p[4], p[5]]) filas[i].grupo ||= p[9] || "";
  for (const [, , , , l, v, a, b] of hechos) {
    const L = filas[l], V = filas[v], gana = a > b;
    L.gf += a; L.gc += b; V.gf += b; V.gc += a;
    if (gana) { L.g++; L.cg++; V.p++; V.fp++; } else { L.p++; L.cp++; V.g++; V.fg++; }
    L.serie.push(gana); V.serie.push(!gana);
  }
  const suyos = new Set(liga.flatMap(p => [p[4], p[5]])), pct = r => r.g / ((r.g + r.p) || 1), general = (a, b) => (b.gf - b.gc) - (a.gf - a.gc) || b.gf - a.gf;
  const orden = [];
  for (const grupo of [...new Set(filas.filter((_, i) => suyos.has(i)).map(r => r.grupo))].sort()) {
    const lista = filas.filter((r, i) => suyos.has(i) && r.grupo === grupo).sort((a, b) => pct(b) - pct(a) || b.g - a.g || general(a, b)), puestos = [];
    for (let i = 0; i < lista.length;) {
      const iguales = lista.slice(i).filter(r => pct(r) === pct(lista[i]) && r.g === lista[i].g), son = new Set(iguales.map(r => filas.indexOf(r)));
      const entre = iguales.length > 1 ? liga.filter(p => son.has(p[4]) && son.has(p[5])) : [];
      if (entre.length && entre.every(p => p[2] === "post")) {
        const m = new Map(iguales.map(r => [r, [0, 0]]));
        for (const p of entre) { const d = p[6] - p[7], L = m.get(filas[p[4]]), V = m.get(filas[p[5]]); L[1] += d; V[1] -= d; (d > 0 ? L : V)[0]++; }
        iguales.sort((a, b) => m.get(b)[0] - m.get(a)[0] || m.get(b)[1] - m.get(a)[1] || general(a, b));
      }
      puestos.push(...iguales); i += iguales.length;
    }
    puestos.forEach((r, i) => {
      const pj = r.g + r.p, ult = r.serie.slice(-10), ganados = ult.filter(Boolean).length; let k = 0; while (k < r.serie.length && r.serie.at(-1 - k) === r.serie.at(-1)) k++;
      orden.push({ pos: i + 1, id: r.id, n: r.n, l: r.l, pts: r.g, pj, g: r.g, e: 0, p: r.p, dg: r.gf - r.gc, pct: pct(r), grupo, zona: slug !== "acb" ? "" : i < 8 ? "Playoff por el título" : i >= puestos.length - 2 ? "Descenso" : "",
        gf: r.gf, gc: r.gc, ppg: pj ? r.gf / pj : 0, oppg: pj ? r.gc / pj : 0, casa: `${r.cg}-${r.cp}`, fuera: `${r.fg}-${r.fp}`, l10: pj ? `${ganados}-${ult.length - ganados}` : "", racha: k ? (r.serie.at(-1) ? "V" : "D") + k : "" });
    });
  }
  return orden;
}

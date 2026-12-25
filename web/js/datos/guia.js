/* =============================================================================
   datos/guia.js — La guía de programación (y lo que sale de ella).

   Guia            descarga y lee la guía; se guarda en Catalogo.epg
   canalesGuia()   los canales con programación (para la pantalla Guía y los avisos)
   partidosDeHoy() los partidos en directo de hoy (fila de Inicio) · otrosDirectos() lo demás: motor, esquí, tenis…
   MARCA_DIRECTO / NO_PARTIDO   reconocer emisiones en directo y previas/resúmenes
   ============================================================================= */

// ---------------------------------------------------------------------
// Es una guía pública (XMLTV "dobleM"): 8 MB comprimida, 94 MB descomprimida.
// Para no llenar la memoria del móvil o de la tele no se carga entera:
// se descomprime y se lee a trozos (streaming) y de cada trozo solo se
// guardan los programas de los canales de TU lista y de las próximas 36 h.
// Se actualiza como mucho cada 12 h y se guarda en el aparato.
// Los nombres se emparejan igual que en el PC (core/epg.py):
// "M+ LaLiga TV HD", "M+ LaLigaTVHD" y "m+ laliga tv" -> "m+laliga".
// ---------------------------------------------------------------------
const Guia = {
  FUENTE: "https://raw.githubusercontent.com/davidmuma/EPG_dobleM/master/guiatv.xml.gz",
  CADA: 12 * 3600 * 1000,
  CALIDAD: /(uhd|fhd|hd|sd|4k|1080p?|720p?|hevc|h265|tv|full)$/,
  ALIAS: [["lcampeones", "ligadecampeones"], ["lcampeon", "ligadecampeones"],
          ["ligacampeones", "ligadecampeones"]],
  /** Canales que las listas escriben de otra forma que la guía (el nombre entero, ya normalizado). */
  OTROS_NOMBRES: { vamos: "m+vamos", mlaliga: "m+laliga", mligadecampeones: "m+ligadecampeones", "m+deporte": "m+deportes",
    dazn1esp: "dazn1", dazn2esp: "dazn2", esport3cat: "esport3" },
  /** Si cambia la forma de leer la guía, este número sube y la guardada se vuelve a descargar. */
  VERSION: 3,
  /** Foto y sinopsis, solo de lo que empieza en las próximas 30 h (lo demás, solo el título): así ocupa poco. */
  EXTRAS: 30 * 3600,

  /** Normaliza un nombre de canal para poder compararlo. */
  claveCanal(nombre) {
    let t = nombre.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    t = t.replaceAll("movistar+", "m+").replaceAll("movistar ", "m+");
    t = t.replace(/\(.*?\)|\[.*?\]/g, "")             // quita (backup), [ES]…
         .replace(/\s\d{3,}\s*$/, "")                  // "… HD 235"
         .replace(/[^a-z0-9+]/g, "").replace(/\++$/, "");
    for (const [a, b] of this.ALIAS) if (t.includes(a) && !t.includes(b)) t = t.replaceAll(a, b);
    let antes;
    do { antes = t; t = t.replace(this.CALIDAD, "").replace(/\++$/, ""); } while (antes !== t);
    t = t.replace(/^(.{5,})tv(\d{1,2})$/, "$1$2");                                   // "M+ LaLigaTV 2" = "M+ LaLiga 2"
    return this.OTROS_NOMBRES[t] || t;
  },
  /** Clave exacta y, de reserva, sin el número final ("M+ Drama 2" -> "m+drama"). */
  candidatas(nombre) {
    const k = this.claveCanal(nombre), sinNum = k.replace(/\d+$/, "");
    return sinNum && sinNum !== k ? [k, sinNum] : [k];
  },
  /** Las de un canal de la lista. En deportes, sin la reserva: lo que echa «M+ LaLiga 3» no es lo de «M+ LaLiga». */
  clavesDe(it) { const c = this.candidatas(it.n); return it.t === "Deportes" ? c.slice(0, 1) : c; },
  /** "20261214193000 +0100" -> segundos */
  hora(t) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-])(\d\d)(\d\d)/.exec(t);
    if (!m) return 0;
    const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
    return utc - (m[7] === "-" ? -1 : 1) * (m[8] * 3600 + m[9] * 60);
  },
  /** Lo que acompaña a cada programa: su foto, de qué va y qué es ("Cine, Comedia, 2021"). */
  extras(x) {
    const foto = (/<icon src="([^"]+)"/.exec(x) || [])[1] || "", sub = (/<sub-title[^>]*>([^<]*)</.exec(x) || [])[1] || "", desc = (/<desc[^>]*>([^<]*)</.exec(x) || [])[1] || "";
    const limpio = t => this.texto(t).replace(/\[\/?COLOR[^\]]*\]/gi, "");
    const [que, anio] = limpio(sub).split("|").map(t => t.trim());
    const texto = limpio(desc).split(/\n\s*·?\s*(?:País|Dirección|Productora|Reparto|Intérpretes|Presentador|Guion|Música|Género)/i)[0].replace(/^\s*·\s*/, "").replace(/\s+/g, " ").trim();
    if (/^(sin informaci[oó]n|no disponible|programa(ci[oó]n)? por determinar)/i.test(texto)) return [this.acortar(this.texto(foto)), "", ""];
    return [this.acortar(this.texto(foto)), this.cortar(texto, 220), [que?.replace(/\s*,\s*/g, ", "), /^\d{4}/.test(anio || "") ? anio.slice(0, 4) : ""].filter(Boolean).join(", ").slice(0, 60)];
  },
  /** Casi todas las fotos vienen del mismo sitio: se guarda solo el final, que son miles. */
  FOTOS: [["m:", "https://www.movistarplus.es/recorte/n/dispficha/"], ["o:", "https://orangetv.orange.es/pc/api/rtv"]],
  cortar: (t, n) => t.length <= n ? t : t.slice(0, t.lastIndexOf(" ", n)).replace(/[,;:.]$/, "") + "…",
  acortar(u) { if (!/^https:/.test(u)) return ""; const f = this.FOTOS.find(([, d]) => u.startsWith(d)); return f ? f[0] + u.slice(f[1].length) : u.length < 300 ? u : ""; },
  foto(u) {
    const f = u && this.FOTOS.find(([k]) => u.startsWith(k));
    return f ? (f[0] === "m:" ? "https://www.movistarplus.es/recorte/n/caratulaH/" : f[1]) + u.slice(2) : u || "";       // (caratulaH: la misma, algo más grande)
  },
  texto(t) {
    return t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").trim();
  },

  /** Al arrancar: si la guía guardada en el aparato es más nueva que la del catálogo, usarla. */
  async cargarGuardada() {
    const g = await BD.leer("guia").catch(() => null);
    if (g && g.epg.base >= (Catalogo.epg.base || 0)) Catalogo.epg = g.epg;
    // Las fotos y sinopsis pesan bastante más que los títulos: se leen después, sin retrasar el arranque
    setTimeout(async () => {
      const x = await BD.leer("guia-extra").catch(() => null);
      if (x && x.base === Catalogo.epg.base && !Object.keys(Catalogo.extra).length) { Catalogo.extra = x.de; Eventos.lanzar("guia"); }
    }, 400);
  },

  /** Descarga y lee la guía. Devuelve true si se actualizó. */
  async actualizar(forzar = false) {
    const ultima = +localStorage.getItem("guia-hora") || 0;
    const deAntes = +localStorage.getItem("guia-version") !== this.VERSION;
    if (!forzar && !deAntes && Date.now() - ultima < this.CADA) return false;
    if (!("DecompressionStream" in window) || !Catalogo.items.length) return false;

    // Claves que buscamos (las de los canales de la lista)
    const buscadas = new Set();
    for (const it of Catalogo.items) if (it.d) this.clavesDe(it).forEach(k => buscadas.add(k));
    const idAClave = new Map(), usadas = new Set(), programas = new Map(), logosDe = new Map(), extras = new Map();
    const ahora = Date.now() / 1000, limite = ahora + 36 * 3600;

    const procesar = trozo => {
      for (const m of trozo.matchAll(/<channel id="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g)) {
        for (const d of m[2].matchAll(/<display-name[^>]*>([^<]*)</g)) {
          const k = this.claveCanal(this.texto(d[1]));
          if (buscadas.has(k) && !usadas.has(k)) { idAClave.set(this.texto(m[1]), k); usadas.add(k);
            const l = /<icon src="([^"]+)"/.exec(m[2]); if (l && /^https:/.test(l[1])) logosDe.set(k, this.texto(l[1])); break; }
        }
      }
      for (const m of trozo.matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
        const canal = /channel="([^"]*)"/.exec(m[1]), k = canal && idAClave.get(this.texto(canal[1]));
        if (!k) continue;
        const ini = this.hora((/start="([^"]*)"/.exec(m[1]) || [])[1] || "");
        const fin = this.hora((/stop="([^"]*)"/.exec(m[1]) || [])[1] || "");
        if (fin <= ahora - 3600 || ini >= limite) continue;
        const titulo = /<title[^>]*>([^<]*)<\/title>/.exec(m[2]);
        if (!programas.has(k)) programas.set(k, []);
        programas.get(k).push([ini, fin, titulo ? this.texto(titulo[1]) : ""]);
        if (ini < ahora + this.EXTRAS) { const x = this.extras(m[2]); if (x[0] || x[1]) { if (!extras.has(k)) extras.set(k, {}); extras.get(k)[ini] = x; } }
      }
    };

    try {
      const r = await fetch(this.FUENTE, { cache: "no-store" });
      if (!r.ok) return false;
      const lector = r.body.pipeThrough(new DecompressionStream("gzip"))
                           .pipeThrough(new TextDecoderStream()).getReader();
      let resto = "", n = 0;
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        const texto = resto + value;
        // Procesar hasta el último elemento completo; lo que queda a medias, con el trozo siguiente
        const corte = Math.max(texto.lastIndexOf("</channel>"), texto.lastIndexOf("</programme>"));
        if (corte < 0) { resto = texto; continue; }
        const fin = texto.indexOf(">", corte) + 1;
        procesar(texto.slice(0, fin));
        resto = texto.slice(fin);
        if (++n % 20 === 0) await new Promise(ok => setTimeout(ok, 0));   // no congelar la pantalla
      }
    } catch (e) { return false; }                // sin internet: se queda la guía que había

    // Mismo formato que el catálogo: minutos desde "base" (una hora antes de ahora)
    const base = Math.floor(ahora / 3600) * 3600 - 3600, canales = {}, logos = {}, de = {};
    const hechos = new Map();
    for (const it of Catalogo.items) {
      if (!it.d) continue;
      const claves = this.clavesDe(it), k = claves.find(x => programas.has(x)), l = claves.map(x => logosDe.get(x)).find(Boolean);
      if (l) logos[it.c] = l;
      if (!k) continue;
      if (!hechos.has(k)) hechos.set(k, programas.get(k).sort((a, b) => a[0] - b[0])
        .map(([a, b, t]) => [Math.floor((a - base) / 60), Math.floor((b - base) / 60), t]));
      canales[it.c] = hechos.get(k);                 // los HD, SD y 4K del mismo canal comparten su programación (ocupa una vez)
      if (extras.has(k)) de[it.c] = extras.get(k);
    }
    if (!Object.keys(canales).length) return false;
    Catalogo.epg = { base, canales, logos };
    Catalogo.extra = de;
    await BD.guardar("guia", { epg: Catalogo.epg });
    await BD.guardar("guia-extra", { base, de }).catch(() => {});
    localStorage.setItem("guia-hora", Date.now());
    localStorage.setItem("guia-version", this.VERSION);
    Eventos.lanzar("guia");
    return true;
  },
};

// ---------------------------------------------------------------------
// Partidos de hoy (sale de la guía, sin PC)
//
// Para no liar con repeticiones, SOLO cuentan los programas que la guía marca
// como emisión en directo ("DIRECTO …", "EN VIVO", "LIVE"), de más de una hora
// (fuera previas y resúmenes) y que todavía no han terminado hoy. Si el mismo
// partido sale en varios canales, aparece una vez con todos sus canales.
// ---------------------------------------------------------------------
const MARCA_DIRECTO = /^(?:\s*(?:directo|en directo|en vivo|live)\b[:\s-]*)/i;

const NO_PARTIDO = /\b(previa|postpartido|resumen|res[uú]menes|post ?partido|an[aá]lisis|mejores momentos|highlights)\b/i;

// Tienen guion pero no son un partido: "Día 4 - 3ª ronda", "Etapa 5 - Montaña", "Zolder - Carrera F", "Eslalon - 2ª manga"
const NO_SON_EQUIPOS = /^d[ií]a\s*\d|ronda|etapa|sesi[oó]n|clasificaci[oó]n|entrenamientos|carrera|manga\b|trampol[ií]n|eslalon|descenso|supergigante|sprint\b|relevos/i;

/** "DIRECTO Dieciseisavos: Real Ávila - Real Madrid T26/27 · Copa del Rey Mapfre" → {equipos, competicion, fase}, o null. */
function leerPartido(titulo) {
  if (!MARCA_DIRECTO.test(titulo) || NO_PARTIDO.test(titulo)) return null;
  const [parte1, competicion = ""] = titulo.replace(MARCA_DIRECTO, "").split(" · ");
  const fase = parte1.includes(":") ? parte1.split(":")[0].trim() : "";
  const equipos = (parte1.includes(":") ? parte1.slice(parte1.indexOf(":") + 1) : parte1)
    .replace(/\s*T\d{2,4}(\/\d{2})?\s*$/, "").replace(/\s*\(VO\)\s*/i, " ").trim();
  if (!SEPARA_EQUIPOS.test(equipos) || NO_SON_EQUIPOS.test(equipos)) return null;       // tiene que ser "X - Y" (o "X @ Y", "X vs Y")
  return { equipos, competicion: competicion.trim(), fase };
}
const SEPARA_EQUIPOS = /\s[-–@]\s|\s-(?=\S)|\svs\.?\s|\sat\s/i;

/** Los títulos de la guía, para enseñarlos: sin la marca de directo ni la temporada ("En estado puro T2026 E32" → "En estado puro"). */
function tituloPrograma(t) {
  const x = leerPartido(t);
  if (x) return x.equipos.replace(SEPARA_EQUIPOS, " – ");
  return t.replace(MARCA_DIRECTO, "").replace(/\s+T(20\d\d|\d\d\/\d\d)(\s+E\d+)?(?=\s|$)/, "").replace(/\s+·\s+/g, ", ").replace(/\s+(\(VO\))?\s*$/, "").trim() || t;
}

/** ¿Son el mismo partido escrito de otra forma en otro canal? ("RC Celta - Atlético" y "Celta - Atlético de Madrid") */
function mismoPartido(a, b) {
  if (Math.abs(a.ini - b.ini) > 45 * 60) return false;
  const lados = p => p.equipos.split(SEPARA_EQUIPOS).map(l => normalizar(l).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean));
  const [a1, a2] = lados(a), [b1, b2] = lados(b);
  // Las palabras de un nombre tienen que estar todas en el otro (sin contar "FC", "RC", "CD"…)
  const RELLENO = /^(fc|cf|club|de|del|la|el|ud|cd|sd|sad|cp|rcd|ad|rc|ca|sc|ac|afc)$/;
  const igual = (x, y) => { const [p, q] = [x, y].map(l => l.filter(w => !RELLENO.test(w))); const [c, l] = p.length < q.length ? [p, q] : [q, p]; return c.length > 0 && c.every(w => l.includes(w)); };
  return !!a2 && !!b2 && igual(a1, b1) && igual(a2, b2);
}

const finDeHoy = () => { const d = new Date(); d.setHours(24, 0, 0, 0); return d / 1000 + 6 * 3600; };      // hasta las 6:00 (madrugada: NBA, NFL…)
/** Al pintar una pantalla se preguntan muchas veces los mismos partidos: se calculan una y valen mientras se pinta. */
const deUnaVez = { hecho: new Map(),
  de(k, hacer) { if (!this.hecho.size) setTimeout(() => this.hecho.clear()); if (!this.hecho.has(k)) this.hecho.set(k, hacer()); return this.hecho.get(k); } };
function partidosDeHoy() {
  return [...deUnaVez.de("hoy", () => {
    const ahora = Date.now() / 1000, finDia = finDeHoy(), porPartido = juntarPartidos(ahora, finDia);
    sumarPartidosDeLaApi(porPartido, ahora, finDia);
    return [...porPartido.values()].sort((x, y) => x.ini - y.ini);
  })];
}
/** Los que la guía da en directo entre dos horas (segundos), sin mirar nada más. */
const partidosDeLaGuia = (desde, hasta) => deUnaVez.de(Math.round(desde / 60) + "-" + Math.round(hasta / 60), () => [...juntarPartidos(desde, hasta).values()].sort((x, y) => x.ini - y.ini));
/** Qué clase de programa dice la guía que es ("Deportes, Baloncesto"). */
const claseDe = (canal, ini) => Catalogo.extra?.[canal]?.[ini]?.[2] || "";

function juntarPartidos(ahora, finDia) {
  const { base, canales } = Catalogo.epg, porPartido = new Map();
  for (const tipo of ["Deportes", "TV"]) {
    for (const it of canalesGuia(tipo, "")) {
      for (const [a, b, titulo] of canales[it.c]) {
        const ini = base + a * 60, fin = base + b * 60;
        if (fin <= ahora || ini >= finDia || fin - ini < 60 * 60) continue;
        const x = leerPartido(titulo);
        if (!x) continue;
        const que = claseDe(it.c, ini), juego = deporteGuia(x.competicion, que);      // (un Barcelona – Real Madrid de fútbol y otro de baloncesto el mismo día son dos)
        const k = normalizar(x.equipos).replace(/[^a-z0-9]/g, "") + "|" + juego;
        if (/programa deportes/i.test(que)) continue;             // una previa que no lo dice en el título
        const p = porPartido.get(k) || [...porPartido.values()].find(y => (y.juego === juego || y.juego === "otro" || juego === "otro") && mismoPartido(y, { ...x, ini })) || { ...x, juego, que, ini, fin, canales: [] };
        if (!p.canales.some(c => c.c === it.c)) p.canales.push(it);
        p.ini = Math.min(p.ini, ini); p.fin = Math.max(p.fin, fin);
        if (![...porPartido.values()].includes(p)) porPartido.set(k, p);
      }
    }
  }
  return porPartido;
}

/** Lo demás de deporte que hoy va en directo y no es un partido (una carrera, el esquí, el snooker): [{canal, ini, fin, t, sub, que}], uno por prueba. */
function otrosDirectos() {
  const { base, canales } = Catalogo.epg || {}, ahora = Date.now() / 1000, finDia = finDeHoy(), res = new Map();
  if (!canales) return [];
  for (const tipo of ["Deportes", "TV"]) for (const it of canalesGuia(tipo, "")) for (const [a, b, titulo] of canales[it.c]) {
    const ini = base + a * 60, fin = base + b * 60;
    if (fin <= ahora || ini >= finDia || b - a < 40 || !MARCA_DIRECTO.test(titulo) || NO_PARTIDO.test(titulo)) continue;
    const que = claseDe(it.c, ini), [uno, dos = ""] = tituloLimpio(titulo).split(" · ");
    if (leerPartido(titulo) || !/^deportes, (?!programa)/i.test(que)) continue;
    // "Día 4 - 3ª ronda · Abierto de Escocia de snooker" → la prueba en grande y lo que toca, debajo
    const t = dos || uno, sub = dos ? uno : "", k = normalizar(t + "|" + sub);
    if (!res.has(k)) res.set(k, { canal: it, ini, fin, t, sub, que: que.replace(/^deportes, /i, "").split(",")[0] });
  }
  return [...res.values()].sort((x, y) => x.ini - y.ini);
}
const tituloLimpio = t => t.replace(MARCA_DIRECTO, "").replace(/\s+T(20\d\d|\d\d\/\d\d)(\s+E\d+)?(?=\s|$)/, "").trim();

/**
 * Lo contrario: partidos de las competiciones que se siguen (ESPN) que la guía echa con otro formato
 * ("NBA: Golden State Warriors-Phoenix Suns", sin "DIRECTO"…). Se busca en todos los canales (los de
 * deportes primero) un programa a esa hora que nombre a los dos equipos.
 */
function sumarPartidosDeLaApi(porPartido, ahora, finDia) {
  if (typeof Deportes === "undefined" || !Deportes.partidos.length) return;
  const ya = [...porPartido.values()].map(p => Deportes.emparejar(p)?.id).filter(Boolean);
  const faltan = Deportes.partidos.filter(f => !ya.includes(f.id) && f.estado !== "post" && f.ini < finDia && f.ini > ahora - 4 * 3600);
  if (!faltan.length) return;
  const { base, canales } = Catalogo.epg;
  const candidatos = [];                                     // programas largos de hoy
  for (const it of [...canalesGuia("Deportes", ""), ...canalesGuia("TV", "")]) {
    for (const [a, b, titulo] of canales[it.c] || []) {
      const ini = base + a * 60, fin = base + b * 60;
      if (fin <= ahora || ini >= finDia || fin - ini < 45 * 60 || NO_PARTIDO.test(titulo)) continue;
      candidatos.push({ it, ini, fin, texto: normalizar(titulo) });
    }
  }
  for (const f of faltan) {
    const de = candidatos.filter(c => Math.abs(c.ini - f.ini) <= 90 * 60 && equipoEn(f.local, c.texto) && equipoEn(f.visit, c.texto));
    if (!de.length) continue;
    const p = { equipos: `${f.local.n} - ${f.visit.n}`, competicion: f.comp, fase: "", ini: Math.min(...de.map(c => c.ini)),
      fin: Math.max(...de.map(c => c.fin)), canales: [] };
    for (const c of de) if (!p.canales.some(k => k.c === c.it.c)) p.canales.push(c.it);
    porPartido.set("api" + f.id, p);
  }
}

/** Qué canales echan un partido de deportes.js, de hoy o de mañana (hasta donde llega la guía): {canales, ini} (ini 0 = no sale). */
function canalesDelPartido(p) {
  const res = [], { base, canales } = Catalogo.epg || {};
  let inicio = 0;
  if (!canales || p.ini > Date.now() / 1000 + 36 * 3600) return { canales: res, ini: 0 };
  for (const it of [...canalesGuia("Deportes", ""), ...canalesGuia("TV", "")]) {
    const x = (canales[it.c] || []).find(([a, b, t]) => Math.abs(base + a * 60 - p.ini) <= 90 * 60 && b - a >= 45 && base + b * 60 > Date.now() / 1000
      && !NO_PARTIDO.test(t) && equipoEn(p.local, normalizar(t)) && equipoEn(p.visit, normalizar(t)));
    if (x) { res.push(it); inicio = inicio ? Math.min(inicio, base + x[0] * 60) : base + x[0] * 60; }
  }
  return { canales: res, ini: inicio };
}

/**
 * Canales de la guía para un tipo (TV / Deportes) y una categoría, como en las secciones.
 * - En Deportes se quitan los "Generalistas" (La 1, Antena 3…: ya están en TV).
 * - Un solo canal por emisora: "M+ LaLiga HD", "M+ LaLiga SD" y "M+ LaLiga 4K" tienen
 *   la misma programación, así que se queda solo el primero. "DAZN 1" y "DAZN 2" se parecen
 *   en el nombre pero echan cosas distintas: cuentan los dos.
 */
const mismaEmisora = i => {
  const p = Catalogo.epg.canales[i.c] || [];
  return Guia.candidatas(i.n).at(-1) + "|" + p.length + "|" + [p[0], p[p.length >> 1], p.at(-1)].map(x => x?.slice(0, 3)).join("|");
};
function canalesGuia(tipo, cat) {
  if (tipo === "Todos") {                       // TV y luego deportes, sin repetir canal
    const vistos = new Set();
    return [...canalesGuia("TV", cat), ...canalesGuia("Deportes", cat)]
      .filter(i => { const k = mismaEmisora(i); if (vistos.has(k)) return false; vistos.add(k); return true; });
  }
  const vistos = new Set();
  return Catalogo.items
    .filter(i => i.d && i.t === tipo && Catalogo.epg.canales[i.c] && (!cat || i.cat === cat)
      && !(Ajustes.valores.ocultarCaidos && Caidos.es(i.c))
      && !(tipo === "Deportes" && i.cat === "Generalistas"))
    .sort((a, b) => a.o - b.o)
    .filter(i => { const k = mismaEmisora(i); if (vistos.has(k)) return false; vistos.add(k); return true; });
}

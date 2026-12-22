/* =============================================================================
   datos/guia.js — La guía de programación (y lo que sale de ella).

   Guia            descarga y lee la guía; se guarda en Catalogo.epg
   canalesGuia()   los canales con programación (para la pantalla Guía y los avisos)
   partidosDeHoy() los partidos en directo de hoy (fila de Inicio)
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
    return t;
  },
  /** Clave exacta y, de reserva, sin el número final ("M+ Drama 2" -> "m+drama"). */
  candidatas(nombre) {
    const k = this.claveCanal(nombre), sinNum = k.replace(/\d+$/, "");
    return sinNum && sinNum !== k ? [k, sinNum] : [k];
  },
  /** "20261214193000 +0100" -> segundos */
  hora(t) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)\s*([+-])(\d\d)(\d\d)/.exec(t);
    if (!m) return 0;
    const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000;
    return utc - (m[7] === "-" ? -1 : 1) * (m[8] * 3600 + m[9] * 60);
  },
  texto(t) {
    return t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").trim();
  },

  /** Al arrancar: si la guía guardada en el aparato es más nueva que la del catálogo, usarla. */
  async cargarGuardada() {
    const g = await BD.leer("guia").catch(() => null);
    if (g && g.epg.base >= (Catalogo.epg.base || 0)) Catalogo.epg = g.epg;
  },

  /** Descarga y lee la guía. Devuelve true si se actualizó. */
  async actualizar(forzar = false) {
    const ultima = +localStorage.getItem("guia-hora") || 0;
    if (!forzar && Date.now() - ultima < this.CADA) return false;
    if (!("DecompressionStream" in window) || !Catalogo.items.length) return false;

    // Claves que buscamos (las de los canales de la lista)
    const buscadas = new Set();
    for (const it of Catalogo.items) if (it.d) this.candidatas(it.n).forEach(k => buscadas.add(k));
    const idAClave = new Map(), usadas = new Set(), programas = new Map();
    const ahora = Date.now() / 1000, limite = ahora + 36 * 3600;

    const procesar = trozo => {
      for (const m of trozo.matchAll(/<channel id="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g)) {
        for (const d of m[2].matchAll(/<display-name[^>]*>([^<]*)</g)) {
          const k = this.claveCanal(this.texto(d[1]));
          if (buscadas.has(k) && !usadas.has(k)) { idAClave.set(this.texto(m[1]), k); usadas.add(k); break; }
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
    const base = Math.floor(ahora / 3600) * 3600 - 3600, canales = {};
    for (const it of Catalogo.items) {
      if (!it.d) continue;
      const lista = this.candidatas(it.n).map(k => programas.get(k)).find(Boolean);
      if (lista) canales[it.c] = lista.sort((a, b) => a[0] - b[0])
        .map(([a, b, t]) => [Math.floor((a - base) / 60), Math.floor((b - base) / 60), t]);
    }
    if (!Object.keys(canales).length) return false;
    Catalogo.epg = { base, canales };
    await BD.guardar("guia", { epg: Catalogo.epg });
    localStorage.setItem("guia-hora", Date.now());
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

const NO_PARTIDO = /\b(previa|resumen|res[uú]menes|post ?partido|an[aá]lisis|mejores momentos|highlights)\b/i;

function partidosDeHoy() {
  const { base, canales } = Catalogo.epg;
  const ahora = Date.now() / 1000;
  const mañana = new Date(); mañana.setHours(24, 0, 0, 0);
  const finDia = mañana / 1000 + 6 * 3600;                   // hasta las 6:00 (madrugada: NBA, NFL…)
  const porPartido = new Map();
  for (const tipo of ["Deportes", "TV"]) {
    for (const it of canalesGuia(tipo, "")) {
      for (const [a, b, titulo] of canales[it.c]) {
        const ini = base + a * 60, fin = base + b * 60;
        if (fin <= ahora || ini >= finDia || fin - ini < 60 * 60) continue;
        if (!MARCA_DIRECTO.test(titulo) || NO_PARTIDO.test(titulo)) continue;
        // "DIRECTO Dieciseisavos: Real Ávila - Real Madrid T26/27 · Copa del Rey Mapfre"
        const sin = titulo.replace(MARCA_DIRECTO, "");
        const [parte1, competicion = ""] = sin.split(" · ");
        const fase = parte1.includes(":") ? parte1.split(":")[0].trim() : "";
        const equipos = (parte1.includes(":") ? parte1.slice(parte1.indexOf(":") + 1) : parte1)
          .replace(/\s*T\d{2}\/\d{2}\s*$/, "").replace(/\s*\(VO\)\s*/i, " ").trim();
        if (!/\s[-–@]\s|\svs\.?\s|\sat\s/i.test(equipos)) continue;   // tiene que ser "X - Y" (o "X @ Y", "X vs Y")
        // "Día 4 - 3ª ronda", "Etapa 5 - Montaña"… tienen guion pero no son un partido
        if (/^d[ií]a\s*\d|ronda|etapa|sesi[oó]n|clasificaci[oó]n|entrenamientos/i.test(equipos)) continue;
        const k = normalizar(equipos).replace(/[^a-z0-9]/g, "");
        const p = porPartido.get(k) || { equipos, competicion: competicion.trim(), fase, ini, fin, canales: [] };
        if (!p.canales.some(c => c.c === it.c)) p.canales.push(it);
        p.ini = Math.min(p.ini, ini);
        porPartido.set(k, p);
      }
    }
  }
  sumarPartidosDeLaApi(porPartido, ahora, finDia);
  return [...porPartido.values()].sort((x, y) => x.ini - y.ini);
}

/**
 * Lo contrario: partidos de las competiciones que se siguen (ESPN) que la guía echa con otro formato
 * ("NBA: Golden State Warriors-Phoenix Suns", sin "DIRECTO"…). Se busca en los canales de deportes un
 * programa a esa hora (±90 min) que nombre a los dos equipos.
 */
function sumarPartidosDeLaApi(porPartido, ahora, finDia) {
  if (typeof Deportes === "undefined" || !Deportes.partidos.length) return;
  const ya = [...porPartido.values()].map(p => Deportes.emparejar(p)?.id).filter(Boolean);
  const faltan = Deportes.partidos.filter(f => !ya.includes(f.id) && f.estado !== "post" && f.ini < finDia && f.ini > ahora - 4 * 3600);
  if (!faltan.length) return;
  const { base, canales } = Catalogo.epg;
  const candidatos = [];                                     // programas largos de hoy en canales de deportes
  for (const it of canalesGuia("Deportes", "")) {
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

/**
 * Canales de la guía para un tipo (TV / Deportes) y una categoría, como en las secciones.
 * - En Deportes se quitan los "Generalistas" (La 1, Antena 3…: ya están en TV).
 * - Un solo canal por emisora: "M+ LaLiga HD", "M+ LaLiga SD" y "M+ LaLiga 4K" tienen
 *   la misma programación, así que se queda solo el primero.
 */
function canalesGuia(tipo, cat) {
  if (tipo === "Todos") {                       // TV y luego deportes, sin repetir canal
    const vistos = new Set();
    return [...canalesGuia("TV", cat), ...canalesGuia("Deportes", cat)]
      .filter(i => { const k = Guia.candidatas(i.n).at(-1); if (vistos.has(k)) return false; vistos.add(k); return true; });
  }
  const vistos = new Set();
  return Catalogo.items
    .filter(i => i.d && i.t === tipo && Catalogo.epg.canales[i.c] && (!cat || i.cat === cat)
      && !(Ajustes.valores.ocultarCaidos && Caidos.es(i.c))
      && !(tipo === "Deportes" && i.cat === "Generalistas"))
    .sort((a, b) => a.o - b.o)
    .filter(i => { const k = Guia.candidatas(i.n).at(-1); if (vistos.has(k)) return false; vistos.add(k); return true; });
}

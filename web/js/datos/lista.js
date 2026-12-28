// =============================================================================
// datos/lista.js — La lista M3U de cada persona, leída en el propio aparato.
//
//   1. Se lee la lista línea a línea, a trozos (aunque tenga 50.000 entradas no
//      se carga entera en memoria).
//   2. Cada entrada se clasifica en TV, Deportes, Películas o Series
//      (primero por la URL: las listas Xtream ponen /movie/ o /series/; si no,
//      por palabras del grupo).
//   3. Los episodios se agrupan en UNA tarjeta por serie.
//   4. El resultado es un "paquete" compacto (ver Catalogo.cargar) que se guarda
//      en el aparato y se carga al instante las siguientes veces.
//
// La lista puede venir de:
//   - una dirección (URL): la descarga la app (Android no deja a la web pedir
//     a otros servidores) y se vuelve a descargar sola cada 12 h;
//   - un archivo del aparato;
//   - otro aparato: el móvil se la manda a la tele.
// =============================================================================

// --- Clasificación -------------------------------------------------------------
const CLAVES_DEPORTES = ["deporte", "sport", "futbol", "fútbol", "laliga", "liga", "dazn",
  "champions", "nba", "f1", "formula", "motogp", "tenis", "golf", "eurosport", "bein",
  "m+ liga", "movistar deportes"];

const CLAVES_SERIES = ["serie", "series", "temporada", "season", "s0", "netflix series"];

const RE_ES_EPISODIO = /\bS\d{1,2}\s?E\d{1,3}\b|\b\d{1,2}x\d{2}\b/i;

function esVod(url) {
  const u = url.toLowerCase().split("?")[0];
  return u.includes("/movie/") || u.includes("/series/") || /\.(mkv|mp4|avi)$/.test(u);
}

function clasificar(nombre, grupo, url) {
  const u = url.toLowerCase(), g = grupo.toLowerCase();
  if (esVod(url)) {
    if (u.includes("/series/") || RE_ES_EPISODIO.test(nombre) || CLAVES_SERIES.some(c => g.includes(c))) return "S";
    return "P";
  }
  return deQueCanal(nombre, grupo, CLAVES_DEPORTES.some(c => g.includes(c)) ? "D" : "T");
}

/** Los grupos «4K» y «Full HD» mezclan de todo, y en los de deportes se cuelan La 1 o un concurso: ahí manda el nombre del canal. */
const GRUPO_DE_CALIDAD = /^(4k|uhd|full ?hd|fhd|hd|2160p?|1080p?)$/;
const CANAL_DE_DEPORTE = /dazn|la ?liga|hypermotion|campeon|champions|eurosport|teledeporte|esport ?3|\bgol\b|vamos|deportes|golf|baloncesto|real ?madrid|bar[cç]a tv|\bufc\b|\bnba\b|\bnfl\b|federacion|rfef|moto ?gp|\bf1\b|red bull|tennis|\btenis\b/;
const CANAL_GENERALISTA = /^(la ?[12]|antena ?3|a3|telecinco|cuatro|la ?sexta|neox|nova|mega|trece|tv ?3|canal sur|tele ?madrid|castilla|movistar ?plus)\b/;
const PROGRAMA_COLADO = /got talent|operacion triunfo|la voz|masterchef|cocina|minime|mondo world|lethal crysis|clavero|^marco$/;
const sinIdioma = grupo => grupo.replace(/^\s*[[(|]?\s*[A-Z]{2,3}\s*[\])|:]\s*/, "").trim();     // quita "[ES] "
function deQueCanal(nombre, grupo, tipo) {
  const n = normalizar(nombre).trim();
  if (tipo === "D") return CANAL_GENERALISTA.test(n) || PROGRAMA_COLADO.test(n) ? "T" : "D";
  return GRUPO_DE_CALIDAD.test(normalizar(sinIdioma(grupo))) && CANAL_DE_DEPORTE.test(n) ? "D" : tipo;
}

// --- Subgrupos -------------------------------------------------------------------
/** De lo más concreto a lo más general: «DAZN LaLiga 2» es de LaLiga y «DAZN F1», de motor, antes que de DAZN. */
const REGLAS_DEPORTES = [
  ["Champions", /campeon|champions|uefa|europa league/], ["Hypermotion", /hypermotion|smartbank/], ["LaLiga", /la ?liga|\bliga tv\b/],
  ["Motor", /\bf1\b|formula ?(1|e)\b|moto ?gp|motor|\brally|top gear|nascar/], ["Baloncesto", /baloncesto|\bacb\b|\bnba\b|euroliga|basket/], ["Tenis y golf", /\btenis\b|tennis|golf|wimbledon|roland/],
  ["DAZN", /dazn/], ["M+ Deportes", /m(ovistar)? ?\+ ?(deportes|vamos)|movistar deportes|#?vamos/], ["Lucha", /\bufc\b|boxeo|\bwwe\b|\bmma\b|lucha/], ["Toros", /\btoros?\b|las ventas/],
  ["Fútbol", /\bgol\b|futbol|real ?madrid|barcelona|barca|atletico|betis|sevilla|federacion|rfef|dia despues/], ["Multideporte", /eurosport|teledeporte|multideporte|red bull|esport ?3|sport/],
];

const NOMBRES_GRUPO = { "tdt": "TDT", "cine": "Cine", "series": "Series", "ninos": "Infantil",
  "niños": "Infantil", "full hd": "Full HD", "cultura": "Documentales", "4k": "4K", "noticias": "Noticias",
  "entretenimiento": "Entretenimiento", "musica": "Música", "música": "Música", "alquilar movistar+": "Alquiler M+",
  "sport": "Deportes", "liga": "LaLiga", "cima es": "Castellano", "cima latino": "Latino", "srs-esp": "Castellano" };

/** Idioma que dice un grupo o un nombre: "SRS-LAT", "CIMA Latino", "[MX] …" → Latino; "SRS-ESP", "[ES] …", "Castellano" → Castellano. */
function idiomaDe(texto) {
  const t = normalizar(texto || "").replace(/[_-]/g, " ");
  if (/\b(lat|latino|latina|latam|latinoamerica|mx|mex)\b/.test(t)) return "Latino";
  return /\b(es|esp|cast|castellano|espana|spain)\b/.test(t) ? "Castellano" : "";
}

function categoriaDe(tipo, nombre, grupo) {
  const n = normalizar(nombre);
  if (tipo === "D") return (REGLAS_DEPORTES.find(([, re]) => re.test(n)) || ["Otros"])[0];
  const limpio = sinIdioma(grupo);
  // Un canal que no es de deportes en un grupo que sí lo es
  if (tipo === "T" && CLAVES_DEPORTES.some(c => grupo.toLowerCase().includes(c))) return CANAL_GENERALISTA.test(n.trim()) ? "TDT" : "Entretenimiento";
  const bonito = NOMBRES_GRUPO[limpio.toLowerCase()];
  if (bonito) return bonito;
  if (limpio && limpio === limpio.toUpperCase())                                   // "CINE ACCION" -> "Cine Accion"
    return limpio.toLowerCase().replace(/(^|\s)\S/g, m => m.toUpperCase());
  return limpio || "Otros";
}

const RE_EPISODIO = /^(.*?)[\s._-]+S(\d{1,2})\s*E(\d{1,3})\b(.*)$/i;

const RE_ANIO = /\((\d{4})\)\s*$/;

const RE_ID = /\/(\d+)(?:\.\w{2,4})?(?:\?.*)?$/;

const RE_ATRIBUTO = /([\w-]+)="([^"]*)"/g;

const idStream = url => { const m = url.match(RE_ID); return m ? +m[1] : 0; };

// -----------------------------------------------------------------------------
// Lectura de la lista
// -----------------------------------------------------------------------------
const Lista = {
  /** De dónde sale la lista: {tipo: "url"|"archivo", url, nombre, fecha, entradas} */
  get fuente() { try { return JSON.parse(localStorage.getItem("lista-fuente") || "null"); } catch (e) { return null; } },
  set fuente(f) { localStorage.setItem("lista-fuente", JSON.stringify(f)); },

  /**
   * Lee un flujo de texto M3U (ReadableStream de bytes) y devuelve el paquete del
   * catálogo. avance(n) se llama de vez en cuando con las entradas leídas.
   */
  async procesar(flujo, avance = () => {}) {
    const items = [], porClave = new Set(), series = new Map(), eps = {};
    let pendiente = null, opciones = {}, resto = "", leidas = 0, cabeceraM3U = "";

    const anadir = fila => { if (!porClave.has(fila[0])) { porClave.add(fila[0]); items.push(fila); } };

    const linea = (l) => {
      l = l.trim();
      if (!l) return;
      if (l.startsWith("#EXTM3U")) { cabeceraM3U = l; return; }
      if (l.startsWith("#EXTINF")) {
        const coma = l.lastIndexOf(",");                  // el nombre va tras la ÚLTIMA coma
        const cab = coma >= 0 ? l.slice(0, coma) : l;
        const attrs = {};
        for (const m of cab.matchAll(RE_ATRIBUTO)) attrs[m[1]] = m[2];
        pendiente = { nombre: (coma >= 0 ? l.slice(coma + 1) : "").trim(), attrs };
        opciones = {};
        return;
      }
      if (l.startsWith("#EXTVLCOPT:")) { const [k, ...v] = l.slice(11).split("="); opciones[k] = v.join("="); return; }
      if (l.startsWith("#") || !pendiente) return;

      // Una línea sin "#" tras #EXTINF es la dirección del vídeo
      const { attrs } = pendiente;
      const nombre = pendiente.nombre || attrs["tvg-name"] || "Sin nombre";
      const grupo = attrs["group-title"] || "", logo = attrs["tvg-logo"] || "", url = l;
      const tipo = clasificar(nombre, grupo, url);
      pendiente = null;
      leidas++;

      if (tipo === "S") {
        const m = nombre.match(RE_EPISODIO);
        const serie = m ? m[1].trim() : nombre, temp = m ? +m[2] : 1, num = m ? +m[3] : 0;
        // La misma serie en castellano y en latino son dos (si no, saldría cada capítulo repetido y sin saber cuál es cuál)
        const llave = serie + (idiomaDe(grupo) === "Latino" ? "|Latino" : "");
        let s = series.get(llave);
        if (!s) {
          s = [`ser:${llave}`, "S", serie, logo, "", categoriaDe("S", "", grupo), grupo, "", 0, "", 0, ""];
          series.set(llave, s); anadir(s); eps[s[0]] = [];
        }
        if (logo.includes("tmdb.org") && !s[3].includes("tmdb.org")) s[3] = logo;   // mejor póster
        s[8] = Math.max(s[8], idStream(url));                                       // último episodio añadido
        eps[s[0]].push([temp, num, url]);
      } else if (tipo === "P") {
        const m = nombre.match(RE_ANIO);
        anadir([`mov:${grupo}|${nombre}`, "P", m ? nombre.slice(0, m.index).trim() : nombre, logo,
          m ? m[1] : "", categoriaDe("P", "", grupo), grupo, url, idStream(url), "", 0, ""]);
      } else {
        anadir([`live:${grupo}|${nombre}`, tipo, nombre, logo, "", categoriaDe(tipo, nombre, grupo),
          grupo, url, idStream(url), "", 0, ""]);
      }
      if (leidas % 2000 === 0) avance(leidas);
    };

    const lector = flujo.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      const trozos = (resto + value).split(/\r?\n/);
      resto = trozos.pop();
      for (const t of trozos) linea(t);
    }
    linea(resto);
    // (la que solo está en latino conserva su nombre de siempre: así no se pierde por dónde iba nadie)
    for (const [llave, s] of series) if (llave.endsWith("|Latino") && !series.has(s[2])) { eps[`ser:${s[2]}`] = eps[s[0]]; delete eps[s[0]]; s[0] = `ser:${s[2]}`; }
    for (const lista of Object.values(eps)) lista.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    avance(leidas);

    // Guía que trae la propia lista (url-tvg="..."), por si se quiere usar
    const guia = (cabeceraM3U.match(/(?:url-tvg|x-tvg-url)="([^"]+)"/) || [])[1] || "";
    return { items, eps, epg: { base: 0, canales: {} }, tmdb: localStorage.getItem("tmdb") || "", guia, entradas: leidas };
  },

  /** Guarda el paquete en el aparato y lo pone en marcha. */
  async usar(paquete, fuente) {
    if (!paquete.items.length) throw new Error("La lista no tiene ningún canal, película ni serie");
    const version = String(Date.now());
    // Capítulos que antes no estaban (solo de series que ya había: si se cambia de lista no cuenta)
    const antes = new Map(Catalogo.items.filter(i => i.eps && !i.fu).map(i => [i.c, new Set(i.eps.map(e => e.c))]));
    fuente = { ...fuente };
    Cuenta.proteger(paquete, fuente);                  // usuario y contraseña, fuera (ver cuenta.js)
    await BD.guardar("paquete", { version, datos: paquete });
    Catalogo.cargar(paquete); Catalogo.version = version;
    this.fuente = { ...fuente, fecha: Date.now(), entradas: paquete.entradas };
    const nuevas = antes.size ? await Novedades.apuntar(antes) : [];
    await Meta.cargar();
    await Guia.cargarGuardada();
    Eventos.lanzar("catalogo", { nuevas });            // carátulas de lo nuevo, aviso de capítulos…
    Guia.actualizar(true).catch(() => {});             // la guía, para los canales de esta lista
  },

  /** Direcciones que han cambiado ({ clave: la nueva }): en lo que se está viendo y en la lista guardada. */
  async corregir(cambios) {
    const p = Catalogo.principal;
    if (!p) return;
    for (const f of p.items) if (cambios[f[0]]) f[7] = cambios[f[0]];
    for (const [c, l] of Object.entries(p.eps)) for (const e of l) { const u = cambios[`ep:${c.slice(4)}|${e[0]}|${e[1]}`]; if (u) e[2] = u; }
    for (const [c, u] of Object.entries(cambios)) { const i = Catalogo.porClave.get(c), x = Catalogo.episodios.get(c); if (i) i.u = u; if (x) x.ep.u = u; Caidos.bien(c); }
    await BD.guardar("paquete", { version: Catalogo.version, datos: p }).catch(() => {});
  },

  /** Lista desde un archivo elegido en el aparato (input type=file). */
  async desdeArchivo(archivo, avance) {
    const paquete = await this.procesar(archivo.stream(), avance);
    await this.usar(paquete, { tipo: "archivo", nombre: archivo.name });
    return paquete;
  },

  /** Lista desde una dirección: la descarga la app y luego se lee aquí. */
  async desdeUrl(url, avance) {
    url = url.trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("La dirección tiene que empezar por http:// o https://");
    const paquete = await this.leerDeUrl(url, avance);
    await this.usar(paquete, { tipo: "url", url });
    return paquete;
  },

  /** Descargar y leer una lista (de una en una: el archivo de paso es el mismo para todas). */
  _turno: Promise.resolve(),
  leerDeUrl(url, avance) {
    const r = this._turno.then(async () => { await this.bajar(url); return this.leerDescargada(avance); });
    this._turno = r.catch(() => {});
    return r;
  },

  /** La lista que ya está guardada en la app (la ha mandado un móvil a esta tele). */
  async desdeGuardada(fuente, avance) {
    const paquete = await this.leerDescargada(avance);
    await this.usar(paquete, { tipo: "archivo", nombre: fuente.nombre || "lista.m3u" });
    return paquete;
  },

  /** Lee la lista que la app ha dejado en /datos/lista.m3u y luego la borra (lleva la contraseña dentro). */
  async leerDescargada(avance) {
    const r = await fetch("/datos/lista.m3u?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("No se pudo leer la lista");
    try { return await this.procesar(r.body, avance); }
    finally { if (EN_APP && Nativo.borrarListaLeida) Nativo.borrarListaLeida(); }
  },

  /** Las listas de versiones anteriores, con la contraseña a la vista: protegerlas. */
  async protegerGuardada() {
    if (localStorage.getItem("cuenta-revisada")) return;              // solo una vez
    const g = await BD.leer("paquete").catch(() => null), f = this.fuente;
    localStorage.setItem("cuenta-revisada", "1");
    if (!g || !Cuenta.sinProteger(g.datos, f)) return;
    const fuente = f ? { ...f } : null;
    if (!Cuenta.proteger(g.datos, fuente)) return;
    await BD.guardar("paquete", g);
    if (fuente) this.fuente = fuente;
    Catalogo.cargar(g.datos);
  },

  /** Pide a la app que descargue la lista (devuelve cuando termina). La app pone la contraseña. */
  bajar(url) {
    return new Promise((ok, mal) => {
      if (!window.Nativo || !Nativo.bajarLista) return mal(new Error("Esta versión no puede descargar listas"));
      window.alListaBajada = (bien, error) => bien ? ok() : mal(new Error(error || "No se pudo descargar la lista"));
      Nativo.bajarLista(url);
    });
  },

  /** Si la lista es una dirección y hace más de 12 h que se descargó, volver a hacerlo (sin molestar). */
  async actualizarSiToca(forzar = false) {
    const f = this.fuente;
    if (!f || f.tipo !== "url" || !Catalogo.principal) return false;
    if (!forzar && Date.now() - (f.fecha || 0) < 12 * 3600e3) return false;
    try { await this.desdeUrl(f.url); return true; } catch (e) { return false; }
  },
};

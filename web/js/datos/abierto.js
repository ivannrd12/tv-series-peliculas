/* =============================================================================
   datos/abierto.js — Canales en abierto sin gastar la conexión de la cuenta.

   Muchos canales de la lista (La 1, Antena 3, Telecinco, autonómicas…) son de la
   TDT y sus cadenas los emiten gratis y de forma legal por internet. La lista
   pública de TDTChannels (github.com/LaQuay/TDTChannels) recoge esas emisiones
   oficiales. Si un canal de tu lista está ahí, se puede ver por esa vía:
     · no gasta la conexión de la cuenta IPTV (el proveedor ni se entera)
     · sirve cuando la cuenta está ocupada por otro aparato

   Ajustes → «Canales en abierto»:
     "ocupada" (por defecto): solo cuando la cuenta está en uso en otro sitio
     "siempre": siempre la emisión gratuita (y, si falla, la de la cuenta)
     "nunca":   no usarla

   Abierto.urlDe(clave) → dirección gratuita del canal, o "" si no tiene.
   La lista se descarga una vez al día y se guarda en el aparato.
   ============================================================================= */

const Abierto = {
  FUENTE: "https://www.tdtchannels.com/lists/tv.m3u8",
  canales: null,              // { nombre normalizado: dirección .m3u8 }
  fecha: 0,
  _porClave: new Map(),       // caché clave → dirección ("" = no tiene)

  /** Cargar lo guardado y, si tiene más de un día, descargarlo otra vez (sin esperar). */
  empezar() {
    try {
      const g = JSON.parse(localStorage.getItem("abierto") || "null");
      if (g?.canales) { this.canales = g.canales; this.fecha = g.fecha || 0; }
    } catch (e) { /* guardado roto: se descarga de nuevo */ }
    if (Date.now() - this.fecha > 864e5 && !this._bajando)
      this.actualizar().catch(() => {}).finally(() => { this._bajando = null; });
  },

  async actualizar() {
    this._bajando = true;
    const texto = await pedirSinNavegador(this.FUENTE);
    const canales = this.leer(texto);
    if (!Object.keys(canales).length) throw new Error("lista vacía");
    this.canales = canales; this.fecha = Date.now(); this._porClave.clear();
    try { localStorage.setItem("abierto", JSON.stringify({ fecha: this.fecha, canales })); } catch (e) { /* sin sitio: solo en memoria */ }
    return Object.keys(canales).length;
  },

  /** De la lista M3U a { nombre normalizado: dirección }. Solo emisiones directas (.m3u8),
   *  nada de YouTube ni páginas web. Si un canal sale varias veces, vale la primera (la nacional). */
  leer(texto) {
    const res = {};
    let nombre = null;
    for (const l of String(texto).split(/\r?\n/)) {
      const t = l.trim();
      if (t.startsWith("#EXTINF")) {
        const tvg = /tvg-name="([^"]*)"/.exec(t);
        nombre = (tvg && tvg[1]) || t.slice(t.lastIndexOf(",") + 1);
      } else if (nombre && /^https?:\/\//i.test(t)) {
        if (/\.m3u8(\?|$)/i.test(t) && !/youtube|youtu\.be/i.test(t)) {
          const n = canonCanal(nombre);
          if (n && !res[n]) res[n] = t;
        }
        nombre = null;
      }
    }
    return res;
  },

  /** Dirección gratuita de un canal de la lista (por su nombre), o "". */
  urlDe(clave) {
    if (Fuentes.aparte(clave)) return "";                                 // ya es gratis o de otra lista
    if (!this.canales || Ajustes.valores.abierto === "nunca") return "";
    if (this._porClave.has(clave)) return this._porClave.get(clave);
    const it = Catalogo.porClave.get(clave);
    let url = "";
    if (it?.d) {
      url = this.canales[canonCanal(it.n)] || "";
    }
    this._porClave.set(clave, url);
    return url;
  },

  /**
   * Direcciones para abrir un canal en directo, contando con la emisión gratuita y con por dónde se vio la última vez (Funciona).
   * Casi siempre va solo una: la primera es la que ha funcionado; las demás, por si ese día no va.
   * ocupada: la cuenta está en uso en otro aparato.
   * Devuelve { urls, gratis, gi } (gratis: se abre primero la emisión gratuita; gi: cuál de ellas es, o -1).
   */
  urlsCanal(clave, url, ocupada) {
    const it = Catalogo.porClave.get(clave);
    if (it?.fu) return { urls: [...urlsDe(url, true), ...(it.alt || [])], gratis: true, libre: it.fu !== "gratis", gi: -1 };   // no gasta tu cuenta
    const libre = this.urlDe(clave), via = Funciona.via(clave);
    let cuenta = urlsDe(url, true);
    if (via === "h") cuenta = [...cuenta.filter(u => extension(u) === "m3u8"), ...cuenta.filter(u => extension(u) !== "m3u8")];
    if (!libre) return { urls: cuenta, gratis: false, gi: -1 };
    if (ocupada) return { urls: [libre], gratis: true, gi: 0 };   // con la cuenta ocupada, no tocarla
    if (Ajustes.valores.abierto === "siempre" || via === "g") return { urls: [libre, ...cuenta], gratis: true, gi: 0 };
    return { urls: [...cuenta, libre], gratis: false, gi: cuenta.length };       // (si el de la cuenta no va, el gratuito)
  },
  /** De qué clase es la dirección por la que se ha visto (ver Funciona): "g" la gratuita, "h" HLS, "o" la de la lista. */
  viaDe: (urls, i, gi) => i === gi ? "g" : extension(urls[i] || "") === "m3u8" ? "h" : "o",

  cuantos() { return this.canales ? Object.keys(this.canales).length : 0; },
};

// Lista nueva (o la primera): volver a emparejar y, si hace falta, descargar
Eventos.escuchar("catalogo", () => { Abierto._porClave.clear(); if (EN_APP) Abierto.empezar(); });

/** "ES: LA 1 HD" → "la1". Sin acentos, prefijos de país, calidad ni signos. */
function normCanal(n) {
  return String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/^\s*[a-z]{2,3}\s*[:|]\s*/, "")                   // "ES: " / "ES | "
    .replace(/\b(hd|fhd|uhd|sd|4k|1080p?|720p?|hevc|h265|spain|espana|directo)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/** Nombre normalizado y, si es un alias conocido, el nombre de siempre (para comparar ambos lados igual). */
const canonCanal = n => (k => ALIAS_CANALES[k] || k)(normCanal(n));

/** Otros nombres con los que suelen salir los canales nacionales en las listas IPTV. */
const ALIAS_CANALES = {
  tvela1: "la1", tve1: "la1", rtve1: "la1", la1tve: "la1",
  tvela2: "la2", tve2: "la2", rtve2: "la2", la2tve: "la2",
  canal24h: "24h", canal24horas: "24h", "24horas": "24h", tve24h: "24h",
  antena3tv: "antena3", a3: "antena3",
  cuatrotv: "cuatro", telecincotv: "telecinco", t5: "telecinco",
  sexta: "lasexta", la6: "lasexta",
  clantve: "clan", teledeporte: "tdp", tdptve: "tdp",
};

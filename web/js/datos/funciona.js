/* =============================================================================
   datos/funciona.js — Qué canales van y por dónde.

   Un canal se puede ver por varias direcciones: la de tu lista, la misma en el otro formato (HLS) y, si es de la TDT, la emisión
   gratuita de la cadena. Casi siempre va una sola, así que se recuerda cuál y la próxima vez se abre directamente por ella
   (Abierto.urlsCanal). Y si no va por ninguna, ese canal deja de salir en los partidos durante un rato.

   Todo se aprende de lo que se abre de verdad, en cualquier aparato de casa (se comparte al sincronizar). NUNCA se abre un canal
   para mirarlo sin que lo pida alguien: casi todas las cuentas admiten una sola conexión, y el proveedor sigue contando un rato las que
   se cierran, así que en los demás aparatos salía «en uso» (3.26). A mano, sí: Ajustes → «Comprobar los canales de los partidos».

   Lo que se guarda: clave → [vía, cuándo]. vía: "o" la de la lista · "h" la misma en HLS · "H" en HLS dos veces seguidas · "g" la gratuita ·
   "x" por ninguna · "" olvidado. Con HLS no se puede retroceder ni grabar: solo va la primera si la otra ha fallado dos veces.
   ============================================================================= */
const Funciona = {
  CAIDO: 90 * 60e3,                                              // cuánto deja de salir en los partidos uno que no va
  VALE: { g: 3 * 864e5, h: 12 * 3600e3, H: 12 * 3600e3, o: 30 * 864e5, x: 90 * 60e3 },      // hasta cuándo se le hace caso (luego se prueba otra vez desde el principio)
  _de: (() => { try { const g = JSON.parse(localStorage.getItem("canales-via") || "{}"); localStorage.removeItem("canales-van"); return g; } catch (e) { return {}; } })(),

  apuntar(c, via, hora = Date.now()) {
    this._de[c] = [via, hora];
    for (const [k, x] of Object.entries(this._de)) if (Date.now() - x[1] > 30 * 864e5) delete this._de[k];
    try { localStorage.setItem("canales-via", JSON.stringify(this._de)); } catch (e) { /* sin sitio: solo en memoria */ }
  },
  vale(c) { const x = this._de[c]; return x && Date.now() - x[1] < (this.VALE[x[0]] || 0) ? x[0] : ""; },
  /** Por dónde abrirlo: "g", "h" o "" (como siempre: la de la lista). */
  via(c) { return { g: "g", H: "h" }[this.vale(c)] || ""; },
  caido(c) { return this.vale(c) === "x"; },

  /** El reproductor dice que ya hay imagen, y por qué dirección. */
  seVe(c, via) {
    const antes = this.vale(c);
    if (via === "h" && "hH".includes(antes || "-")) via = "H";
    if (antes === via) return;                                     // (sin renovar la hora: de vez en cuando se vuelve a probar la de la lista)
    this.apuntar(c, via); Sync.pronto();
    if (antes === "x") this.cambia();
  },
  /** Se ha visto bien al abrirlo (sin saber por dónde): ya no hay duda. */
  bien(c) { if (this._de[c]?.[0] === "x") { this.apuntar(c, ""); this.cambia(); Sync.pronto(); } },
  /** Se acaba de intentar ver y no ha habido manera: si daba un partido, ese canal deja de salir en él. */
  noVa(c) { if (!Catalogo.porClave.get(c)?.d) return; this.apuntar(c, "x"); this.cambia(); Sync.pronto(); },
  cambia() { deUnaVez.hecho.clear(); Deportes._porCanal = null; setTimeout(() => Eventos.lanzar("deportes"), 300); },

  /** Para sincronizar con los aparatos de casa (va con la clave de TMDB, en lo que es de la casa): { "v:<canal>": [vía, hora] } */
  casa() { return Object.fromEntries(Object.entries(this._de).filter(([, x]) => Date.now() - x[1] < 7 * 864e5).map(([c, x]) => ["v:" + c, x])); },
  recibir(parte = {}) {
    let cambio = false;
    for (const [k, v] of Object.entries(parte)) {
      const c = k.slice(2);
      if (!k.startsWith("v:") || !Array.isArray(v) || v[1] <= (this._de[c]?.[1] || 0) || Date.now() - v[1] > 30 * 864e5) continue;
      this.apuntar(c, String(v[0]), v[1]); cambio = true;
    }
    if (cambio) this.cambia();
    return cambio;
  },

  // --- A mano ------------------------------------------------------------------------------
  RESPIRO: 1500,
  /** Los canales de tu cuenta que dan un partido ahora o en las próximas horas, hasta tres por partido (también los que no salían por no ir). */
  deLosPartidos() {
    for (const [c, x] of Object.entries(this._de)) if (x[0] === "x") this._de[c] = ["", Date.now()];
    deUnaVez.hecho.clear();
    const ahora = Date.now() / 1000, l = partidosDeHoy().filter(p => p.ini < ahora + 6 * 3600).flatMap(p => p.canales.slice(0, 3));
    return [...new Map(l.filter(i => i.u && !i.fu).map(i => [i.c, i])).values()].slice(0, 24);
  },
  /** Pedir el principio de cada uno, de uno en uno. avisar({ hechos, total, i, va }) según va; sigue(): false = parar. En casa sale quién usa la cuenta. */
  async comprobar(avisar = () => {}, sigue = () => true) {
    const l = this.deLosPartidos(), filas = [];
    if (!l.length) return filas;
    Conexion.avisarViendo("Comprobando canales");
    try {
      for (const i of l) {
        if (!sigue()) break;
        avisar({ hechos: filas.length, total: l.length, i });
        const r = Comprobar.entender(await Comprobar.pedir(i.u, 4096)), va = r.como === "bien";
        filas.push({ i, va, como: r.como, http: r.http });
        avisar({ hechos: filas.length, total: l.length, fila: filas.at(-1) });
        await Comprobar.espera(this.RESPIRO);
      }
      // Si no va casi ninguno, el que no está fino es el proveedor (o la cuenta está ocupada): no se esconde nada
      const mal = filas.filter(f => !f.va), fiable = mal.length <= filas.length * .6 || mal.every(f => f.como === "no_esta");
      for (const f of filas) if (f.va) { if (this._de[f.i.c]?.[0] === "x") this.apuntar(f.i.c, ""); } else if (fiable && !Abierto.urlDe(f.i.c)) this.apuntar(f.i.c, "x");
      this.cambia(); Sync.pronto();
      return filas;
    } finally { Conexion.avisarViendo(""); }
  },
};

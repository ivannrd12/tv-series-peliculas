/* =============================================================================
   datos/proveedor.js — Lo que cuenta el propio servidor IPTV (si es de tipo Xtream).

   Proveedor.pedir()     player_api.php del proveedor (lo pide Android: el servidor no
                         deja a una web pedirle nada directamente; ver Nativo.pedirWeb)
   Proveedor.estado()    la cuenta: caducidad y conexiones (máximas / en uso ahora)
   Proveedor.capitulos() título y resumen de cada capítulo de una serie

   Si el proveedor no lo ofrece, "disponible" queda en false y nada de esto se enseña.
   ============================================================================= */

const Proveedor = {
  servidor: "",                    // el principal, según él mismo (ver servidores.js)
  disponible: null,                // null: no se sabe aún · true / false
  _estado: null, _hora: 0, _fallos: 0, _reintentar: 0,

  /** "http://servidor:8080" sacado de la dirección de la lista o de las entradas. */
  base() {
    const f = Lista.fuente, de = u => { try { return new URL(u.replace(/\{[UP]\}/g, "x")).origin; } catch (e) { return ""; } };
    if (f?.tipo === "url" && /get\.php|player_api/.test(f.url)) return de(f.url);
    const conCuenta = Catalogo.items.find(i => i.u && i.u.includes("/{U}/{P}/"));
    return conCuenta ? de(conCuenta.u) : "";
  },

  /** GET a player_api.php. Devuelve el JSON, o lanza un error. */
  async pedir(params = {}) {
    const base = this.base();
    if (!base) throw new Error("La lista no es de un proveedor tipo Xtream");
    const extra = Object.entries(params).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("");
    const url = `${base}/player_api.php?username={U}&password={P}${extra}`;
    const texto = await pedirSinNavegador(url);
    return JSON.parse(texto);
  },

  /**
   * La cuenta: { activa, caduca (fecha o null), enUso, maximo, prueba }. null si el proveedor no lo da.
   * Se guarda unos segundos para no preguntar a cada momento. frescos: segundos que vale lo guardado.
   */
  async estado(frescos = 20) {
    if (this.disponible === false && Date.now() < this._reintentar) return null;
    if (this._estado && Date.now() - this._hora < frescos * 1000) return this._estado;
    try {
      const { user_info: u, server_info: s } = await this.pedir();
      if (!u) throw new Error("sin datos");
      try { this.servidor = s?.url ? new URL(`${s.server_protocol === "https" ? "https" : "http"}://${s.url}:${(s.server_protocol === "https" ? s.https_port : s.port) || ""}`).origin : ""; } catch (e) { this.servidor = ""; }
      Servidores.olvidar();
      this._estado = {
        activa: u.status === "Active" || u.auth === 1,
        caduca: +u.exp_date ? new Date(+u.exp_date * 1000) : null,
        enUso: +u.active_cons || 0, maximo: +u.max_connections || 1, prueba: u.is_trial === "1",
      };
      this._hora = Date.now();
      const primera = !this.disponible;
      this.disponible = true; this._fallos = 0;
      if (primera) this._pidiendo.clear();                      // los capítulos que se pidieron sin contestación, otra vez
      Eventos.lanzar("cuenta");
      return this._estado;
    } catch (e) {
      // Puede que no lo ofrezca o que ahora mismo no haya red: se vuelve a probar en un rato (cada vez más espaciado)
      if (!this.disponible) { this.disponible = false; this._reintentar = Date.now() + Math.min(30, 2 ** this._fallos++) * 60_000; }
      return null;
    }
  },

  /** Lista nueva: puede ser otro proveedor. */
  olvidar() {
    Object.assign(this, { servidor: "", disponible: null, _estado: null, _hora: 0, _fallos: 0, _reintentar: 0, _categorias: null, _porCategoria: null });
    this._capitulos.clear(); this._pidiendo.clear();
  },

  _capitulos: new Map(),             // clave de serie -> { "t|n": { titulo, resumen } }
  _pidiendo: new Map(),              // clave de serie -> promesa (para no pedir dos veces lo mismo)
  capitulosSabidos(clave) { return this._capitulos.get(clave) || {}; },
  /** Pide (una vez por serie y sesión) los capítulos de una serie. Se cumple con true si hay algo. */
  capitulosDe(serie) {
    if (!this._pidiendo.has(serie.c)) this._pidiendo.set(serie.c, this.capitulos(serie)
      .then(m => { this._capitulos.set(serie.c, m); return Object.keys(m).length > 0; })
      .catch(() => false));
    return this._pidiendo.get(serie.c);
  },

  /** Títulos y resúmenes de los capítulos de una serie: { "t|n": { titulo, resumen } }. Solo lo que venga bien. */
  async capitulos(serie) {
    if (this.disponible === false) return {};
    const id = await this.idSerieDe(serie);
    if (!id) return {};
    const d = await this.pedir({ action: "get_series_info", series_id: id });
    const res = {};
    for (const [t, lista] of Object.entries(d.episodes || {})) {
      for (const e of lista || []) {
        const titulo = limpiarTituloCapitulo(e.title, serie.n), resumen = (e.info?.plot || "").trim();
        if (titulo || resumen.length > 20) res[`${+e.season || +t}|${+e.episode_num}`] = { titulo, resumen: resumen.slice(0, 500) };
      }
    }
    return res;
  },

  /**
   * El número de la serie en el proveedor no viene en la lista M3U. Se busca por su categoría
   * (el "group-title" de la lista suele ser la categoría del proveedor) y luego por el nombre:
   * así solo se piden las series de esa categoría, no las miles que puede haber.
   */
  async idSerieDe(serie) {
    const llave = t => normalizar(t || "").replace(Meta.RE_LIMPIAR, " ").replace(/[^a-z0-9]/g, "");
    this._categorias ||= await this.pedir({ action: "get_series_categories" });
    const cat = this._categorias.find(c => llave(c.category_name) === llave(serie.g));
    this._porCategoria ||= {};
    const clave = cat ? cat.category_id : "*";
    if (!this._porCategoria[clave]) {
      if (!cat) return null;                                   // sin categoría no se piden todas (podrían ser miles)
      const l = await this.pedir({ action: "get_series", category_id: cat.category_id });
      this._porCategoria[clave] = new Map((Array.isArray(l) ? l : []).map(x => [llave(x.name), x.series_id]));
    }
    return this._porCategoria[clave].get(llave(serie.n)) || null;
  },
};

/** "Serie X S01E05 - El regreso" -> "El regreso". Si solo trae el nombre de la serie y el número, nada. */
function limpiarTituloCapitulo(titulo, serie) {
  let t = (titulo || "").replace(/\bS\d{1,2}\s?E\d{1,3}\b|\b\d{1,2}x\d{1,3}\b/gi, " ");
  if (serie) t = t.replace(new RegExp(serie.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
  t = t.replace(/^[\s\-–:|·.]+|[\s\-–:|·.]+$/g, "").replace(/\s+/g, " ").trim();
  return /^(episod(e|io)|cap[ií]tulo)?\s*\d*$/i.test(t) ? "" : t;
}

/** GET de texto a cualquier servidor (sin el límite del navegador). En la app lo hace Android. */
function pedirSinNavegador(url, cabeceras = null) {
  if (EN_APP && Nativo.pedirWeb) return new Promise((ok, mal) => {
    const id = "p" + Math.random().toString(36).slice(2);
    const t = setTimeout(() => { delete pedirSinNavegador.esperando[id]; mal(new Error("no responde")); }, 12_000);
    pedirSinNavegador.esperando[id] = (bien, texto) => { clearTimeout(t); bien ? ok(texto) : mal(new Error(texto || "error")); };
    if (cabeceras) Nativo.pedirWebCon(id, url, JSON.stringify(cabeceras)); else Nativo.pedirWeb(id, url);
  });
  return fetch(Cuenta.completar(url)).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
}
pedirSinNavegador.esperando = {};
window.alRespuestaWeb = (id, ok, texto) => { const f = pedirSinNavegador.esperando[id]; delete pedirSinNavegador.esperando[id]; f?.(ok, texto); };

let baseProveedor = null;
Eventos.escuchar("catalogo", () => { const b = Proveedor.base(); if (baseProveedor !== null && b !== baseProveedor) Proveedor.olvidar(); baseProveedor = b; });

/* =============================================================================
   datos/proveedor.js — Lo que cuenta el propio servidor IPTV (si es de tipo Xtream).

   Proveedor.pedir()     player_api.php del proveedor (lo pide Android: el servidor no
                         deja a una web pedirle nada directamente; ver Nativo.pedirWeb)
   Proveedor.estado()    la cuenta: caducidad y conexiones (máximas / en uso ahora)
   Proveedor.capitulos() título y resumen de cada capítulo de una serie
   Proveedor.otraCopia() una peli o un capítulo que no se abre: ¿lo tiene ahora con otro número u otra extensión?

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

  /** GET a player_api.php. Devuelve el JSON, o lanza un error. base: otro servidor de la cuenta; ms: cuánto se espera. */
  async pedir(params = {}, base = this.base(), ms = 0) {
    if (!base) throw new Error("La lista no es de un proveedor tipo Xtream");
    const extra = Object.entries(params).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join("");
    const url = `${base}/player_api.php?username={U}&password={P}${extra}`;
    const texto = await pedirSinNavegador(url, null, ms);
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
        formatos: Array.isArray(u.allowed_output_formats) ? u.allowed_output_formats : [],       // en qué da los canales: "ts", "m3u8"…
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
    Object.assign(this, { servidor: "", disponible: null, _estado: null, _hora: 0, _fallos: 0, _reintentar: 0, _categorias: null, _porCategoria: null, _pelis: {} });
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

  // --- Lo que no se abre: preguntar al proveedor si lo ha cambiado de sitio -------------------
  // La lista guardada lleva el número y la extensión de cada película; el proveedor los cambia cuando sube otra copia.
  // Solo se pregunta cuando algo falla, de una en una, y lo de un grupo entero se guarda un rato.
  RUTA_VOD: /^(https?:\/\/[^/]+)\/(movie|series)\/\{U\}\/\{P\}\/(\d+)\.(\w+)$/i,
  _pelis: {},                        // servidor|grupo → { hora, l: Map(título|año → [número, extensión]), ids: Map(número → [extensión, título|año]) }

  /** El título como lo escribe la lista, para comparar: sin acentos, símbolos ni [cosas], y el año aparte. */
  llavePeli(n) { const m = /\((\d{4})\)\s*$/.exec(n || ""); return normalizar((m ? n.slice(0, m.index) : n || "").replace(/\[.*?\]/g, " ")).replace(/[^\p{L}\p{N}]/gu, "") + "|" + (m ? m[1] : ""); },

  suya(it) { return this.llavePeli(it.c.slice(`mov:${it.g}|`.length)); },

  /** Las películas que tiene ahora el proveedor en ese grupo de la lista (o null si no lo dice). */
  async pelisDe(grupo, base) {
    const k = base + "|" + grupo, ya = this._pelis[k];
    if (ya && Date.now() - ya.hora < 15 * 60_000) return ya;
    const igual = t => normalizar(t || "").replace(/[^a-z0-9]/g, "");
    const cat = (await this.pedir({ action: "get_vod_categories" }, base)).find(c => igual(c.category_name) === igual(grupo));
    if (!cat) return null;                                   // (sin grupo habría que pedirlas todas: decenas de miles)
    const r = { hora: Date.now(), l: new Map(), ids: new Map() };
    for (const x of await this.pedir({ action: "get_vod_streams", category_id: cat.category_id }, base, 60_000)) {
      const ext = String(x.container_extension || "mp4").replace(/\W/g, "");
      const l = this.llavePeli(x.name); r.ids.set(+x.stream_id, [ext, l]); if (!r.l.has(l)) r.l.set(l, [+x.stream_id, ext]);
    }
    return r.ids.size ? (this._pelis[k] = r) : null;
  },

  /**
   * Algo que no se abre: { sabe, url, info }.
   *   sabe  "cambiada" (url: la buena, ya guardada) · "igual" (dice que la tiene tal cual) · "no_esta" · "" (no contesta)
   *   info  lo que dice de su vídeo y su sonido, si lo dice
   */
  async otraCopia(clave) {
    const x = Catalogo.episodios.get(clave), it = x ? x.serie : Catalogo.porClave.get(clave), url = x ? x.ep.u : it?.u, m = this.RUTA_VOD.exec(url || "");
    if (!m || it.fu) return { sabe: "" };
    const bases = [...new Set([m[1], this.base()])].filter(Boolean);        // el que tiene las películas y, si no sabe, el de la lista
    for (const base of bases) {
      try { const r = x ? await this.copiaDeCapitulo(x, m, base) : await this.copiaDePeli(it, m, base); if (r.sabe) return r; } catch (e) { /* no lo ofrece, o no contesta */ }
    }
    return { sabe: "" };
  },
  async copiaDePeli(it, [, origen, , id, ext], base) {
    const suya = this.suya(it);
    const d = await this.pedir({ action: "get_vod_info", vod_id: id }, base), p = d?.movie_data, info = d?.info && !Array.isArray(d.info) ? d.info : null;
    if (p && +p.stream_id === +id && (!p.name || this.llavePeli(p.name) === suya)) {
      const buena = String(p.container_extension || ext).replace(/\W/g, "");
      if (buena.toLowerCase() === ext.toLowerCase()) return { sabe: "igual", info };
      const u = `${origen}/movie/{U}/{P}/${id}.${buena}`;
      await Lista.corregir({ [it.c]: u });
      return { sabe: "cambiada", url: u, info };
    }
    // Ese número ya no es el suyo: buscarla por su nombre en su grupo (y, ya que se pregunta, poner al día todo el grupo)
    const g = await this.pelisDe(it.g, base), vieja = it.u;
    if (!g) return { sabe: d && !Array.isArray(d) ? "no_esta" : "" };
    await this.ponerAlDia(it.g, g);
    return it.u !== vieja ? { sabe: "cambiada", url: it.u } : { sabe: g.l.has(suya) || g.ids.has(+id) ? "igual" : "no_esta" };
  },
  async copiaDeCapitulo({ serie, ep }, [, origen, , id, ext], base) {
    const n = await this.idSerieDe(serie);
    if (!n) return { sabe: "" };
    const d = await this.pedir({ action: "get_series_info", series_id: n }, base), cambios = {};
    let suyo = null;
    for (const [t, l] of Object.entries(d.episodes || {})) for (const e of l || []) {
      const c = serie.eps.find(y => y.temp === (+e.season || +t) && y.n === +e.episode_num), m = c && this.RUTA_VOD.exec(c.u);
      if (!m || !+e.id) continue;
      const u = `${m[1]}/series/{U}/{P}/${+e.id}.${String(e.container_extension || m[4]).replace(/\W/g, "")}`;
      if (c.c === ep.c) suyo = u;
      if (u !== c.u) cambios[c.c] = u;
    }
    if (Object.keys(cambios).length) await Lista.corregir(cambios);
    return { sabe: !suyo ? "no_esta" : suyo === `${origen}/series/{U}/{P}/${id}.${ext}` ? "igual" : "cambiada", url: suyo || "" };
  },

  /** Compara las de un grupo de la lista con las que tiene ahora el proveedor y corrige las que han cambiado: { hay, igual, cambiadas, faltan }. */
  async ponerAlDia(grupo, g) {
    const r = { hay: 0, igual: 0, cambiadas: 0, faltan: 0 }, cambios = {};
    for (const i of Catalogo.items) {
      if (i.fu || i.t !== "Películas" || i.g !== grupo) continue;
      const m = this.RUTA_VOD.exec(i.u || ""); if (!m) continue;
      r.hay++;
      const l = this.suya(i), con = g.ids.get(+m[3]), x = con && (con[1] === l || !g.l.has(l)) ? [+m[3], con[0]] : g.l.get(l);      // (su número sigue ahí, quizá con el título algo cambiado; o está con otro)
      if (!x) r.faltan++;
      else if (x[0] === +m[3] && x[1].toLowerCase() === m[4].toLowerCase()) r.igual++;
      else { r.cambiadas++; cambios[i.c] = `${m[1]}/movie/{U}/{P}/${x[0]}.${x[1]}`; }
    }
    if (r.cambiadas) { await Lista.corregir(cambios); const v = this.viejas(); v[grupo] = Date.now(); localStorage.setItem("grupos_viejos", JSON.stringify(v)); }
    return r;
  },
  viejas: () => { try { return JSON.parse(localStorage.getItem("grupos_viejos") || "{}"); } catch (e) { return {}; } },
  /** Lista recién leída: si la que se lee está vieja (un archivo, una copia en la nube), los grupos que ya hubo que corregir, otra vez. */
  async repasarViejas() {
    for (const g of Object.keys(this.viejas())) {
      const m = this.RUTA_VOD.exec(Catalogo.items.find(i => !i.fu && i.t === "Películas" && i.g === g)?.u || "");
      try { const l = m && await this.pelisDe(g, m[1]); if (l) await this.ponerAlDia(g, l); } catch (e) { return; }
    }
  },
};

/** "Serie X S01E05 - El regreso" -> "El regreso". Si solo trae el nombre de la serie y el número, nada. */
function limpiarTituloCapitulo(titulo, serie) {
  let t = (titulo || "").replace(/\bS\d{1,2}\s?E\d{1,3}\b|\b\d{1,2}x\d{1,3}\b/gi, " ");
  if (serie) t = t.replace(new RegExp(serie.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ");
  t = t.replace(/^[\s\-–:|·.]+|[\s\-–:|·.]+$/g, "").replace(/\s+/g, " ").trim();
  return /^(episod(e|io)|cap[ií]tulo)?\s*\d*$/i.test(t) ? "" : t;
}

/** GET de texto a cualquier servidor (sin el límite del navegador). En la app lo hace Android. ms: cuánto se espera. */
function pedirSinNavegador(url, cabeceras = null, ms = 0) {
  if (EN_APP && Nativo.pedirWeb) return new Promise((ok, mal) => {
    const id = "p" + Math.random().toString(36).slice(2);
    const t = setTimeout(() => { delete pedirSinNavegador.esperando[id]; mal(new Error("no responde")); }, ms || 12_000);
    pedirSinNavegador.esperando[id] = (bien, texto) => { clearTimeout(t); bien ? ok(texto) : mal(new Error(texto || "error")); };
    if (cabeceras) Nativo.pedirWebCon(id, url, JSON.stringify(cabeceras)); else Nativo.pedirWeb(id, url);
  });
  return fetch(Cuenta.completar(url)).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
}
pedirSinNavegador.esperando = {};
window.alRespuestaWeb = (id, ok, texto) => { const f = pedirSinNavegador.esperando[id]; delete pedirSinNavegador.esperando[id]; f?.(ok, texto); };

let baseProveedor = null;
Eventos.escuchar("catalogo", () => { const b = Proveedor.base(); if (baseProveedor !== null && b !== baseProveedor) Proveedor.olvidar(); baseProveedor = b;
  const f = Lista.fuente?.fecha; if (f && f !== Proveedor._repasada && Object.keys(Proveedor.viejas()).length) { Proveedor._repasada = f; setTimeout(() => Proveedor.repasarViejas(), 25_000); } });

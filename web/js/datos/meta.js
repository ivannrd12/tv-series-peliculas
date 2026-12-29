// =============================================================================
// datos/meta.js — Carátula, sinopsis, nota, año y géneros de pelis y series (TMDB)
//
//   - En segundo plano va buscando en TMDB, de uno en uno (unos pocos por segundo,
//     sin molestar), los títulos que aún no tienen datos. Primero los más nuevos.
//   - Lo encontrado se guarda en el aparato: cada título se busca UNA sola vez.
//   - No usa conexiones de la cuenta IPTV (TMDB es otro servidor).
//   - Si la ficha de algo sin datos se abre, ese título se busca en el momento.
// =============================================================================

const Meta = {
  VERSION: 1,                      // súbela si mejora la búsqueda: reintenta los no encontrados
  nuevos: new Map(),               // los encontrados desde la última vez que se guardó todo
  datos: new Map(),                // clave -> [id, géneros "A,B", año, nota, sinopsis, póster, votos] | 0 (no encontrado)
  generos: null,
  trabajando: false,
  pendienteGuardar: false,

  RE_LIMPIAR: /\(.*?\)|\[.*?\]|\(\d{2,3}$|\bby\s+\w+\b|\b(4k|uhd|hdr|fhd|hd|1080p?|720p?|2160p?|vose|vos|dual|cast|castellano|latino|lat|esp|spanish|subs?|extended|remastered|x264|x265|hevc)\b/gi,

  async cargar() {
    const g = await BD.leer("meta").catch(() => null);
    if (g && g.version === this.VERSION) this.datos = new Map(g.datos);
    const n = await BD.leer("meta-nuevos").catch(() => null);
    if (n && n.version === this.VERSION) for (const [k, v] of n.datos) this.apuntar(k, v);
    this.aplicarTodo();
  },

  apuntar(clave, dato) { this.datos.set(clave, dato); this.nuevos.set(clave, dato); },
  /** Pone los datos guardados en los títulos del catálogo. */
  aplicarTodo() {
    for (const i of Catalogo.items) if (i.t === "Películas" || i.t === "Series") this.aplicar(i);
  },

  aplicar(i) {
    const m = this.datos.get(i.c);
    if (!m) return;
    const [, gen, anio, nota, sin, poster, votos] = m;
    const generos = !i.fu && gen ? generosDe(gen.split(",")) : [];
    if (generos.length) i.gen = generos;                                // (los de TMDB, antes que lo que diga el nombre del grupo)
    if (anio && !i.a) { i.a = anio; i.b = normalizar(`${i.n} ${i.a} ${i.g}`); }
    if (votos < 20) i.r = 0; else if (nota) i.r = nota;                 // (un 10 de tres votos no dice nada: mejor sin nota)
    if (sin && !i.sin) i.sin = sin;
    if (poster && !i.l) i.l = "~" + poster.replace(/^\//, "");
  },

  /** La misma película en dos idiomas: lo que se sabe de una vale para la otra (y no se pregunta dos veces). */
  compartir(a, b) {
    for (const [x, y] of [[a, b], [b, a]]) if (this.datos.get(x.c) && !this.datos.get(y.c)) { this.apuntar(y.c, this.datos.get(x.c)); this.aplicar(y); this.guardarPronto(); }
  },

  async nombresGeneros() {
    if (this.generos) return this.generos;
    const g = new Map();
    for (const tipo of ["movie", "tv"])
      for (const x of (await Tmdb.pedir(`/genre/${tipo}/list`)).genres || []) g.set(x.id, x.name);
    return (this.generos = g);
  },

  /** Busca un título en TMDB y guarda lo encontrado. */
  async buscar(i) {
    const serie = i.t === "Series";
    const q = i.n.replace(this.RE_LIMPIAR, " ").replace(/\s+/g, " ").trim().replace(/^[-:·\s]+|[-:·\s]+$/g, "");
    const intentos = i.a ? [{ [serie ? "first_air_date_year" : "year"]: i.a }, {}] : [{}];
    let r = null;
    for (const extra of intentos) {
      const res = (await Tmdb.pedir(serie ? "/search/tv" : "/search/movie", { query: q, include_adult: "false", ...extra })).results || [];
      if (res.length) { r = res[0]; break; }
    }
    if (!r) { this.apuntar(i.c, 0); return; }
    const nombres = await this.nombresGeneros();
    const fecha = r.release_date || r.first_air_date || "";
    this.apuntar(i.c, [r.id, (r.genre_ids || []).map(g => nombres.get(g)).filter(Boolean).join(","),
      fecha.slice(0, 4), Math.round((r.vote_average || 0) * 10) / 10, (r.overview || "").slice(0, 450), r.poster_path || "", r.vote_count]);
    this.aplicar(i);
  },

  /** Ficha abierta de algo sin datos: buscarlo ya. Devuelve true si ha encontrado algo nuevo. */
  async ahora(i) {
    if (!claveTmdb() || this.datos.has(i.c) || !(i.t === "Películas" || i.t === "Series")) return false;
    try { await this.buscar(i); this.guardarPronto(); return !!this.datos.get(i.c); } catch (e) { return false; }
  },

  /** En segundo plano: todo lo que falta, de lo más nuevo a lo más viejo. */
  async empezar() {
    if (this.trabajando || !claveTmdb() || !Ajustes.valores.caratulas) return;
    this.trabajando = true;
    try {
      const faltan = Catalogo.items.filter(i => (i.t === "Películas" || i.t === "Series") && !this.datos.has(i.c))
        .sort((a, b) => (b.o || 0) - (a.o || 0));
      let hechos = 0, errores = 0;
      for (const i of faltan) {
        if (!Catalogo.porClave.has(i.c)) continue;            // la lista ha cambiado mientras tanto
        if (document.hidden) await new Promise(ok => setTimeout(ok, 5000));   // app en segundo plano: más despacio
        try { await this.buscar(i); errores = 0; }
        catch (e) { if (++errores > 20) break; await new Promise(ok => setTimeout(ok, 2000)); continue; }
        hechos++;
        if (hechos % 50 === 0) this.alNuevos();
        if (hechos % 200 === 0) await this.guardar();
        await new Promise(ok => setTimeout(ok, 100));          // unos 6-8 por segundo (TMDB admite bastante más)
      }
      await this.guardar(); this.alNuevos();
    } finally { this.trabajando = false; }
  },

  guardarPronto() { clearTimeout(this._t); this._t = setTimeout(() => this.guardar(), 3000); },
  /** Todo junto son unos cuantos MB, y guardarlo daba un tirón: mientras se busca, solo lo nuevo; y de vez en cuando, todo (sin lo que ya no está en la lista). */
  async guardar() {
    if (this.nuevos.size < 2000) return BD.guardar("meta-nuevos", { version: this.VERSION, datos: [...this.nuevos] }).catch(() => {});
    const sobran = Catalogo.items.length ? [...this.datos.keys()].filter(k => !Catalogo.porClave.has(k)) : [];
    if (sobran.length > 3000 && sobran.length > this.datos.size * .3) for (const k of sobran) this.datos.delete(k);
    this.nuevos.clear();
    await BD.guardar("meta", { version: this.VERSION, datos: [...this.datos] }).then(() => BD.guardar("meta-nuevos", null)).catch(() => {});
  },

  /** Hay datos nuevos: repintar si se está en una pantalla que los usa (sin perder el sitio). */
  alNuevos() { Eventos.lanzar("meta"); },

  /** Enlace directo al tráiler en YouTube (español si lo hay); si no, la búsqueda. */
  async trailer(i) {
    const busqueda = "https://www.youtube.com/results?search_query=" + encodeURIComponent(`${i.n} ${i.a || ""} tráiler español`);
    try {
      await this.ahora(i);
      const m = this.datos.get(i.c);
      if (!m) return busqueda;
      const ruta = `/${i.t === "Series" ? "tv" : "movie"}/${m[0]}/videos`;
      for (const idioma of ["es-ES", "en-US"]) {
        const v = ((await Tmdb.pedir(ruta, { language: idioma })).results || [])
          .filter(x => x.site === "YouTube" && /Trailer|Teaser/.test(x.type))
          .sort((a, b) => (b.type === "Trailer") - (a.type === "Trailer") || (b.official - a.official));
        if (v.length) return "https://www.youtube.com/watch?v=" + v[0].key;
      }
    } catch (e) { }
    return busqueda;
  },

  /** Cuántos títulos tienen ya datos (para Ajustes). */
  progreso() {
    const total = Catalogo.items.filter(i => i.t === "Películas" || i.t === "Series").length;
    return { hechos: Math.min(this.datos.size, total), total };
  },
};

// Lista nueva: cargar lo que ya se sabía y buscar lo que falte
Eventos.escuchar("catalogo", () => Meta.empezar());

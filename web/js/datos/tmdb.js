/* =============================================================================
   datos/tmdb.js — TMDB (themoviedb.org): la base de datos de películas y series.

   Tmdb.pedir()  la única puerta a TMDB (clave, idioma, esperas si pide calma).
   Donde         «Dónde ver»: en qué plataformas está algo en España, y buscar por
                 actor o director lo suyo que hay en tu lista.
   (Las carátulas y sinopsis automáticas están en meta.js.)
   ============================================================================= */

const Tmdb = {
  API: "https://api.themoviedb.org/3",
  /** GET a TMDB en español. Clave v3 (corta, va en la dirección) o token v4 (largo, va en la cabecera).
      clave: otra para probarla antes de guardarla (pantallas/clavetmdb.js). */
  async pedir(ruta, params = {}, clave = claveTmdb()) {
    const p = new URLSearchParams({ language: "es-ES", ...params });
    const cab = {};
    if (clave.length > 40) cab.Authorization = "Bearer " + clave; else p.set("api_key", clave);
    const r = await fetch(`${this.API}${ruta}?${p}`, { headers: cab });
    if (r.status === 429) { await new Promise(ok => setTimeout(ok, 3000)); throw new Error("TMDB pide esperar"); }
    if (!r.ok) throw new Error("TMDB " + r.status);
    return r.json();
  },
};

const Donde = {
  cache: new Map(),
  /** Películas y series que coinciden con lo buscado. */
  async buscar(texto) {
    const clave = "b:" + normalizar(texto);
    if (!this.cache.has(clave)) {
      const d = await Tmdb.pedir("/search/multi", { query: texto, region: "ES", include_adult: "false" });
      this.cache.set(clave, (d.results || []).filter(x => x.media_type === "movie" || x.media_type === "tv").slice(0, 15));
    }
    return this.cache.get(clave);
  },
  /** Persona (actor/director) que se llama como lo buscado y lo suyo que hay en la lista. */
  async persona(texto) {
    const clave = "a:" + normalizar(texto);
    if (this.cache.has(clave)) return this.cache.get(clave);
    const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
    const d = await Tmdb.pedir("/search/person", { query: texto, include_adult: "false" });
    // Solo si el nombre contiene todo lo escrito (si no, "matrix" acabaría buscando a alguien)
    const p = (d.results || []).find(x => palabras.length > 0 && palabras.every(w => normalizar(x.name).includes(w)) && x.popularity > 1);
    let res = null;
    if (p) {
      const cr = await Tmdb.pedir(`/person/${p.id}/combined_credits`);
      const director = p.known_for_department === "Directing";
      const obras = [...(cr.cast || []), ...(cr.crew || []).filter(x => x.job === "Director")];
      // Emparejar con la lista: por el número de TMDB (si ya se buscó) o por título + año
      const porId = new Map(), porTitulo = new Map();
      for (const [c, m] of Meta.datos) {
        const it = m && Catalogo.porClave.get(c);
        if (it) porId.set((it.t === "Series" ? "tv:" : "movie:") + m[0], it);
      }
      for (const it of Catalogo.items) if (it.t === "Películas" || it.t === "Series")
        porTitulo.set(normalizar(it.n.replace(Meta.RE_LIMPIAR, " ")).replace(/[^a-z0-9]/g, ""), it);
      const vistos = new Set(), items = [];
      for (const o of obras.sort((a, b) => (b.popularity || 0) - (a.popularity || 0))) {
        const it = porId.get(o.media_type + ":" + o.id)
          || porTitulo.get(normalizar(o.title || o.name || "").replace(/[^a-z0-9]/g, ""));
        if (it && !vistos.has(it.c)) { vistos.add(it.c); items.push(it); }
      }
      res = { nombre: p.name, oficio: director ? "Dirección" : "Reparto", items: items.slice(0, 40) };
    }
    this.cache.set(clave, res);
    return res;
  },
  /** Plataformas en España: { link, flatrate, free, ads, rent, buy } */
  async plataformas(tipo, id) {
    const clave = `p:${tipo}:${id}`;
    if (!this.cache.has(clave)) this.cache.set(clave, ((await Tmdb.pedir(`/${tipo}/${id}/watch/providers`)).results || {}).ES || {});
    return this.cache.get(clave);
  },
};

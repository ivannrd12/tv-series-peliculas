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

/**
 * Lo que hace bonita una ficha: fondo, el título dibujado (logo), una carátula sin letras (para el móvil),
 * reparto con foto, duración y parecidas. Se pide al verla y se guarda en el aparato (las últimas 400).
 */
const Detalle = {
  cache: new Map(), _pidiendo: new Map(), VERSION: 2,
  async cargar() { const g = await BD.leer("detalles").catch(() => null); if (g?.v === this.VERSION) this.cache = new Map(g.d); },
  guardar() { clearTimeout(this._t); this._t = setTimeout(() => BD.guardar("detalles", { v: this.VERSION, d: [...this.cache].slice(-400) }).catch(() => {}), 2500); },
  sabido(i) { return this.cache.get(i.c) || null; },
  compartir(a, b) { for (const [x, y] of [[a, b], [b, a]]) if (this.cache.has(x.c) && !this.cache.has(y.c)) this.cache.set(y.c, this.cache.get(x.c)); },
  puede(i) { return !!claveTmdb() && !!Meta.datos.get(i.c); },
  de(i) {
    if (this.cache.has(i.c)) return Promise.resolve(this.cache.get(i.c));
    if (!this.puede(i)) return Promise.resolve(null);
    if (!this._pidiendo.has(i.c)) this._pidiendo.set(i.c, this.pedir(i).finally(() => this._pidiendo.delete(i.c)));
    return this._pidiendo.get(i.c);
  },
  async pedir(i) {
    const serie = i.t === "Series";
    const d = await Tmdb.pedir(`/${serie ? "tv" : "movie"}/${Meta.datos.get(i.c)[0]}`, { append_to_response: "credits,images,recommendations", include_image_language: "es,en,null" });
    const min = d.runtime || 0, im = d.images || {}, nota = x => (x.vote_average || 0) + (x.vote_count > 3 ? 1 : 0);
    // (a igualdad, las grandes: estas van a pantalla completa)
    const mejor = (l, idi, ancho = 0) => (l || []).filter(x => (x.iso_639_1 || "") === idi).sort((a, b) => nota(b) + (b.width >= ancho ? 3 : 0) - nota(a) - (a.width >= ancho ? 3 : 0))[0];
    const logo = (mejor(im.logos, "es") || mejor(im.logos, "en"));
    const r = {
      fondo: (mejor(im.backdrops, "", 1920) || {}).file_path || d.backdrop_path || "",
      logo: logo && !/\.svg$/.test(logo.file_path) ? logo.file_path : "", logoAncho: logo?.aspect_ratio || 0,
      limpia: (mejor(im.posters, "", 1000) || {}).file_path || "",
      duracion: min ? (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ""}`.trim() : `${min} min`) : "",
      reparto: (d.credits?.cast || []).slice(0, 14).map(x => ({ n: x.name, p: x.character || "", f: x.profile_path || "" })),
      direccion: (d.credits?.crew || []).filter(x => x.job === "Director").map(x => x.name).concat((d.created_by || []).map(x => x.name)).slice(0, 2),
      parecidas: (d.recommendations?.results || []).map(x => x.id).slice(0, 20), lema: d.tagline || "",
    };
    this.cache.set(i.c, r); this.guardar();
    return r;
  },

  // --- Capítulos: foto, título y resumen (una petición por temporada)
  _temporadas: new Map(),
  temporadaSabida(i, n) { return this._temporadas.get(i.c + "|" + n) || {}; },
  async temporada(i, n) {
    const k = i.c + "|" + n;
    if (this._temporadas.has(k) || !this.puede(i)) return false;
    const d = await Tmdb.pedir(`/tv/${Meta.datos.get(i.c)[0]}/season/${n}`);
    this._temporadas.set(k, Object.fromEntries((d.episodes || []).map(e => [e.episode_number, { titulo: /^(episodio|cap[ií]tulo) \d+$/i.test(e.name || "") ? "" : e.name || "", resumen: e.overview || "", foto: e.still_path || "", min: e.runtime || 0 }])));
    return true;
  },
  /** De lo tuyo, lo que se parece: primero lo que recomienda TMDB y luego lo del mismo género con mejor nota. */
  parecidas(i, cuantas = 18) {
    const ids = this.sabido(i)?.parecidas || [], porId = new Map(), res = new Map();
    if (ids.length) { const ok = new Set(ids); for (const [c, m] of Meta.datos) if (m && ok.has(m[0])) { const x = Catalogo.porClave.get(c); if (x && x.t === i.t) porId.set(m[0], x); } }
    for (const id of ids) if (porId.has(id)) res.set(porId.get(id).c, porId.get(id));
    if (res.size < cuantas && i.gen.length) {
      const g = new Set(i.gen), l = Catalogo.items.filter(x => x.t === i.t && x.c !== i.c && !res.has(x.c) && x.l && x.gen.some(y => g.has(y)));
      const comun = x => x.gen.filter(y => g.has(y)).length * 2 + (x.r || 0) / 4 - Math.abs((+x.a || 0) - (+i.a || 0)) / 25;
      for (const x of l.map(x => [comun(x), x]).sort((a, b) => b[0] - a[0]).slice(0, cuantas - res.size)) res.set(x[1].c, x[1]);
    }
    const otra = Catalogo.otroIdioma(i)?.c;
    return Catalogo.sinRepetir([...res.values()].filter(x => x.c !== i.c && x.c !== otra)).slice(0, cuantas);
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

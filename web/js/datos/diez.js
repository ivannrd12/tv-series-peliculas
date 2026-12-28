/* =============================================================================
   datos/diez.js — «Las diez de hoy»: diez películas y series de TU lista, distintas cada día.

   Antes eran las diez de mejor nota, y salían siempre las mismas: títulos raros con un 9,8 de
   cuatro votos. Ahora, una vez al día:
     · con la clave de TMDB   cinco de las más vistas hoy en el mundo y cinco de las buenas de verdad
                              (nota alta con miles de votos; cada día se miran otras páginas)
     · sin ella               diez de las bien valoradas de la lista, sorteadas con la fecha
   No se repite nada de los siete días anteriores mientras haya de dónde elegir. La lista del día se
   guarda en el aparato: no cambia a cada rato ni se vuelve a preguntar.
   ============================================================================= */
const Diez = {
  hoy: null,                                      // {dia, tmdb, claves: [...], historia: {clave: día}}
  _haciendo: null, _intento: 0,

  async cargar() { this.hoy = await BD.leer("diez").catch(() => null) || { dia: 0, claves: [], historia: {} }; },
  dia: () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60e3) / 864e5),

  luego() { clearTimeout(this._t); this._t = setTimeout(() => this.preparar(), 6000); },
  /** Las de hoy que hay en la lista (sin pedir nada). */
  items() { return (this.hoy?.dia === this.dia() ? this.hoy.claves : []).map(c => Catalogo.porClave.get(c)).filter(i => i && !Caidos.es(i.c)); },

  /** Elegir las de hoy, si aún no están (o si se eligieron sin TMDB y ahora hay clave). Devuelve true si han cambiado. */
  async preparar() {
    if (!this.hoy) await this.cargar();
    if (!Catalogo.items.length || (this.hoy.dia === this.dia() && (this.hoy.tmdb || !claveTmdb() || Date.now() - this._intento < 30 * 60e3) && this.items().length >= 8)) return false;
    return (this._haciendo ||= this.elegir().catch(() => false).finally(() => { this._haciendo = null; }));
  },
  async elegir() {
    const dia = this.dia(), buenas = this.candidatas(), antes = this.items().map(i => i.c).join();
    this._intento = Date.now();                                     // (si TMDB no contesta, no volver a probar en un rato)
    if (buenas.length < 20) return false;                           // con cuatro títulos no hay nada que elegir
    let moda = [], fijas = [], tmdb = false;
    if (claveTmdb()) try {
      const pagina = (k, total) => 1 + (dia * 7 + k * 13) % total, hoy = this.indice();
      const bueno = { sort_by: "popularity.desc", include_adult: "false" };
      const [m, p, s] = await Promise.all([
        Promise.all([1, 2, 3, 4].map(page => Tmdb.pedir("/trending/all/day", { page }))),
        Promise.all([0, 1, 2].map(k => Tmdb.pedir("/discover/movie", { ...bueno, "vote_average.gte": 7.1, "vote_count.gte": 1500, page: pagina(k, 40) }))),
        Promise.all([0, 1].map(k => Tmdb.pedir("/discover/tv", { ...bueno, "vote_average.gte": 7.6, "vote_count.gte": 500, page: pagina(k, 18) })))]);
      const suyas = (l, tipo) => l.flatMap(x => x.results || []).map(x => hoy(x, x.media_type || tipo)).filter(Boolean);
      moda = suyas(m.map(x => ({ results: (x.results || []).filter(r => r.media_type !== "person" && r.vote_count >= 20 && r.vote_average >= 5.8) })));
      fijas = this.mezclar([...suyas(p, "movie"), ...suyas(s, "tv")], dia);
      tmdb = moda.length + fijas.length > 0;
    } catch (e) { /* sin red: las de la lista */ }
    const historia = Object.fromEntries(Object.entries(this.hoy.historia || {}).filter(([, d]) => dia - d < 8 && d !== dia)), res = new Map();
    const meter = (l, hasta, repetidas = false) => { for (const i of l) { if (res.size >= hasta) break; const k = this.titulo(i.n); if (!res.has(k) && (repetidas || !historia[i.c])) res.set(k, i); } };
    const sorteadas = this.mezclar(buenas, dia);
    meter(moda, 5); meter(fijas, 10); meter(moda, 10); meter(sorteadas, 10); meter([...moda, ...fijas, ...sorteadas], 10, true);
    const claves = [...res.values()].map(i => i.c);
    for (const c of claves) historia[c] = dia;
    this.hoy = { dia, tmdb, claves, historia };
    BD.guardar("diez", this.hoy).catch(() => {});
    return claves.join() !== antes;
  },

  /** Las de la lista con una nota creíble: ni flojas ni de esas de un 9,8 (la mejor de TMDB no llega a 8,8: por encima son cuatro votos). */
  candidatas() {
    const desde = new Date().getFullYear() - 12;
    return Gustos.mios(Catalogo.items.filter(i => (i.t === "Películas" || i.t === "Series") && i.l && i.r >= 6.8 && i.r <= 8.8 && +i.a >= desde && !Caidos.es(i.c)));
  },
  titulo: n => normalizar(n.replace(Meta.RE_LIMPIAR, " ")).replace(/[^a-z0-9]+/g, " ").trim(),
  /** Para encontrar en la lista un resultado de TMDB: por su número o, si aún no se ha buscado, por el título y el año. */
  indice() {
    const porId = new Map(), sinBuscar = { movie: [], tv: [] };
    for (const i of Catalogo.items) {
      if ((i.t !== "Películas" && i.t !== "Series") || !i.l || Caidos.es(i.c) || !Gustos.vale(i)) continue;
      const tipo = i.t === "Series" ? "tv" : "movie", m = Meta.datos.get(i.c);
      if (m) { if (!porId.has(tipo + m[0])) porId.set(tipo + m[0], i); } else sinBuscar[tipo].push(i);
    }
    const porTitulo = (t, tipo) => { const n = normalizar(t), k = this.titulo(t); return n && sinBuscar[tipo]?.find(i => i.b.startsWith(n) && this.titulo(i.n) === k); };
    return (x, tipo) => {
      const i = porId.get(tipo + x.id) || porTitulo(x.title || x.name || "", tipo), anio = +(x.release_date || x.first_air_date || "").slice(0, 4);
      if (!i || (!Meta.datos.get(i.c) && i.a && anio && Math.abs(+i.a - anio) > 1)) return null;
      if (x.vote_count >= 20) i.r = Math.round(x.vote_average * 10) / 10;              // la nota de verdad, no la que traiga la lista
      return i;
    };
  },
  /** Barajar siempre igual el mismo día. */
  mezclar(l, dia) {
    let s = dia * 2654435761 >>> 0; const azar = () => { s = Math.imul(s ^ s >>> 15, s | 1); s ^= s + Math.imul(s ^ s >>> 7, s | 61); return ((s ^ s >>> 14) >>> 0) / 4294967296; };
    const r = [...l]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
    return r;
  },
};

// Con la app ya en marcha, sin prisa (también desde arranque.js): al entrar en Cine y series ya están elegidas
Eventos.escuchar("catalogo", () => Diez.luego());

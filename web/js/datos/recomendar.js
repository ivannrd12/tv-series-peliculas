/* =============================================================================
   datos/recomendar.js — Qué ver: las recomendaciones de Inicio y de Cine y series.

   Salen de lo que ya hay en el aparato, sin mandar a nadie lo que ves:
     tus géneros     los que has elegido (gustos.js) y los de lo que ves, dejas a medias o guardas
     la nota         buena y creíble (un 9,8 suelen ser cuatro votos)
     el día          cada día se barajan otra vez, para que no salga siempre lo mismo
   Lo que ya has visto o tienes a medias no se recomienda, y ninguna película sale en dos filas.

   Recomendar.filas() → [{ titulo, items, clave, ver? }], en este orden:
     Para ti · Porque has visto «…» · tus géneros · y unas cuantas de TEMAS, distintas cada día
   ============================================================================= */
const TEMAS = [
  ["Para reírse un rato", i => i.gen.includes("Comedia") && i.r >= 6.3], ["Para pasar miedo", i => i.gen.includes("Terror") && i.r >= 6], ["Noche de crimen y misterio", i => i.gen.some(g => ["Crimen", "Misterio"].includes(g)) && i.r >= 6.6],
  ["Otros mundos", i => i.gen.some(g => ["Ciencia ficción", "Fantasía"].includes(g)) && i.r >= 6.6], ["Para ver en familia", i => i.gen.some(g => ["Familia", "Animación"].includes(g)) && !i.gen.includes("Terror") && i.r >= 6.5], ["Clásicos que siguen funcionando", i => +i.a > 1900 && +i.a <= 1999 && i.r >= 7.2],
  ["Historias de verdad", i => i.gen.some(g => ["Historia", "Documental"].includes(g)) && i.r >= 6.8], ["Sin tiempo para respirar", i => i.gen.includes("Acción") && i.gen.some(g => ["Suspense", "Aventura", "Crimen"].includes(g)) && i.r >= 6.4], ["Para llorar a gusto", i => i.gen.includes("Drama") && i.gen.includes("Romance") && i.r >= 6.8],
  ["De lo mejor que tienes", i => i.r >= 7.8], ["Series para engancharse", i => i.t === "Series" && i.r >= 7.6 && (i.eps?.length || 0) >= 6], ["Cortas: una temporada y listo", i => i.t === "Series" && i.temps?.length === 1 && i.eps.length >= 4 && i.eps.length <= 10 && i.r >= 6.8],
];
const Recomendar = {
  _hecho: null,
  /** Lo que se sabe de este perfil: [{ i: título, peso }], lo último primero. */
  historia() {
    const res = new Map(), P = Catalogo.porClave, de = c => P.get(c) || Catalogo.episodios.get(c)?.serie, meter = (c, peso) => { const i = de(c); if (i && !i.d) res.set(i.c, { i, peso: (res.get(i.c)?.peso || 0) + peso }); };
    Perfil.rec.forEach((c, k) => meter(c, 2 / (1 + k / 8))); Perfil.seguirViendo().forEach(([c], k) => meter(c, 2.5 / (1 + k / 8))); Perfil.fav.forEach(c => meter(c, 3));
    return [...res.values()];
  },
  /** Género → cuánto te tira. */
  pesos(historia) {
    const p = new Map(), suma = (g, n) => p.set(g, (p.get(g) || 0) + n);
    for (const { i, peso } of historia) for (const g of i.gen) suma(g, peso / Math.sqrt(i.gen.length));
    const tope = Math.max(1, ...p.values());
    for (const [g, n] of p) p.set(g, n / tope * 3);                    // lo visto, hasta 3 puntos; lo elegido a mano, 4 más
    for (const g of Gustos.generos()) suma(g, 4);
    return p;
  },
  nota: i => i.r > 8.8 || !i.r ? 6 : i.r,
  /** Títulos que se pueden recomendar: con carátula, en tu idioma, que funcionen y que no hayas visto ya. */
  candidatos(historia) {
    const vistos = new Set(historia.map(x => x.i.c)); for (const { i } of historia) { const o = Catalogo.otroIdioma(i); if (o) vistos.add(o.c); }
    return Gustos.mios(Catalogo.items.filter(i => (i.t === "Películas" || i.t === "Series") && i.l && i.gen.length && !vistos.has(i.c) && !Caidos.es(i.c)));
  },

  filas(cuantosTemas = 4) {
    const firma = [Perfil.id, Diez.dia(), Catalogo.items.length, Meta.datos.size >> 6, Gustos.idioma(), Gustos.generos().join(), Perfil.rec.filter(c => !Catalogo.porClave.get(c)?.d).slice(0, 12).join(), Perfil.fav.length, Ajustes.valores.ocultarCaidos, cuantosTemas].join("|");
    if (this._hecho?.firma === firma) return this._hecho.filas;
    const historia = this.historia(), pesos = this.pesos(historia), dia = Diez.dia(), todos = this.candidatos(historia), usados = new Set(), filas = [];
    const azar = i => { let h = dia * 7919; for (let k = 0; k < i.c.length; k++) h = Math.imul(h ^ i.c.charCodeAt(k), 16777619); return ((h ^ h >>> 15) >>> 0) % 1000 / 1000; }, anio = i => Math.max(-1, Math.min(1.2, ((+i.a || 2000) - 2008) / 14));
    const puntos = new Map(todos.map(i => [i, [...i.gen].reduce((s, g) => s + (pesos.get(g) || 0), 0) / Math.sqrt(i.gen.length) + (this.nota(i) - 6) * 1.3 + anio(i) + azar(i) * 1.6]));
    const mejores = [...todos].sort((a, b) => puntos.get(b) - puntos.get(a));
    /** Los primeros que valen y no han salido ya, sin que un género se coma la fila. */
    const coger = (vale, n = 20, variado = false) => { const l = [], de = new Map(); for (const i of mejores) { if (l.length >= n) break; if (usados.has(i.c) || !vale(i)) continue; const g = i.gen[0]; if (variado && (de.get(g) || 0) >= n / 4) continue; de.set(g, (de.get(g) || 0) + 1); l.push(i); } return l; };
    const poner = (clave, titulo, l, mas = {}) => { if (l.length < 6) return; l.forEach(i => usados.add(i.c)); filas.push({ clave, titulo, items: l, ...mas }); };
    if (pesos.size) poner("para-ti", "Para ti", coger(i => this.nota(i) >= 6 && i.gen.some(g => pesos.get(g) > .8), 24, true));
    // Porque has visto…: dos de lo último (cada día, otras), con lo que recomienda TMDB o lo que más se parece
    const ultimos = historia.filter(x => x.i.gen.length).sort((a, b) => b.peso - a.peso).slice(0, 6);
    for (const { i } of ultimos.length ? [...new Set([ultimos[dia % ultimos.length], ultimos[(dia + 3) % ultimos.length]])] : [])
      poner("como:" + i.c, `${Perfil.esFav(i.c) ? "Porque te gusta" : "Porque has visto"} «${i.n}»`, Detalle.parecidas(i, 40).filter(x => Gustos.vale(x) && !usados.has(x.c) && puntos.has(x)).slice(0, 20));
    for (const g of Gustos.generos().sort((a, b) => azar({ c: a }) - azar({ c: b })).slice(0, 4)) poner("genero:" + g, g, coger(i => i.gen.includes(g) && this.nota(i) >= 6), { genero: g });
    for (let k = 0, n = 0; k < TEMAS.length && n < cuantosTemas; k++) { const [t, vale] = TEMAS[(dia * 5 + k * 7) % TEMAS.length], antes = filas.length; if (!filas.some(f => f.titulo === t)) poner("tema:" + t, t, coger(vale)); if (filas.length > antes) n++; }
    this._hecho = { firma, filas };
    this.completar(ultimos.map(x => x.i));
    return filas;
  },
  /** De lo último que has visto, lo que TMDB dice que se parece (una vez por título): la próxima vez ya está. */
  completar(l) { for (const i of l.slice(0, 4)) if (Detalle.puede(i) && !Detalle.sabido(i)) Detalle.de(i).catch(() => {}); },
  /** Unas cuantas de un tipo, para encima de la lista de Películas o de Series. */
  de(tipo, n = 20) { const l = [], vistos = new Set(); for (const f of this.filas()) for (const i of f.items) if (i.t === tipo && !vistos.has(i.c)) { vistos.add(i.c); l.push(i); } return l.length >= 6 ? l.slice(0, n) : []; },
};
for (const e of ["catalogo", "perfil"]) Eventos.escuchar(e, () => { Recomendar._hecho = null; });

/* =============================================================================
   datos/catalogo.js — El catálogo (canales, pelis y series de TU lista) en memoria.

   Catalogo   cargar el "paquete" que hace lista.js, buscar (también con faltas),
              filtrar, ordenar, categorías, géneros, episodios y direcciones HLS.
   Caidos     lo que falla al reproducir (para ocultarlo o marcarlo).
   iniciarDatos()  al abrir la app: catálogo, carátulas, novedades y guía guardados.

   Formato de cada elemento (tras cargar):
     c clave · t tipo (TV/Deportes/Películas/Series) · n nombre · l logo/carátula
     a año · cat categoría · g grupo de la lista · u dirección · o orden en la lista
     gen géneros · r nota · sin sinopsis · d ¿directo? · b texto para buscar
     (series) eps · temps · s ("2T, 12 ep")
   ============================================================================= */

const Catalogo = {
  version: "", items: [], porClave: new Map(), episodios: new Map(), epg: { base: 0, canales: {} },
  extra: {},                       // foto, sinopsis y género de cada programa: clave del canal → { inicio (s): [foto, texto, qué es] }

  principal: null,                 // tu lista de siempre (o null si se usa la app sin lista)
  cargar(paquete) { this.principal = paquete; this.recomponer(); },

  /** Junta tu lista con las demás fuentes (datos/fuentes.js). */
  recomponer() {
    const todo = [["", this.principal], ...Fuentes.activas().map(f => [f.id, Fuentes.paquetes.get(f.id)])].filter(x => x[1]);
    const mios = new Set();                             // los canales de tu lista: los gratuitos iguales no se repiten
    const paquete = { eps: Object.assign({}, ...todo.map(x => x[1].eps)), epg: this.principal?.epg };
    this.items = todo.flatMap(([fu, p]) => p.items.map(f => {
      let [c, t, n, l, a, cat, g, u, o, gen, r, sin, mas] = f;
      if ((t === "T" || t === "D") && fu !== "gratis") { t = clasificar(n, g, u || "x"); cat = categoriaDe(t, n, g); }          // (con las reglas de ahora, aunque la lista se leyera con una versión anterior)
      const tipo = TIPOS[t], d = tipo === "TV" || tipo === "Deportes";
      if (d && !fu && Fuentes.paquetes.has("gratis")) mios.add(canonCanal(n));
      if (fu === "gratis" && mios.has(canonCanal(n))) return null;
      const i = { c, t: tipo, n, l, a, cat, g, u, o, gen: (l => l.length ? l : generosDe([g]))(generosDe(gen ? gen.split(",") : [])), r, sin, d, b: normalizar(`${n} ${a} ${g}`) };
      if (fu) { i.fu = fu; Object.assign(i, mas); }      // alt: otras direcciones · web: solo se ve fuera (YouTube, la web de la cadena)
      return i;
    }).filter(Boolean));
    this.porCalidad();
    this.porClave = new Map(this.items.map(i => [i.c, i]));
    this.episodios = new Map();                         // clave de episodio -> {serie, ep}
    for (const [clave, eps] of Object.entries(paquete.eps)) {
      const serie = this.porClave.get(clave), nombre = clave.slice(4);
      if (!serie) continue;
      serie.eps = eps.map(([t, n, u, tit]) => ({ c: `ep:${nombre}|${t}|${n}`, temp: t, n, u, tit,
        t: `S${String(t).padStart(2, "0")} E${String(n).padStart(2, "0")}` }));
      serie.temps = [...new Set(serie.eps.map(e => e.temp))];
      serie.s = `${serie.temps.length}T, ${serie.eps.length} ep`;
      serie.eps.forEach((e, i) => this.episodios.set(e.c, { serie, ep: e, i }));
    }
    this.pares = null;
    if (paquete.epg?.base || !this.epg.base) this.epg = paquete.epg || { base: 0, canales: {} };
  },

  /** «M+ Estrenos 4K» viene en el grupo «4K»: su sitio es Cine, que es donde está «M+ Estrenos». */
  porCalidad() {
    const suelto = i => i.t === "TV" && GRUPO_DE_CALIDAD.test(normalizar(i.cat)), sitio = new Map(), malos = this.items.filter(suelto);
    if (!malos.length) return;
    for (const i of this.items) if (i.t === "TV" && !suelto(i)) { const k = Guia.claveCanal(i.n); if (!sitio.has(k)) sitio.set(k, i.cat); }
    for (const i of malos) i.cat = sitio.get(Guia.claveCanal(i.n)) || (CANAL_GENERALISTA.test(normalizar(i.n)) ? "TDT" : i.cat);
  },

  /** La carátula, al tamaño bueno para esta pantalla. */
  imagen(l, tam) { return tam ? Img.tmdb(l, tam) : Img.cartel(l); },
  /** El logo de un canal: el de la guía (grande y sin fondo) antes que el de la lista. */
  logo(i) { return this.epg.logos?.[i.c] || i.l || ""; },
  /** Lo que echan ahora en un canal, con todo: { ini, fin (s), t, foto, texto, que, va (0..1), queda (min) } o null. */
  programa(clave, p = this.ahora(clave)[0]) {
    if (!p) return null;
    const ini = this.epg.base + p[0] * 60, fin = this.epg.base + p[1] * 60, ya = Date.now() / 1000;
    const [foto, texto, que] = this.extra[clave]?.[ini] || [];
    return { ini, fin, t: tituloPrograma(p[2]), foto: Guia.foto(foto), texto: texto || "", que: que || "", va: Math.max(0, Math.min(1, (ya - ini) / Math.max(60, fin - ini))), queda: Math.max(1, Math.ceil((fin - ya) / 60)) };
  },

  // Programa actual y siguiente de un canal (la guía viene en minutos desde "base")
  ahora(clave) {
    const lista = this.epg.canales[clave];
    if (!lista) return [null, null];
    const min = (Date.now() / 1000 - this.epg.base) / 60;
    const i = lista.findIndex(p => p[0] <= min && p[1] > min);
    if (i < 0) return [null, lista.find(p => p[0] > min) || null];
    return [lista[i], lista.slice(i + 1).find(p => p[0] >= lista[i][1] - 1) || null];
  },

  /** idioma: "" cualquiera · "tuyo" el que se ha elegido, y lo que no dice en cuál está (gustos.js) · "Castellano" o "Latino". */
  filtrar(tipo = "Todo", q = "", cat = "", genero = "", idioma = "") {
    const palabras = normalizar(q.trim()).split(/\s+/).filter(Boolean);        // tipo: "Todo", "Canales" (TV y deportes) o uno de TIPOS
    const ocultar = typeof Ajustes !== "undefined" && Ajustes.valores.ocultarCaidos;
    const base = i => (tipo === "Todo" || i.t === tipo || (tipo === "Canales" && i.d)) && (!cat || i.cat === cat) && !(ocultar && Caidos.es(i.c)) &&
      (!genero || i.gen.includes(genero)) && (!idioma || (idioma === "tuyo" ? Gustos.vale(i) : this.idioma(i) === idioma));
    this.aproximada = false;
    const exactos = this.items.filter(i => base(i) && palabras.every(p => i.b.includes(p)));
    // Casi nada con lo escrito tal cual: probar con faltas ("piratas del caribre", "barselona")
    if (exactos.length >= 3 || !palabras.some(p => p.length >= 4)) return exactos;
    const ya = new Set(exactos.map(i => i.c));
    const parecidos = this.items.filter(i => !ya.has(i.c) && base(i) && palabras.every(p => i.b.includes(p) || this.palabraParecida(p, i)));
    if (parecidos.length) this.aproximada = true;
    return exactos.concat(parecidos);
  },

  /** ¿Alguna palabra del título se parece a esta (1 letra mal; 2 si es larga)? */
  palabraParecida(p, i) {
    if (p.length < 4) return false;
    const max = p.length >= 7 ? 2 : 1;
    i.tk ||= i.b.split(/[^a-z0-9]+/).filter(x => x.length >= 3);
    return i.tk.some(t => Math.abs(t.length - p.length) <= max && distancia(p, t, max) <= max);
  },

  ordenar(items, criterio) {
    const anio = i => parseInt(i.a) || 0, l = [...items];
    if (criterio === "recientes") return l.sort((x, y) => y.o - x.o);
    if (criterio === "nuevas") return l.sort((x, y) => anio(y) - anio(x) || y.o - x.o);
    if (criterio === "antiguas") return l.sort((x, y) => (!anio(x)) - (!anio(y)) || anio(x) - anio(y) || y.o - x.o);
    // (más de un 9 son cuatro votos: la película mejor valorada de TMDB no llega. Se ponen después de las buenas de verdad)
    if (criterio === "valoradas") { const nota = i => !i.r ? 0 : i.r > 9 ? 6 : i.r; return l.sort((x, y) => nota(y) - nota(x)); }
    if (criterio === "az") return l.sort((x, y) => x.b.localeCompare(y.b, "es", { numeric: true }));
    if (criterio === "za") return l.sort((x, y) => y.b.localeCompare(x.b, "es", { numeric: true }));
    if (criterio === "anadidos") return l.sort((x, y) => y.o - x.o);
    // Los de aquí abajo ponen algo delante y dejan lo demás como estaba (el orden de JavaScript es estable)
    const primero = nota => { const n = new Map(l.map(i => [i.c, nota(i)])); return l.sort((x, y) => n.get(x.c) - n.get(y.c)); };
    if (criterio === "favoritos") return primero(i => Perfil.esFav(i.c) ? 0 : 1);
    if (criterio === "vistos") { const r = new Map(Perfil.rec.map((c, k) => [c, k])); return primero(i => r.has(i.c) ? r.get(i.c) : 1e6); }
    if (criterio === "calidad") return primero(i => { const t = " " + normalizar(i.n + " " + i.g) + " ";
      return /\b(4k|uhd|2160p?)\b/.test(t) ? 0 : /\b(fhd|full ?hd|1080p?)\b/.test(t) ? 1 : /\b(hd|720p?)\b/.test(t) ? 2 : /\b(sd|480p?|360p?)\b/.test(t) ? 4 : 3; });
    if (criterio === "guia") return primero(i => this.ahora(i.c)[0] ? 0 : (this.epg.canales[i.c] || []).length ? 1 : 2);
    if (criterio === "partidos") return primero(i => { const m = Deportes.enCanal(i.c); return !m ? 1e12 : (m.fav ? 0 : 1e11) + (m.enJuego ? 0 : m.ini); });
    if (criterio === "tema") { const o = new Map(this.categorias(l[0]?.t).map(([n], k) => [n, k])); return primero(i => o.has(i.cat) ? o.get(i.cat) : 1e6); }
    return l;
  },

  /** Ordena por parecido al texto buscado: igual > empieza igual > alguna palabra empieza igual > resto. */
  porRelevancia(items, q) {
    const b = normalizar(q.trim());
    const nota = i => {
      const n = normalizar(i.n);
      if (n === b) return 0;
      if (n.startsWith(b)) return n.length === b.length || !/[a-z0-9]/.test(n[b.length]) ? 1 : 2;
      if ((" " + n).includes(" " + b)) return 3;
      return 4;
    };
    return items.map((i, k) => [nota(i), k, i]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(x => x[2]);
  },

  /** "Latino", "Castellano" o "" (la lista no lo dice). Se saca de su grupo y, si no, de su nombre. */
  idioma(i) { return i.idi ??= idiomaDe(i.g) || idiomaDe((i.n.match(/[([|][^)\]|]*[)\]|]|\b(latino|castellano)\b/gi) || []).join(" ")); },
  /** El mismo título en el otro idioma (o null). Lo es si se llaman igual y son del mismo año, o si llevan el mismo cartel. */
  otroIdioma(i) {
    if (!i || i.d || !this.idioma(i)) return null;
    this.pares ||= this.emparejar();
    return this.pares.get(i.c) || null;
  },
  /** Con qué se compara un título: sin la calidad ni lo que va entre corchetes, salvo que no quede nada («[REC]»). "" si no tiene letras. */
  llaveTitulo(i) {
    const limpio = t => normalizar(t.replace(/\b(castellano|latino|4k|uhd|hdr|fhd|hd|1080p?|720p?|2160p?)\b/gi, " ")).replace(/[^\p{L}\p{N}]/gu, "");
    const t = limpio(i.n.replace(/\[.*?\]/g, " ")) || limpio(i.n);
    return t && i.t[0] + t + "|" + (i.a || "");
  },
  emparejar() {
    const pares = new Map(), una = l => { const m = new Map(); for (const i of this.items) if (!i.d) { const k = l(i), idi = k && this.idioma(i); if (idi) { const x = m.get(k) || m.set(k, {}).get(k); (x[idi] ||= []).push(i); } } return m; };
    // (el cartel: solo los de TMDB, y solo si no hay duda de cuál es cuál)
    const cartel = i => /^(?:https?:\/\/image\.tmdb\.org\/t\/p\/[^/]+|~)\/?(\w{20,}\.\w+)$/.exec(i.l || "")?.[1];
    for (const [m, claro] of [[una(i => this.llaveTitulo(i)), false], [una(i => cartel(i) && i.t[0] + cartel(i)), true]])
      for (const { Castellano: a = [], Latino: b = [] } of m.values()) {
        const x = a.filter(i => !pares.has(i.c)), y = b.filter(i => !pares.has(i.c));
        if (claro && (x.length !== 1 || y.length !== 1)) continue;
        for (let k = 0; k < Math.min(x.length, y.length); k++) { pares.set(x[k].c, y[k]); pares.set(y[k].c, x[k]); }
      }
    return pares;
  },
  /** Una película que está en los dos idiomas, una sola vez: la del tuyo (si no está caída), donde saliera la primera. En su ficha se elige. */
  sinRepetir(items) {
    const estan = new Set(items.map(i => i.c)), puestas = new Set(), l = [];
    for (const i of items) {
      const o = this.otroIdioma(i);
      if (!o || !estan.has(o.c)) { l.push(i); continue; }
      const [mia, otra] = this.idioma(i) === (Gustos.idioma() === "Latino" ? "Latino" : "Castellano") ? [i, o] : [o, i], buena = Caidos.es(mia.c) && !Caidos.es(otra.c) ? otra : mia;
      if (!puestas.has(buena.c)) { puestas.add(buena.c); l.push(buena); }
    }
    return l;
  },
  idiomas(tipo) {
    const cuenta = { Castellano: 0, Latino: 0 };
    for (const i of this.items) if (i.t === tipo && this.idioma(i)) cuenta[this.idioma(i)]++;
    return cuenta;
  },

  categorias(tipo) {
    const cuenta = new Map();
    for (const i of this.items) if (i.t === tipo && i.cat) cuenta.set(i.cat, (cuenta.get(i.cat) || 0) + 1);
    const orden = [...cuenta].sort((a, b) => b[1] - a[1]);
    return orden.filter(c => c[0] !== "Otros").concat(orden.filter(c => c[0] === "Otros"));
  },

  generos(tipo) {
    const cuenta = new Map();
    for (const i of this.items) if (i.t === tipo) for (const g of i.gen) cuenta.set(g, (cuenta.get(g) || 0) + 1);
    return [...cuenta].sort((a, b) => b[1] - a[1]).map(c => c[0]);
  },

  siguiente(claveEp) {
    const x = this.episodios.get(claveEp);
    return x && x.serie.eps[x.i + 1] ? x.serie.eps[x.i + 1] : null;
  },

  // Direcciones HLS del mismo canal en servidores tipo Xtream (igual que en el PC)
  candidatosHLS(url) {
    const [base, consulta] = url.split("?");
    const q = consulta ? "?" + consulta : "";
    const m = base.match(/^(https?:\/\/[^/]+)\/(?:live\/)?([^/]+)\/([^/]+)\/(\d+)(?:\.\w+)?$/);
    if (!m) return extension(url) === "m3u8" ? [url] : [];
    const [, host, usuario, clave, id] = m;
    return [`${host}/live/${usuario}/${clave}/${id}.m3u8${q}`, `${host}/${usuario}/${clave}/${id}.m3u8${q}`];
  },
};

// ---------------------------------------------------------------------
// Lo que no funciona (canales, pelis y series caídos)
//
// Cada vez que algo no se puede reproducir se apunta un fallo; si se ve bien,
// se borra. Con 2 fallos se considera "caído" (se oculta o se marca, según
// Ajustes). A los 7 días se olvida solo, por si ha vuelto a funcionar.
// Para las series cuenta cualquier episodio: si fallan varios, la serie entera.
// Pelis y series: solo cuenta si el servidor dice que ya no está o el aparato no puede con
// ella. Si es el servidor el que no contesta, no es culpa del título (y no se esconde).
// ---------------------------------------------------------------------
const Caidos = {
  DIAS: 7, VECES: 2,
  lista: JSON.parse(localStorage.getItem("caidos") || "{}"),     // clave -> [fallos, último fallo (s)]
  guardar() { localStorage.setItem("caidos", JSON.stringify(this.lista)); },
  limpiar() {
    const limite = Date.now() / 1000 - this.DIAS * 86400;
    for (const [k, [, t]] of Object.entries(this.lista)) if (t < limite) delete this.lista[k];
  },
  claves(c) {                                    // el episodio y también su serie
    const x = Catalogo.episodios.get(c);
    return x ? [c, x.serie.c] : [c];
  },
  fallo(c) {
    for (const k of this.claves(c)) {
      const [n] = this.lista[k] || [0];
      this.lista[k] = [n + 1, Date.now() / 1000];
    }
    this.guardar();
  },
  bien(c) {
    let cambio = false;
    for (const k of this.claves(c)) if (this.lista[k]) { delete this.lista[k]; cambio = true; }
    if (cambio) this.guardar();
  },
  es(c) { const e = this.lista[c]; return !!e && e[0] >= this.VECES && e[1] > Date.now() / 1000 - this.DIAS * 86400; },
  cuantos() { this.limpiar(); return Object.keys(this.lista).filter(k => this.es(k)).length; },
  olvidar() { this.lista = {}; this.guardar(); },
};
// Hasta la 3.22, un fallo del servidor de las películas también escondía títulos que están bien: se olvidan (una vez)
if (!localStorage.getItem("caidos_323")) {
  for (const k of Object.keys(Caidos.lista)) if (!k.startsWith("live:")) delete Caidos.lista[k];
  Caidos.guardar(); localStorage.setItem("caidos_323", "1");
}

/** Al abrir la app: lo guardado en el aparato, al instante. Devuelve false si aún no hay lista. */
async function iniciarDatos() {
  await Lista.protegerGuardada();                  // versiones anteriores: tapar la contraseña
  const guardado = await BD.leer("paquete").catch(() => null);
  await Fuentes.cargar();
  if (!guardado && !Fuentes.activas().length) return false;
  Catalogo.cargar(guardado?.datos || null);
  Catalogo.version = guardado?.version || "sin-lista";
  await Meta.cargar();
  await Detalle.cargar();
  await Diez.cargar();
  await Novedades.cargar();
  await Guia.cargarGuardada();
  return true;
}

/* =============================================================================
   datos/perfil.js — El perfil abierto y la lista de perfiles de este aparato.

   Cada cosa del perfil lleva la hora en que se cambió (también lo borrado), para
   poder juntar sin líos lo de varios aparatos (sync.js): gana el cambio más reciente.
     F  favoritos         { clave: [1|0, hora] }
     P  por dónde ibas    { clave: [pos, dur, hora] }      (dur 0 = quitado)
     R  vistos            { clave: [1|0, hora] }
     U  último capítulo   { serie: [clave del episodio, hora] }
     A  avisos            { id: [1|0, datos, hora] }       (ver avisos.js)
     D  deportes          { "clave": [clave API, hora], "e:<id equipo>": [1|0, {n, l}, hora] }  (deportes.js)
   Para añadir algo nuevo al perfil: una letra más en PARTES_PERFIL con el mismo
   formato ([..., hora]) y se guarda y sincroniza sola.

   Lo que usan las pantallas son las listas ya preparadas: fav, prog, rec, ult.
   ============================================================================= */

const PARTES_PERFIL = ["F", "P", "R", "U", "A", "D"];

/** Los perfiles se reconocen por el nombre en todos los aparatos: "Iván" = "ivan". */
const llavePerfil = nombre => normalizar(nombre).replace(/\s+/g, " ").trim();

const Perfil = {
  id: "", ficha: null,                         // ficha: { nombre, color, avatar } del perfil abierto
  F: {}, P: {}, R: {}, U: {}, A: {}, D: {},
  fav: [], prog: {}, rec: [], ult: {},          // preparadas para las pantallas (ver usar())

  async abrir(id) {
    this.id = id;
    this.ficha = (await perfilesDisponibles()).find(p => p.id === id) || null;
    const e = (await BD.leer("perfil:" + id)) || {};
    this.usar(e.F ? e : this.migrar(e));
    Eventos.lanzar("perfil");
  },

  /** Formato de las primeras versiones (listas sin horas) -> con horas. */
  migrar(e) {
    const ahora = Date.now(), r = this.vacio();
    (e.fav || []).forEach((c, i) => r.F[c] = [1, ahora - i * 1000]);
    for (const [c, p] of Object.entries(e.prog || {})) r.P[c] = [p[0], p[1], (p[2] || ahora / 1000) * 1000];
    (e.rec || []).forEach((c, i) => r.R[c] = [1, ahora - i * 1000]);
    for (const [s, ep] of Object.entries(e.ult || {})) r.U[s] = [ep, ahora];
    return r;
  },
  vacio: () => Object.fromEntries(PARTES_PERFIL.map(p => [p, {}])),

  /** Pone un registro como perfil abierto y prepara las listas que usan las pantallas. */
  usar(r) {
    for (const p of PARTES_PERFIL) this[p] = r[p] || {};
    const vivos = m => Object.entries(m).filter(([, v]) => v[0]).sort((x, y) => y[1][1] - x[1][1]).map(([c]) => c);
    this.fav = vivos(this.F);
    this.rec = vivos(this.R).slice(0, 40);
    this.prog = {};
    for (const [c, [pos, dur, t]] of Object.entries(this.P)) if (dur) this.prog[c] = [pos, dur, t / 1000];
    this.ult = Object.fromEntries(Object.entries(this.U).map(([s, [ep]]) => [s, ep]));
  },
  registro() { return Object.fromEntries(PARTES_PERFIL.map(p => [p, this[p]])); },

  /** Tras cualquier cambio: guardar en el aparato y, en unos segundos, sincronizar. */
  guardar() {
    this.usar(this.registro());
    BD.guardar("perfil:" + this.id, this.registro());
    Sync.pronto();
  },

  // --- Favoritos
  esFav: c => Perfil.fav.includes(c),
  alternarFav(c) {
    const on = !this.esFav(c);
    this.F[c] = [on ? 1 : 0, Date.now()];
    this.guardar();
    return on;
  },

  // --- Por dónde ibas
  progreso(c) { const p = this.prog[c]; return p ? { pos: p[0], dur: p[1] } : null; },
  /** Solo vídeos de más de 1 min. Al acabar (o casi) se quita; en los primeros 30 s no se apunta. */
  guardarProgreso(c, pos, dur) {
    if (!dur || dur < 60) return;
    if (pos > dur * 0.95 || dur - pos < 90) { if (!this.prog[c]) return; this.P[c] = [0, 0, Date.now()]; }
    else if (pos > 30) this.P[c] = [pos, dur, Date.now()];
    else return;
    this.guardar();
  },
  seguirViendo() {
    return Object.entries(this.prog).sort((a, b) => (b[1][2] || 0) - (a[1][2] || 0)).slice(0, 20);
  },

  // --- Vistos y último capítulo
  visto(c) { this.R[c] = [1, Date.now()]; this.guardar(); },
  ultimoEp(serie, ep) { this.U[serie] = [ep, Date.now()]; this.guardar(); },

  /** Ajustes → borrar favoritos ("fav"), seguir viendo ("prog") o vistos ("rec"). */
  borrar(que) {
    const t = Date.now();
    if (que === "fav") for (const c in this.F) this.F[c] = [0, t];
    if (que === "prog") for (const c in this.P) this.P[c] = [0, 0, t];
    if (que === "rec") for (const c in this.R) this.R[c] = [0, t];
    this.guardar();
  },
};

// ---------------------------------------------------------------------
// Lista de perfiles de este aparato: [{ id, nombre, color, avatar, t }]
// (avatar: un dibujo de avatares.js ("x_…"), un icono "av_…" de iconos.js sin el "av_", o "" para la inicial; t: hora del último cambio)
// (los borrados se recuerdan en "perfiles-borrados" para borrarlos también en los demás)
// ---------------------------------------------------------------------
async function perfilesDisponibles() {
  return (await BD.leer("perfiles").catch(() => null)) || [];
}
const perfilesBorrados = async () => (await BD.leer("perfiles-borrados").catch(() => null)) || {};

async function crearPerfil(nombre, color) {
  const lista = await perfilesDisponibles();
  // Ya hay uno con ese nombre (p. ej. llegó de la tele mientras lo escribías): se usa ese
  const igual = lista.find(p => llavePerfil(p.nombre) === llavePerfil(nombre));
  if (igual) return igual;
  const p = { id: "p" + Date.now().toString(36), nombre, color, t: Date.now() };
  await BD.guardar("perfiles", [...lista, p]);
  const borrados = await perfilesBorrados();
  if (borrados[llavePerfil(nombre)]) { delete borrados[llavePerfil(nombre)]; await BD.guardar("perfiles-borrados", borrados); }
  Sync.pronto();
  return p;
}

/** Cambiar nombre, color o avatar de un perfil (se sincroniza con los demás aparatos). */
async function cambiarPerfil(id, cambios) {
  const lista = await perfilesDisponibles();
  const p = lista.find(x => x.id === id);
  if (!p) return null;
  Object.assign(p, cambios, { t: Date.now() });
  await BD.guardar("perfiles", lista);
  if (id === Perfil.id) Perfil.ficha = p;
  Sync.pronto();
  return p;
}

async function borrarPerfil(id) {
  const lista = await perfilesDisponibles(), p = lista.find(x => x.id === id);
  await BD.guardar("perfiles", lista.filter(x => x.id !== id));
  await BD.guardar("perfil:" + id, {});
  if (!p) return;
  const borrados = await perfilesBorrados();             // que se borre también en los demás aparatos
  borrados[llavePerfil(p.nombre)] = Date.now();
  await BD.guardar("perfiles-borrados", borrados);
  Sync.pronto();
}

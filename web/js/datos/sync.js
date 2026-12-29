/* =============================================================================
   datos/sync.js — Sincronizar perfiles entre los aparatos de casa (sin PC ni internet).

   La caja/tele con la app hace de "punto de encuentro" (ReceptorService.java, /sync):
   guarda una copia de los perfiles. Cada aparato, al abrirse, al volver a la app y
   unos segundos después de cada cambio, le pide esa copia, la junta con lo suyo
   (gana el cambio más reciente de cada cosa) y le devuelve el resultado. Son unos
   pocos KB por la Wi‑Fi de casa: tarda menos de un segundo.
   Cuando la caja recibe cambios de un móvil avisa a su propia app (alCambioRemoto),
   que se pone al día al momento.
   Los perfiles se emparejan por el nombre ("Iván" en el móvil = "Iván" en la tele).
   Para sincronizar algo nuevo del perfil: añadirlo a Perfil (con hora) y a
   PARTES aquí abajo; lo demás es automático.
   Lo que es de la casa y no de una persona (la clave de TMDB, por dónde se ve cada canal) va en una entrada
   especial, CASA, con la forma de un perfil borrado: así las versiones antiguas
   la guardan y la devuelven sin tocarla ni enseñarla. Sus datos van en su parte F.
   ============================================================================= */

const CASA = "~casa~";

/** ¿Dicen lo mismo? (sin importar el orden: si no, se volvía a mandar todo a la caja aunque no hubiera cambios) */
function iguales(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every(x => iguales(a[x], b[x]));
}

const Sync = {
  trabajando: false, otraVez: false, _esperas: 0, ultima: 0, ultimoError: "",
  fallidos: new Set(),       // cajas que no han respondido (no se insiste hasta volver a buscar teles)

  /** Sincronizar dentro de un momento (se juntan varios cambios seguidos en uno). */
  pronto() { clearTimeout(this._t); this._t = setTimeout(() => this.ahora(), 2500); },

  /** Con quién: la tele, consigo misma (su app hace de punto de encuentro); el móvil, con las cajas encontradas. */
  destinos() {
    if (!EN_APP) return [];
    if (ES_TELE) return ["http://127.0.0.1:8738"];
    return Teles.cajas.map(t => `http://${t.ip}:${t.puerto || 8738}`).filter(d => !this.fallidos.has(d));
  },

  /** Sincroniza ya. Devuelve true si ha cambiado algo en este aparato (y lanza "sincronizado"). */
  async ahora() {
    if (this.trabajando) { this.otraVez = true; return false; }
    const destinos = this.destinos();
    if (!destinos.length) return false;
    this.trabajando = true;
    let cambio = false;
    try {
      for (const d of destinos) {
        try { cambio = (await this.con(d)) || cambio; this.ultima = Date.now(); this.ultimoError = ""; }
        catch (e) {
          this.ultimoError = { "HTTP 401": "falta aceptar este aparato en la pantalla de la tele", "HTTP 403": "la tele no tiene permitido este aparato (se cambia allí, en Ajustes → Aparatos con permiso)" }[e.message] || e.message;
          if (e.message === "HTTP 401") { if (this._esperas++ < 20) { clearTimeout(this._t2); this._t2 = setTimeout(() => this.ahora(), 6000); } }      // allí está la pregunta en pantalla
          else if (!ES_TELE) this.fallidos.add(d);
        }
      }
    } finally { this.trabajando = false; }
    if (this.otraVez) { this.otraVez = false; this.pronto(); }
    if (cambio) Eventos.lanzar("sincronizado");
    return cambio;
  },

  /** Un intercambio con una caja: pedir su copia, juntar, devolverla (si otro escribió a la vez, repetir). */
  async con(destino) {
    for (let intento = 0; intento < 3; intento++) {
      const remoto = await this.pedir(Teles.dir(destino, "/sync"));                    // { v, datos }
      const local = await this.local();
      const junto = this.juntar(local, remoto.datos || {});
      if (!iguales(junto, remoto.datos || {})) {
        const r = await this.pedir(Teles.dir(destino, "/sync"), { base: remoto.v || 0, datos: junto });
        if (r.conflicto) continue;
      }
      return this.aplicar(junto, local);
    }
    throw new Error("demasiados cambios a la vez");
  },

  async pedir(url, cuerpo) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: "no-store",
        ...(cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {}) });
      if (r.status === 409) return { conflicto: true };
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    } catch (e) { throw new Error(e.name === "AbortError" ? "no responde" : e.message); }
    finally { clearTimeout(t); }
  },

  /** Los perfiles de este aparato en el formato común: { llave: { nombre, color, t, borrado, F, P, … } } */
  async local() {
    const res = {};
    for (const [k, t] of Object.entries(await perfilesBorrados()))
      res[k] = { nombre: "", color: "", avatar: "", t, borrado: 1, ...Perfil.vacio() };
    for (const p of await perfilesDisponibles()) {
      const e = p.id === Perfil.id ? Perfil.registro() : ((await BD.leer("perfil:" + p.id)) || {});
      const r = e.F ? e : Perfil.migrar(e);
      res[llavePerfil(p.nombre)] = { nombre: p.nombre, color: p.color, avatar: p.avatar || "", t: p.t || 1, borrado: 0, ...this.partes(r) };
    }
    res[CASA] = { nombre: "", color: "", avatar: "", t: 1, borrado: 1, ...Perfil.vacio(), F: { ...ClaveTmdb.casa(), ...Funciona.casa() } };
    return res;
  },
  partes: r => Object.fromEntries(PARTES_PERFIL.map(p => [p, r[p] || {}])),

  hora: v => v[v.length - 1],
  /** Junta dos mapas { clave: [..., hora] }: de cada clave se queda lo más reciente. */
  juntarMapa(a = {}, b = {}) {
    const r = { ...a };
    for (const [k, v] of Object.entries(b)) if (!r[k] || this.hora(v) > this.hora(r[k])) r[k] = v;
    // Lo quitado hace más de 60 días ya no hace falta recordarlo
    const viejo = Date.now() - 60 * 864e5;
    const quitado = v => v.length === 2 ? !v[0] : !(v[0] || v[1]);           // [0, hora] · [0, 0, hora] · [0, null, hora]
    for (const [k, v] of Object.entries(r)) if (quitado(v) && this.hora(v) < viejo) delete r[k];
    return r;
  },
  juntar(a, b) {
    const res = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[k], y = b[k];
      if (!x || !y) { res[k] = x || y; continue; }
      const base = (y.t || 0) > (x.t || 0) ? y : x;                          // nombre, color, avatar y borrado: lo último
      res[k] = { nombre: base.nombre || x.nombre || y.nombre, color: base.color || x.color, avatar: base.avatar || "",
        t: base.t, borrado: base.borrado };
      for (const p of PARTES_PERFIL) res[k][p] = this.juntarMapa(x[p], y[p]);
    }
    return res;
  },

  /** Guarda en este aparato lo juntado. Devuelve true si algo ha cambiado aquí. */
  async aplicar(junto, local) {
    let cambio = false;
    const lista = await perfilesDisponibles(), borrados = {}, nueva = [];
    for (const [k, p] of Object.entries(junto)) {
      if (k === CASA) { cambio = ClaveTmdb.recibir(p.F) || cambio; Funciona.recibir(p.F); continue; }
      if (p.borrado) { borrados[k] = p.t; continue; }
      let mio = lista.find(x => llavePerfil(x.nombre) === k);
      const datos = { nombre: p.nombre, color: p.color, avatar: p.avatar || "", t: p.t };
      if (!mio) { mio = { id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...datos }; cambio = true; }
      else if (mio.nombre !== p.nombre || mio.color !== p.color || (mio.avatar || "") !== datos.avatar) { mio = { ...mio, ...datos }; cambio = true; }
      nueva.push(mio);
      // Lo que haya cambiado aquí mientras se hablaba con la caja (un favorito, por dónde ibas…) también cuenta
      const reg = this.partes(p), ahora = mio.id === Perfil.id ? Perfil.registro() : (await BD.leer("perfil:" + mio.id)) || {};
      if (ahora.F) for (const q of PARTES_PERFIL) reg[q] = this.juntarMapa(reg[q], ahora[q]);
      if (!iguales(reg, ahora.F ? this.partes(ahora) : null)) {
        await BD.guardar("perfil:" + mio.id, reg);
        if (mio.id === Perfil.id) { Perfil.usar(reg); Eventos.lanzar("perfil"); }
        cambio = true;
      }
    }
    if (lista.some(x => !nueva.find(n => n.id === x.id))) cambio = true;
    // Perfiles creados aquí mientras tanto (no estaban en "local") se conservan
    for (const x of await perfilesDisponibles())
      if (!nueva.find(n => n.id === x.id) && !local[llavePerfil(x.nombre)] && !junto[llavePerfil(x.nombre)]) nueva.push(x);
    await BD.guardar("perfiles", nueva);
    await BD.guardar("perfiles-borrados", borrados);
    if (Perfil.id) Perfil.ficha = nueva.find(p => p.id === Perfil.id) || Perfil.ficha;   // nombre/avatar al día
    return cambio;
  },
};

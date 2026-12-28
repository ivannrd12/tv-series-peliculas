/* =============================================================================
   datos/funciona.js — ¿Se ven los canales que dan los partidos?

   Antes de enseñar un partido se comprueba que alguno de sus canales funciona: se pide el principio de cada uno
   (un instante, sin abrir el reproductor) y el que no va no sale. Si de una emisora falla uno («M+ LaLiga SD»),
   se prueba el siguiente; si no va ninguno, el partido no sale.

   Con cuidado, porque casi todas las cuentas admiten una sola conexión: solo si está libre, solo los de los partidos
   que se están jugando o van a empezar, de uno en uno, con un respiro y mientras no se toca nada (si se está eligiendo qué ver,
   no se le quita la conexión). Al que va no se le vuelve a preguntar en tres horas; al que no, en 25 minutos. Se quita en Ajustes → «Lo que no funciona».
   ============================================================================= */
const Funciona = {
  VALE: 25 * 60e3, VALE_BIEN: 3 * 3600e3, RESPIRO: 1500, QUIETO: 4000, MAXIMO: 8,
  _de: (() => { try { return JSON.parse(localStorage.getItem("canales-van") || "{}"); } catch (e) { return {}; } })(),      // clave → [¿va?, cuándo]
  _haciendo: false,
  /** ¿Se ha visto hace poco que no va? (lo que no se ha mirado, se da por bueno) */
  caido(c) { const x = this._de[c]; return !!x && !x[0] && Date.now() - x[1] < 3 * this.VALE; },
  apuntar(c, va) { this._de[c] = [va ? 1 : 0, Date.now()]; for (const [k, x] of Object.entries(this._de)) if (Date.now() - x[1] > 864e5) delete this._de[k]; try { localStorage.setItem("canales-van", JSON.stringify(this._de)); } catch (e) { /* sin sitio */ } },
  /** Se ha visto bien al abrirlo: ya no hay duda. */
  bien(c) { if (this._de[c] && !this._de[c][0]) this.apuntar(c, true); },

  /** Se acaba de intentar ver y no ha habido manera: si daba un partido, ese canal deja de salir en él. */
  noVa(c) { if (!Catalogo.porClave.get(c)?.d) return; this.apuntar(c, false); deUnaVez.hecho.clear(); Deportes._porCanal = null; setTimeout(() => Eventos.lanzar("deportes"), 300); },

  _toque: 0,
  quieto() { return Date.now() - this._toque > this.QUIETO; },
  puede() { const c = Conexion.yaSabido(); return Comprobar.puede() && Ajustes.valores.ocultarCaidos && !document.hidden && !reproductorAbierto() && !Conexion.viendoAqui && this.quieto() && c?.libre === true && !Grabaciones.enCurso() && !Object.values(bajadas()).some(b => b.estado === "bajando"); },
  /** Los canales de tu cuenta que dan un partido ahora o en los próximos 20 minutos y no se han mirado hace poco. */
  pendientes() {
    const ahora = Date.now() / 1000, l = partidosDeHoy().filter(p => p.ini < ahora + 20 * 60).flatMap(p => p.canales.slice(0, 4));
    return [...new Map(l.filter(i => i.u && !i.fu && !(Date.now() - (this._de[i.c]?.[1] || 0) < (this._de[i.c]?.[0] ? this.VALE_BIEN : this.VALE))).map(i => [i.c, i])).values()];
  },
  async mirar() {
    if (this._haciendo || !this.puede()) return;
    this._haciendo = true;
    let hechos = 0, cambia = false;
    const dudosos = [];                                           // no contestan o no dejan: solo cuentan si a otro sí le ha contestado
    try {
      for (let l = this.pendientes(); l.length && hechos < this.MAXIMO && this.puede(); l = this.pendientes().filter(i => !dudosos.includes(i))) {
        const i = l[0], r = Comprobar.entender(await Comprobar.pedir(i.u, 4096));
        Conexion.heAbierto(); Conexion.ultimoMio = Date.now();                          // (lo que el proveedor tarde en soltar esa conexión es cosa nuestra)
        hechos++;
        if (r.como === "bien") this.apuntar(i.c, true);
        else if (r.como === "no_esta" || r.como === "otra_cosa" || r.como === "falla") { this.apuntar(i.c, false); cambia = true; deUnaVez.hecho.clear(); }
        else dudosos.push(i);
        await Comprobar.espera(this.RESPIRO);
      }
      if (dudosos.length && dudosos.length < hechos / 2 && this.puede()) for (const i of dudosos) { this.apuntar(i.c, false); cambia = true; }
      else for (const i of dudosos) this.apuntar(i.c, true);      // el proveedor no está fino: no se esconde nada
    } finally { this._haciendo = false; }
    if (cambia) { deUnaVez.hecho.clear(); Deportes._porCanal = null; Eventos.lanzar("deportes"); }
  },
  luego() { clearTimeout(this._t); this._t = setTimeout(() => this.quieto() ? this.mirar().catch(() => {}) : this.luego(), 5000); },
};
for (const e of ["pointerdown", "keydown", "wheel"]) addEventListener(e, () => { Funciona._toque = Date.now(); }, { passive: true, capture: true });
for (const e of ["deportes", "conexion"]) Eventos.escuchar(e, () => { if (["Inicio", "Deportes"].includes(estado.seccion)) Funciona.luego(); });

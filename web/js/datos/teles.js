/* =============================================================================
   datos/teles.js — Las teles de casa a las que se puede mandar lo que se ve.

   · Con nuestra app (caja Xiaomi…): se anuncian en la Wi‑Fi y las encuentra el móvil
     (Descubridor.java). También son el "punto de encuentro" de la sincronización.
     Los ordenadores con la app también se anuncian (con "pc"): se les puede mandar
     vídeos y usar el móvil de mando, pero no hacen de punto de encuentro.
   · Sin la app (DLNA, como la Samsung): el móvil les pasa el enlace del vídeo.
   Se guardan en el móvil: así aparecen aunque ahora estén apagadas.
   Cada cambio lanza el evento "teles" (lo escuchan el menú y la cabecera).
   ============================================================================= */

const Teles = {
  app: JSON.parse(localStorage.getItem("teles") || "[]"),          // teles con nuestra app (se anuncian en la Wi‑Fi)
  /** Las cajas de casa (teles con la app): el punto de encuentro. Los ordenadores (pc) no lo son. */
  get cajas() { return this.app.filter(t => !t.pc); },
  dlna: JSON.parse(localStorage.getItem("teles_dlna") || "[]"),   // teles sin la app (Samsung): las busca el móvil
  ocultas: JSON.parse(localStorage.getItem("teles_ocultas") || "[]"),  // las que quitas con ✕ (la Samsung del salón)
  get lista() {
    return [...this.app, ...this.dlna.filter(t => !this.app.some(p => p.ip === t.ip) && !this.ocultas.includes(t.ip))];
  },
  quitar(ip) {
    this.ocultas.push(ip); localStorage.setItem("teles_ocultas", JSON.stringify(this.ocultas));
    if (this.destino === ip) this.elegir(""); else Eventos.lanzar("teles");
  },
  guardarDlna(t) {
    this.dlna = [t, ...this.dlna.filter(x => x.ip !== t.ip)];
    this.ocultas = this.ocultas.filter(ip => ip !== t.ip);
    localStorage.setItem("teles_dlna", JSON.stringify(this.dlna));
    localStorage.setItem("teles_ocultas", JSON.stringify(this.ocultas));
  },
  destino: localStorage.getItem("destino") || "",       // "" = este dispositivo; si no, la IP de la tele
  buscando: false, ultimaBusqueda: 0,
  sinPermiso: false,                                    // iPhone: iOS no deja a la app mirar la red de casa (se activa en los Ajustes del iPhone)
  /** Una que no se encuentra sola: se escribe su dirección (la dice ella en Ajustes). Devuelve su nombre, o lanza un error si no contesta. */
  async conDireccion(texto) {
    const m = /^(?:https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/.exec(texto.trim());
    if (!m) throw new Error("Escríbela como 192.168.1.20");
    const r = await pedir(`http://${m[1]}:${m[2] || 8738}/hola`, null, 4000).catch(e => { if (/^HTTP/.test(e.message)) return {}; throw e; });          // (las versiones anteriores no saben decir quién son, pero contestan)
    const t = { nombre: r.nombre || m[1], ip: m[1], puerto: +(m[2] || 8738), ...(r.rol === "pc" ? { pc: true } : {}) };
    this.app = [t, ...this.app.filter(x => x.ip !== t.ip)]; localStorage.setItem("teles", JSON.stringify(this.app)); Eventos.lanzar("teles");
    return t;
  },
  /** Una caja guardada no contesta (¿el router le ha cambiado la dirección?): buscarla otra vez, sin insistir. */
  buscarSiToca() { if (this.app.length && Date.now() - this.ultimaBusqueda > 5 * 60_000) this.buscar(); },
  elegida() { return this.lista.find(t => t.ip === this.destino) || null; },
  /** Solo en el móvil: preguntar en la Wi‑Fi qué teles hay, con la app o DLNA (tarda ~4 s).
   *  Android contesta con alEncontrarTeles. */
  buscar() {
    if (!ES_MOVIL || !Nativo.buscarTeles || this.buscando) return;
    this.buscando = true; this.ultimaBusqueda = Date.now();
    Nativo.buscarTeles();
    Eventos.lanzar("teles");
  },
  elegir(ip) { this.destino = ip; localStorage.setItem("destino", ip); Eventos.lanzar("teles"); },
};

window.alFaltarRedLocal = si => { Teles.sinPermiso = !!si; };
/** Respuesta de la app Android con las teles DLNA encontradas. */
window.alEncontrarTeles = lista => {
  Teles.buscando = false;
  // Las que tienen nuestra app (sin "dlna") y las DLNA, por separado.
  // Si una tele guardada no contesta ahora (apagada) se mantiene: así no desaparece de la lista
  const app = lista.filter(t => !t.dlna), dlna = lista.filter(t => t.dlna && !app.some(a => a.ip === t.ip));
  // (si el router le ha dado otra dirección, la vieja sobra: es la misma tele, con el mismo nombre)
  const vieja = t => app.some(n => n.ip === t.ip || n.nombre === t.nombre);
  const elegida = Teles.elegida(), mudada = elegida && !elegida.dlna && app.find(n => n.nombre === elegida.nombre && n.ip !== elegida.ip);
  Teles.app = [...app, ...Teles.app.filter(t => !vieja(t))];
  if (mudada) { Teles.destino = mudada.ip; localStorage.setItem("destino", mudada.ip); }
  Teles.dlna = [...dlna, ...Teles.dlna.filter(t => !dlna.some(n => n.ip === t.ip) && !app.some(n => n.ip === t.ip))];
  localStorage.setItem("teles", JSON.stringify(Teles.app));
  localStorage.setItem("teles_dlna", JSON.stringify(Teles.dlna));
  Eventos.lanzar("teles");
  // Sincronizar solo con las que han contestado ahora (las apagadas no se intentan)
  Sync.fallidos = new Set(Teles.cajas.filter(t => !app.some(n => n.ip === t.ip)).map(t => `http://${t.ip}:${t.puerto || 8738}`));
  Sync.ahora();
};

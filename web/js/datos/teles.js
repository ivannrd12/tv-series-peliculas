/* =============================================================================
   datos/teles.js — Las teles de casa a las que se puede mandar lo que se ve.

   · Con nuestra app (caja Xiaomi…): se anuncian en la Wi‑Fi y las encuentra el móvil
     (Descubridor.java). También son el "punto de encuentro" de la sincronización.
     Los ordenadores con la app también se anuncian (con "pc"): se les puede mandar
     vídeos y usar el móvil de mando, pero no hacen de punto de encuentro.
   · Sin la app, con Google Cast («cast») o con DLNA («dlna»): el móvil Android les va pasando el vídeo (pantallas/transmitir.js).
   Se guardan en el móvil: así aparecen aunque ahora estén apagadas.
   Para usar una tele o un ordenador hay que conectarlo antes con este aparato, una sola vez y con un número (pantallas/conectar.js).
   Lo que se dicen va cifrado y lo hace la parte nativa (Nativo.casa → Hogar.java, hogar.js, Hogar.swift): sin conectar, 401.
   Cada cambio lanza el evento "teles" (lo escuchan el menú y la cabecera).
   ============================================================================= */

const Teles = {
  app: leerJSON("teles", []),          // teles y ordenadores con nuestra app (se anuncian en la Wi‑Fi)
  /** Las cajas de casa (teles con la app): el punto de encuentro. Los ordenadores (pc) no lo son. */
  get cajas() { return this.app.filter(t => !t.pc); },
  dlna: leerJSON("teles_dlna", []),   // teles sin la app: las busca el móvil
  ocultas: leerJSON("teles_ocultas", []),  // las que quitas con ✕ (la Samsung del salón)
  /** A dónde se puede transmitir. Desde un ordenador, solo a teles: otro ordenador no pinta nada ahí (y este mismo salía repetido). */
  get lista() {
    const sin = HAY_EMISOR ? this.dlna : [];                 // (de momento solo las lleva el móvil Android)
    return [...(EN_ESCRITORIO ? this.cajas : this.app), ...sin.filter(t => !this.app.some(p => p.ip === t.ip) && !this.ocultas.includes(t.ip))];
  },
  sinTelon: t => !!(t && (t.dlna || t.cast)),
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
  base: t => `http://${t.ip}:${t.puerto || 8738}`,
  /** Con quién está conectado este aparato: [{ id, nombre, papel, por, no?, t }] */
  enlazadosDe: null,
  enlazados() { try { return this.enlazadosDe ||= JSON.parse(Nativo.enlazados?.() || "[]"); } catch (e) { return []; } },
  conectada(t) { return !!t.id && this.enlazados().some(x => x.id === t.id && !x.no); },
  /** Pedirle algo a otro aparato de casa (o a este mismo): Teles.pedir("http://192.168.1.20:8738", "/mando", { o: "ok" }). Sin datos, es solo preguntar. */
  pedir(base, ruta, datos = null, ms = 5000) {
    if (!EN_APP || !Nativo.casa) return Promise.reject(new Error("HTTP 401"));
    return new Promise((ok, mal) => {
      const id = "c" + Math.random().toString(36).slice(2), t = setTimeout(() => { delete pedirSinNavegador.esperando[id]; mal(new Error("no responde")); }, ms + 4000);
      pedirSinNavegador.esperando[id] = (bien, x) => { clearTimeout(t); if (!bien) return mal(new Error(x || "no responde")); try { ok(JSON.parse(x || "null")); } catch (e) { mal(e); } };
      Nativo.casa(id, base, ruta, datos == null ? null : typeof datos === "string" ? datos : JSON.stringify(datos), ms);
    });
  },
  /** Lo que se le pide a otro aparato porque se ha pulsado algo: si aún no están conectados, se conectan antes. */
  async conPermiso(t, hacer) {
    try { return await hacer(); } catch (e) { if (e.message !== "HTTP 401") throw e; }
    this.enlazadosDe = null;
    if (!(await Conectar.con(t))) throw new Error("HTTP 401");
    return hacer();
  },
  /** Una vez por cada vez que se abre la app: preguntar a los conectados a quién conocen, para fiarse también de ellos. */
  presentado: new Set(),
  presentarse() { for (const t of this.app) if (this.conectada(t) && !this.presentado.has(t.id)) { this.presentado.add(t.id); Nativo.presentarse?.(this.base(t)); setTimeout(() => { this.enlazadosDe = null; }, 4000); } },

  destino: localStorage.getItem("destino") || "",       // "" = este dispositivo; si no, la IP de la tele
  buscando: false, ultimaBusqueda: 0,
  sinPermiso: false,                                    // iPhone: iOS no deja a la app mirar la red de casa (se activa en los Ajustes del iPhone)
  /** Una que no se encuentra sola: se escribe su dirección (la dice ella en Ajustes). Devuelve su nombre, o lanza un error si no contesta. */
  async conDireccion(texto) {
    const m = /^(?:https?:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/.exec(texto.trim());
    if (!m) throw new Error("Escríbela como 192.168.1.20");
    const r = await pedir(`http://${m[1]}:${m[2] || 8738}/hola`, null, 4000).catch(e => { if (/^HTTP/.test(e.message)) return {}; throw e; });          // (las versiones anteriores no saben decir quién son, pero contestan)
    const t = { nombre: r.nombre || m[1], ip: m[1], puerto: +(m[2] || 8738), ...(r.id ? { id: r.id } : {}), ...(r.rol === "pc" ? { pc: true } : {}) };
    this.app = [t, ...this.app.filter(x => x.ip !== t.ip && !(t.id && x.id === t.id))]; localStorage.setItem("teles", JSON.stringify(this.app)); Eventos.lanzar("teles");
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
/** Respuesta de la app Android con las teles encontradas. */
window.alEncontrarTeles = lista => {
  Teles.buscando = false;
  // Las que tienen nuestra app y las que no, por separado.
  // Si una tele guardada no contesta ahora (apagada) se mantiene: así no desaparece de la lista
  const yo = EN_APP && Nativo.soy ? Nativo.soy() : null;          // (este mismo aparato, con otra dirección: una VPN, una máquina virtual…)
  const app = lista.filter(t => !Teles.sinTelon(t) && !(yo && t.id === yo)), dlna = lista.filter(t => Teles.sinTelon(t) && !app.some(a => a.ip === t.ip));
  // (si el router le ha dado otra dirección, la vieja sobra: es el mismo aparato, con la misma id; los de una versión anterior se distinguen por el nombre)
  const mismo = (a, b) => a.id && b.id ? a.id === b.id : a.nombre === b.nombre, vieja = t => app.some(n => n.ip === t.ip || mismo(n, t));
  const elegida = Teles.elegida(), mudada = elegida && !Teles.sinTelon(elegida) && app.find(n => mismo(n, elegida) && n.ip !== elegida.ip);
  Teles.app = [...app, ...Teles.app.filter(t => !vieja(t) && !(yo && t.id === yo))]; Teles.enlazadosDe = null;
  if (mudada) { Teles.destino = mudada.ip; localStorage.setItem("destino", mudada.ip); }
  const otra = elegida && Teles.sinTelon(elegida) && !dlna.some(n => n.ip === elegida.ip) && dlna.find(n => n.nombre === elegida.nombre);
  if (otra) { Teles.destino = otra.ip; localStorage.setItem("destino", otra.ip); }
  Teles.dlna = [...dlna, ...Teles.dlna.filter(t => !dlna.some(n => n.ip === t.ip || n.nombre === t.nombre) && !app.some(n => n.ip === t.ip))];
  localStorage.setItem("teles", JSON.stringify(Teles.app));
  localStorage.setItem("teles_dlna", JSON.stringify(Teles.dlna));
  Eventos.lanzar("teles");
  // Sincronizar solo con las que han contestado ahora (las apagadas no se intentan)
  Sync.fallidos = new Set(Teles.cajas.filter(t => !app.some(n => n.ip === t.ip)).map(Teles.base));
  Teles.presentarse();
  Sync.ahora();
};

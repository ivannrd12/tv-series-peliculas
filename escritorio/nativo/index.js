/* =============================================================================
   nativo/index.js — window.Nativo en el escritorio: cada función de la web, a su sitio.
   La lista de funciones es la misma que en Android (web/js/puente.js la explica).
   ============================================================================= */
const { Notification, app, powerSaveBlocker } = require("electron");
const fs = require("fs");
const path = require("path");
const web = require("./web");
const registro = require("./registro");
const cuenta = require("./cuenta");
const red = require("./red");
const mirainicio = require("./mirainicio");
const reproductor = require("./reproductor");
const descargas = require("./descargas");
const grabaciones = require("./grabaciones");
const avisos = require("./avisos");
const goles = require("./goles");
const escudos = require("./escudos");
const vigilancia = require("./vigilancia");
const receptor = require("./receptor");
const hogar = require("./hogar");
const puerta = require("./puerta");
const ventananumero = require("./ventananumero");
const almacen = require("./almacen");
const arranque = require("./arranque");
const actualizar = require("./actualizar");
const carpeta = require("./carpeta");
const cortafuegos = require("./cortafuegos");

let mostrar = () => {};
let partidoActual = 0;          // id del partido del canal que se ve (para no avisar de sus goles)

/** Notificación del sistema. alPulsar: qué hacer si se pulsa (por defecto, abrir la app). logos: escudos (direcciones), en vez del icono de la app. */
async function notificar(titulo, texto, alPulsar, logos) {
  if (!Notification.isSupported()) return;
  const escudo = logos && logos.length ? await escudos.imagen(logos).catch(() => null) : null;
  const n = new Notification({ title: titulo, body: texto || "", icon: escudo || path.join(__dirname, "..", "icono.png") });
  n.on("click", () => { mostrar(); if (alPulsar) alPulsar(); });
  n.show();
}

/** La grabación usa la cuenta: lo apunta en la caja de casa (como en el móvil). */
function marcarViendo(g, grabando) {
  if (!grabando && reproductor.abierto()) return Promise.resolve();       // se paró para ver otra cosa: eso ya lo apunta la web
  return Promise.all((g.cajas || []).map(c => receptor.pedir(c, "/viendo", JSON.stringify({ que: grabando ? `Grabando: ${g.canal}` : "", latido: true }), 2500).catch(() => {})));
}

/** Mientras se graba o se descarga, que el ordenador no se duerma (la pantalla sí puede apagarse). */
let despierto = null;
function vigilarSueno() {
  const hace = grabaciones.grabando() || descargas.activa();
  if (hace && despierto === null) despierto = powerSaveBlocker.start("prevent-app-suspension");
  if (!hace && despierto !== null) { powerSaveBlocker.stop(despierto); despierto = null; }
}

/** Lo que ocupa: { app, datos, temporal } en bytes (sin las descargas ni las grabaciones, que están en la carpeta de Vídeos). */
function ocupa() {
  const mide = (d, aparte = {}) => { let n = 0; try { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const r = path.join(d, f.name), k = f.isDirectory() ? mide(r, aparte) : f.isFile() ? fs.statSync(r).size : 0; if (f.isDirectory() && /cache/i.test(f.name)) aparte.n = (aparte.n || 0) + k; else n += k; } } catch (e) { /* se está borrando */ } return n; };
  const aparte = {}, datos = mide(app.getPath("userData"), aparte);
  return JSON.stringify({ app: app.isPackaged ? mide(path.dirname(process.execPath)) : 0, datos, temporal: aparte.n || 0 });
}

/** «Windows 11 Pro», «Linux Mint 22»: la versión del sistema, sin el nombre del ordenador. */
function sistema() {
  const os = require("os");
  if (process.platform !== "linux") return `${os.version()} (${os.release()})`;
  try { return fs.readFileSync("/etc/os-release", "utf8").match(/^PRETTY_NAME="?([^"\n]+)/m)[1]; } catch (e) { return "Linux " + os.release(); }
}

const FUNCIONES = {
  // El aparato
  esTele: () => false,
  nombre: () => hogar.nombre(),
  ponerNombre: n => { hogar.ponerNombre(n); receptor.anunciar(); },
  version: () => app.getVersion(),
  sistema,
  salir: () => app.quit(),
  diagnostico: () => registro.texto(),
  miDireccion: () => receptor.miDireccion(),
  codigoLista: () => receptor.codigoLista(),
  // Los aparatos de casa conectados con este (hogar.js)
  soy: () => hogar.id(),
  enlazados: () => JSON.stringify(hogar.lista()),
  olvidarAparato: id => { hogar.olvidar(id); puerta.olvidarSesiones(id); },
  enlazar: base => { hogar.enlazar(base); },
  enlazarNumero: n => { hogar.numero(n); },
  enlazarDejar: () => hogar.dejar(),
  presentarse: base => { hogar.presentarse(base).catch(() => {}); },
  casa: (id, base, ruta, cuerpo, ms) => { receptor.pedir(base, ruta, cuerpo ?? null, Number(ms) || 5000).then(r => web.llamar("alRespuestaWeb", id, r.codigo === 200, r.codigo === 200 ? r.texto : "HTTP " + r.codigo), e => web.llamar("alRespuestaWeb", id, false, e.message)); },
  seguirViendo: () => {},                                  // (solo Google TV)
  abrirAlEncender: () => arranque.activo(),
  ponerAbrirAlEncender: si => arranque.poner(si),
  cortafuegos: permitir => { cortafuegos[permitir ? "permitir" : "mirar"]().then(r => web.llamar("alCortafuegos", r, !!permitir)); },      // ¿deja Windows que lleguen los móviles?
  // Actualizar la app y tus vídeos
  tipoInstalacion: () => actualizar.tipo(),
  actualizar: json => { actualizar.empezar(json); },
  actualizando: () => actualizar.estado(),
  cancelarActualizar: () => actualizar.cancelar(),
  elegirCarpeta: () => { carpeta.elegir(); },
  videosDeCarpeta: id => { carpeta.videos(id).then(l => web.llamar("alVideosDeCarpeta", id, l)); },
  // Vídeo
  reproducir: json => reproductor.abrir(json),
  panelPartido: (clave, html, partido) => {
    reproductor.panelPartido(clave, html);
    const e = reproductor.estadoActual();
    if (e && e.clave === clave) partidoActual = html ? Number(partido) || 0 : 0;
  },
  avisoPartido: texto => reproductor.avisoPartido(texto),
  // Lista y red
  bajarLista: url => red.bajarLista(url),
  borrarListaLeida: () => red.borrarListaLeida(),
  pedirWeb: (id, url) => red.pedirWeb(id, url),
  pedirWebCon: (id, url, cab) => red.pedirWebCon(id, url, cab),
  mandarWeb: (id, url, texto) => red.mandarWeb(id, url, texto),
  mirarInicio: (id, url, bytes) => { mirainicio.mirar(cuenta.completar(url), Math.max(1024, Math.min(1_000_000, Number(bytes) || 0))).then(r => web.llamar("alMirarInicio", id, r)); },
  listaPendiente: () => receptor.tomarListaPendiente(),
  pendiente: () => receptor.tomarPendiente(),
  // Cuenta protegida
  guardarCuenta: (u, p) => cuenta.guardar(u, p),
  guardarCuentaDe: (id, u, p) => cuenta.guardarDe(id, u, p),
  hayCuenta: () => cuenta.hay(),
  completar: texto => cuenta.completar(texto),
  // Grabaciones
  programarGrabacion: json => grabaciones.programar(json),
  grabaciones: () => grabaciones.grabaciones(),
  borrarGrabacion: id => grabaciones.borrar(id),
  pararGrabacion: () => grabaciones.parar("parada"),
  espacioLibre: () => grabaciones.espacioLibre(),
  ocupa,
  // Descargas
  descargar: json => descargas.descargar(json),
  descargas: () => descargas.descargas(),
  descargada: clave => descargas.descargada(clave),
  borrarDescarga: clave => descargas.borrarDescarga(clave),
  pausarDescarga: (clave, si) => descargas.pausarDescarga(clave, si),
  // Avisos, goles y vigilancia de la cuenta
  programarAvisos: json => avisos.programar(json),
  avisosGol: json => goles.avisosGol(json),
  vigilarCuenta: json => vigilancia.vigilarCuenta(json),
  historialCuenta: () => vigilancia.historial(),
  borrarHistorialCuenta: () => vigilancia.borrarHistorial(),
  // Teles de casa
  buscarTeles: () => receptor.buscarTeles(),
};

function llamar(metodo, args) {
  const f = FUNCIONES[metodo];
  if (!f) throw new Error("no existe");
  const r = f(...(args || []));
  return r instanceof Promise ? undefined : r;
}

function empezar(opciones) {
  mostrar = opciones.mostrar;
  reproductor.configurar({ sinMpv: opciones.avisoSinMpv, notificar, mostrar,
    alAbrirCanal: () => { if (grabaciones.grabando()) grabaciones.parar("video"); descargas.pausar(true, "ver"); },
    alCerrarse: () => { partidoActual = 0; vigilancia.heCerrado(); descargas.pausar(false, "ver"); } });
  descargas.configurar({ notificar });
  grabaciones.configurar({ notificar, pausarDescargas: si => { descargas.pausar(si, "grabar"); vigilarSueno(); }, marcarViendo,
    alEmpezar: g => { if (reproductor.usaLaCuenta()) reproductor.avisoPartido(`<b>● Empieza a grabarse «${g.titulo.replace(/</g, "")}»</b><br>Si se corta lo que ves, es que tu cuenta solo admite una conexión.`); } });
  // Como en el móvil: al pulsar el aviso se abre ese canal
  avisos.configurar({ notificar, alPulsar: a => { if (a.partido) return web.llamar("alPulsarAviso", a); receptor.ponerPendiente(a.clave); web.ejecutar("window.revisarPendiente && revisarPendiente()"); } });
  goles.configurar({ notificar, partidoQueSeVe: () => (reproductor.abierto() ? partidoActual : 0) });
  vigilancia.configurar({ notificar, usandoCuenta: () => reproductor.usaLaCuenta() || grabaciones.grabando() });
  hogar.configurar({ almacen, traer: receptor.traer, avisar: o => web.llamar("alEnlazar", o) });
  puerta.configurar({ ensenar: ventananumero.ensenar, quitar: ventananumero.quitar });
  receptor.configurar({ mostrar, ordenAlReproductor: o => reproductor.orden(o) });
  red.borrarListaLeida();                                // (si la app se cerró a medias de leerla)
  receptor.empezar();
  actualizar.limpiar();
  grabaciones.empezar();
  avisos.empezar();
  goles.empezar();
  vigilancia.empezar();
  descargas.siguiente();
  setInterval(vigilarSueno, 15_000);
  registro.apuntar(`App de escritorio ${app.getVersion()} en ${process.platform}`);
}

const hayPendientes = () => grabaciones.pendientes() || avisos.pendientes() || goles.activo() || descargas.pendientes();
/** Al salir: cerrar el vídeo (guardando por dónde iba), decir a la caja que ya no se ve ni se graba nada y dejar de anunciarse. */
async function cerrar() {
  receptor.cerrar();
  await Promise.race([Promise.all([reproductor.cerrar(), grabaciones.cerrar()]).then(() => new Promise(ok => setTimeout(ok, 700))), new Promise(ok => setTimeout(ok, 5000))]);
}
const viendoAlgo = () => reproductor.abierto();

module.exports = { llamar, empezar, cerrar, hayPendientes, viendoAlgo, grabando: () => grabaciones.grabando(), notificar, red, web };

/* =============================================================================
   nativo/index.js — window.Nativo en el escritorio: cada función de la web, a su sitio.
   La lista de funciones es la misma que en Android (web/js/puente.js la explica).
   ============================================================================= */
const { Notification, app } = require("electron");
const path = require("path");
const web = require("./web");
const registro = require("./registro");
const cuenta = require("./cuenta");
const red = require("./red");
const reproductor = require("./reproductor");
const descargas = require("./descargas");
const grabaciones = require("./grabaciones");
const avisos = require("./avisos");
const goles = require("./goles");
const vigilancia = require("./vigilancia");
const receptor = require("./receptor");

let mostrar = () => {};
let partidoActual = 0;          // id del partido del canal que se ve (para no avisar de sus goles)

/** Notificación del sistema. alPulsar: qué hacer si se pulsa (por defecto, abrir la app). */
function notificar(titulo, texto, alPulsar) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: titulo, body: texto || "", icon: path.join(__dirname, "..", "icono.png") });
  n.on("click", () => { mostrar(); if (alPulsar) alPulsar(); });
  n.show();
}

/** La grabación usa la cuenta: lo apunta en la caja de casa (como en el móvil). */
function marcarViendo(g, grabando) {
  for (const c of g.cajas || [])
    require("electron").net.fetch(c + "/viendo", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ aparato: g.aparato, que: grabando ? `Grabando: ${g.canal}` : "" }) }).catch(() => {});
}

const FUNCIONES = {
  // El aparato
  esTele: () => false,
  nombre: () => receptor.nombre(),
  version: () => app.getVersion(),
  salir: () => app.quit(),
  diagnostico: () => registro.texto(),
  miDireccion: () => receptor.miDireccion(),
  seguirViendo: () => {},                                  // (solo Google TV)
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
  listaPendiente: () => receptor.tomarListaPendiente(),
  pendiente: () => receptor.tomarPendiente(),
  // Cuenta protegida
  guardarCuenta: (u, p) => cuenta.guardar(u, p),
  hayCuenta: () => cuenta.hay(),
  completar: texto => cuenta.completar(texto),
  // Grabaciones
  programarGrabacion: json => grabaciones.programar(json),
  grabaciones: () => grabaciones.grabaciones(),
  borrarGrabacion: id => grabaciones.borrar(id),
  pararGrabacion: () => grabaciones.parar("parada"),
  espacioLibre: () => grabaciones.espacioLibre(),
  // Descargas
  descargar: json => descargas.descargar(cuenta.completar(json)),
  descargas: () => descargas.descargas(),
  descargada: clave => descargas.descargada(clave),
  borrarDescarga: clave => descargas.borrarDescarga(clave),
  // Avisos, goles y vigilancia de la cuenta
  programarAvisos: json => avisos.programar(json),
  avisosGol: json => goles.avisosGol(json),
  vigilarCuenta: json => vigilancia.vigilarCuenta(json),
  historialCuenta: () => vigilancia.historial(),
  borrarHistorialCuenta: () => vigilancia.borrarHistorial(),
  // Teles de casa
  buscarTeles: () => receptor.buscarTeles(),
  teleDlnaPorIp: ip => web.llamar("alAnadirTele", null, String(ip || "").trim()),      // DLNA: de momento solo en el móvil
  enviarDlna: json => { let n = ""; try { n = JSON.parse(json).nombre; } catch (e) { /* nada */ } web.llamar("alEnviarDlna", false, n); },
};

function llamar(metodo, args) {
  const f = FUNCIONES[metodo];
  if (!f) throw new Error("no existe");
  const r = f(...(args || []));
  return r instanceof Promise ? undefined : r;
}

function empezar(opciones) {
  mostrar = opciones.mostrar;
  reproductor.configurar({ sinMpv: opciones.avisoSinMpv, alAbrirCanal: () => { if (grabaciones.grabando()) grabaciones.parar("video"); } });
  descargas.configurar({ notificar });
  grabaciones.configurar({ notificar, pausarDescargas: si => descargas.pausar(si), marcarViendo });
  // Como en el móvil: al pulsar el aviso se abre ese canal
  avisos.configurar({ notificar, alPulsar: clave => { receptor.ponerPendiente(clave); web.ejecutar("window.revisarPendiente && revisarPendiente()"); } });
  goles.configurar({ notificar, partidoQueSeVe: () => (reproductor.abierto() ? partidoActual : 0) });
  vigilancia.configurar({ notificar, usandoCuenta: () => {
    const e = reproductor.estadoActual();
    return (e && !e.gratis) || grabaciones.grabando();
  } });
  receptor.configurar({ mostrar, ordenAlReproductor: o => reproductor.orden(o) });
  receptor.empezar();
  grabaciones.empezar();
  avisos.empezar();
  goles.empezar();
  vigilancia.empezar();
  descargas.siguiente();
  registro.apuntar(`App de escritorio ${app.getVersion()} en ${process.platform}`);
}

const hayPendientes = () => grabaciones.pendientes() || avisos.pendientes() || goles.activo() || descargas.pendientes();
function cerrar() { reproductor.cerrar(); receptor.cerrar(); }

module.exports = { llamar, empezar, cerrar, hayPendientes, notificar, red, web };

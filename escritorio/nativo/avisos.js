/* =============================================================================
   nativo/avisos.js — Avisos de partidos y programas como notificaciones del sistema
   (como Avisos.java). La web pasa la lista de las próximas horas; al pulsar el aviso
   se abre la app con ese canal.
   ============================================================================= */
const almacen = require("./almacen");

let cola = almacen.leer("avisos", []), temporizador = null;
let notificar = () => {}, alPulsar = () => {};

function configurar(o) { notificar = o.notificar || notificar; alPulsar = o.alPulsar || alPulsar; }

/** Nativo.programarAvisos(json): [{id, t (ms), ini, titulo, texto, clave, partido?, logos?}] (sustituye a los anteriores). */
function programar(json) {
  try { cola = JSON.parse(json) || []; } catch (e) { cola = []; }
  almacen.guardar("avisos", cola);
  revisar();
}

/** Cada 30 s: los que ya tocan (como mucho con 2 min de retraso; los más viejos se olvidan). */
function revisar() {
  const ahora = Date.now();
  const tocan = cola.filter(a => a.t <= ahora);
  if (!tocan.length) return;
  for (const a of tocan) if (ahora - a.t < 2 * 60_000) notificar(a.titulo, a.texto, () => alPulsar(a), a.logos);
  cola = cola.filter(a => a.t > ahora);
  almacen.guardar("avisos", cola);
}

function empezar() { clearInterval(temporizador); temporizador = setInterval(revisar, 30_000); revisar(); }
const pendientes = () => cola.length > 0;

module.exports = { configurar, programar, empezar, pendientes };

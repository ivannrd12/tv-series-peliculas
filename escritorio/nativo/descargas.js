/* =============================================================================
   nativo/descargas.js — Pelis y capítulos para verlos sin conexión (como Descargas.java).
   Se guardan en la carpeta Vídeos del usuario → «TV, series y películas».
   De una en una; si se corta, sigue por donde iba. Mientras se graba un programa se
   para (la cuenta IPTV suele permitir una sola conexión) y luego continúa.
   ============================================================================= */
const { app, net } = require("electron");
const fs = require("fs");
const path = require("path");
const almacen = require("./almacen");
const registro = require("./registro");
const { AGENTE } = require("./red");

let lista = almacen.leer("descargas", {});          // clave → {clave, titulo, sub, url, ext, archivo, estado, hecho, total}
let bajando = null, ctrl = null, pausadas = false, notificar = () => {};

const carpeta = () => { const d = path.join(app.getPath("videos"), "TV, series y películas"); fs.mkdirSync(d, { recursive: true }); return d; };
const guardar = () => almacen.guardar("descargas", lista);

function configurar(o) { notificar = o.notificar || notificar; }

/** Nativo.descargar(json): {clave, titulo, sub, url, ext} (con la cuenta ya puesta). */
function descargar(json) {
  const d = JSON.parse(json);
  if (lista[d.clave]) return;
  const nombre = (d.titulo + (d.sub ? " - " + d.sub : "")).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 120) || d.clave;
  Object.assign(d, { archivo: path.join(carpeta(), `${nombre}.${d.ext || "mp4"}`), estado: "cola", hecho: 0, total: 0 });
  lista[d.clave] = d; guardar();
  notificar("Descargando", `${d.titulo}${d.sub ? " · " + d.sub : ""}. Puedes seguir usando la app.`);
  siguiente();
}

/** Para la web: [{clave, estado (lista | bajando | pausada | error), progreso, mb}] */
function descargas() {
  return JSON.stringify(Object.values(lista).map(d => ({
    clave: d.clave, titulo: d.titulo, estado: d.estado === "cola" ? (pausadas ? "pausada" : "bajando") : d.estado,
    progreso: d.total > 0 ? d.hecho / d.total : 0, mb: Math.round((d.total || d.hecho) / 1048576),
  })));
}

const descargada = clave => { const d = lista[clave]; return d && d.estado === "lista" && fs.existsSync(d.archivo) ? d.archivo : ""; };

function borrarDescarga(clave) {
  const d = lista[clave];
  if (!d) return;
  if (bajando === clave && ctrl) ctrl.abort();
  try { fs.unlinkSync(d.archivo); } catch (e) { /* no había */ }
  delete lista[clave]; guardar();
}

async function siguiente() {
  if (bajando || pausadas) return;
  const d = Object.values(lista).find(x => x.estado === "cola" || x.estado === "bajando");
  if (!d) return;
  bajando = d.clave; d.estado = "bajando";
  ctrl = new AbortController();
  try {
    const ya = fs.existsSync(d.archivo) ? fs.statSync(d.archivo).size : 0;
    const r = await net.fetch(d.url, { headers: { "user-agent": AGENTE, ...(ya ? { range: `bytes=${ya}-` } : {}) }, signal: ctrl.signal });
    if (!r.ok) throw new Error("El servidor contestó " + r.status);
    const sigue = r.status === 206;
    const largo = Number(r.headers.get("content-length") || 0);
    d.hecho = sigue ? ya : 0; d.total = largo ? largo + d.hecho : 0;
    const salida = fs.createWriteStream(d.archivo, { flags: sigue ? "a" : "w" });
    let ultimo = 0;
    for await (const trozo of r.body) {
      if (!salida.write(trozo)) await new Promise(ok => salida.once("drain", ok));
      d.hecho += trozo.length;
      if (Date.now() - ultimo > 2000) { ultimo = Date.now(); guardar(); }
    }
    await new Promise(ok => salida.end(ok));
    d.estado = "lista"; if (!d.total) d.total = d.hecho;
    registro.apuntar(`Descarga terminada: ${d.titulo}`);
    notificar("Descarga terminada", `${d.titulo}${d.sub ? " · " + d.sub : ""}`);
  } catch (e) {
    if (lista[d.clave]) {
      if (e.name === "AbortError" && pausadas) d.estado = "cola";       // pausada por una grabación: sigue luego
      else if (e.name !== "AbortError") { d.estado = "error"; registro.apuntar(`Descarga fallida (${d.titulo}): ${e.message}`); }
    }
  } finally {
    bajando = null; ctrl = null; guardar();
    setTimeout(siguiente, 500);
  }
}

/** Grabaciones: pausar mientras se graba y seguir al acabar. */
function pausar(si) {
  pausadas = si;
  if (si && ctrl) ctrl.abort();
  if (!si) siguiente();
}

const pendientes = () => Object.values(lista).some(d => d.estado === "cola" || d.estado === "bajando");

module.exports = { configurar, descargar, descargas, descargada, borrarDescarga, pausar, siguiente, pendientes };

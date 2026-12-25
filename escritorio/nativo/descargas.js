/* =============================================================================
   nativo/descargas.js — Pelis y capítulos para verlos sin conexión (como Descargas.java).
   Se guardan en la carpeta Vídeos del usuario → «TV, series y películas».
   De una en una; si se corta, sigue por donde iba. Mientras se ve algo
   con la cuenta o se graba un programa se para (la cuenta IPTV suele permitir una sola conexión) y luego continúa.
   ============================================================================= */
const { app, net } = require("electron");
const fs = require("fs");
const path = require("path");
const almacen = require("./almacen");
const registro = require("./registro");
const cuenta = require("./cuenta");
const { AGENTE } = require("./red");

let lista = almacen.leer("descargas", {});          // clave → {clave, titulo, sub, url, ext, archivo, estado, hecho, total}
const motivos = new Set();                          // por qué están en pausa: "ver" y/o "grabar"
let bajando = null, ctrl = null, notificar = () => {};

const carpeta = () => { const d = path.join(app.getPath("videos"), "TV, series y películas"); fs.mkdirSync(d, { recursive: true }); return d; };
const guardar = () => almacen.guardar("descargas", lista);

function configurar(o) { notificar = o.notificar || notificar; }

/** Nativo.descargar(json): {clave, titulo, sub, url, ext}. La cuenta ({U}, {P}) se pone al bajarla, no se guarda. */
function descargar(json) {
  const d = JSON.parse(json);
  const antes = lista[d.clave];
  if (antes && antes.estado !== "error" && (antes.estado !== "lista" || descargada(d.clave))) return;   // (con error o borrada a mano: otra vez)
  const nombre = (d.titulo + (d.sub ? " - " + d.sub : "")).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 120) || d.clave;
  // Dos títulos que se llaman igual, cada uno en su archivo
  let archivo = antes && antes.archivo, n = 1;
  while (!archivo) {
    const a = path.join(carpeta(), `${nombre}${n > 1 ? ` (${n})` : ""}.${d.ext || "mp4"}`);
    if (!fs.existsSync(a) && !Object.values(lista).some(x => x.archivo === a)) archivo = a; else n++;
  }
  Object.assign(d, { archivo, intentos: 0, estado: "cola", hecho: 0, total: 0 });
  lista[d.clave] = d; guardar();
  notificar("Descargando", `${d.titulo}${d.sub ? ", " + d.sub : ""}. Puedes seguir usando la app.`);
  siguiente();
}

/** Para la web: [{clave, estado (lista | bajando | pausada | error), progreso, mb}] */
function descargas() {
  return JSON.stringify(Object.values(lista).map(d => ({
    clave: d.clave, titulo: d.titulo, estado: ["cola", "bajando"].includes(d.estado) ? (motivos.size ? "pausada" : "bajando") : d.estado,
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
  if (bajando || motivos.size) return;
  const d = Object.values(lista).find(x => (x.estado === "cola" || x.estado === "bajando") && !(x.esperar > Date.now()));
  if (!d) return;
  bajando = d.clave; d.estado = "bajando";
  const mio = ctrl = new AbortController();
  let salida = null, ultimoDato = Date.now(), falloDisco = null;
  const vigila = setInterval(() => { if (Date.now() - ultimoDato > 60_000) mio.abort(); }, 5000);
  try {
    const ya = fs.existsSync(d.archivo) ? fs.statSync(d.archivo).size : 0;
    const r = await net.fetch(cuenta.completar(d.url), { headers: { "user-agent": AGENTE, ...(ya ? { range: `bytes=${ya}-` } : {}) }, signal: mio.signal, cache: "no-store" });
    if (r.status === 416 && ya > 0) d.hecho = d.total = ya;                      // ya estaba entera
    else {
      if (!r.ok) throw new Error("El servidor contestó " + r.status);
      const sigue = r.status === 206;
      const largo = Number(r.headers.get("content-length") || 0);
      d.hecho = sigue ? ya : 0; d.total = largo ? largo + d.hecho : 0;
      const libre = espacioLibre();
      if (largo && libre && libre < largo + 200 * 1048576) throw Object.assign(new Error("No hay sitio en el disco"), { definitivo: true });
      salida = fs.createWriteStream(d.archivo, { flags: sigue ? "a" : "w" });
      salida.on("error", e => { falloDisco = e; mio.abort(); });
      let ultimo = 0;
      for await (const trozo of r.body) {
        ultimoDato = Date.now();
        await new Promise(ok => salida.write(trozo, ok));
        if (falloDisco) break;
        d.hecho += trozo.length; d.intentos = 0;
        if (Date.now() - ultimo > 2000) { ultimo = Date.now(); guardar(); }
      }
      if (falloDisco) throw falloDisco;
      await new Promise(ok => salida.end(ok)); salida = null;
      if (d.total && d.hecho < d.total) throw new Error(`se cortó al ${Math.round(d.hecho / d.total * 100)} %`);
    }
    d.estado = "lista"; if (!d.total) d.total = d.hecho;
    registro.apuntar(`Descarga terminada: ${d.titulo}`);
    notificar("Descarga terminada", `${d.titulo}${d.sub ? ", " + d.sub : ""}`);
  } catch (e) {
    if (salida) salida.destroy();
    if (falloDisco) e = Object.assign(falloDisco, { definitivo: true });
    if (lista[d.clave]) {
      d.estado = "cola";                                                         // en pausa o cortada: sigue luego por donde iba
      if (!motivos.size) {
        d.intentos = (d.intentos || 0) + 1;
        if (!d.hecho && d.otras?.length) { d.otras.push(d.url); d.url = d.otras.shift(); }        // aún no ha bajado nada: en otro servidor de la cuenta
        d.esperar = Date.now() + Math.min(60_000, 3000 * d.intentos);
        registro.apuntar(`Descarga cortada (${d.titulo}): ${e.name === "AbortError" ? "sin datos" : cuenta.ocultar(e.message)}`);
        if (e.definitivo || d.intentos > 12) {
          d.estado = "error";
          notificar("No se ha podido descargar", `${d.titulo}${e.definitivo ? ": " + (e.code === "ENOSPC" ? "No hay sitio en el disco" : e.message) : ""}`);
        }
      }
    }
  } finally {
    clearInterval(vigila);
    bajando = null; ctrl = null; guardar();
    const proxima = Math.min(...Object.values(lista).filter(x => x.estado === "cola").map(x => x.esperar || 0));
    if (isFinite(proxima)) setTimeout(siguiente, Math.max(500, proxima - Date.now()));
  }
}

function espacioLibre() { try { const s = fs.statfsSync(carpeta()); return s.bavail * s.bsize; } catch (e) { return 0; } }

/** Pausar mientras se graba ("grabar") o se ve algo con la cuenta ("ver"), y seguir al acabar. */
function pausar(si, motivo = "grabar") {
  if (si) { motivos.add(motivo); if (ctrl) ctrl.abort(); return; }
  if (motivos.delete(motivo) && !motivos.size) setTimeout(siguiente, 1500);
}

const pendientes = () => Object.values(lista).some(d => d.estado === "cola" || d.estado === "bajando");

module.exports = { configurar, descargar, descargas, descargada, activa: () => !!bajando, borrarDescarga, pausar, siguiente, pendientes };

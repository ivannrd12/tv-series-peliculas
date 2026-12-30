/* =============================================================================
   nativo/red.js — Pedir cosas a internet por la web (sin los límites del navegador)
   y descargar la lista M3U. Igual que pedirWeb / bajarLista de MainActivity.java.
   ============================================================================= */
const { app, net } = require("electron");
const fs = require("fs");
const path = require("path");
const cuenta = require("./cuenta");
const web = require("./web");
const registro = require("./registro");

const AGENTE = "VLC/3.0.20 LibVLC/3.0.20";      // muchos proveedores IPTV solo contestan a reproductores
const archivoLista = () => path.join(app.getPath("userData"), "lista.m3u");
/** Más grande que esto no es una lista: que no llene la memoria. */
const MAXIMO_LISTA = 200_000_000;

/** Texto de una dirección (como mucho "limite" bytes). Con cabeceras propias no se manda el "soy VLC". */
async function obtener(url, { cabeceras = {}, limite = 10_000_000, espera = 20_000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), espera);
  try {
    const headers = Object.keys(cabeceras).length ? cabeceras : { "user-agent": AGENTE };
    const r = await net.fetch(url, { headers, signal: ctrl.signal, redirect: "follow" });
    const trozos = [];
    let total = 0;
    for await (const t of r.body) { trozos.push(t); total += t.length; if (total > limite) break; }
    return { ok: r.ok, estado: r.status, texto: Buffer.concat(trozos).toString("utf8") };
  } finally { clearTimeout(t); }
}

/** Nativo.pedirWebCon(id, url, cabeceras) → window.alRespuestaWeb(id, ok, texto) */
async function pedirWebCon(id, url, cabeceras = "{}") {
  let ok = false, texto = "";
  try {
    const r = await obtener(cuenta.completar(url), { cabeceras: JSON.parse(cabeceras || "{}") });
    ok = r.ok; texto = r.texto;
  } catch (e) { texto = e.message || "error"; }
  web.llamar("alRespuestaWeb", id, ok, texto);
}

/** Nativo.mandarWeb(id, url, texto): dejar un texto en una dirección https (web/js/datos/informes.js) → window.alRespuestaWeb(id, ok, texto) */
async function mandarWeb(id, url, texto) {
  let ok = false, r = "";
  try {
    if (!/^https:\/\//.test(url)) throw new Error("solo https");
    const x = await net.fetch(url, { method: "POST", body: String(texto), headers: { "content-type": "text/plain; charset=utf-8", "user-agent": "Telon/" + app.getVersion() }, signal: AbortSignal.timeout(15_000) });
    ok = x.ok; r = "HTTP " + x.status;
  } catch (e) { r = e.message || "error"; }
  web.llamar("alRespuestaWeb", id, ok, r);
}

/** Nativo.bajarLista(url) → se guarda en la carpeta de la app y avisa con window.alListaBajada(ok, error) */
async function bajarLista(url) {
  try {
    const r = await obtener(cuenta.completar(url), { limite: MAXIMO_LISTA, espera: 120_000 });
    if (r.estado === 401 || r.estado === 403) throw new Error("El servidor no deja descargar la lista (usuario o contraseña incorrectos, o cuenta caducada)");
    if (!r.ok) throw new Error(`El servidor de la lista respondió con un error (${r.estado})`);
    if (r.texto.length < 10) throw new Error("La lista está vacía");
    fs.writeFileSync(archivoLista(), r.texto, { mode: 0o600 });          // lleva el usuario y la contraseña: solo se queda lo que se tarda en leerla
    registro.apuntar(`Lista descargada (${Math.round(r.texto.length / 1024)} KB)`);
    web.llamar("alListaBajada", true, "");
  } catch (e) {
    registro.apuntar("No se pudo descargar la lista: " + e.message);
    web.llamar("alListaBajada", false, e.name === "AbortError" ? "La descarga ha tardado demasiado" : e.message);
  }
}

/** Ya leída la lista: borrarla (lleva el usuario y la contraseña dentro). */
function borrarListaLeida() { try { fs.unlinkSync(archivoLista()); } catch (e) { /* ya no estaba */ } }

module.exports = { obtener, pedirWebCon, pedirWeb: (id, url) => pedirWebCon(id, url, "{}"), mandarWeb, bajarLista, borrarListaLeida, archivoLista, MAXIMO_LISTA, AGENTE };

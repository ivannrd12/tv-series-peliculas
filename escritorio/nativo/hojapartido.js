/* =============================================================================
   nativo/hojapartido.js — «Datos del partido», dibujado encima del vídeo de mpv.

   Es la misma página que en el móvil y la tele (web/panel.html). Como mpv es un programa aparte y no puede enseñar
   una web, se dibuja en una ventana que no se ve y cada imagen se le pasa a mpv (overlay-add): solo cuando cambia algo.
   Los clics, la rueda y las flechas hacen el camino contrario: telon.lua → reproductor.js → aquí → la página.

   abrir(html, osd, mpv)   osd: { w, h } de la ventana del vídeo · mpv(...orden)
   poner(html) · medir(osd) · tecla("arriba" | "abajo" | "izq" | "der") · rueda(n) · clic(x, y) (de 0 a 1) · cerrar()
   ============================================================================= */
const { BrowserWindow, app } = require("electron");
const fs = require("fs");
const path = require("path");
const registro = require("./registro");

const ID = 7, ANCHO = 430;                      // (en píxeles de web: lo que mide el panel en una pantalla de 900 de alto)
let v = null, lista = false, html = "", osd = { w: 1280, h: 720 }, orden = () => {}, medida = null, vez = 0, reloj = null, ultima = null, alCerrar = () => {};

/** Lo que ocupa: más grande cuanto más alta es la ventana, y nunca más de la mitad. */
function medidas() {
  const escala = Math.max(0.8, Math.min(3, osd.h / 900)), w = Math.round(Math.min(ANCHO * escala, osd.w * 0.55));
  return { w, h: Math.round(osd.h), escala: Math.min(escala, w / 330) };
}
const js = t => (v && lista ? v.webContents.executeJavaScript(t).catch(() => "") : Promise.resolve(""));

function abrir(h, medidasDelVideo, mpv, cerrado = () => {}) {
  html = h; osd = medidasDelVideo; orden = mpv; alCerrar = cerrado;
  if (v) return poner(h);
  medida = medidas();
  v = new BrowserWindow({ show: false, frame: false, width: medida.w, height: medida.h, useContentSize: true, minWidth: 1, minHeight: 1, skipTaskbar: true, focusable: false, backgroundColor: "#0e0c10",
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false } });
  const w = v.webContents;
  w.setAudioMuted(true); w.setFrameRate(60);
  w.setWindowOpenHandler(() => ({ action: "deny" }));
  w.on("will-navigate", e => e.preventDefault());
  w.on("render-process-gone", () => cerrar(true));
  w.on("paint", (e, zona, imagen) => { ultima = imagen; if (!reloj) reloj = setTimeout(pintar, 4); });          // (se queda con la última de las que lleguen a la vez)
  w.once("did-finish-load", () => { lista = true; alTamano(); poner(html); });
  w.loadURL("tvsp://app/web/panel.html").catch(e => { registro.apuntar("Panel del partido: " + e.message); cerrar(true); });
}
/** El tamaño de la letra, con la propia página (el «zoom» de Electron es de todas las ventanas de la app a la vez). */
const alTamano = () => js(`document.documentElement.style.zoom = ${medida.escala.toFixed(3)}; 1`);
function poner(h) { html = h; js(`ponerPanel(${JSON.stringify(h)}); 1`); }
function medir(o) {
  osd = o;
  if (!v) return;
  const m = medidas();
  if (m.w === medida.w && m.h === medida.h) return pintar();       // (mismo tamaño, pero puede haber cambiado de sitio)
  medida = m; v.setContentSize(m.w, m.h); alTamano();
}

/** La última imagen, a mpv. Dos archivos que se turnan: mpv lee uno mientras se escribe el otro. */
function pintar() {
  clearTimeout(reloj); reloj = null;
  if (!v || !ultima) return;
  const t = ultima.getSize(1), b = ultima.toBitmap(), w = Math.min(t.width, Math.floor(b.length / 4 / t.height)), a = path.join(app.getPath("temp"), `telon-panel-${process.pid}-${vez++ % 2}.bgra`);
  if (!w || b.length < w * t.height * 4) return;
  try { fs.writeFileSync(a, b); } catch (e) { return registro.apuntar("Panel del partido: " + e.message); }
  orden("overlay-add", ID, Math.max(0, osd.w - w), 0, a, 0, "bgra", w, t.height, w * 4);
}

const tecla = t => js(`teclaPanel(${JSON.stringify(t)})`);
const rueda = n => js(`ruedaPanel(${Number(n) * 100}); 1`);
function clic(x, y) {
  if (!v || !medida) return;
  if (x > 0.86 && y < 48 * medida.escala / medida.h) return cerrar(true);                // la ✕ (la página no puede avisar: no tiene a quién)
  const p = { x: Math.round(x * medida.w), y: Math.round(y * medida.h), button: "left", clickCount: 1 };
  v.webContents.sendInputEvent({ type: "mouseDown", ...p }); v.webContents.sendInputEvent({ type: "mouseUp", ...p });
}

function cerrar(avisar = false) {
  clearTimeout(reloj); reloj = null;
  const w = v; v = null; lista = false; ultima = null;
  if (w) { orden("overlay-remove", ID); if (!w.isDestroyed()) w.destroy(); }
  for (const i of [0, 1]) fs.unlink(path.join(app.getPath("temp"), `telon-panel-${process.pid}-${i}.bgra`), () => {});
  if (avisar) alCerrar();
}

module.exports = { abrir, poner, medir, tecla, rueda, clic, cerrar, abierto: () => !!v, _js: js };

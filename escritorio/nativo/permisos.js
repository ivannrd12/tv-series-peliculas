/* =============================================================================
   nativo/permisos.js — Qué aparatos de casa pueden usar este ordenador: hacer de mando, mandarle vídeos o una lista (lo mismo que Permisos.java).

   Estar en la misma Wi‑Fi no basta: la primera vez que llega uno, sale una ventanita que lo pregunta, una sola vez.
   Cada aparato lleva una clave suya, al azar (?t=…&n=su nombre). Los que tienen una versión anterior de la app, que no la llevan, y las
   páginas abiertas en un navegador, valen por su dirección (ip:192.168.1.34).

     mirar(pet)   "si" · "no" · "preguntando" (y sale la pregunta)      sabe(pet)  ¿lo tiene ya? (sin preguntar)
     lista() · poner(clave, nombre, si) · quitar(clave)      Ajustes → Aparatos con permiso
     codigo() · gastar(c)      lo que lleva el QR de «mandar la lista»: quien lo escanea está delante, así que no se pregunta
   ============================================================================= */
const { BrowserWindow, screen } = require("electron");
const crypto = require("crypto");
const almacen = require("./almacen");

const esperan = new Map();            // clave → nombre
let ventana = null, delQr = "";

const guardados = () => almacen.leer("permisos", {});
function poner(clave, nombre, si) { almacen.guardar("permisos", { ...guardados(), [clave]: { n: nombre, si, t: Date.now() } }); }
function quitar(clave) { const l = guardados(); delete l[clave]; almacen.guardar("permisos", l); }
const lista = () => Object.entries(guardados()).map(([k, x]) => ({ k, ...x }));

/** Quién es: { clave, nombre } */
function quien(pet) {
  const q = new URL(pet.url, "http://x").searchParams, ip = String(pet.socket.remoteAddress || "").replace(/^::ffff:/, ""), t = q.get("t") || "";
  const n = (q.get("n") || "").replace(/[\p{Cc}<>]/gu, "").trim().slice(0, 40), suya = /^[0-9a-f]{32}$/.test(t);
  return { ip, clave: suya ? t : "ip:" + ip, nombre: suya && n ? n : `Un aparato sin identificar (${ip})` };
}
const deAqui = ip => ip === "::1" || ip.startsWith("127.");
const sabe = pet => { const q = quien(pet); return deAqui(q.ip) || guardados()[q.clave]?.si === true; };
function mirar(pet) {
  const q = quien(pet), p = guardados()[q.clave];
  if (deAqui(q.ip)) return "si";
  if (p) return p.si ? "si" : "no";
  if (esperan.size < 6 || esperan.has(q.clave)) esperan.set(q.clave, q.nombre);
  preguntar();
  return "preguntando";
}

/** La pregunta va en una ventanita propia, siempre encima: así se ve también con un vídeo a pantalla completa o con la app guardada junto al reloj. */
function preguntar() {
  if (ventana || !esperan.size) return;
  const [clave, nombre] = esperan.entries().next().value, z = screen.getPrimaryDisplay().workArea, w = 460, h = 236;
  ventana = new BrowserWindow({ width: w, height: h, x: z.x + z.width - w - 24, y: z.y + z.height - h - 24, useContentSize: true, frame: false, resizable: false, minimizable: false, maximizable: false, skipTaskbar: true,
    alwaysOnTop: true, show: false, backgroundColor: "#17141b", title: "Telón", webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  ventana.setAlwaysOnTop(true, "screen-saver");
  const cerrar = () => { esperan.delete(clave); const v = ventana; ventana = null; if (v && !v.isDestroyed()) v.destroy(); preguntar(); };
  ventana.webContents.on("will-navigate", (e, url) => {
    e.preventDefault();
    if (url.endsWith("#si") || url.endsWith("#no")) poner(clave, nombre, url.endsWith("#si"));
    cerrar();
  });
  ventana.webContents.on("before-input-event", (e, t) => { if (t.type === "keyDown" && t.key === "Escape") cerrar(); });       // (sin contestar: volverá a preguntar cuando lo pida otra vez)
  ventana.on("closed", () => { if (ventana) { ventana = null; esperan.delete(clave); preguntar(); } });
  ventana.once("ready-to-show", () => ventana && ventana.show());
  ventana.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(pagina(nombre)));
}
const escapar = t => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pagina = nombre => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Telón</title><style>
  body{margin:0;padding:24px;box-sizing:border-box;height:100vh;display:flex;flex-direction:column;font:15px/1.45 system-ui,"Segoe UI",sans-serif;background:#17141b;color:#f4f1f6;border:1px solid #3a343f}
  h1{font-size:19px;line-height:1.25;margin:0 0 8px}p{margin:0;color:#b9b2c0}div{margin-top:auto;display:flex;gap:10px;justify-content:flex-end}
  a{padding:11px 20px;border-radius:10px;text-decoration:none;font-weight:600;background:#2a252f;color:#f4f1f6}a.si{background:#d9363e;color:#fff}a:focus-visible,a:hover{outline:2px solid #fff;outline-offset:2px}</style>
  <h1>¿Dejas que «${escapar(nombre)}» use este ordenador?</h1><p>Podrá mandarle vídeos y usarse de mando. Acepta solo si es de tu casa. Se puede cambiar en Ajustes → Aparatos con permiso.</p>
  <div><a href="https://telon.invalid/#no">No</a><a class="si" href="https://telon.invalid/#si" autofocus>Permitir</a></div></html>`;

const codigo = () => delQr || (delQr = crypto.randomBytes(8).toString("hex"));
function gastar(c) { if (!delQr || c !== delQr) return false; delQr = ""; return true; }

module.exports = { mirar, sabe, quien, lista, poner, quitar, codigo, gastar };

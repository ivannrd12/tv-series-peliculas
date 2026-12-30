/* =============================================================================
   nativo/ventananumero.js — El número para conectar otro aparato con este ordenador (puerta.js).
   Va en una ventanita propia, siempre encima: así se ve también con un vídeo a pantalla completa o con la app guardada junto al reloj.
     ensenar(nombre, numero, alCancelar) → la ventana; quitar(ventana)
   ============================================================================= */
const { BrowserWindow, screen } = require("electron");

function ensenar(nombre, numero, alCancelar) {
  const z = screen.getPrimaryDisplay().workArea, w = 460, h = 250;
  const v = new BrowserWindow({ width: w, height: h, x: z.x + z.width - w - 24, y: z.y + z.height - h - 24, useContentSize: true, frame: false, resizable: false, minimizable: false, maximizable: false, skipTaskbar: true,
    alwaysOnTop: true, show: false, backgroundColor: "#17141b", title: "Telón", webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  v.setAlwaysOnTop(true, "screen-saver");
  v.webContents.on("will-navigate", e => { e.preventDefault(); alCancelar(); });
  v.webContents.on("before-input-event", (e, t) => { if (t.type === "keyDown" && t.key === "Escape") alCancelar(); });
  v.on("closed", () => alCancelar());
  v.once("ready-to-show", () => { if (!v.isDestroyed()) v.showInactive(); });
  v.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(pagina(nombre, numero)));
  return v;
}
function quitar(v) { if (v && !v.isDestroyed()) v.destroy(); }

const escapar = t => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pagina = (nombre, numero) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Telón</title><style>
  body{margin:0;padding:24px;box-sizing:border-box;height:100vh;display:flex;flex-direction:column;font:15px/1.45 system-ui,"Segoe UI",sans-serif;background:#17141b;color:#f4f1f6;border:1px solid #3a343f}
  h1{font-size:19px;line-height:1.25;margin:0 0 6px}p{margin:0;color:#b9b2c0}b{display:block;font-size:52px;line-height:1;letter-spacing:6px;margin:16px 0 0;font-variant-numeric:tabular-nums}div{margin-top:auto;display:flex;justify-content:flex-end}
  a{padding:11px 20px;border-radius:10px;text-decoration:none;font-weight:600;background:#2a252f;color:#f4f1f6}a:focus-visible,a:hover{outline:2px solid #fff;outline-offset:2px}</style>
  <h1>Conectar «${escapar(nombre)}»</h1><p>Escribe este número en él. Si no lo estás conectando tú, cancela.</p><b>${numero.slice(0, 3)} ${numero.slice(3)}</b>
  <div><a href="https://telon.invalid/#no">Cancelar</a></div></html>`;

module.exports = { ensenar, quitar };

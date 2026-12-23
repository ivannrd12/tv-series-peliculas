/* nativo/web.js — Hablar con la web: ejecutar window.al…(…) como hace Android con evaluateJavascript. */
let ventana = null;
function usar(v) { ventana = v; }
function ejecutar(js) {
  if (!ventana || ventana.isDestroyed()) return Promise.resolve();
  return ventana.webContents.executeJavaScript(js, true).catch(() => {});
}
/** llamar("alRespuestaWeb", id, true, texto) → window.alRespuestaWeb && alRespuestaWeb("id", true, "…") */
function llamar(funcion, ...args) {
  return ejecutar(`window.${funcion} && window.${funcion}(${args.map(a => JSON.stringify(a ?? null)).join(",")})`);
}
const ventanaActual = () => (ventana && !ventana.isDestroyed() ? ventana : null);
module.exports = { usar, ejecutar, llamar, ventana: ventanaActual };

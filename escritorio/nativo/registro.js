/* nativo/registro.js — Diario de lo que pasa (Ajustes → Diagnóstico). Las últimas 300 líneas. */
const lineas = [];
function apuntar(texto) {
  const d = new Date();
  lineas.push(`${d.toLocaleTimeString("es-ES")} ${texto}`);
  if (lineas.length > 300) lineas.shift();
}
const texto = () => lineas.join("\n") || "Todavía no ha pasado nada.";
module.exports = { apuntar, texto };

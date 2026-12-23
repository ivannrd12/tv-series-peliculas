/* nativo/almacen.js — Guardar y leer datos pequeños (JSON) en la carpeta de la app. */
const { app } = require("electron");
const fs = require("fs");
const path = require("path");

const ruta = nombre => path.join(app.getPath("userData"), nombre + ".json");

function leer(nombre, porDefecto) {
  try { return JSON.parse(fs.readFileSync(ruta(nombre), "utf8")); } catch (e) { return porDefecto; }
}
/** Se escribe primero en un temporal y luego se cambia el nombre: así nunca queda a medias. */
function guardar(nombre, valor) {
  const tmp = ruta(nombre) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(valor), { mode: 0o600 });          // solo tu usuario puede leerlo
  fs.renameSync(tmp, ruta(nombre));
}
module.exports = { leer, guardar, carpeta: () => app.getPath("userData") };

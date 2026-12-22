/* =============================================================================
   nativo/cuenta.js — Usuario y contraseña de la cuenta IPTV, cifrados con el
   almacén seguro del sistema (Windows: DPAPI; Linux: el llavero del escritorio).
   La web nunca los ve: en sus datos van como "{U}" y "{P}" y aquí se ponen
   justo antes de usarlos (reproducir, descargar, grabar, pedir la lista…).
   Igual que Cuenta.java en Android.
   ============================================================================= */
const { app, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");

const archivo = () => path.join(app.getPath("userData"), "cuenta.bin");
let enMemoria = null;

function guardar(usuario, clave) {
  const datos = JSON.stringify({ u: usuario, p: clave });
  // Si el sistema no tiene almacén seguro (algún Linux sin llavero), se guarda solo en esta sesión
  if (!safeStorage.isEncryptionAvailable()) { enMemoria = { u: usuario, p: clave }; return true; }
  fs.writeFileSync(archivo(), safeStorage.encryptString(datos));
  enMemoria = { u: usuario, p: clave };
  return true;
}

function leer() {
  if (enMemoria) return enMemoria;
  try { enMemoria = JSON.parse(safeStorage.decryptString(fs.readFileSync(archivo()))); } catch (e) { enMemoria = null; }
  return enMemoria;
}

const hay = () => !!leer();

/** Cambia {U} y {P} por los de verdad (también dentro de un JSON). */
function completar(texto) {
  const c = leer();
  if (!c || typeof texto !== "string") return texto;
  const esc = v => JSON.stringify(String(v)).slice(1, -1);     // que no rompa un JSON (como en Android)
  return texto.split("{U}").join(esc(c.u)).split("{P}").join(esc(c.p));
}

module.exports = { guardar, hay, completar };

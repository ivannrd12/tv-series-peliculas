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
const registro = require("./registro");

const archivo = () => path.join(app.getPath("userData"), "cuenta.bin");
let enMemoria = null;

/**
 * Algunos Linux no tienen llavero (o está cerrado): entonces Electron cifra con una clave fija, que protege poco.
 * Se usa igualmente, en un archivo que solo puede leer tu usuario: antes la cuenta se perdía al cerrar la app
 * y todos los canales dejaban de funcionar hasta volver a poner la lista.
 */
let avisado = false;
function sePuedeCifrar() {
  if (safeStorage.isEncryptionAvailable()) return true;
  if (process.platform !== "linux") return false;
  safeStorage.setUsePlainTextEncryption(true);
  if (!avisado) { avisado = true; registro.apuntar("Este Linux no tiene llavero: la cuenta se guarda en un archivo que solo puede leer tu usuario"); }
  return safeStorage.isEncryptionAvailable();
}

function guardar(usuario, clave) {
  const datos = JSON.stringify({ u: usuario, p: clave });
  if (!sePuedeCifrar()) throw new Error("sin almacén seguro");
  fs.writeFileSync(archivo(), safeStorage.encryptString(datos), { mode: 0o600 });
  enMemoria = { u: usuario, p: clave };
  return true;
}

function leer() {
  if (enMemoria) return enMemoria;
  sePuedeCifrar();
  try { enMemoria = JSON.parse(safeStorage.decryptString(fs.readFileSync(archivo()))); } catch (e) { enMemoria = null; }
  return enMemoria;
}

// Las cuentas de las demás listas (web/js/datos/fuentes.js): en las direcciones, {U:id} y {P:id}
const archivoOtras = () => path.join(app.getPath("userData"), "cuentas.bin");
let otras = null;
function leerOtras() {
  if (otras) return otras;
  sePuedeCifrar();
  try { otras = JSON.parse(safeStorage.decryptString(fs.readFileSync(archivoOtras()))); } catch (e) { otras = {}; }
  return otras;
}
function guardarDe(id, usuario, clave) {
  const o = leerOtras();
  if (usuario || clave) o[id] = { u: usuario, p: clave }; else delete o[id];
  if (!sePuedeCifrar()) throw new Error("sin almacén seguro");
  fs.writeFileSync(archivoOtras(), safeStorage.encryptString(JSON.stringify(o)), { mode: 0o600 });
  return true;
}

const hay = () => !!leer();

/** Cambia {U} y {P} por los de verdad (también dentro de un JSON). */
function completar(texto) {
  if (typeof texto !== "string") return texto;
  const esc = v => JSON.stringify(String(v)).slice(1, -1);     // que no rompa un JSON (como en Android)
  if (/\{[UP]:/.test(texto)) texto = texto.replace(/\{([UP]):(\w+)\}/g, (t, k, id) => { const x = leerOtras()[id]; return x ? esc(x[k.toLowerCase()]) : t; });
  const c = leer();
  if (!c) return texto;
  return texto.split("{U}").join(esc(c.u)).split("{P}").join(esc(c.p));
}

/** Quita el usuario y la contraseña de un texto que se va a enseñar o apuntar (mensajes de error de mpv…). */
function ocultar(texto) {
  if (!texto) return texto;
  let r = texto;
  for (const v of [leer(), ...Object.values(leerOtras())].filter(Boolean).flatMap(c => [c.p, c.u])) if (v && v.length > 2) for (const x of [v, encodeURIComponent(v)]) r = r.split(x).join("•••");
  return r;
}

module.exports = { guardar, guardarDe, hay, completar, ocultar };

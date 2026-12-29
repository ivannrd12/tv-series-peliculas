/* =============================================================================
   puente.js — Pone window.Nativo en la web, con las mismas funciones que en Android
   (ver web/js/puente.js). Cada llamada va al proceso principal (principal.js →
   nativo/index.js), que contesta al momento (las que devuelven algo) o más tarde,
   llamando a una función window.al… de la web, igual que hace Android.
   ============================================================================= */
const { contextBridge, ipcRenderer } = require("electron");

// Las que devuelven algo (la web espera la respuesta)
const SINCRONAS = ["esTele", "nombre", "version", "listaPendiente", "pendiente", "guardarCuenta", "hayCuenta",
  "completar", "programarGrabacion", "grabaciones", "espacioLibre", "miDireccion", "historialCuenta",
  "descargas", "descargada", "diagnostico", "abrirAlEncender", "guardarCuentaDe", "tipoInstalacion", "actualizando", "codigoLista", "permisos", "ocupa"];
// Las que no (si hay respuesta, llega después por window.al…)
const ASINCRONAS = ["reproducir", "bajarLista", "borrarListaLeida", "pedirWeb", "pedirWebCon", "borrarGrabacion",
  "pararGrabacion", "panelPartido", "avisosGol", "avisoPartido", "vigilarCuenta", "borrarHistorialCuenta",
  "programarAvisos", "descargar", "borrarDescarga", "seguirViendo", "buscarTeles", "teleDlnaPorIp", "enviarDlna", "ponerAbrirAlEncender", "salir",
  "actualizar", "cancelarActualizar", "pausarDescarga", "elegirCarpeta", "videosDeCarpeta", "mirarInicio", "cortafuegos", "ponerPermiso", "quitarPermiso"];

const Nativo = { escritorio: true };
for (const m of SINCRONAS) Nativo[m] = (...args) => ipcRenderer.sendSync("nativo-sinc", m, args);
for (const m of ASINCRONAS) Nativo[m] = (...args) => ipcRenderer.send("nativo", m, args);

contextBridge.exposeInMainWorld("Nativo", Nativo);

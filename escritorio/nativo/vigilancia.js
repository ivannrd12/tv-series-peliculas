/* =============================================================================
   nativo/vigilancia.js — ¿Usa alguien la cuenta IPTV fuera de casa? (como VigilaCuenta.java)
   Opcional, desactivado por defecto. Cada 15 minutos compara las conexiones abiertas
   que dice el proveedor con lo que se ve en casa (la caja). Si sobra alguna, lo vuelve
   a mirar a los 2 minutos y, si sigue, avisa. Guarda un historial (las últimas 60 veces).
   ============================================================================= */
const almacen = require("./almacen");
const cuenta = require("./cuenta");
const red = require("./red");

const CADA = 15 * 60_000, CONFIRMAR = 2 * 60_000, MAXIMO = 60;
let cfg = almacen.leer("vigila-config", { activa: false });
let est = almacen.leer("vigila", { historial: [], actual: "", sospecha: 0, avisado: false });
const SOLTAR = 5 * 60_000;      // lo que puede tardar el proveedor en dar por cerrada una conexión
let ultimoMio = 0;              // cuándo dejó de usar la cuenta este ordenador
const heCerrado = () => { ultimoMio = Date.now(); };
let temporizador = null, notificar = () => {}, usandoCuenta = () => false, aqui = "Este ordenador";

function configurar(o) { notificar = o.notificar || notificar; usandoCuenta = o.usandoCuenta || usandoCuenta; aqui = o.aqui || aqui; }

/** Nativo.vigilarCuenta(json): {activa, api, cajas, nombre} */
function vigilarCuenta(json) {
  try { const n = JSON.parse(json); cfg = { ...n, cajas: n.cajas && n.cajas.length ? n.cajas : cfg.cajas || [] }; } catch (e) { return; }
  almacen.guardar("vigila-config", cfg);
  clearTimeout(temporizador);
  if (cfg.activa) programar(5000); else { est.sospecha = 0; est.avisado = false; guardar(); }
}
const guardar = () => almacen.guardar("vigila", est);
const historial = () => JSON.stringify(est.historial);
function borrarHistorial() { est.historial = []; est.actual = ""; guardar(); }

async function mirar() {
  if (!cfg.api || !cuenta.hay()) return CADA;
  const info = JSON.parse((await red.obtener(cuenta.completar(cfg.api), { espera: 8000 })).texto).user_info;
  if (!info) return CADA;
  const enUso = +info.active_cons || 0;
  let casa = null;
  for (const c of cfg.cajas || []) {
    try { casa = JSON.parse((await red.obtener(c + "/viendo" + (cfg.firma ? "?" + cfg.firma : ""), { cabeceras: { accept: "application/json" }, espera: 2000 })).texto); break; } catch (e) { /* siguiente */ }
  }
  const yo = usandoCuenta(), quien = [];
  let conocidos = 0;
  // Lo que se acaba de cerrar en casa sigue contando un rato para el proveedor: eso no es nadie de fuera
  let recientes = !yo && Date.now() - ultimoMio < SOLTAR ? 1 : 0;
  for (const v of casa || []) if (!v.que && typeof v.hace === "number" && v.hace < SOLTAR && v.aparato !== cfg.nombre) recientes++;
  if (casa) {
    let yoEnLista = false;
    for (const v of casa) {
      if (!v.que) continue;
      conocidos++; if (v.aparato === cfg.nombre) yoEnLista = true;
      quien.push(`${v.aparato} · ${v.que}`);
    }
    if (yo && !yoEnLista) { conocidos++; quien.push(aqui); }
  } else if (yo) { conocidos = 1; quien.push(aqui); }
  if (casa && enUso > conocidos && enUso <= conocidos + recientes) return CONFIRMAR;       // aún no se sabe: se mira otra vez en un momento
  const fuera = !!casa && enUso - conocidos > 0;
  const q = quien.join(", ");
  const donde = enUso <= 0 ? "" : fuera ? (conocidos > 0 ? `Fuera de casa (y en casa: ${q})` : "Fuera de casa")
    : casa || conocidos >= enUso ? q || "En casa" : (q ? q + " y " : "") + "no se sabe dónde (sin conexión con la caja de casa)";
  if (donde !== est.actual) {
    const ahora = Date.now();
    if (est.actual && est.historial.length) est.historial[est.historial.length - 1].hasta = ahora;
    if (donde) est.historial.push({ desde: ahora, hasta: 0, donde, fuera });
    est.historial = est.historial.slice(-MAXIMO); est.actual = donde;
  }
  let espera = CADA;
  if (!fuera) { est.sospecha = 0; est.avisado = false; }
  else if (!est.avisado) {
    if (!est.sospecha) { est.sospecha = Date.now(); espera = CONFIRMAR; }
    else {
      est.avisado = true; est.sospecha = 0;
      notificar("Están usando tu cuenta IPTV fuera de casa", conocidos > 0
        ? `Hay ${enUso} conexiones abiertas y en casa solo se ven ${conocidos}. Si no es nadie de tu familia, cambia la contraseña con tu proveedor.`
        : "Nadie de casa está viendo nada, pero tu cuenta tiene una conexión abierta. Si no es nadie de tu familia, cambia la contraseña con tu proveedor.");
    }
  }
  guardar();
  return espera;
}

function programar(espera) {
  clearTimeout(temporizador);
  temporizador = setTimeout(async () => {
    let s = CADA;
    try { s = await mirar(); } catch (e) { /* sin red: dentro de un rato */ }
    if (cfg.activa) programar(s);
  }, espera);
}

const empezar = () => { if (cfg.activa) programar(10_000); };
const activo = () => !!cfg.activa;
/** Mirar ahora mismo (iPhone: cuando iOS deja un momento). */
const ahora = () => mirar().catch(() => null);
module.exports = { configurar, vigilarCuenta, historial, borrarHistorial, heCerrado, empezar, activo, ahora };

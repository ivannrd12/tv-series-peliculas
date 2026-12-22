/* =============================================================================
   nativo/grabaciones.js — Grabar programas de la guía (como Grabaciones.java y
   GrabacionServicio.java en el móvil), con las mismas reglas:
     · empieza 1 minuto antes y acaba 3 minutos después del final, ni un segundo más
       (hora fija de corte y tope de 4 horas: nunca graba sin fin);
     · no deja programar dos que se solapen (la cuenta suele admitir una sola conexión);
     · vigila el espacio libre y para si quedan menos de 300 MB;
     · si se corta la emisión, reintenta (hasta 6 veces) sin pasarse de la hora.
   Se guardan en Vídeos → «TV, series y películas» → Grabaciones. Hace falta que la
   app esté abierta (o en la bandeja, junto al reloj) a la hora de grabar.
   ============================================================================= */
const { app, net } = require("electron");
const fs = require("fs");
const path = require("path");
const almacen = require("./almacen");
const registro = require("./registro");
const { AGENTE } = require("./red");

const ANTES = 60_000, DESPUES = 180_000, MAXIMO = 4 * 3600_000, MINIMO_LIBRE = 300 * 1048576;

let lista = almacen.leer("grabaciones", []);
let enMarcha = null;           // {id, ctrl, salida, fin}
let avisar = () => {}, pausarDescargas = () => {}, marcarViendo = () => {};

function configurar(o) {
  avisar = o.notificar || avisar; pausarDescargas = o.pausarDescargas || pausarDescargas; marcarViendo = o.marcarViendo || marcarViendo;
}

const carpeta = () => { const d = path.join(app.getPath("videos"), "TV, series y películas", "Grabaciones"); fs.mkdirSync(d, { recursive: true }); return d; };
const guardar = () => almacen.guardar("grabaciones", lista);
const buscar = id => lista.find(g => g.id === id);

/** Espacio libre (bytes) donde se graba. */
function espacioLibre() {
  try { const s = fs.statfsSync(carpeta()); return s.bavail * s.bsize; } catch (e) { return 0; }
}

/** Nativo.programarGrabacion(json). Devuelve "" si se ha programado, o el motivo. ini/fin en segundos. */
function programar(json) {
  try {
    const d = JSON.parse(json), ahora = Date.now();
    const ini = d.ini * 1000, fin = d.fin * 1000;
    if (fin <= ahora) return "Ese programa ya ha terminado";
    if (fin - ini > MAXIMO) return "Solo se pueden grabar programas de hasta 4 horas";
    for (const g of lista) {
      if (!["programada", "grabando"].includes(g.estado)) continue;
      if (g.id === d.id) return "Ese programa ya se va a grabar";
      if (ini - ANTES < g.fin + DESPUES && fin + DESPUES > g.ini - ANTES)
        return `A esa hora ya se graba «${g.titulo}» (la cuenta solo admite una conexión)`;
    }
    lista.push({ ...d, ini, fin, estado: "programada", bytes: 0,
      archivo: path.join(carpeta(), `${(d.titulo || d.id).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80)} (${d.id}).ts`) });
    guardar();
    revisar();
    return "";
  } catch (e) { return "No se pudo programar la grabación"; }
}

/** Para la web: la lista con el tamaño de cada archivo al día. */
function grabaciones() {
  return JSON.stringify(lista.map(g => ({ ...g, bytes: fs.existsSync(g.archivo) ? fs.statSync(g.archivo).size : 0 })));
}

function borrar(id) {
  const g = buscar(id);
  if (!g) return;
  if (enMarcha && enMarcha.id === id) parar("borrada");
  try { fs.unlinkSync(g.archivo); } catch (e) { /* no había */ }
  lista = lista.filter(x => x.id !== id); guardar();
}

/** Cada 20 s: ¿toca empezar alguna? (y lo que se pasó con la app cerrada, como fallo). */
function revisar() {
  const ahora = Date.now();
  let cambio = false;
  for (const g of lista) {
    if (g.estado !== "programada") continue;
    if (g.fin + DESPUES <= ahora) { Object.assign(g, { estado: "fallo", motivo: "La app estaba cerrada a esa hora" }); cambio = true; continue; }
    if (!enMarcha && ahora >= g.ini - ANTES) grabar(g);
  }
  if (cambio) guardar();
}

/** Al abrir la app: lo que se quedó grabando al cerrarla, "cortada". */
function empezar() {
  for (const g of lista) if (g.estado === "grabando") Object.assign(g, { estado: "cortada", motivo: "Se cerró la app" });
  guardar();
  revisar();
  setInterval(revisar, 20_000);
}

async function grabar(g) {
  const fin = g.fin + DESPUES;
  const yo = { id: g.id, ctrl: null, parado: null, fin };
  enMarcha = yo;
  Object.assign(g, { estado: "grabando", motivo: "" }); guardar();
  pausarDescargas(true);
  marcarViendo(g, true);
  registro.apuntar(`Grabando «${g.titulo}» en ${g.canal}`);
  avisar("Grabando", `«${g.titulo}» en ${g.canal}. Acabará a las ${new Date(fin).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}.`);
  const corte = setTimeout(() => parar("hora"), Math.max(0, fin - Date.now()));
  const espacio = setInterval(() => { if (espacioLibre() < MINIMO_LIBRE) parar("sin espacio"); }, 30_000);
  const salida = fs.createWriteStream(g.archivo, { flags: "a" });
  let reintentos = 0, url = 0;
  while (!yo.parado && Date.now() < fin) {
    yo.ctrl = new AbortController();
    try {
      const r = await net.fetch(g.urls[url], { headers: { "user-agent": AGENTE }, signal: yo.ctrl.signal });
      if (!r.ok) throw new Error("El servidor contestó " + r.status);
      for await (const trozo of r.body) {
        if (!salida.write(trozo)) await new Promise(ok => salida.once("drain", ok));
        reintentos = 0;
      }
      throw new Error("La emisión se ha cortado");
    } catch (e) {
      if (yo.parado) break;
      reintentos++;
      registro.apuntar(`Grabación: ${e.message} (reintento ${reintentos})`);
      if (reintentos > 6) { yo.parado = "fallo"; break; }
      if (reintentos > 2 && g.urls.length > 1) url = (url + 1) % g.urls.length;     // probar otra dirección
      await new Promise(ok => setTimeout(ok, Math.min(30_000, 2000 * reintentos)));
    }
  }
  clearTimeout(corte); clearInterval(espacio);
  await new Promise(ok => salida.end(ok));
  const motivo = yo.parado || "hora";
  const estado = motivo === "hora" ? "lista" : motivo === "sin espacio" ? "sin espacio" : motivo === "fallo" ? "fallo" : "cortada";
  if (buscar(g.id)) {
    Object.assign(g, { estado, motivo: { hora: "", "sin espacio": "Quedaba poco espacio libre", fallo: "La emisión no se pudo recuperar",
      video: "Se paró para ver otra cosa con la cuenta", parada: "La paraste tú", borrada: "" }[motivo] ?? motivo });
    guardar();
    avisar(estado === "lista" ? "Grabación terminada" : "Grabación parada", `«${g.titulo}»${g.motivo ? " · " + g.motivo : ""}`);
  }
  enMarcha = null;
  marcarViendo(g, false);
  pausarDescargas(false);
  registro.apuntar(`Grabación «${g.titulo}»: ${estado}`);
  setTimeout(revisar, 1000);
}

/** Parar la grabación en curso (motivo: parada | video | borrada | hora | sin espacio). */
function parar(motivo = "parada") {
  if (!enMarcha) return;
  enMarcha.parado = motivo;
  if (enMarcha.ctrl) enMarcha.ctrl.abort();
}

const grabando = () => !!enMarcha;
const pendientes = () => lista.some(g => g.estado === "programada" || g.estado === "grabando");

module.exports = { configurar, empezar, programar, grabaciones, borrar, parar, espacioLibre, grabando, pendientes };

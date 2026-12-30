/* =============================================================================
   nativo/receptor.js — El ordenador como "tele" de casa (como ReceptorService.java):
     · se anuncia en la Wi‑Fi (_tvsp._tcp, con rol=pc) para que los móviles lo vean;
     · el móvil puede usarlo de mando (/mando), mandarle un vídeo (/ver) o su lista (/lista);
     · los demás aparatos le dicen qué se ve en cada uno (/viendo), como a la tele: así se sabe si la cuenta
       está en uso, y cuándo deja de estarlo, también con la tele apagada (viendo.js).
   Todo eso solo lo pueden hacer los aparatos conectados con este (una vez, con un número) y va cifrado: hogar.js y puerta.js.
   A la vista de cualquiera de la red solo queda:
     · /hola: cómo se llama este ordenador y que tiene Telón;
     · /enlazar y /sesion: conectar otro aparato y empezar a hablar;
     · la página para mandar la lista desde el navegador de un móvil sin Telón (/, web/subir.html): lo que manda va cifrado con la clave del QR.
   No hace de "punto de encuentro" para sincronizar los perfiles: eso sigue siendo cosa de la caja de la
   tele, para que haya uno solo en casa.
   También busca las teles de casa (Nativo.buscarTeles) para mandarles vídeos y sincronizar.
   ============================================================================= */
const http = require("http");
const dgram = require("dgram");
const os = require("os");
const fs = require("fs");
const { Bonjour } = require("bonjour-service");
const web = require("./web");
const registro = require("./registro");
const red = require("./red");
const viendo = require("./viendo");
const cifra = require("./cifra");
const hogar = require("./hogar");
const puerta = require("./puerta");
const path = require("path");

const PUERTO = 8738;
let servidor = null, bonjour = null, puerto = PUERTO;
let pendiente = "", listaPendiente = "";
let ordenAlReproductor = () => false, mostrar = () => {};

function configurar(o) { ordenAlReproductor = o.ordenAlReproductor || ordenAlReproductor; mostrar = o.mostrar || mostrar; }

const privada = ip => /^(10|172\.(1[6-9]|2\d|3[01])|192\.168|169\.254|127)\./.test(ip || "");

/**
 * ¿Quién lo pide? Cualquier página web abierta en un navegador de casa podría intentar mandar órdenes aquí:
 * el navegador dice de qué página sale (Origin) y solo se aceptan las de la app y las de la red de casa.
 */
function origenValido(o) {
  if (!o || o.startsWith("tvsp://") || o === "https://appassets.androidplatform.net") return true;
  try { const h = new URL(o).hostname; return privada(h) || h === "localhost"; } catch (e) { return false; }
}

/** ¿Nos llaman por nuestra dirección? Una página de internet puede hacer que su nombre apunte a este ordenador y saltarse lo de arriba. */
const sitioValido = s => !s || /^(\d{1,3}(\.\d{1,3}){3}|localhost|\[[0-9a-f:.%]+\]|[a-z0-9-]+\.local)(:\d+)?$/i.test(s);

/**
 * Dirección del ordenador en la red de casa (para el QR de «mandar la lista desde el móvil»).
 * Con máquinas virtuales, WSL, Docker o una VPN hay varias: la buena es la que usa para salir a internet
 * (mirarSalida) y, si no se sabe, la de una tarjeta de verdad antes que la de una virtual.
 */
const VIRTUAL = /virtual|vbox|vmware|vmnet|vethernet|hyper-?v|wsl|docker|podman|^br-|^veth|virbr|^tun|^tap|^wg|zerotier|tailscale|vpn/i;
let ipSalida = "";
function mirarSalida() {
  try {
    const s = dgram.createSocket("udp4");
    s.on("error", () => { try { s.close(); } catch (e) { /* ya cerrado */ } });
    s.connect(53, "1.1.1.1", () => { try { ipSalida = s.address().address; s.close(); } catch (e) { /* sin red */ } });      // (UDP: no manda nada, solo elige la tarjeta)
  } catch (e) { /* sin red */ }
}
function elegirIp(redes, salida = "") {
  const todas = Object.entries(redes).flatMap(([nombre, l]) => (l || []).map(a => ({ ...a, nombre })))
    .filter(a => a.family === "IPv4" && !a.internal && privada(a.address) && !a.address.startsWith("169."));
  const reales = todas.filter(a => !VIRTUAL.test(a.nombre));
  return (reales.find(a => a.address === salida) || reales[0] || todas.find(a => a.address === salida) || todas[0] || { address: "" }).address;
}
function miDireccion() {
  mirarSalida();                                             // para la próxima, por si se ha cambiado de red
  const ip = elegirIp(os.networkInterfaces(), ipSalida);
  return ip ? `http://${ip}:${puerto}/` : "";
}

function leerCuerpo(pet, limite = red.MAXIMO_LISTA) {
  return new Promise((ok, mal) => {
    const trozos = []; let total = 0;
    pet.on("data", t => { total += t.length; if (total > limite) { mal(new Error("demasiado grande")); pet.destroy(); } else trozos.push(t); });
    pet.on("end", () => ok(Buffer.concat(trozos)));
    pet.on("error", mal);
  });
}

function responder(res, codigo, cuerpo, tipo = "application/json") {
  res.writeHead(codigo, { "content-type": tipo + "; charset=utf-8", "access-control-allow-origin": res.origen || "*",
    "access-control-allow-headers": "content-type, x-nombre", "access-control-allow-private-network": "true", "access-control-allow-methods": "GET, POST, OPTIONS" });
  res.end(cuerpo);
}

/** Teclas del mando del móvil para la ventana de la app (si no hay vídeo abierto). */
const TECLAS = { arriba: "Up", abajo: "Down", izq: "Left", der: "Right", ok: "Enter", atras: "Escape" };
/** Lo que solo tiene sentido con un vídeo abierto: se contesta al móvil por qué no hace nada. */
const SOLO_CON_VIDEO = /^(play|canal[+-]|vol[+-]|silencio|anterior|atras10|adelante10|num:\d)$/;

function teclaEnVentana(o) {
  if (SOLO_CON_VIDEO.test(o)) return "Eso funciona con un vídeo abierto en el ordenador";
  let v = web.ventana();
  if (!v || !v.isVisible() || v.isMinimized()) { mostrar(); v = web.ventana(); if (!v) return true; }       // guardada junto al reloj: primero, que se vea
  if (o === "menu-ok") { web.llamar("alPulsarMenu"); return true; }
  const k = TECLAS[o];
  if (!k) return false;
  if (!v.isFocused()) v.webContents.focus();                      // sin esto, las flechas no mueven nada si se está en otro programa
  v.webContents.sendInputEvent({ type: "keyDown", keyCode: k });
  if (k === "Enter") v.webContents.sendInputEvent({ type: "char", keyCode: "\r" });        // (lo que pulsa un botón en Chrome es esto)
  v.webContents.sendInputEvent({ type: "keyUp", keyCode: k });
  return true;
}

/** Lo que pide un aparato conectado (ya descifrado, ver puerta.js), o la propia app (quien: null) → { codigo, cuerpo } */
async function hacer({ metodo, ruta, cuerpo, quien }) {
  const u = new URL(ruta, "http://x"), post = metodo === "POST", datos = () => JSON.parse(cuerpo.toString("utf8") || "{}"), si = o => ({ codigo: 200, cuerpo: JSON.stringify(o) }), mal = (codigo, error) => ({ codigo, cuerpo: JSON.stringify(error ? { error } : {}) });
  try {
    if (u.pathname === "/viendo") {
      if (!post) return si(viendo.lista());
      const d = datos(), id = quien ? quien.id : hogar.id(), n = quien ? quien.nombre : hogar.nombre();
      if ("que" in d) viendo.poner(id, n, d.que, !!d.latido);
      if ("partido" in d) viendo.partido(id, n, +d.partido || 0);
      return si({ ok: true });
    }
    if (post && u.pathname === "/mando") {
      const d = datos();
      if (d.texto != null) { mostrar(); web.llamar("alEscribirDesdeMando", String(d.texto)); return si({ ok: true }); }
      const ok = ordenAlReproductor(d.o || "") || teclaEnVentana(d.o || "");
      return ok ? si(typeof ok === "string" ? { ok: true, nota: ok } : { ok }) : { codigo: 400, cuerpo: '{"ok":false}' };
    }
    if (post && u.pathname === "/ver") {
      const d = datos();
      if (!d.clave) return mal(400);
      pendiente = JSON.stringify({ clave: d.clave, inicio: d.inicio || 0 });
      mostrar(); web.ejecutar("window.revisarPendiente && revisarPendiente()");
      return si({ ok: true });
    }
    // La lista: una dirección, o un archivo en trozos (/lista?i=0&de=3&nombre=…)
    if (post && u.pathname === "/lista") {
      const q = u.searchParams;
      if (!q.has("i")) return ponerLista(datos(), quien?.nombre || "");
      const i = +q.get("i"), de = +q.get("de"), k = quien?.id || "";
      if (i === 0) subiendo = { k, trozos: [], total: 0 };
      if (!subiendo || subiendo.k !== k || subiendo.trozos.length !== i || (subiendo.total += cuerpo.length) > red.MAXIMO_LISTA) { subiendo = null; return mal(409, "Hay que mandarla otra vez"); }
      subiendo.trozos.push(cuerpo);
      if (i + 1 < de) return si({ ok: true });
      const todo = Buffer.concat(subiendo.trozos); subiendo = null;
      return ponerLista({ nombre: q.get("nombre") || "lista.m3u" }, quien?.nombre || "", todo);
    }
    return mal(404);
  } catch (e) { return mal(400, e.message); }
}
let subiendo = null;                // un archivo que está llegando en trozos

/** Ha llegado una lista: { url } o { nombre } con su contenido. deQuien: quién la manda (la app pregunta antes de cambiar la que ya hay); vacío, con la clave del QR: no se pregunta. */
function ponerLista(d, deQuien, contenido = null) {
  if (d.url) {
    if (!/^https?:\/\//i.test(d.url)) return { codigo: 400, cuerpo: '{"error":"La dirección tiene que empezar por http"}' };
    listaPendiente = JSON.stringify({ tipo: "url", url: d.url, deQuien });
  } else {
    if (!contenido || contenido.length < 10 || !contenido.subarray(0, 4096).toString("utf8").includes("#EXT")) return { codigo: 400, cuerpo: '{"error":"Ese archivo no es una lista M3U"}' };
    fs.writeFileSync(red.archivoLista(), contenido, { mode: 0o600 });
    listaPendiente = JSON.stringify({ tipo: "archivo", nombre: String(d.nombre || "lista.m3u").slice(0, 120), deQuien });
  }
  mostrar(); web.ejecutar("window.revisarPendiente && revisarPendiente()");
  return { codigo: 200, cuerpo: '{"ok":true}' };
}

/** La clave del QR de «mandar la lista»: vale una vez y, mientras no se use, es siempre la misma. Con diez intentos malos, se cambia. */
let corta = "", malas = 0;
const codigoLista = () => corta || (malas = 0, corta = cifra.claveCorta());

async function atender(pet, res) {
  const ruta = pet.url.split("?")[0], post = pet.method === "POST";
  if (!origenValido(pet.headers.origin) || !sitioValido(pet.headers.host)) { res.origen = "null"; return responder(res, 403, "{}"); }
  if (pet.headers.origin) res.origen = pet.headers.origin;
  try {
    if (pet.method === "OPTIONS") return responder(res, 204, "");
    if (ruta === "/hola") return responder(res, 200, JSON.stringify({ nombre: hogar.nombre(), rol: "pc", id: hogar.id() }));
    if (post && (ruta === "/enlazar" || ruta === "/sesion")) { const r = puerta[ruta.slice(1)](JSON.parse(await leerCuerpo(pet, 20_000))); return responder(res, r.codigo, r.cuerpo); }
    if (post && ruta === "/c") {
      const r = await puerta.atender(new URL(pet.url, "http://x").searchParams.get("s"), await leerCuerpo(pet, 24_000_000), hacer);
      return r ? responder(res, 200, r, "application/octet-stream") : responder(res, 440, "{}");
    }
    if (pet.method === "GET" && (ruta === "/" || ruta.startsWith("/subir"))) return responder(res, 200, paginaSubir().replaceAll("__NOMBRE__", hogar.nombre()), "text/html");
    if (post && ruta === "/lista") {
      const b = await leerCuerpo(pet); let x;
      try { if (!corta) throw new Error("gastada"); x = cifra.separar(cifra.abrirLista(corta, b)); } catch (e) { if (++malas >= 10) corta = ""; return responder(res, 401, "{}"); }
      const r = ponerLista(x.cabecera, "", x.cuerpo); if (r.codigo === 200) corta = "";
      return responder(res, r.codigo, r.cuerpo);
    }
    responder(res, 404, "{}");
  } catch (e) { responder(res, 400, JSON.stringify({ error: e.message })); }
}
const paginaSubir = () => fs.readFileSync(path.join(__dirname, "..", "web", "subir.html"), "utf8");

/** Lo que la app pide a otro aparato de casa (o a sí misma): { codigo, texto } */
async function pedir(base, ruta, cuerpo = null, ms = 5000) {
  if (new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${puerto}$`).test(base)) { const r = await hacer({ metodo: cuerpo == null ? "GET" : "POST", ruta, cuerpo: Buffer.from(cuerpo || ""), quien: null }); return { codigo: r.codigo, texto: r.cuerpo }; }
  return hogar.pedir(base, ruta, cuerpo, ms);
}
/** Qué se ve en los aparatos de casa, según «base» (viendo.js), o null si no contesta o no están conectados. */
const viendoEnCasa = base => pedir(base, "/viendo", null, 2000).then(r => (r.codigo === 200 ? JSON.parse(r.texto) : null)).catch(() => null);
/** Una petición por la red de casa (para hogar.js), sin pasar por ningún proxy. */
const traer = (url, { metodo = "GET", cuerpo = null, ms = 5000 } = {}) => new Promise((ok, mal) => {
  const p = http.request(url, { method: metodo, headers: cuerpo ? { "content-type": "application/octet-stream", "content-length": cuerpo.length } : {} }, r => {
    const l = []; let n = 0;
    r.on("data", t => { n += t.length; if (n > 24_000_000) p.destroy(new Error("demasiado grande")); else l.push(t); }); r.on("end", () => ok({ codigo: r.statusCode, cuerpo: Buffer.concat(l) })); r.on("error", mal);
  });
  p.setTimeout(ms, () => p.destroy(new Error("no responde"))); p.on("error", mal); p.end(cuerpo || undefined);
});

// (el aviso de error es obligatorio: sin él, un fallo de red al anunciarse cerraba la app entera)
const nuevoBonjour = () => new Bonjour(undefined, e => registro.apuntar("Wi‑Fi (Bonjour): " + (e && e.message)));

function empezar() {
  mirarSalida();
  servidor = http.createServer(atender);
  servidor.on("error", e => {
    if (e.code === "EADDRINUSE" && puerto < PUERTO + 5) { puerto++; servidor.listen(puerto); }
    else registro.apuntar("Receptor: " + e.message);
  });
  servidor.on("listening", () => {
    registro.apuntar(`Receptor en el puerto ${puerto}`);
    anunciar();
  });
  servidor.listen(puerto);
}
let anuncio = null;
/** Se dice en la Wi‑Fi que aquí hay un Telón (y otra vez, si se le cambia el nombre). */
function anunciar() {
  try {
    if (!bonjour) bonjour = nuevoBonjour();
    if (anuncio) { const viejo = anuncio; anuncio = null; viejo.stop(() => anunciar()); return; }
    const s = anuncio = bonjour.publish({ name: hogar.nombre(), type: "tvsp", port: puerto, txt: { rol: "pc", id: hogar.id() }, probe: false });
    s.on("error", e => registro.apuntar("Anuncio en la Wi‑Fi: " + e.message));
  } catch (e) { registro.apuntar("No se pudo anunciar en la Wi‑Fi: " + e.message); }
}

/** Llamar al puerto de Telón en las 254 direcciones de la red de casa y preguntar quién es (/hola). Hay routers y repetidores que no dejan
 *  pasar los anuncios de la Wi‑Fi, y el cortafuegos de Windows a veces no deja entrar las respuestas: así no hacen falta. */
async function barrer(ip = elegirIp(os.networkInterfaces(), ipSalida), base = ip.slice(0, ip.lastIndexOf(".") + 1)) {
  if (!base) return [];
  const net = require("net"), mias = new Set(Object.values(os.networkInterfaces()).flat().map(a => a && a.address)), abiertas = [];
  const llamar = d => new Promise(ok => { const s = net.connect({ host: d, port: PUERTO }), fin = b => { if (b) abiertas.push(d); s.destroy(); ok(); }; s.setTimeout(700); s.on("connect", () => fin(true)); s.on("timeout", () => fin()); s.on("error", () => fin()); });
  for (let n = 1; n < 255; n += 64) await Promise.all(Array.from({ length: Math.min(64, 255 - n) }, (_, k) => base + (n + k)).filter(d => !mias.has(d)).map(llamar));
  const quien = await Promise.all(abiertas.map(d => red.obtener(`http://${d}:${PUERTO}/hola`, { espera: 2500 }).then(r => ({ d, ...JSON.parse(r.texto) })).catch(() => null)));
  return quien.filter(q => q && q.nombre).map(q => ({ nombre: q.nombre, ip: q.d, puerto: PUERTO, ...(q.id ? { id: q.id } : {}), ...(q.rol === "pc" ? { pc: true } : {}) }));
}

/** Nativo.buscarTeles() → window.alEncontrarTeles([…]): las teles y los ordenadores con la app: { nombre, ip, puerto, id, pc }. (A las teles sin Telón se transmite desde el móvil.) */
function buscarTeles() {
  const b = bonjour || (bonjour = nuevoBonjour());
  const vistas = new Map(), mias = new Set(Object.values(os.networkInterfaces()).flat().map(a => a && a.address));
  const busqueda = b.find({ type: "tvsp" }, s => {
    // La dirección desde la que contesta es la buena (una caja con varias redes anuncia también otras que no se alcanzan)
    const v4 = (s.addresses || []).filter(a => /^\d+\.\d+\.\d+\.\d+$/.test(a)), r = s.referer?.address;
    const ip = r && v4.includes(r) ? r : v4.find(privada) || v4[0] || r;
    if (!ip || mias.has(ip)) return;                         // este mismo ordenador, no
    vistas.set(ip, { nombre: s.name, ip, puerto: s.port, ...(s.txt && s.txt.id ? { id: s.txt.id } : {}), ...(s.txt && s.txt.rol === "pc" ? { pc: true } : {}) });
  });
  const llamando = barrer().catch(() => []);
  setTimeout(async () => {
    try { busqueda.stop(); } catch (e) { /* ya parada */ }
    for (const t of await llamando) if (!vistas.has(t.ip)) vistas.set(t.ip, t);
    web.llamar("alEncontrarTeles", [...vistas.values()].filter(t => t.id !== hogar.id()));
  }, 3500);
}

function cerrar() { try { bonjour && bonjour.unpublishAll(() => bonjour.destroy()); } catch (e) { /* da igual */ } try { servidor && servidor.close(); } catch (e) { /* da igual */ } }

/** Abrir un canal como si lo hubiera mandado un móvil (al pulsar un aviso). */
const ponerPendiente = clave => { pendiente = JSON.stringify({ clave, inicio: 0 }); };
const tomarPendiente = () => { const p = pendiente; pendiente = ""; return p; };
const tomarListaPendiente = () => { const l = listaPendiente; listaPendiente = ""; return l; };

module.exports = { barrer, elegirIp, puerto: () => puerto, configurar, empezar, cerrar, buscarTeles, miDireccion, anunciar, pedir, viendoEnCasa, traer, hacer, codigoLista, ponerPendiente, tomarPendiente, tomarListaPendiente };

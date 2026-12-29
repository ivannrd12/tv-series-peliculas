/* =============================================================================
   nativo/receptor.js — El ordenador como "tele" de casa (como ReceptorService.java):
     · se anuncia en la Wi‑Fi (_tvsp._tcp, con rol=pc) para que los móviles lo vean;
     · el móvil puede usarlo de mando (/mando), mandarle un vídeo (/ver) o su lista (/lista);
     · página para mandarle la lista desde el navegador de cualquier móvil (/).
     · los demás aparatos le dicen qué se ve en cada uno (/viendo), como a la tele: así se sabe si la cuenta
       está en uso, y cuándo deja de estarlo, también con la tele apagada (viendo.js).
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
const dlna = require("./dlna");
const viendo = require("./viendo");
const permisos = require("./permisos");

const PUERTO = 8738;
let servidor = null, bonjour = null, puerto = PUERTO;
let pendiente = "", listaPendiente = "";
let ordenAlReproductor = () => false, mostrar = () => {};

const nombre = () => `Ordenador ${os.hostname()}`.slice(0, 60);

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

async function atender(pet, res) {
  const ruta = pet.url.split("?")[0];
  if (!origenValido(pet.headers.origin) || !sitioValido(pet.headers.host)) { res.origen = "null"; return responder(res, 403, "{}"); }
  if (pet.headers.origin) res.origen = pet.headers.origin;
  try {
    if (pet.method === "OPTIONS") return responder(res, 204, "");
    // ¿Lo pide un aparato que puede usar este ordenador? (permisos.js)
    const conCodigo = ruta === "/lista" && permisos.gastar(new URL(pet.url, "http://x").searchParams.get("c"));
    if (pet.method === "POST" && /^\/(mando|ver|lista)$/.test(ruta) && !conCodigo) {
      const p = permisos.mirar(pet);
      if (p !== "si") { pet.resume(); return responder(res, p === "no" ? 403 : 401, JSON.stringify({ permiso: p })); }
    }
    // Que la cuenta está en uso lo puede decir y saber cualquiera de casa (hace falta para no cortarse unos a otros); qué se ve, solo los que tienen permiso
    if (ruta === "/viendo") {
      if (pet.method !== "POST") return responder(res, 200, JSON.stringify(permisos.sabe(pet) ? viendo.lista() : viendo.lista().map(v => (v.que ? { ...v, que: "un vídeo" } : v))));
      const d = JSON.parse(await leerCuerpo(pet, 100_000));
      viendo.poner(d.aparato, d.que, !!d.latido);
      if ("partido" in d) viendo.partido(d.aparato, +d.partido || 0);
      return responder(res, 200, '{"ok":true}');
    }
    if (ruta === "/hola") return responder(res, 200, JSON.stringify({ nombre: nombre(), rol: "pc" }));
    if (pet.method === "GET" && (ruta === "/" || ruta.startsWith("/subir"))) return responder(res, 200, PAGINA_SUBIR.replace("__NOMBRE__", nombre().replace(/</g, "")), "text/html");
    if (pet.method === "POST" && ruta === "/mando") {
      const d = JSON.parse(await leerCuerpo(pet, 100_000));
      if (d.texto != null) { mostrar(); web.llamar("alEscribirDesdeMando", String(d.texto)); return responder(res, 200, '{"ok":true}'); }
      const ok = ordenAlReproductor(d.o || "") || teclaEnVentana(d.o || "");
      return responder(res, ok ? 200 : 400, JSON.stringify(typeof ok === "string" ? { ok: true, nota: ok } : { ok }));
    }
    if (pet.method === "POST" && ruta === "/ver") {
      const d = JSON.parse(await leerCuerpo(pet, 100_000));
      if (!d.clave) return responder(res, 400, "{}");
      pendiente = JSON.stringify({ clave: d.clave, inicio: d.inicio || 0 });
      responder(res, 200, '{"ok":true}');
      mostrar(); web.ejecutar("window.revisarPendiente && revisarPendiente()");
      return;
    }
    if (pet.method === "POST" && ruta === "/lista") {
      const cuerpo = await leerCuerpo(pet), deQuien = conCodigo ? "" : permisos.quien(pet).nombre;      // (con el código del QR no se pregunta; si no, y ya hay otra lista, la app pregunta antes de cambiarla)
      if ((pet.headers["content-type"] || "").startsWith("application/json")) {
        const url = JSON.parse(cuerpo).url;
        if (!/^https?:\/\//i.test(url || "")) return responder(res, 400, '{"error":"La dirección tiene que empezar por http"}');
        listaPendiente = JSON.stringify({ tipo: "url", url, deQuien });
      } else {
        if (cuerpo.length < 10 || !cuerpo.subarray(0, 4096).toString("utf8").includes("#EXT")) return responder(res, 400, '{"error":"Ese archivo no es una lista M3U"}');
        fs.writeFileSync(red.archivoLista(), cuerpo, { mode: 0o600 });
        listaPendiente = JSON.stringify({ tipo: "archivo", nombre: decodeURIComponent(pet.headers["x-nombre"] || "lista.m3u"), deQuien });
      }
      responder(res, 200, '{"ok":true}');
      mostrar(); web.ejecutar("window.revisarPendiente && revisarPendiente()");
      return;
    }
    responder(res, 404, "{}");
  } catch (e) { responder(res, 400, JSON.stringify({ error: e.message })); }
}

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
    try {
      bonjour = nuevoBonjour();
      const s = bonjour.publish({ name: nombre(), type: "tvsp", port: puerto, txt: { rol: "pc" }, probe: false });
      s.on("error", e => registro.apuntar("Anuncio en la Wi‑Fi: " + e.message));
    } catch (e) { registro.apuntar("No se pudo anunciar en la Wi‑Fi: " + e.message); }
  });
  servidor.listen(puerto);
}

/** Llamar al puerto de Telón en las 254 direcciones de la red de casa y preguntar quién es (/hola). Hay routers y repetidores que no dejan
 *  pasar los anuncios de la Wi‑Fi, y el cortafuegos de Windows a veces no deja entrar las respuestas: así no hacen falta. */
async function barrer(ip = elegirIp(os.networkInterfaces(), ipSalida), base = ip.slice(0, ip.lastIndexOf(".") + 1)) {
  if (!base) return [];
  const net = require("net"), mias = new Set(Object.values(os.networkInterfaces()).flat().map(a => a && a.address)), abiertas = [];
  const llamar = d => new Promise(ok => { const s = net.connect({ host: d, port: PUERTO }), fin = b => { if (b) abiertas.push(d); s.destroy(); ok(); }; s.setTimeout(700); s.on("connect", () => fin(true)); s.on("timeout", () => fin()); s.on("error", () => fin()); });
  for (let n = 1; n < 255; n += 64) await Promise.all(Array.from({ length: Math.min(64, 255 - n) }, (_, k) => base + (n + k)).filter(d => !mias.has(d)).map(llamar));
  const quien = await Promise.all(abiertas.map(d => red.obtener(`http://${d}:${PUERTO}/hola`, { espera: 2500 }).then(r => ({ d, ...JSON.parse(r.texto) })).catch(() => null)));
  return quien.filter(q => q && q.nombre).map(q => ({ nombre: q.nombre, ip: q.d, puerto: PUERTO, ...(q.rol === "pc" ? { pc: true } : {}) }));
}

/** Nativo.buscarTeles() → window.alEncontrarTeles([…]): las que tienen la app {nombre, ip, puerto, pc} y las DLNA {nombre, ip, dlna}. */
function buscarTeles() {
  const b = bonjour || (bonjour = nuevoBonjour());
  const vistas = new Map(), mias = new Set(Object.values(os.networkInterfaces()).flat().map(a => a && a.address));
  const busqueda = b.find({ type: "tvsp" }, s => {
    // La dirección desde la que contesta es la buena (una caja con varias redes anuncia también otras que no se alcanzan)
    const v4 = (s.addresses || []).filter(a => /^\d+\.\d+\.\d+\.\d+$/.test(a)), r = s.referer?.address;
    const ip = r && v4.includes(r) ? r : v4.find(privada) || v4[0] || r;
    if (!ip || mias.has(ip)) return;                         // este mismo ordenador, no
    vistas.set(ip, { nombre: s.name, ip, puerto: s.port, ...(s.txt && s.txt.rol === "pc" ? { pc: true } : {}) });
  });
  const otras = dlna.buscar(3300).catch(() => []), llamando = barrer().catch(() => []);
  setTimeout(async () => {
    try { busqueda.stop(); } catch (e) { /* ya parada */ }
    for (const t of await llamando) if (!vistas.has(t.ip)) vistas.set(t.ip, t);
    web.llamar("alEncontrarTeles", [...vistas.values(), ...(await otras).filter(t => !mias.has(t.ip))]);
  }, 3500);
}

function cerrar() { try { bonjour && bonjour.unpublishAll(() => bonjour.destroy()); } catch (e) { /* da igual */ } try { servidor && servidor.close(); } catch (e) { /* da igual */ } }

/** Abrir un canal como si lo hubiera mandado un móvil (al pulsar un aviso). */
const ponerPendiente = clave => { pendiente = JSON.stringify({ clave, inicio: 0 }); };
const tomarPendiente = () => { const p = pendiente; pendiente = ""; return p; };
const tomarListaPendiente = () => { const l = listaPendiente; listaPendiente = ""; return l; };

const PAGINA_SUBIR = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mandar la lista</title><style>body{font-family:system-ui,sans-serif;background:#0d0f14;color:#eee;max-width:520px;margin:auto;padding:24px}
h1{font-size:22px}input,button{width:100%;box-sizing:border-box;padding:14px;margin:8px 0;border-radius:10px;border:1px solid #333;background:#1a1d25;color:#eee;font-size:16px}
button{background:#d33b41;color:#fff;border:0;font-weight:600}button:disabled{opacity:.5}#ok{color:#7c7;font-weight:600}#ok.mal{color:#ff9094}</style></head><body>
<h1>Mandar la lista a «__NOMBRE__»</h1>
<p>Pega la dirección de tu lista (M3U) o elige el archivo.</p>
<input id="url" placeholder="http://…/get.php?username=…"><button onclick="url()">Mandar dirección</button>
<input id="f" type="file" accept=".m3u,.m3u8,.txt"><button onclick="archivo()">Mandar archivo</button><p id="ok"></p>
<script>
function decir(t,mal){const e=document.getElementById('ok');e.textContent=t;e.className=mal?'mal':'';e.scrollIntoView({block:'nearest'})}
async function mandar(o){const b=document.querySelectorAll('button');b.forEach(x=>x.disabled=true);decir('Mandando…');
try{let r;for(let i=0;i<40&&(!r||r.status==401);i++){if(r){decir('Acéptalo en el ordenador');await new Promise(k=>setTimeout(k,1500))}r=await fetch('/lista'+location.search,o)}if(r.ok)decir('✓ Mandada. Mira el ordenador.');else{let e={};try{e=await r.json()}catch(x){}decir(e.error||(e.permiso?'En el ordenador no lo han aceptado':'No se pudo mandar'),1)}}
catch(e){decir('El ordenador no responde: ¿estás en la misma Wi‑Fi?',1)}b.forEach(x=>x.disabled=false)}
function url(){const u=document.getElementById('url').value.trim();if(!u)return decir('Pega antes la dirección',1);mandar({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:u})})}
function archivo(){const f=document.getElementById('f').files[0];if(!f)return decir('Elige antes el archivo',1);mandar({method:'POST',headers:{'content-type':'text/plain','x-nombre':encodeURIComponent(f.name)},body:f})}
</script></body></html>`;

module.exports = { barrer, elegirIp, puerto: () => puerto, configurar, empezar, cerrar, buscarTeles, miDireccion, nombre, ponerPendiente, tomarPendiente, tomarListaPendiente };

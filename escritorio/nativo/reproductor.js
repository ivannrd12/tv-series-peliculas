/* =============================================================================
   nativo/reproductor.js — Reproducir con mpv (lo que en Android hace ReproductorActivity).

   mpv abre todo lo que mandan los proveedores IPTV (.ts, HLS, MKV, sonido Dolby…).
   Se maneja por su "IPC" (una tubería con mensajes JSON) y con un input.conf propio
   (mpv-config/input.conf) que convierte las teclas en mensajes para aquí. Los controles
   que se ven encima del vídeo son nuestros: mpv-config/scripts/telon.lua.
     ▲ ▼ / RePág AvPág   cambiar de canal (en pelis y series: saltar 1 minuto)
     0–9                 ir al canal por su número       Retroceso   canal anterior
     I                   «Datos del partido»              Esc         cerrar el panel / salir
     H                   ayuda con todas las teclas       D           «¿Por qué se corta?»
   El resto son las teclas de siempre de mpv (espacio pausa, ◀ ▶ 10 s, F pantalla
   completa, A audio, S subtítulos…). Al cerrar mpv se avisa a la web con
   alSalirDelReproductor (por dónde iba, si terminó, qué canales han fallado).
   ============================================================================= */
const { app, screen } = require("electron");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const web = require("./web");
const registro = require("./registro");
const cuenta = require("./cuenta");
const almacen = require("./almacen");
const diagnostico = require("./diagnostico");
const { AGENTE } = require("./red");
const { FalloPeli, causaDe } = require("./fallopeli");
const conducto = require("./conducto");
const turno = require("./turno");
const hoja = require("./hojapartido");
const { mover } = require("./moverx11");

const WIN = process.platform === "win32";

/** Dónde está mpv: dentro de la app (Windows, y Linux si se incluyó) o el del sistema (Linux). */
function rutaMpv() {
  const dentro = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, ".."), "mpv", WIN ? "mpv.exe" : "mpv");
  if (fs.existsSync(dentro)) return dentro;
  for (const d of (process.env.PATH || "").split(path.delimiter)) {
    const r = path.join(d, WIN ? "mpv.exe" : "mpv");
    if (d && fs.existsSync(r)) return r;
  }
  return null;
}
// (mpv no puede leer dentro del paquete app.asar: esta carpeta va desempaquetada, ver asarUnpack)
const carpetaMpv = () => path.join(__dirname, "..", "mpv-config").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

let proceso = null, tubo = null, buffer = "", sigId = 1;
let estado = null;            // lo que se está viendo (ver abrir())
let cerrandose = false;       // se le ha dicho a mpv que se cierre (tarda un momento)
let porAbrir = null;          // lo que se ha pedido abrir mientras mpv se cerraba
let saliendoDeLaApp = false, alTerminar = [];
let panel = null;             // lo que hay en el panel de la derecha: { tipo: "partido" } (hojapartido.js) o { tipo: "ayuda" | "diagnostico", lineas, desde }
let numero = "", tNumero = null, tAviso = null;
let osd = { w: 1280, h: 720 };
let alFaltarMpv = () => {}, notificar = () => {};
let alAbrirCanal = () => {};  // grabaciones y descargas: ver algo de la cuenta las para
let alCerrarse = () => {}, mostrarApp = () => {};
let mini = null, seguiaMini = 0, completa = true;      // el vídeo en pequeño (ver minimizar): { completa: cómo estaba antes } · cuándo acabó un capítulo estando así · ¿a pantalla completa?
const memoria = almacen.leer("reproductor", { volumen: 100, ayudas: 0 });   // volumen de la última vez y veces que se ha enseñado la ayuda

function configurar(o) {
  alFaltarMpv = o.sinMpv || alFaltarMpv; alAbrirCanal = o.alAbrirCanal || alAbrirCanal;
  alCerrarse = o.alCerrarse || alCerrarse; mostrarApp = o.mostrar || mostrarApp; notificar = o.notificar || notificar;
}

const abierto = () => !!proceso && !cerrandose;

/** Mandar una orden a mpv: mpv("loadfile", url, "replace") */
function mpv(...orden) { mandar(orden); }
function mandar(command) {
  if (!tubo) return;
  try { tubo.write(JSON.stringify({ command, request_id: sigId++ }) + "\n"); } catch (e) { /* mpv cerrándose */ }
}
/** Los controles son nuestros (mpv-config/scripts/telon.lua). Si no contestan, los de serie de mpv. */
let conTelon = false;
const telon = (orden, ...x) => { if (conTelon) mpv("script-message-to", "telon", orden, ...x.map(String)); return conTelon; };
/** Un aviso encima del vídeo ("" lo quita). Hasta que arrancan nuestros controles lo pone mpv, arriba a la izquierda: hay que quitarlo de donde esté. */
let enMpv = false, dicho = { t: "", hasta: 0 };
const texto = (t, ms = 3000) => {
  dicho = { t, hasta: Date.now() + ms };
  if (!telon("aviso", t, ms)) { mpv("show-text", t, ms); enMpv = !!t; } else if (enMpv) { mpv("show-text", "", 1); enMpv = false; }
};

/**
 * Nativo.reproducir(json): {clave, titulo, sub, directo, gratis, urls[], gi, inicio, canales[{c,n,u,gi,a,g}], ahora, ajustes}
 * Si mpv ya está abierto se reutiliza la misma ventana; si se está cerrando, se abre en cuanto acabe.
 */
function abrir(datosJson) {
  if (proceso && cerrandose) { porAbrir = datosJson; return; }
  const d = JSON.parse(cuenta.completar(datosJson));
  if (mini && proceso && estado?.vistoDesde && estado.clave === d.clave) { estado.datos.vez = d.vez; return ampliar(); }        // es lo mismo que se ve en pequeño: a su tamaño, sin volver a abrirlo
  guardarSitio();                                    // si había otra cosa puesta, por dónde iba
  if (estado) soltarFuente(estado);
  const canales = (d.canales || []).filter(c => c.u && c.u.length);
  estado = {
    datos: d, clave: d.clave, titulo: d.titulo + (d.sub ? ", " + d.sub : ""), urls: d.urls || [], intento: 0,
    gratis: !!d.gratis, libre: !!d.libre, directo: !!d.directo, canales, actual: Math.max(0, canales.findIndex(c => c.c === d.clave)),
    previo: -1, pos: 0, dur: 0, terminado: false, bien: new Set(), fallos: new Set(), inicio: d.inicio || 0,
    entrada: null, vistoDesde: 0, recibe: [], necesita: 0, va: -1, dicho: "",        // va: la dirección por la que se ha visto; dicho: lo que cuenta mpv
    gi: d.gi ?? -1, soltado: d.soltado || 0,          // cuál es la emisión gratuita (-1: ninguna) · cuándo dejó de usar la cuenta el último aparato de casa
    fuente: null, ...DE_CERO(),
  };
  quitarPanel();
  if (!estado.urls.length) return;
  usaLaCuenta();
  prepararFuente(estado);                            // (ya: mientras arranca mpv, el servidor va contestando)
  if (proceso) { cargar(); if (mini) ampliar(); else traerDelante(); return; }
  const exe = rutaMpv();
  if (!exe) { alFaltarMpv(); terminar(); return; }
  const tuberia = WIN ? `\\\\.\\pipe\\tvsp-mpv-${process.pid}-${Date.now()}` : path.join(os.tmpdir(), `tvsp-mpv-${process.pid}.sock`);
  try { if (!WIN) fs.unlinkSync(tuberia); } catch (e) { /* no había */ }
  const a = d.ajustes || {};
  const args = [
    `--config-dir=${carpetaMpv()}`,                   // la nuestra (controles, letra y teclas), no la de otro mpv del usuario
    `--input-ipc-server=${tuberia}`, "--idle=yes", "--force-window=immediate", "--keep-open=no", "--ytdl=no",
    `--user-agent=${AGENTE}`, "--osc=no", "--osd-bar=no", "--osd-font=Telon Texto", "--osd-font-size=32", "--osd-border-size=2",
    "--script-opts=osc-idlescreen=no",               // (por si hubiera que usar los controles de serie) sin el logo de mpv mientras se conecta
    "--cache=yes", "--hwdec=auto-safe",
    "--demuxer-max-bytes=200MiB", `--volume=${memoria.volumen}`,
    "--hls-bitrate=max", "--msg-level=all=warn", "--title=Telón",
    "--stream-lavf-o-append=reconnect=0",            // que no se reconecte por su cuenta: de eso se encarga la app (conducto.js), que sabe cuántas veces y cuándo
    ...(a.audio === "orig" ? [] : [`--alang=${idiomas(a.audio || "es")}`]), "--sub-auto=fuzzy",
    ...(a.subs && a.subs !== "no" ? [`--slang=${idiomas(a.subs)}`] : ["--sid=no"]),      // subtítulos: solo si se quieren
  ];
  completa = a.pantallaCompleta !== false;
  if (!d.directo && Date.now() - seguiaMini < 8000) {                                        // el capítulo siguiente de uno que se veía en pequeño: igual
    const s = sitioMini();
    mini = { completa }; completa = false; args.push("--no-border", "--ontop", `--geometry=${s.w}x${s.h}+${s.x}+${s.y}`);
  } else if (completa) args.push("--fs");
  if (process.env.TVSP_MPV_EXTRA) args.push(...process.env.TVSP_MPV_EXTRA.split(" "));     // pruebas: sin imagen ni sonido
  registro.apuntar(`Abriendo mpv: ${estado.titulo}`);
  const p = proceso = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: false });
  const nacio = Date.now();
  cerrandose = false;
  // Lo que va mal: hasta mpv 0.40 lo escribe por la salida de errores; desde la 0.41 (la que lleva Windows), por la normal
  for (const s of [p.stdout, p.stderr]) s.on("data", t => { const l = cuenta.ocultar(String(t).trim()); if (l) registro.apuntar("mpv: " + l.slice(0, 300)); if (estado) estado.dicho = (estado.dicho + l + "\n").slice(-3000); });
  p.on("error", e => { if (p !== proceso) return; registro.apuntar("No se pudo abrir mpv: " + e.message); alFaltarMpv(); terminar(); });
  p.on("exit", codigo => {
    if (p !== proceso) return;
    if (codigo && Date.now() - nacio < 5000 && !cerrandose) {
      registro.apuntar(`mpv se cerró nada más abrirse (código ${codigo})`);
      notificar("No se ha podido abrir el vídeo", "El reproductor se ha cerrado solo. Mira Ajustes → Diagnóstico de reproducción.");
    }
    terminar();
  });
  conectar(p, tuberia, 0);
}

/** ¿Lo que se abre ahora gasta la conexión de la cuenta? (la emisión gratuita, otras fuentes y los archivos del disco, no) */
const conLaCuenta = e => !(e.gratis && e.gi < 0) && e.intento !== e.gi && /^https?:/.test(e.urls[e.intento] || "");
/** Ver algo de la cuenta: la grabación en curso se para y las descargas esperan. */
function usaLaCuenta() { if (estado && conLaCuenta(estado)) alAbrirCanal(); }

/** Cuánto se guarda para retroceder en directo (Ajustes): va en memoria, así que nunca más de un cuarto de la que hay. */
function bytesParaRetroceder() {
  const a = estado.datos.ajustes || {};
  if (!estado.directo) return 50 * 1048576;
  if (a.retroceso === false) return 0;
  return Math.min((a.minutos || 10) * 60 * 1_000_000, Math.floor(os.totalmem() / 4));
}

/** Al poner otra cosa con el vídeo abierto: que su ventana no se quede detrás. */
function traerDelante() {
  mpv("set_property", "window-minimized", false);
  mpv("set_property", "ontop", true);
  setTimeout(() => mpv("set_property", "ontop", false), 300);
}

/**
 * Seguir viéndolo en pequeño, en una esquina y siempre encima, mientras se usa la app. Es la misma ventana de mpv: ni se corta ni se toca la conexión.
 * Al abrir otra cosa se vuelve al tamaño de antes, y lo que se veía se cierra primero, como al cambiar de canal.
 */
function sitioMini() {
  const v = web.ventana(), p = v ? screen.getDisplayMatching(v.getBounds()) : screen.getPrimaryDisplay(), a = p.workArea, w = Math.max(320, Math.min(520, a.width * 0.27)), h = w * 9 / 16;
  return enPixeles(p, { x: a.x + a.width - w - 24, y: a.y + a.height - h - 24, w, h, x0: p.bounds.x, y0: p.bounds.y });
}
/** (mpv cuenta en píxeles de verdad, y Electron en los suyos, que en una pantalla ampliada son más grandes) */
const enPixeles = (p, r) => Object.fromEntries(Object.entries(r).map(([k, n]) => [k, Math.round(n * p.scaleFactor)]));
let vezSitio = 0;                                          // (cambia con cada sitio nuevo y al ponerlo a pantalla completa: lo que quedara a medias ya no vale)
async function colocar(s, luegoCompleta = false) {
  const vez = ++vezSitio, p = proceso, vale = () => vez === vezSitio && p === proceso, espera = ms => new Promise(ok => setTimeout(ok, ms));
  mpv("set_property", "geometry", WIN ? `${s.w}x${s.h}+${s.x}+${s.y}` : `${s.w}x${s.h}`);
  if (!WIN) for (const ms of luegoCompleta ? [80] : [80, 400]) {                              // (en Linux el gestor de ventanas puede tardar un poco en hacer caso)
    await espera(ms);
    // (alguna vez mpv se salta el cambio de tamaño: se mira el que tiene y se le pide otra vez, con un píxel de diferencia porque lo mismo dos veces no lo atiende)
    if (ms === 400 && vale() && !completa && Math.abs(osd.w - s.w) > 16) { mpv("set_property", "geometry", `${s.w + 1}x${s.h}`); await espera(150); }
    if (!vale()) return;
    await mover(p.pid, s.x, s.y, vale);
    // (justo mientras se movía se ha puesto a pantalla completa: a la esquina de su pantalla. Con un gestor de ventanas no hace falta, pero tampoco estorba)
    await espera(60); if (completa && !vale() && p === proceso && !mini) { await mover(p.pid, s.x0, s.y0, () => completa); return; }
  }
  if (luegoCompleta && vale()) mpv("set_property", "fullscreen", true);
}
function minimizar() {
  if (!estado || !abierto() || mini) return;
  mini = { completa };
  quitarPanel(); if (dicho?.t?.startsWith("Pulsa H")) texto("", 1);
  mpv("set_property", "fullscreen", false); mpv("set_property", "window-maximized", false); mpv("set_property", "border", false); mpv("set_property", "ontop", true);
  colocar(sitioMini());
  telon("mini", "si");
  mostrarApp();
}
function ampliar() {
  if (!mini) return;
  const antes = mini, v = web.ventana(), p = v ? screen.getDisplayMatching(v.getBounds()) : screen.getPrimaryDisplay(), a = p.workArea, w = a.width * 0.7, h = a.height * 0.7;
  mini = null;
  telon("mini", "no");
  mpv("set_property", "border", true); mpv("set_property", "ontop", false);
  colocar(enPixeles(p, { x: a.x + (a.width - w) / 2, y: a.y + (a.height - h) / 2, w, h, x0: p.bounds.x, y0: p.bounds.y }), antes.completa);     // (primero, una ventana normal: es lo que queda al salir de pantalla completa)
  traerDelante();
}

/** "es" → "spa,es,esp,es-ES" (mpv elige la primera pista que coincida). */
function idiomas(c) {
  const m = { es: "spa,es,esp,es-ES,cas", en: "eng,en", ca: "cat,ca", fr: "fra,fre,fr", de: "deu,ger,de", it: "ita,it", pt: "por,pt" };
  return m[c] || c;
}

const OBSERVAR = ["time-pos", "duration", "volume", "osd-dimensions", "cache-speed", "video-bitrate", "paused-for-cache", "track-list", "fullscreen"];

function conectar(p, tuberia, intento) {
  const s = net.connect(tuberia);
  s.setEncoding("utf8");                                   // (sin esto, una ñ partida entre dos trozos se rompía)
  s.on("connect", () => {
    if (p !== proceso) return s.destroy();
    tubo = s; buffer = "";
    if (cerrandose) { mpv("quit"); return; }                // se cerró antes de llegar a abrirse
    for (const [i, n] of OBSERVAR.entries()) mpv("observe_property", i + 1, n);
    // Desde la 0.42 (la de Windows) mpv pide los vídeos con curl, que no pone límite a la espera: con HLS y un servidor que no contesta
    // se quedaba en negro para siempre. Con FFmpeg, como antes. Se dice por aquí y no al arrancar porque las versiones que no conocen
    // la opción no se abrirían.
    mpv("set_property", "curl-enabled", false);
    preguntarTelon(p, 0);
    cargar();
  });
  s.on("data", t => {
    buffer += t;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const linea = buffer.slice(0, i); buffer = buffer.slice(i + 1);
      let m; try { m = JSON.parse(linea); } catch (e) { continue; }
      evento(m);
    }
  });
  s.on("error", () => { if (p === proceso && !tubo && intento < 700) setTimeout(() => conectar(p, tuberia, intento + 1), intento < 200 ? 40 : 100); });
  s.on("close", () => { if (tubo === s) tubo = null; });
}

/** ¿Están nuestros controles? El script tarda un momento en cargarse. Si en 5 s no contesta, los de serie. */
function preguntarTelon(p, n) {
  if (p !== proceso || conTelon) return;
  if (n > 25) { registro.apuntar("Los controles propios no han contestado: se usan los de mpv"); mpv("set_property", "osc", true); return; }
  mpv("script-message-to", "telon", "hola");
  setTimeout(() => preguntarTelon(p, n + 1), n < 10 ? 60 : 300);
}
/** Lo que enseñan los controles: título, capítulo o programa, horas y botones que tocan. */
function decirDatos() {
  const e = estado;
  if (!e) return;
  const c = e.canales[e.actual], d = e.datos;
  telon("datos", JSON.stringify({ titulo: e.directo ? (c ? c.n : d.titulo) : d.titulo, sub: d.sub || "", directo: e.directo, canales: e.canales.length, desfase: e.directo ? 0 : e.desfase ?? d.desfase ?? 0,
    ...(c && e.directo ? { numero: e.canales.length > 1 ? e.actual + 1 : undefined, programa: c.pt, ini: c.pi, fin: c.pf, luego: c.ps, luegoIni: c.psi } : {}), partido: paneles.has(e.clave),
    ...(d.sig && !e.directo ? { sig: d.sig, sigSolo: d.ajustes?.siguiente !== false } : {}) }));
}

// ---------------------------------------------------------------- de dónde lee mpv
// Todo lo que viene por http pasa por el conducto (conducto.js): una sola conexión con el servidor, que abre, repite y cierra la app.
// Lo que es HLS (la emisión gratuita de una cadena) o un archivo del disco lo abre mpv directamente.

/** Lo que se empieza de cero con cada canal o película. */
const DE_CERO = () => ({ repetidas: 0, vuelta: 0, respuesta: null, recargas: [], reconectando: false, sinDatos: null, incompleta: 0 });

/** De quién es lo que se abre ahora: tu cuenta, u otra lista o servidor, que tiene su propio turno. */
const cuentaDe = e => { if (conLaCuenta(e)) return "mia"; try { return new URL(e.urls[e.intento]).host; } catch (x) { return "nadie"; } };
const elTurno = e => turno.de(cuentaDe(e));

function soltarFuente(e) {
  clearTimeout(e.reintento);
  const f = e.fuente; e.fuente = null;
  if (f) return f.cerrar();
  if (e.porMpv) { e.porMpv = false; elTurno(e).cerrando(turno.espera(300)); }          // (un HLS de la cuenta: lo cierra mpv, que tarda un instante)
}
function prepararFuente(e) {
  soltarFuente(e);
  const url = e.urls[e.intento];
  if (!conducto.vale(url)) return;
  const f = e.fuente = conducto.nuevo(url, { directo: e.directo, tope: otraDireccion(e) < 0 ? 12_000 : 7000, cuenta: cuentaDe(e), avisar: x => { if (estado === e && e.fuente === f) alConducto(e, x); } });
}
/** La siguiente dirección donde probar, o -1. Si el servidor ha dicho que no a la cuenta, pedirle el mismo canal en otro formato es
 *  llamar otra vez a la misma puerta: solo queda la emisión gratuita. */
function otraDireccion(e, causa = "") {
  for (let i = e.intento + 1; i < e.urls.length; i++) if (!(e.directo && causa === "rechazada" && i !== e.gi && e.intento !== e.gi)) return i;
  return -1;
}

/** Abrir lo que toca (con la posición de inicio, si es una peli o un capítulo). */
async function cargar() {
  const e = estado;
  if (!e || !tubo) return;
  e.dicho = "";
  e.entrada = null;                                         // hasta que empiece esta, lo que llegue es de la anterior
  decirDatos();
  if (!e.reconectando && !e.repetidas && !e.vuelta) texto(e.directo ? "Conectando…" : `Abriendo ${e.titulo}…`, 20_000);      // (se quita al empezar)
  const frenado = conLaCuenta(e) ? elTurno(e).aviso() : "";
  if (frenado) texto(frenado, 45_000);
  const f = e.fuente, sigue = () => estado === e && e.fuente === f && !cerrandose && !!tubo;
  let url = e.urls[e.intento];
  if (f) {
    const r = await f.listo;
    if (!sigue()) return;
    if (r.hls) { await f.cerrar(); if (!sigue()) return; e.fuente = null; if (!(await elTurno(e).paso(() => estado === e && !cerrandose))) return; }
    else if (!r.bien) return noAbre(e, r);
    else url = r.url;
  } else if (conLaCuenta(e) && !(await elTurno(e).paso(sigue))) return;
  e.porMpv = !e.fuente && conLaCuenta(e);
  mpv("set_property", "demuxer-max-back-bytes", bytesParaRetroceder());
  mpv("set_property", "start", e.inicio > 0 && !e.directo ? `+${Math.floor(e.inicio)}` : "none");
  // Al abrir, mpv espera a conocer todas las pistas que anuncia el canal. Muchos anuncian alguna que no llega nunca
  // (un segundo audio, teletexto…) y se perdían 5–7 s por eso: en directo, como mucho 1 s (0 = lo de siempre).
  mpv("set_property", "demuxer-lavf-analyzeduration", e.directo ? 1 : 0);
  mpv("set_property", "network-timeout", e.fuente ? 2000 : otraDireccion(e) < 0 ? 20 : 7);      // (del conducto se encarga la app: mpv, que espere)
  mpv("set_property", "audio-delay", e.desfase = e.directo ? 0 : e.desfase ?? e.datos.desfase ?? 0);
  mpv("set_property", "force-media-title", e.titulo);
  mpv("loadfile", url, "replace");
  mpv("set_property", "title", e.titulo + " — Telón");
}

function evento(m) {
  const e = estado;
  if (!e) return;
  if (m.event === "property-change") {
    if (m.name === "volume" && typeof m.data === "number") return recordarVolumen(m.data);
    if (m.name === "osd-dimensions" && m.data && m.data.w > 0 && m.data.h > 0) { osd = m.data; if (hoja.abierto()) hoja.medir(osd); else if (panel) pintarPanel(); return; }
    if (m.name === "track-list") { e.pistas = (Array.isArray(m.data) ? m.data : []).filter(p => p.type === "audio"); return; }
    if (m.name === "fullscreen") { completa = m.data === true; if (completa) vezSitio++; if (completa && mini) ampliar(); return; }
    if (m.name === "paused-for-cache") { e.esperando = m.data === true; if (e.esperando && e.sinDatos) decirCorte(e); return; }
    if (e.entrada === null || typeof m.data !== "number") return;
    if (m.name === "time-pos") { e.pos = m.data; apuntarSitioDeVezEnCuando(e); }
    if (m.name === "duration") e.dur = m.data;
    if (m.name === "cache-speed") { e.recibe.push(m.data * 8); if (e.recibe.length > 60) e.recibe.shift(); }
    if (m.name === "video-bitrate") e.necesita = m.data;
  } else if (m.event === "start-file") {
    e.entrada = m.playlist_entry_id ?? 0;
  } else if (m.event === "file-loaded") {
    e.bien.add(e.clave); e.fallos.delete(e.clave);
    if (e.directo) {
      registro.apuntar(`Se ve: ${e.titulo} (dirección ${e.intento + 1} de ${e.urls.length})`);
      web.llamar("alVerseCanal", e.clave, e.intento);            // la próxima vez se abre directamente por aquí
    }
    e.inicio = 0; e.vistoDesde = Date.now(); e.va = e.intento; Object.assign(e, { repetidas: 0, vuelta: 0, respuesta: null, soltado: 0 });
    texto("", 1);
    if (e.directo && !e.reconectando) infoCanal(); else if (!e.reconectando) telon("controles");
    e.reconectando = false;
    for (const s of e.datos.subtitulos || []) mpv("sub-add", s.u, "auto", s.n || "Subtítulos");        // archivos .srt aparte (tu servidor)
    if (e.directo && e.datos.ajustes?.stats && !e.conDatos) { e.conDatos = true; mpv("script-binding", "stats/display-stats-toggle"); }
    if (memoria.ayudas < 3) { memoria.ayudas++; almacen.guardar("reproductor", memoria); setTimeout(() => { if (estado === e && !panel && !mini) texto("Pulsa H para ver todas las teclas", 4000); }, 5000); }
  } else if (m.event === "end-file") {
    if (e.entrada === null || (m.playlist_entry_id !== undefined && m.playlist_entry_id !== e.entrada)) return;   // es de lo anterior
    if (m.reason === "error" || m.reason === "eof") alAcabarse(e, m.reason);
  } else if (m.event === "client-message" && m.args && m.args[0] === "tvsp") {
    tecla(m.args[1], m.args[2]);
  }
}

function recordarVolumen(v) {
  if (Math.round(v) === memoria.volumen) return;
  memoria.volumen = Math.max(5, Math.min(100, Math.round(v)));
  clearTimeout(recordarVolumen.t);
  recordarVolumen.t = setTimeout(() => almacen.guardar("reproductor", memoria), 1500);
}

/** Pelis y capítulos: por dónde vas, cada minuto (por si se va la luz o se cuelga el ordenador). */
function apuntarSitioDeVezEnCuando(e) {
  if (e.directo || Date.now() - (e.apuntado || 0) < 60_000) return;
  if (e.apuntado) guardarSitio();
  e.apuntado = Date.now();
}
function guardarSitio() {
  const e = estado;
  if (e && !e.directo && e.dur > 0) web.llamar("alGuardarSitio", e.clave, e.pos, e.dur);
}

// ---------------------------------------------------------------- cuando algo va mal
// Con el servidor habla el conducto; aquí se decide qué hacer con lo que cuenta (las reglas, en turno.js) y se le dice a quien está viendo.

/** Lo que cuenta el conducto mientras se ve: se ha cortado y se está pidiendo otra vez, ha vuelto o no hay manera. */
function alConducto(e, x) {
  if (x.que === "corte") {
    if (x.n === 1 && !e.sinDatos) { e.cortes = (e.cortes || 0) + 1; registro.apuntar(`«${e.titulo}»: ${porque(x)}; se vuelve a pedir`); }
    e.sinDatos = x;
    if (e.esperando) decirCorte(e);                                // mientras quede algo guardado, ni se nota
  } else if (x.que === "sigue") {
    if (e.sinDatos && e.esperando) texto("", 1);
    e.sinDatos = null;
  } else if (x.que === "fin") { e.sinDatos = null; noSigue(e, x); }
}
const porque = x => x.http ? `el servidor contesta ${x.http}` : x.causa === "red" ? "el servidor ha cortado o no contesta" : x.causa;
function decirCorte(e) {
  const x = e.sinDatos;
  texto(x.causa === "rechazada" ? "Tu proveedor aún cuenta la conexión de antes. Esperando a que la suelte…" : x.causa === "servidor" ? `El servidor está fallando (error ${x.http}). Reintentando…` : "El servidor ha cortado. Reconectando…", 20_000);
}

/** No ha llegado a abrirse por esta dirección: qué se hace lo deciden las reglas (turno.siguiente). r: { causa, http } */
function noAbre(e, r) {
  registro.apuntar(`${e.titulo}: la dirección ${e.intento + 1} de ${e.urls.length} no va (${porque(r)})`);
  if (!e.respuesta || e.respuesta.causa === "no_esta") e.respuesta = r;            // la que mejor lo explica: la primera, salvo que solo diga «aquí no está»
  const otra = otraDireccion(e, r.causa), q = elTurno(e).siguiente({ causa: r.causa, repetidas: e.repetidas, vuelta: e.vuelta, otra: otra >= 0, soltado: e.soltado });
  if (q.que === "dejar") return noHayManera(e, e.respuesta);
  if (q.que === "repetir") { e.repetidas++; texto("Tu proveedor aún cuenta la conexión de antes. Esperando a que la suelte…", 20_000); }
  if (q.que === "otra") { e.intento = otra; e.repetidas = 0; texto(e.directo ? "Probando de otra forma…" : "Probando en otro servidor…", 20_000); usaLaCuenta(); }
  if (q.que === "vuelta") { e.vuelta++; e.intento = 0; e.repetidas = 0; e.respuesta = null; texto(r.causa === "red" ? "El servidor no contesta. Otro intento…" : "El servidor está fallando. Otro intento…", 20_000); }
  soltarFuente(e);
  e.reintento = setTimeout(() => { if (estado !== e || cerrandose) return; prepararFuente(e); cargar(); }, q.ms);
}

/** mpv ha acabado con lo que tenía: el final de la película, o que no puede con ello. */
function alAcabarse(e, razon) {
  const veia = e.vistoDesde > 0, f = e.fuente;
  if (f?.rendido) return;                                          // ya lo ha dicho el conducto (noSigue)
  if (razon === "eof" && !e.directo && veia) {
    const aMedias = e.dur > 0 && e.pos < e.dur * 0.9 && e.dur - e.pos > 120;
    if (!aMedias) { e.terminado = true; return salir(); }
    e.inicio = Math.max(e.inicio, e.pos);
    if (f && ++e.incompleta > 1) return noHayManera(e, { causa: "incompleta", http: 0 });      // dos veces, y ahí no hay más película
    return otraVez(e);
  }
  if (!veia) return setTimeout(() => {                             // (lo que dice mpv llega un poco después)
    if (estado !== e || cerrandose || e.fuente !== f) return;
    const c = causaDe(e.dicho);
    noAbre(e, f && c.causa !== "no_es_video" ? { causa: "otra", http: 0 } : c);
  }, 150);
  if (!e.directo) e.inicio = Math.max(e.inicio, e.pos);
  otraVez(e);
}
/** mpv se ha parado con el vídeo en marcha. Si lee del conducto, se le vuelve a dar lo mismo sin tocar la conexión; si no, se vuelve a pedir. */
function otraVez(e) {
  const ya = Date.now(), f = e.fuente;
  e.recargas = [...e.recargas.filter(t => ya - t < 120_000), ya];
  const ms = f ? (e.recargas.length > 4 ? null : 200) : turno.trasCorte(e.recargas.length - 1);
  if (ms === null) return noSigue(e, { causa: f ? "otra" : "red", http: 0 });
  if (f && !e.directo) e.inicio += (e.recargas.length - 1) * 4;                    // (si es un trozo del archivo que no se entiende, un poco más adelante)
  e.vistoDesde = 0; e.reconectando = true; e.cortes = (e.cortes || 0) + 1;
  registro.apuntar(`«${e.titulo}» se ha parado: ${f ? "se abre otra vez lo que está llegando" : "se vuelve a pedir"}`);
  if (!f) texto("El servidor ha cortado. Reconectando…", 20_000);
  e.reintento = setTimeout(() => { if (estado === e && !cerrandose) cargar(); }, ms);
}
/** Se estaba viendo y el servidor no deja seguir. Una película se cierra guardando por dónde iba; un canal se queda, con el porqué. */
function noSigue(e, r) {
  if (!e.directo) return noHayManera(e, r, Math.floor(Math.max(e.inicio, e.pos) / 60));
  noHayManera(e, r);
}
function noHayManera(e, r, minuto = -1) {
  soltarFuente(e);
  if (e.directo) {
    if (e.va < 0) { e.bien.delete(e.clave); e.fallos.add(e.clave); }          // (si se ha llegado a ver, no está «caído»)
    registro.apuntar(`No se puede reproducir: ${e.titulo} (${porque(r)})`);
    e.respuesta = r; e.entrada = null; e.vistoDesde = 0; mpv("stop");
    texto(`No se puede ver «${e.titulo}». Comprobando por qué…` + (e.canales.length > 1 ? "\nPrueba otro canal con ▲ ▼" : ""), 20_000);
    return porQueSeCorta(true);
  }
  const fallo = new FalloPeli(r), archivo = !/^https?:/.test(e.urls[0] || ""), error = r.http ? ` (error ${r.http})` : "";
  const t = r.causa === "incompleta" ? `El archivo de tu proveedor está incompleto: acaba en el minuto ${Math.floor(e.pos / 60)}.`
    : minuto >= 0 && r.causa === "otra" ? `El archivo de tu proveedor está estropeado a partir del minuto ${minuto}.`
    : minuto >= 0 ? `Se ha cortado en el minuto ${minuto} y el servidor no deja seguir${error}.${r.causa === "rechazada" && !e.libre ? " Suele ser porque tu cuenta se está usando en otro aparato." : ""} Se ha guardado por dónde ibas: prueba dentro de un rato.`
    : fallo.texto(!e.libre, archivo);
  if (fallo.delTitulo && !archivo) e.fallos.add(e.clave);
  registro.apuntar(`«${e.titulo}»: ${t}`);
  e.sinManera = { causa: ["incompleta", "cerrado"].includes(r.causa) ? "otra" : r.causa || "otra", http: r.http || 0, texto: t, archivo };       // la web dice por qué y qué se puede hacer (pantallas/nosve.js)
  salir();
}

/** Un texto largo en varias líneas (los avisos de encima del vídeo no se parten solos). */
const enLineas = (t, ancho = 64) => t.split("\n").map(l => l.split(" ").reduce((r, p) => { const u = r.length - 1; if ((r[u] + " " + p).trim().length > ancho) r.push(p); else r[u] = (r[u] + " " + p).trim(); return r; }, [""]).join("\n")).join("\n");

// ---------------------------------------------------------------- canales

function infoCanal() {
  const e = estado, c = e.canales[e.actual];
  decirDatos();
  const gratuita = e.intento === e.gi ? (e.intento ? "En tu lista ahora no va: es la emisión gratuita de la cadena" : "Emisión gratuita: no gasta tu cuenta") : "";
  if (telon("canal")) return gratuita ? texto(gratuita, 4000) : undefined;
  const n = c ? `${e.actual + 1}. ` : "";
  texto(`${n}${c ? c.n : e.titulo}${gratuita ? "  ·  emisión gratuita" : ""}${c && c.a ? "\n" + c.a : ""}`, 4000);
}

function irACanal(i) {
  const e = estado;
  if (!e || !e.canales.length) return;
  i = ((i % e.canales.length) + e.canales.length) % e.canales.length;
  if (i !== e.actual) e.previo = e.actual;
  mpv("stop"); soltarFuente(e);
  const c = e.canales[i];
  Object.assign(e, { actual: i, clave: c.c, titulo: c.n, urls: c.u, intento: 0, pos: 0, gratis: !!c.g, libre: !!c.l, gi: c.gi ?? -1, va: -1, cortes: 0, vistoDesde: 0, recibe: [], necesita: 0, ...DE_CERO() });
  quitarPanel();
  usaLaCuenta();
  // Como en la tele: el nombre sale al momento, pero no se conecta hasta dejar de pulsar (si no, al pasar
  // 5 canales seguidos se abrirían 5 conexiones a la cuenta y el proveedor acabaría rechazándolas)
  infoCanal();
  e.entrada = null;
  // (un cambio suelto, casi al momento; si se van pasando canales, se espera más)
  const seguido = Date.now() - (e.cambio || 0) < 1500; e.cambio = Date.now();
  e.reintento = setTimeout(() => { if (estado !== e || cerrandose) return; prepararFuente(e); cargar(); }, seguido ? 600 : 150);
  web.llamar("alCanalReproductor", c.c);          // la web prepara «Datos del partido» del nuevo canal
}

/**
 * El audio siguiente. Nunca «ninguno» (para eso está el silencio): mpv no guarda lo que no se está oyendo, y al volver a ponerlo el
 * sonido no salía hasta gastar lo que hubiera descargado por delante, unos diez segundos. Por lo mismo, en un canal se suelta eso
 * al cambiar: se pasa a lo que está llegando. (Una película se vuelve a leer sola desde ahí.)
 */
function otroAudio(e) {
  const l = e.pistas || [], i = l.findIndex(p => p.selected);
  if (!l.length) return texto("Este vídeo no trae sonido");
  if (l.length === 1 && i === 0) return texto("Solo hay un audio");
  mpv("set_property", "aid", l[(i + 1) % l.length].id);
  if (!e.directo || i < 0) return;
  mpv("set_property", "cache-pause-wait", 2); mpv("set_property", "cache-pause-initial", true);          // (y se junta un poco antes de seguir)
  mpv("drop-buffers");
  setTimeout(() => { mpv("set_property", "cache-pause-initial", false); mpv("set_property", "cache-pause-wait", 1); }, 3000);
}

/** El sonido que va antes o después que la imagen: cuánto se retrasa (en segundos; negativo, se adelanta). Se recuerda en cada título. */
function desfasar(e, s) {
  e.desfase = Math.max(-5, Math.min(5, Math.round(s * 20) / 20)) || 0;
  mpv("set_property", "audio-delay", e.desfase);
  telon("desfase", e.desfase);
  texto(e.desfase ? `Sonido ${Math.abs(e.desfase).toFixed(2).replace(".", ",")} s ${e.desfase > 0 ? "más tarde" : "antes"}` : "Sonido sin ajustar", 2000);
  clearTimeout(desfasar.t);
  desfasar.t = setTimeout(() => web.llamar("alAjustarSonido", e.clave, e.desfase), 800);
}

/** Teclas de mpv-config/input.conf (y órdenes del mando del móvil). */
function tecla(accion, valor) {
  const e = estado;
  if (accion === "listo") { if (!conTelon) { conTelon = true; if (enMpv) texto(dicho.t, Math.max(1, dicho.hasta - Date.now())); decirDatos(); if (mini) telon("mini", "si"); else if (e && e.directo && !e.vistoDesde) telon("canal"); } return; }
  if (!e) return;
  if (panel && panel.tipo === "partido") {
    const [x, y] = String(valor || "").split(",").map(Number);
    if (accion === "canal") return hoja.tecla(Number(valor) > 0 ? "arriba" : "abajo");
    if (accion === "rueda") return hoja.rueda(-Number(valor));
    if (accion === "pestana") return hoja.tecla(valor).then(r => { if (r === "fuera") quitarPanel(); });
    if (accion === "clic") return hoja.clic(x, y);
  }
  if (panel && (accion === "canal" || accion === "rueda")) return moverPanel(accion === "rueda" ? -Number(valor) * 2 : -Number(valor) * 6);
  switch (accion) {
    case "rueda": mpv("add", "volume", Number(valor) * 2); break;
    case "canal":
      if (e.directo && e.canales.length > 1) irACanal(e.actual + Number(valor));
      else mpv("seek", Number(valor) * 60, "relative");           // pelis y series: 1 minuto
      break;
    case "num":
      if (!e.directo) break;
      numero = (numero + valor).slice(-3);
      texto(`Canal ${numero}…`, 1500);
      clearTimeout(tNumero);
      tNumero = setTimeout(() => { const n = parseInt(numero, 10); numero = ""; if (n >= 1 && n <= e.canales.length) irACanal(n - 1); else texto("No hay canal " + n); }, 1400);
      break;
    case "siguiente": if (e.datos.sig && !e.directo) { e.siguiente = true; salir(); } break;            // el capítulo que viene, ya
    case "anterior": if (e.previo >= 0) irACanal(e.previo); break;
    case "mini": mini ? ampliar() : minimizar(); break;
    case "ampliar": ampliar(); break;
    case "info": if (mini) ampliar(); else if (e.directo) infoCanal(); else if (!telon("controles")) mpv("show-progress"); break;
    case "audio": otroAudio(e); break;
    case "desfase": desfasar(e, valor === "0" ? 0 : (e.desfase || 0) + Number(valor)); break;
    case "panel": panel && panel.tipo === "partido" ? quitarPanel() : ponerPanel(); break;
    case "ayuda": panel && panel.tipo === "ayuda" ? quitarPanel() : abrirPanel("ayuda", AYUDA); break;
    case "diagnostico": porQueSeCorta(); break;
    case "cerrar": salir(); break;
    case "atras":
      if (panel) quitarPanel();
      else salir();
      break;
  }
}

// ---------------------------------------------------------------- el panel de la derecha
// «Datos del partido» es una página de la app dibujada encima del vídeo (hojapartido.js; lo que enseña lo prepara
// reproduccion/panel.js). La ayuda de teclas y «¿Por qué se corta?» son texto: se pasa al formato de rótulos de mpv (ASS), línea a línea, sobre una franja
// oscura a la derecha; si no cabe, se mueve con ▲ ▼ o la rueda.

const ALTO = 720, ANCHO = 430, LINEA = 25, CARACTERES = 44;      // en "píxeles" de rótulo: la pantalla mide siempre 720 de alto
const VISIBLES = Math.floor((ALTO - 70) / LINEA);
const MONO = WIN ? "Consolas" : "Monospace";                      // (en Windows no hay ninguna que se llame Monospace)

const paneles = new Map();       // clave del canal → HTML de los datos del partido ("" = sin partido)

function panelPartido(clave, html) {
  if (!html) paneles.delete(clave);
  else { paneles.set(clave, html); if (paneles.size > 40) paneles.delete(paneles.keys().next().value); }
  if (estado && clave === estado.clave) telon("partido", html ? "si" : "no");
  if (estado && clave === estado.clave && panel && panel.tipo === "partido") html ? hoja.poner(html) : quitarPanel();
}

const sinEntidades = t => t.replace(/&nbsp;/g, "\u00a0").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** Texto que mpv no confunda con sus órdenes (llaves y barras). */
const paraAss = t => t.replace(/\\/g, "\\\u2060").replace(/\{/g, "\\{").replace(/\n/g, " ").replace(/\u00a0/g, "\\h");

/** HTML sencillo (<b> <br> <font color> <small> <tt>) → líneas ASS que valen por sí solas, partidas para que quepan. */
function lineasAss(html, ancho = CARACTERES) {
  const lineas = []; let actual = "", largo = 0;
  const e = { b: 0, small: 0, tt: 0, color: [] };
  const estilo = () => {
    const c = (e.color.at(-1) || "#ffffff").replace("#", "");
    return `{\\b${e.b ? 1 : 0}\\fs${e.small ? 15 : 19}\\fn${e.tt ? MONO : "Telon Texto"}\\1c&H${c.slice(4, 6)}${c.slice(2, 4)}${c.slice(0, 2)}&}`;
  };
  const saltar = () => { lineas.push(actual); actual = ""; largo = 0; };
  for (const [, etiqueta, texto] of String(html).matchAll(/<([^>]+)>|([^<]+)/g)) {
    if (etiqueta) {
      const [n] = etiqueta.toLowerCase().match(/^\/?\w+/) || [""];
      if (n === "br") saltar();
      else if (n === "b" || n === "small" || n === "tt") e[n]++;
      else if (n === "/b" || n === "/small" || n === "/tt") e[n.slice(1)] = Math.max(0, e[n.slice(1)] - 1);
      else if (n === "font") e.color.push((etiqueta.match(/#[0-9a-f]{6}/i) || ["#ffffff"])[0]);
      else if (n === "/font") e.color.pop();
      continue;
    }
    const cabe = e.small ? Math.round(ancho * 1.25) : ancho;
    let trozo = "";
    for (const palabra of sinEntidades(texto).split(/(?<= )/)) {            // por palabras; las tablas (<tt>) no se parten
      if (!e.tt && largo > 0 && largo + palabra.trimEnd().length > cabe) {
        if (trozo) actual += estilo() + paraAss(trozo);
        trozo = ""; saltar();
      }
      trozo += palabra; largo += palabra.length;
    }
    if (trozo) actual += estilo() + paraAss(trozo);
  }
  if (actual) saltar();
  return lineas;
}

function abrirPanel(tipo, html) {
  if (panel && panel.tipo === "partido") quitarPanel();
  const desde = panel && panel.tipo === tipo ? panel.desde : 0;           // se está actualizando: seguir donde estaba
  panel = { tipo, lineas: lineasAss(html), desde };
  pintarPanel();
}
function ponerPanel() {
  const html = estado && paneles.get(estado.clave);
  if (!html) { texto(estado && estado.directo ? "Este canal no tiene datos de partido" : "Solo en canales con un partido"); return; }
  quitarPanel();
  panel = { tipo: "partido" };
  telon("hoja", "si");
  hoja.abrir(html, osd, mpv, quitarPanel);
  web.llamar("alMirarPartido", true);
}
function moverPanel(n) { if (panel) { panel.desde += n; pintarPanel(); } }
function pintarPanel() {
  const max = Math.max(0, panel.lineas.length - VISIBLES);
  panel.desde = Math.max(0, Math.min(max, panel.desde));
  const ancho = Math.round(ALTO * osd.w / osd.h), franja = Math.min(ANCHO, ancho - 20), x = ancho - franja;
  const ev = [`{\\an7\\pos(${x},0)\\bord0\\shad0\\1c&H120E10&\\1a&H16&\\p1}m 0 0 l ${franja} 0 l ${franja} ${ALTO} l 0 ${ALTO}{\\p0}`];
  panel.lineas.slice(panel.desde, panel.desde + VISIBLES).forEach((l, i) => {
    if (l) ev.push(`{\\an7\\pos(${x + 20},${18 + i * LINEA})\\q2\\bord0\\shad0}${l}`);
  });
  const pie = (max ? `▲ ▼ mover (${Math.round(panel.desde / max * 100)} %)     ` : "") + "Esc cerrar";
  ev.push(`{\\an7\\pos(${x + 20},${ALTO - 34})\\q2\\bord0\\shad0\\fs15\\1c&HA69FA0&}${pie}`);
  mandar({ name: "osd-overlay", id: 1, format: "ass-events", data: ev.join("\n"), res_x: ancho, res_y: ALTO, z: 10 });
}
function quitarPanel() {
  if (panel && panel.tipo === "partido") { panel = null; hoja.cerrar(); telon("hoja", "no"); web.llamar("alMirarPartido", false); return; }
  if (panel) mandar({ name: "osd-overlay", id: 1, format: "none", data: "" });
  panel = null;
}

const t = (k, q) => `<tt><font color="#ffcc66">${k.padEnd(9, "\u00a0")}</font></tt> ${q}<br>`;
const AYUDA = "<b>Teclas</b><br><br>"
  + t("Espacio", "Pausa") + t("◀ ▶", "10 segundos atrás / adelante") + t("▲ ▼", "Canal (en pelis, 1 minuto)")
  + t("0–9", "Ir a un canal por su número") + t("Retroceso", "Canal anterior") + t("Intro", "Qué estoy viendo") + t("N", "Siguiente capítulo")
  + "<br>" + t("I", "Datos del partido") + t("A", "Cambiar el audio") + t("S", "Subtítulos") + t("P", "Forma de la imagen (16:9, 4:3)")
  + t("V", "Verlo en pequeño y seguir usando la app") + t("F", "Pantalla completa (o doble clic)") + t("+ −", "Volumen (o la rueda del ratón)") + t("M", "Silencio")
  + t("K / L", "El sonido va mal: adelantarlo / retrasarlo")
  + "<br>" + t("D", "¿Por qué se corta?") + t("H", "Esta ayuda") + t("Esc", "Cerrar el vídeo");

/** «¿Por qué se corta?»: mide la red, internet y el proveedor, y lo explica (ver diagnostico.js). */
async function porQueSeCorta(solo = false) {
  const e = estado;
  if (!e) return;
  if (!/^https?:/.test(e.urls[0] || "")) { texto("Esto está guardado en el ordenador: no depende de la red"); return; }
  if (!solo) abrirPanel("diagnostico", "<b>¿Por qué se corta?</b><br><br>Comprobando tu red, internet y el servidor del proveedor…");
  const media = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : -1;
  const nunca = e.directo && !e.vistoDesde && !!e.respuesta, suya = e.urls.find((u, i) => i !== e.gi) || e.urls[0];
  const r = await diagnostico.analizar({ url: nunca ? suya : e.urls[e.intento] || e.urls[0], no: nunca ? e.respuesta : null, recibe: media(e.recibe.slice(-30)), necesita: e.necesita, reconexiones: e.cortes || 0 });
  if (estado !== e) return;
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  if (solo) { if (!e.vistoDesde) texto(enLineas(`No se puede ver «${e.titulo}».\n${r.conclusion}`) + (e.canales.length > 1 ? "\nPrueba otro canal con ▲ ▼" : ""), 30_000); }
  else if (panel && panel.tipo === "diagnostico")
    abrirPanel("diagnostico", `<b>¿Por qué se corta?</b><br><br><font color="#ffcc66">${esc(r.conclusion)}</font><br><br>${r.lineas.map(esc).join("<br>")}`);
}

/** Aviso de gol de otro partido que afecta a los que ves: arriba, 10 segundos. */
function avisoPartido(t) {
  if (!proceso) return;
  const l = lineasAss(t, 90);
  mandar({ name: "osd-overlay", id: 2, format: "ass-events", res_y: ALTO, z: 5,
    data: l.map((x, i) => `{\\an8\\pos(${Math.round(ALTO * osd.w / osd.h / 2)},${24 + i * 28})\\q2\\bord10\\3c&H120E10&}${x}`).join("\n"), res_x: Math.round(ALTO * osd.w / osd.h) });
  clearTimeout(tAviso);
  tAviso = setTimeout(() => mandar({ name: "osd-overlay", id: 2, format: "none", data: "" }), 10_000);
}

// ---------------------------------------------------------------- al cerrar

function terminar() {
  const e = estado, otra = porAbrir;
  if (e) soltarFuente(e);
  if (otra) guardarSitio();
  hoja.cerrar();
  if (mini && e?.terminado) seguiaMini = Date.now();
  mini = null; proceso = null; tubo = null; conTelon = false; enMpv = false; buffer = ""; panel = null; cerrandose = false; porAbrir = null; estado = null;
  if (otra) return abrir(otra);                             // se pidió otra cosa mientras se cerraba
  alCerrarse();
  let hecho = Promise.resolve();
  if (e) hecho = web.llamar("alSalirDelReproductor", e.clave, e.pos || 0, e.dur || 0, e.terminado, { bien: [...e.bien], fallos: [...e.fallos], va: e.directo ? -1 : e.va, siguiente: !!e.siguiente, fallo: e.sinManera || null, vez: e.datos.vez });
  if (!saliendoDeLaApp) {
    web.llamar("alVolverALaApp");
    const v = web.ventana();
    if (v) { v.show(); v.focus(); }
  }
  for (const f of alTerminar) hecho.then(f, f);
  alTerminar = [];
}

/**
 * Cerrar el vídeo de verdad: "stop" y "quit" a mpv, y se suelta la conexión con el servidor al momento.
 * Si mpv no se ha ido en 2 s, se le cierra a la fuerza.
 */
function salir() {
  const p = proceso;
  if (!p || cerrandose) return;
  cerrandose = true;
  mpv("stop"); mpv("quit");
  if (estado) soltarFuente(estado);                                 // la conexión se suelta ya, tarde mpv lo que tarde
  setTimeout(() => { if (p.exitCode === null && p.signalCode === null) { registro.apuntar("mpv no se cerró: se cierra a la fuerza"); try { p.kill(WIN ? undefined : "SIGKILL"); } catch (e) { /* ya cerrado */ } } }, 2000);
}

/** Al salir de la app: cerrar el vídeo y esperar a que la web guarde por dónde iba y avise a la caja. */
function cerrar() {
  saliendoDeLaApp = true; porAbrir = null;
  if (!proceso) return Promise.resolve();
  return new Promise(ok => { alTerminar.push(ok); salir(); setTimeout(ok, 4000); });
}

/** Mando del móvil con el vídeo abierto. Devuelve false si no hay vídeo. */
function orden(o) {
  if (!abierto() || (mini && /^(arriba|abajo|izq|der|ok|atras|menu-ok)$/.test(o))) return false;        // (en pequeño, las flechas mueven la app)
  const m = { arriba: ["canal", 1], abajo: ["canal", -1], "canal+": ["canal", 1], "canal-": ["canal", -1], anterior: ["anterior"],
    atras: ["atras"], "menu-ok": ["panel"] };
  if (m[o]) tecla(...m[o]);
  else if (o.startsWith("num:")) tecla("num", o.slice(4));
  else if (o === "izq" || o === "atras10") mpv("seek", -10, "relative");
  else if (o === "der" || o === "adelante10") mpv("seek", 10, "relative");
  else if (o === "ok" || o === "play") mpv("cycle", "pause");
  else if (o === "vol+") mpv("add", "volume", 5);
  else if (o === "vol-") mpv("add", "volume", -5);
  else if (o === "silencio") mpv("cycle", "mute");
  return true;
}

module.exports = { configurar, abrir, minimizar, ampliar, enPequeno: () => !!mini, _ventana: () => ({ completa, mini, osd }), abierto, panelPartido, avisoPartido, cerrar, orden, rutaMpv, estadoActual: () => estado, usaLaCuenta: () => !!estado && conLaCuenta(estado), lineasAss,
  _pid: () => proceso?.pid, _pulsar: tecla => mpv("keypress", tecla), _mpv: mpv, _salir: salir, panelVisible: () => !!panel, panelActual: () => panel };

/* =============================================================================
   nativo/reproductor.js — Reproducir con mpv (lo que en Android hace ReproductorActivity).

   mpv abre todo lo que mandan los proveedores IPTV (.ts, HLS, MKV, sonido Dolby…).
   Se maneja por su "IPC" (una tubería con mensajes JSON) y con un input.conf propio
   (mpv-config/input.conf) que convierte las teclas en mensajes para aquí:
     ▲ ▼ / RePág AvPág   cambiar de canal (en pelis y series: saltar 1 minuto)
     0–9                 ir al canal por su número       Retroceso   canal anterior
     I                   «Datos del partido»              Esc         cerrar el panel / salir
   El resto son las teclas de siempre de mpv (espacio pausa, ◀ ▶ 10 s, F pantalla
   completa, A audio, S subtítulos…). Al cerrar mpv se avisa a la web con
   alSalirDelReproductor (por dónde iba, si terminó, qué canales han fallado).
   ============================================================================= */
const { app } = require("electron");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const web = require("./web");
const registro = require("./registro");
const cuenta = require("./cuenta");
const { AGENTE } = require("./red");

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
const confMpv = () => path.join(__dirname, "..", "mpv-config", "input.conf").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

let proceso = null, tubo = null, buffer = "", sigId = 1;
let estado = null;            // lo que se está viendo (ver abrir())
let panelVisible = false, numero = "", tNumero = null, tAviso = null;
let alFaltarMpv = () => {};
let alAbrirCanal = () => {};  // grabaciones: ver algo de la cuenta para la grabación en curso

function configurar(opciones) { alFaltarMpv = opciones.sinMpv || alFaltarMpv; alAbrirCanal = opciones.alAbrirCanal || alAbrirCanal; }

const abierto = () => !!proceso;

/** Mandar una orden a mpv: mpv("loadfile", url, "replace") */
function mpv(...orden) {
  if (!tubo) return;
  try { tubo.write(JSON.stringify({ command: orden, request_id: sigId++ }) + "\n"); } catch (e) { /* mpv cerrándose */ }
}
const texto = (t, ms = 3000) => mpv("show-text", t, ms);

/**
 * Nativo.reproducir(json): {clave, titulo, sub, directo, gratis, urls[], inicio, canales[{c,n,u,a,g}], ahora, ajustes}
 * Si mpv ya está abierto se reutiliza la misma ventana.
 */
function abrir(datosJson) {
  const d = JSON.parse(cuenta.completar(datosJson));
  const canales = (d.canales || []).filter(c => c.u && c.u.length);
  estado = {
    datos: d, clave: d.clave, titulo: d.titulo + (d.sub ? " · " + d.sub : ""), urls: d.urls || [], intento: 0,
    gratis: !!d.gratis, directo: !!d.directo, canales, actual: Math.max(0, canales.findIndex(c => c.c === d.clave)),
    previo: -1, pos: 0, dur: 0, terminado: false, bien: new Set(), fallos: new Set(), inicio: d.inicio || 0,
  };
  panelVisible = false;
  if (!estado.urls.length) return;
  if (!estado.gratis && /^https?:/.test(estado.urls[0])) alAbrirCanal();
  if (proceso) return cargar();
  const exe = rutaMpv();
  if (!exe) { alFaltarMpv(); web.llamar("alSalirDelReproductor", d.clave, 0, 0, false, null); return; }
  const tuberia = WIN ? `\\\\.\\pipe\\tvsp-mpv-${process.pid}` : path.join(os.tmpdir(), `tvsp-mpv-${process.pid}.sock`);
  try { if (!WIN) fs.unlinkSync(tuberia); } catch (e) { /* no había */ }
  const a = d.ajustes || {};
  const args = [
    `--input-ipc-server=${tuberia}`, "--idle=yes", "--force-window=immediate", "--keep-open=no",
    `--input-conf=${confMpv()}`, `--user-agent=${AGENTE}`, "--osc=yes", "--cache=yes",
    "--demuxer-max-bytes=200MiB", "--demuxer-max-back-bytes=1500MiB",       // directo: pausar y volver atrás un buen rato
    "--network-timeout=20", "--hls-bitrate=max", "--msg-level=all=warn", "--title=TV, series y películas",
    "--stream-lavf-o-append=reconnect=1", "--stream-lavf-o-append=reconnect_streamed=1", "--stream-lavf-o-append=reconnect_delay_max=5",
    `--alang=${idiomas(a.audio || "es")}`, "--sub-auto=fuzzy",
    ...(a.subs && a.subs !== "no" ? [`--slang=${idiomas(a.subs)}`] : ["--sid=no"]),      // subtítulos: solo si se quieren
  ];
  if (a.pantallaCompleta !== false) args.push("--fs");
  if (process.env.TVSP_MPV_EXTRA) args.push(...process.env.TVSP_MPV_EXTRA.split(" "));     // pruebas: sin imagen ni sonido
  registro.apuntar(`Abriendo mpv: ${estado.titulo}`);
  proceso = spawn(exe, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: false });
  proceso.stderr.on("data", t => { const l = String(t).trim(); if (l) registro.apuntar("mpv: " + l.slice(0, 300)); });
  proceso.on("error", e => { registro.apuntar("No se pudo abrir mpv: " + e.message); alFaltarMpv(); terminar(); });
  proceso.on("exit", () => terminar());
  conectar(tuberia, 0);
}

/** "es" → "spa,es,esp,es-ES" (mpv elige la primera pista que coincida). */
function idiomas(c) {
  const m = { es: "spa,es,esp,es-ES,cas", en: "eng,en", ca: "cat,ca", fr: "fra,fre,fr", de: "deu,ger,de", it: "ita,it", pt: "por,pt" };
  return m[c] || c;
}

function conectar(tuberia, intento) {
  const s = net.connect(tuberia);
  s.on("connect", () => {
    tubo = s;
    for (const [i, p] of ["time-pos", "duration"].entries()) mpv("observe_property", i + 1, p);
    cargar();
  });
  s.on("data", t => {
    buffer += t;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const linea = buffer.slice(0, i); buffer = buffer.slice(i + 1);
      try { evento(JSON.parse(linea)); } catch (e) { /* línea rara */ }
    }
  });
  s.on("error", () => { if (!tubo && proceso && intento < 40) setTimeout(() => conectar(tuberia, intento + 1), 150); });
  s.on("close", () => { if (tubo === s) tubo = null; });
}

/** Abrir lo que toca (con la posición de inicio, si es una peli o un capítulo). */
function cargar() {
  const e = estado;
  if (!e || !tubo) return;
  const url = e.urls[e.intento];
  mpv("set_property", "start", e.inicio > 0 && !e.directo ? `+${Math.floor(e.inicio)}` : "none");
  mpv("set_property", "force-media-title", e.titulo);
  mpv("loadfile", url, "replace");
  mpv("set_property", "title", e.titulo + " — TV, series y películas");
}

function evento(m) {
  const e = estado;
  if (!e) return;
  if (m.event === "property-change") {
    if (m.name === "time-pos" && typeof m.data === "number") e.pos = m.data;
    if (m.name === "duration" && typeof m.data === "number") e.dur = m.data;
  } else if (m.event === "file-loaded") {
    e.bien.add(e.clave); e.fallos.delete(e.clave);
    e.inicio = 0;
    if (e.directo) infoCanal();
  } else if (m.event === "end-file") {
    if (m.reason === "error") return falla();
    if (m.reason === "eof" && !e.directo) { e.terminado = true; salir(); }
  } else if (m.event === "client-message" && m.args && m.args[0] === "tvsp") {
    tecla(m.args[1], m.args[2]);
  }
}

/** No se ha podido abrir: la siguiente dirección del canal y, si no quedan, avisar. */
function falla() {
  const e = estado;
  if (e.intento + 1 < e.urls.length) { e.intento++; registro.apuntar(`Probando otra dirección de ${e.titulo}`); return cargar(); }
  e.fallos.add(e.clave); e.bien.delete(e.clave);
  registro.apuntar(`No se puede reproducir: ${e.titulo}`);
  texto(`⚠ No se puede reproducir «${e.titulo}».` + (e.directo && e.canales.length > 1 ? "\nPrueba otro canal con ▲ ▼" : ""), 6000);
  if (!e.directo) setTimeout(salir, 4000);
}

// ---------------------------------------------------------------- canales

function infoCanal() {
  const e = estado, c = e.canales[e.actual];
  const n = c ? `${e.actual + 1}. ` : "";
  texto(`${n}${c ? c.n : e.titulo}${e.gratis ? "  ·  emisión gratuita" : ""}${c && c.a ? "\n" + c.a : ""}`, 4000);
}

function irACanal(i) {
  const e = estado;
  if (!e || !e.canales.length) return;
  i = ((i % e.canales.length) + e.canales.length) % e.canales.length;
  if (i !== e.actual) e.previo = e.actual;
  const c = e.canales[i];
  Object.assign(e, { actual: i, clave: c.c, titulo: c.n, urls: c.u, intento: 0, gratis: !!c.g });
  quitarPanel();
  if (!e.gratis && /^https?:/.test(c.u[0])) alAbrirCanal();
  cargar();
  web.llamar("alCanalReproductor", c.c);          // la web prepara «Datos del partido» del nuevo canal
}

/** Teclas de mpv-config/input.conf (y órdenes del mando del móvil). */
function tecla(accion, valor) {
  const e = estado;
  if (!e) return;
  switch (accion) {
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
    case "anterior": if (e.previo >= 0) irACanal(e.previo); break;
    case "info": if (e.directo) infoCanal(); else mpv("show-progress"); break;
    case "panel": panelVisible ? quitarPanel() : ponerPanel(); break;
    case "atras":
      if (panelVisible) quitarPanel();
      else salir();
      break;
  }
}

// ---------------------------------------------------------------- «Datos del partido»
// La web prepara un HTML sencillo (reproduccion/panel.js); aquí se pasa al formato
// de rótulos de mpv (ASS) y se pinta a la derecha, encima del vídeo.

const paneles = new Map();       // clave del canal → HTML ("" = sin partido)

function panelPartido(clave, html) {
  paneles.set(clave, html || "");
  if (estado && clave === estado.clave && panelVisible) ponerPanel();
}

function aAss(html) {
  const color = c => { const h = c.replace("#", ""); return `{\\c&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&}`; };
  return html
    .replace(/<br\s*\/?>/gi, "\\N")
    .replace(/<b>/gi, "{\\b1}").replace(/<\/b>/gi, "{\\b0}")
    .replace(/<font color="(#[0-9a-f]{6})">/gi, (_, c) => color(c)).replace(/<\/font>/gi, "{\\c&HFFFFFF&}")
    .replace(/<small>/gi, "{\\fs16}").replace(/<\/small>/gi, "{\\fs22}")
    .replace(/<tt>/gi, "{\\fnMonospace}").replace(/<\/tt>/gi, "{\\fn}")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, "\\h").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function ponerPanel() {
  const html = estado && paneles.get(estado.clave);
  if (!html) { texto("Este canal no tiene datos de partido"); return; }
  panelVisible = true;
  const ass = `{\\an9\\fs22\\bord2\\shad0\\3c&H101318&\\1c&HFFFFFF&}` + aAss(html) + "\\N\\N{\\fs16}I o Esc: cerrar";
  mpv("osd-overlay", 1, "ass-events", ass);
}
function quitarPanel() { if (panelVisible) mpv("osd-overlay", 1, "none", ""); panelVisible = false; }

/** Aviso de gol de otro partido que afecta a los que ves: arriba, 10 segundos. */
function avisoPartido(t) {
  if (!proceso) return;
  mpv("osd-overlay", 2, "ass-events", `{\\an8\\fs24\\bord3\\3c&H263238&}${aAss(t)}`);
  clearTimeout(tAviso);
  tAviso = setTimeout(() => mpv("osd-overlay", 2, "none", ""), 10_000);
}

// ---------------------------------------------------------------- al cerrar

function terminar() {
  const e = estado;
  proceso = null; tubo = null; buffer = ""; panelVisible = false;
  estado = null;
  if (!e) return;
  const resultado = { bien: [...e.bien], fallos: [...e.fallos] };
  web.llamar("alSalirDelReproductor", e.clave, e.pos || 0, e.dur || 0, e.terminado, resultado);
  web.llamar("alVolverALaApp");
  const v = web.ventana();
  if (v) { v.show(); v.focus(); }
}

/**
 * Cerrar el vídeo de verdad: primero "stop" (corta la descarga al momento, para que el proveedor
 * suelte la conexión cuanto antes), luego "quit" y, si mpv no se ha ido en 2 s, se le cierra a la fuerza.
 */
function salir() {
  const p = proceso;
  if (!p) return;
  mpv("stop"); mpv("quit");
  setTimeout(() => { if (p.exitCode === null && p.signalCode === null) { registro.apuntar("mpv no se cerró: se cierra a la fuerza"); try { p.kill(); } catch (e) { /* ya cerrado */ } } }, 2000);
}

function cerrar() { salir(); }

/** Mando del móvil con el vídeo abierto. Devuelve false si no hay vídeo. */
function orden(o) {
  if (!proceso) return false;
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

module.exports = { configurar, abrir, abierto, panelPartido, avisoPartido, cerrar, orden, rutaMpv, estadoActual: () => estado, aAss,
  _pulsar: tecla => mpv("keypress", tecla), panelVisible: () => panelVisible };

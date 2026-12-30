/* =============================================================================
   principal.js — App de escritorio (Windows y Linux).

   La interfaz es la misma web que va dentro de la app de Android (carpeta web/ del
   repositorio). Aquí solo se hace lo que en Android hace Java:
     · abrir la ventana con la web (protocolo propio tvsp://, para que guarde sus datos);
     · darle "window.Nativo" (puente.js) con las mismas funciones que en Android;
     · cada función, en su archivo de nativo/: reproductor (mpv), descargas, grabaciones,
       avisos, goles, cuenta protegida, receptor (mando desde el móvil), red…
   Si se cierra la ventana con grabaciones o avisos pendientes, la app sigue en la
   bandeja del sistema (junto al reloj) hasta que se elige «Salir».
   ============================================================================= */

const { app, BrowserWindow, protocol, ipcMain, shell, Tray, Menu, nativeImage, dialog, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");

const nativo = require("./nativo");          // todas las funciones de window.Nativo
const almacen = require("./nativo/almacen");
const registro = require("./nativo/registro");

// En las pruebas automáticas, datos en una carpeta temporal (no se mezclan con los de verdad)
if (process.env.TVSP_PRUEBA) app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "tvsp-prueba-")));
app.commandLine.appendSwitch("disk-cache-size", "150000000");          // carátulas y escudos ya vistos: 150 MB como mucho (de serie, Chromium se queda más cuanto más disco hay)
// Una sola app abierta: si se abre otra vez, se trae la que ya hay
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// tvsp:// funciona como una web normal (guarda datos, permite fetch…)
protocol.registerSchemesAsPrivileged([{
  scheme: "tvsp", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

/** Carpeta de la web: dentro del programa instalado o, al desarrollar, la del repositorio. */
const CARPETA_WEB = app.isPackaged ? path.join(process.resourcesPath, "web") : path.join(__dirname, "..", "web");

/** Arrancada sola al encender el ordenador: sin ventana, solo el icono junto al reloj. */
const OCULTA = process.argv.includes("--oculta");

let ventana = null, bandeja = null, saliendo = false, cerrado = false;

// Un fallo inesperado se apunta en el diagnóstico; no cierra la app ni corta lo que se está viendo o grabando
process.on("uncaughtException", e => registro.apuntar("Fallo: " + (e && e.stack || e)));
process.on("unhandledRejection", e => registro.apuntar("Fallo: " + (e && e.stack || e)));

/** Tamaño y sitio de la ventana de la última vez (si ese monitor sigue conectado). */
function sitioVentana() {
  const g = almacen.leer("ventana", null), porDefecto = { width: 1360, height: 860 };
  if (!g || !(g.width > 0)) return porDefecto;
  const cabe = screen.getAllDisplays().some(({ workArea: a }) => g.x < a.x + a.width - 100 && g.x + g.width > a.x + 100 && g.y >= a.y - 20 && g.y < a.y + a.height - 80);
  return cabe ? g : { width: g.width, height: g.height };
}

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".json": "application/json", ".m3u": "audio/x-mpegurl; charset=utf-8" };

/** tvsp://app/web/… → archivos de la web; tvsp://app/datos/lista.m3u → la lista descargada. */
function servir(peticion) {
  const ruta = decodeURIComponent(new URL(peticion.url).pathname);
  let archivo = null;
  if (ruta.startsWith("/web/")) {
    archivo = path.resolve(CARPETA_WEB, "." + ruta.slice(4));
    if (!archivo.startsWith(CARPETA_WEB + path.sep)) archivo = null;      // nada fuera de la carpeta de la web
  } else if (ruta === "/datos/lista.m3u") archivo = nativo.red.archivoLista();
  else if (/^\/datos\/caratulas\/[\w-]+\.jpg$/.test(ruta)) archivo = path.join(require("./nativo/descargas").caratulas(), path.basename(ruta));      // las de lo descargado
  if (!archivo || !fs.existsSync(archivo)) return new Response("", { status: 404 });
  return new Response(fs.readFileSync(archivo), { headers: { "content-type": TIPOS[path.extname(archivo)] || "application/octet-stream", "cache-control": "no-store" } });
}

function crearVentana() {
  ventana = new BrowserWindow({
    ...sitioVentana(), minWidth: 820, minHeight: 560, backgroundColor: "#0b0d12",
    title: "Telón", icon: path.join(__dirname, "icono.png"), autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, "puente.js"), contextIsolation: true, sandbox: false, spellcheck: false,
      backgroundThrottling: false }        // con mpv delante la ventana queda detrás: los relojes (latido, avisos) siguen a su ritmo,
  });
  ventana.removeMenu();
  ventana.once("ready-to-show", () => { if (almacen.leer("ventana", {}).maximizada) ventana.maximize(); if (OCULTA && !crearVentana.vista) { crearVentana.vista = true; ponerBandeja(); } else ventana.show(); });
  let tGuardar;
  const guardarSitio = () => { clearTimeout(tGuardar); tGuardar = setTimeout(() => {
    if (ventana && !ventana.isDestroyed() && !ventana.isFullScreen() && !ventana.isMinimized()) almacen.guardar("ventana", { ...ventana.getNormalBounds(), maximizada: ventana.isMaximized() });
  }, 600); };
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) ventana.on(ev, guardarSitio);
  // Si la página se cae (falta de memoria…), se vuelve a cargar sola
  ventana.webContents.on("render-process-gone", (e, d) => { registro.apuntar("La ventana se ha caído: " + d.reason); if (d.reason !== "clean-exit" && !saliendo) setTimeout(() => ventana && ventana.webContents.reload(), 1000); });
  ventana.loadURL("tvsp://app/web/index.html");
  // Enlaces externos (TMDB, YouTube…) en el navegador del sistema
  ventana.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  ventana.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("tvsp://")) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // F11: pantalla completa · F12: herramientas (para ver errores) · Ctrl+R: recargar
  ventana.webContents.on("before-input-event", (e, t) => {
    if (t.type !== "keyDown") return;
    if (t.key === "F11") { ventana.setFullScreen(!ventana.isFullScreen()); e.preventDefault(); }
    if (t.key === "F12") { ventana.webContents.toggleDevTools(); e.preventDefault(); }
    if (t.key.toLowerCase() === "r" && t.control) { ventana.webContents.reload(); e.preventDefault(); }
  });
  ventana.on("focus", () => nativo.web.ejecutar("window.alVolverALaApp && alVolverALaApp()"));
  // Cerrar la ventana: si hay cosas pendientes (grabar, avisar), la app sigue en la bandeja
  ventana.on("close", e => {
    if (cerrado || saliendo && !nativo.viendoAlgo()) return;
    e.preventDefault();
    if (saliendo || !(nativo.hayPendientes() || OCULTA)) return app.quit();       // (se cierra en before-quit, cuando todo esté guardado)
    ventana.hide();
    ponerBandeja();
    nativo.notificar("Sigue en marcha", "Para que funcionen las grabaciones y los avisos. Para cerrarla del todo: icono junto al reloj → Salir.");
  });
  ventana.on("closed", () => { ventana = null; });
  nativo.web.usar(ventana);
  if (process.env.TVSP_PRUEBA) pruebaDeHumo();
}

/**
 * Prueba automática (sin pantalla, en GitHub): TVSP_PRUEBA=1 electron .
 * Abre la app, ejecuta TVSP_PRUEBA_JS en la web (si se da), enseña los errores y se cierra.
 */
/** Prueba del reproductor (mpv sin imagen): fallos, cambiar de canal, panel y salir. */
async function pruebaReproductor() {
  const rep = require("./nativo/reproductor");
  const espera = ms => new Promise(ok => setTimeout(ok, ms)), turno = require("./nativo/turno");
  const b = process.env.TVSP_PRUEBA_REPRODUCTOR, r = {};
  await ventana.webContents.executeJavaScript("window.__salidas = []; window.__sitios = []; window.alGuardarSitio = (...a) => __sitios.push(a); window.alSalirDelReproductor = (...a) => __salidas.push(a); window.__vias = []; window.alVerseCanal = (c, i) => __vias.push([c, i]); window.__canales = []; window.alCanalReproductor = c => __canales.push(c); 1");
  // El móvil como mando, sin vídeo: flechas, OK (una sola pulsación, en un botón y en una tarjeta con menú) y lo que necesita vídeo
  const web = c => ventana.webContents.executeJavaScript(c);
  const receptor = require("./nativo/receptor"), movil = { id: "00112233445566ff", nombre: "iPhone" }, deMovil = async (ruta, x) => JSON.parse((await receptor.hacer({ metodo: x ? "POST" : "GET", ruta, cuerpo: Buffer.from(x ? JSON.stringify(x) : ""), quien: movil })).cuerpo);
  const mando = o => deMovil("/mando", { o });
  await web(`window.__ok = []; document.querySelector("#app").innerHTML = '<div id="contenido"><button id="b1">Uno</button><br><button id="b2" class="tarjeta">Dos</button></div>'; for (const i of ["b1", "b2"]) document.getElementById(i).onclick = () => __ok.push(i); b1.focus(); 1`);
  await mando("ok"); await espera(300); await mando("abajo"); await espera(300); await mando("ok"); await espera(300);
  r.mando = (await web("__ok.join()")) === "b1,b2";
  r.mando_dice_por_que = /vídeo/.test((await mando("vol+")).nota || "") && (await mando("no-existe")).ok === false;
  // Notificación con los escudos: los dos en la misma imagen
  const { nativeImage } = require("electron"), escudos = require("./nativo/escudos");
  const punto = nativeImage.createFromPath(path.join(__dirname, "icono.png")).toDataURL(), im = await escudos.imagen([punto, punto]);
  r.escudos = !!im && im.getSize().width === 256 && im.toBitmap().some(x => x > 0) && (await escudos.imagen(["https://127.0.0.1:1/no.png"])) === null;
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c1", titulo: "Canal 1", directo: true, urls: [b + "/no-existe.ts", b + "/canal1.ts"],
    canales: [{ c: "c1", n: "Canal 1", u: [b + "/no-existe.ts", b + "/canal1.ts"], a: "Ahora: Noticias" }, { c: "c2", n: "Canal 2", u: [b + "/canal2.ts"] }], ajustes: { pantallaCompleta: false } })]);
  let e;
  const hasta = async (f, s) => { for (let i = 0; i < s * 5 && !((e = rep.estadoActual()) && f(e)); i++) await espera(200); return !!e && !!f(e); };
  await hasta(x => x.bien.has("c1"), 20); await espera(300);        // (la primera vez, mpv puede tardar en abrirse)
  r.abre_mpv = rep.abierto();
  r.prueba_otra_direccion = !!e && e.intento === 1 && e.bien.has("c1");
  r.dice_por_donde = JSON.stringify(await ventana.webContents.executeJavaScript("__vias")) === '[["c1",1]]';
  rep._pulsar("UP"); await hasta(x => x.bien.has("c2"), 10); await espera(300);
  r.cambia_de_canal = !!e && e.clave === "c2" && e.bien.has("c2");
  r.avisa_a_la_web = (await ventana.webContents.executeJavaScript("__canales")).join() === "c2";
  nativo.llamar("panelPartido", ["c2", "<b>Barça – Madrid</b><br><font color=\"#ffcc66\">Qué se juegan</font>", "1001"]);
  rep._pulsar("i"); await espera(2500);
  const hoja = require("./nativo/hojapartido");
  r.panel = rep.panelVisible() && hoja.abierto() && String(await hoja._js("document.body.innerText")).includes("Barça");
  rep._pulsar("ESC"); await espera(500);
  r.panel_se_cierra = !rep.panelVisible();
  await mando("anterior"); await espera(2500);
  r.canal_anterior = rep.estadoActual()?.clave === "c1";
  rep._pulsar("h"); await espera(600);
  r.ayuda = rep.panelActual()?.tipo === "ayuda" && rep.panelActual().lineas.length > 12;
  rep._pulsar("ESC"); await espera(300);
  turno._olvidar();
  // Un canal que el proveedor no da (403): enseguida la emisión gratuita, y se sabe que ya no gasta la cuenta
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c4", titulo: "La 2", directo: true, urls: [b + "/niega/4.ts", b + "/niega/4.m3u8", b + "/canal2.ts"], gi: 2, canales: [], ajustes: {} })]);
  const t4 = Date.now(); await hasta(x => x.bien.has("c4"), 12);
  r.gratuita_si_no_la_da = !!e && e.clave === "c4" && e.intento === 2 && Date.now() - t4 < 6000 && !rep.usaLaCuenta();
  // …y si no hay otra, se dice que es ese canal, no la cuenta, sin insistir
  const antes = registro.texto().split("no va (").length; turno._olvidar();
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c5", titulo: "Antena 3", directo: true, urls: [b + "/niega/live/ivan/secreta/5.ts"], gi: -1, canales: [], ajustes: {} })]);
  await hasta(x => x.fallos.has("c5"), 12); await espera(300);
  r.sin_insistir = registro.texto().split("no va (").length - antes <= 2 && registro.texto().includes("el servidor contesta 403");
  const { deEseCanal } = require("./nativo/diagnostico"), cta = (u, m) => ({ auth: 1, status: "Active", active_cons: String(u), max_connections: String(m) }), no = { causa: "rechazada", http: 403 };
  r.dice_que_es_el_canal = deEseCanal(no, cta(0, 1)).includes("no está dando este canal") && deEseCanal(no, cta(1, 1)).includes("en uso (1 de 1)") && deEseCanal({ causa: "no_esta", http: 404 }, null).includes("no tiene ahora");
  // Los móviles le dicen qué se ve en casa, y al cerrar se sabe al momento
  const casa = x => deMovil("/viendo", x);
  await casa({ que: "DAZN 1", latido: true }); const c1 = await casa(); await casa({ que: "", latido: true }); const c2 = await casa();
  r.sabe_lo_de_casa = c1.length === 1 && c1[0].que === "DAZN 1" && c1[0].aparato === "iPhone" && c1[0].edad < 2000 && c2.length === 1 && c2[0].que === "" && c2[0].hace < 2000;
  // Conectar otro aparato: sale el número en su ventanita, y desde entonces habla cifrado. Sin conectar no se le hace caso
  const puertaDeCasa = require("./nativo/puerta"), vn = require("./nativo/ventananumero"), dir = `http://127.0.0.1:${receptor.puerto()}`; let sale = "", ventanita = false;
  puertaDeCasa.configurar({ ensenar: (n, x, c) => { sale = x; const v = vn.ensenar(n, x, c); v.webContents.on("did-finish-load", () => { ventanita = true; }); return v; }, quitar: v => vn.quitar(v) });
  const h = require("child_process").spawn(process.execPath, [path.join(__dirname, "..", "pruebas", "casa_de_prueba.js"), "cliente", dir], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } }); let dicho = "";
  h.stdout.on("data", d => { dicho += d; });
  for (let i = 0; i < 75 && h.exitCode === null; i++) { await espera(200); if (/numero\?/.test(dicho) && sale && ventanita) { h.stdin.write(sale + "\n"); sale = ""; } }
  r.se_conecta_otro = /hecho\n200 .*Canal ñ/s.test(dicho) && JSON.parse(await web("Nativo.enlazados()")).some(x => x.nombre === "Portátil") && ventanita;
  if (!r.se_conecta_otro) console.log("CONECTAR", dicho, ventanita);
  r.sin_conectar_no = (await fetch(dir + "/viendo")).status === 404 && (await fetch(dir + "/mando", { method: "POST", body: "{}" })).status === 404 && (await fetch(dir + "/c?s=1", { method: "POST", body: "x" })).status === 440;
  // El cortafuegos de Windows: se entienden sus reglas, y preguntarlo no falla en ningún sistema
  const fw = require("./nativo/cortafuegos"), regla = (accion, red, app = "TVSP.exe") => `    TCP Query User{1}C:\\x    REG_SZ    v2.33|Action=${accion}|Active=TRUE|Dir=In|Protocol=6|Profile=${red}|App=C:\\Users\\Ana Peña\\AppData\\${app}|Name=TVSP|`;
  const re = fw.leerReglas([regla("Allow", "Private"), regla("Block", "Public"), regla("Block", "Private", "otra.exe")].join("\r\n"), "C:\\Users\\Ana Peña\\AppData\\tvsp.exe"), estadoFw = await fw.mirar();
  r.cortafuegos = re.deja.has("Private") && re.noDeja.has("Public") && !re.noDeja.has("Private") && (process.platform === "win32" ? ["bien", "cerrado"].includes(estadoFw) : estadoFw === "");
  // Encontrar los aparatos llamando a la puerta (en 127.0.0.x contesta siempre este mismo)
  const puerta = await require("./nativo/receptor").barrer("127.0.0.1");
  r.llama_a_la_puerta = puerta.length > 200 && puerta.every(t => t.pc && t.nombre.startsWith("Ordenador"));
  // El servidor corta el directo: se vuelve a pedir solo y se sigue viendo
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c3", titulo: "Canal corto", directo: true, urls: [b + "/corto.ts"], canales: [], ajustes: {} })]);
  await espera(6500);
  r.reconecta = rep.abierto() && rep.estadoActual()?.clave === "c3" && rep.estadoActual().cortes >= 1 && !rep.estadoActual().fallos.has("c3");
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c1", titulo: "Canal 1", directo: true, urls: [b + "/canal1.ts"], canales: [{ c: "c1", n: "Canal 1", u: [b + "/canal1.ts"] }, { c: "c2", n: "Canal 2", u: [b + "/canal2.ts"] }], ajustes: {} })]);
  await espera(1500); turno._olvidar();
  // Abrir otra cosa justo cuando se está cerrando: no se pierde
  rep._pulsar("q"); for (let i = 0; i < 40 && rep.abierto(); i++) await espera(5);     // (en cuanto empieza a cerrarse)
  nativo.llamar("reproducir", [JSON.stringify({ clave: "p1", titulo: "Peli", directo: false, inicio: 5, urls: [b + "/peli.mp4"], canales: [], ajustes: {} })]);
  await espera(3500);
  if (process.env.TVSP_VERBOSO) console.log(registro.texto(), rep.estadoActual());
  r.abre_mientras_cierra = rep.abierto() && rep.estadoActual()?.clave === "p1" && rep.estadoActual().pos > 5;
  r.sin_salida_falsa = (await ventana.webContents.executeJavaScript("__salidas.length")) === 0;
  turno._olvidar();
  // Grabar: un .ts con usuario y contraseña, y un canal en HLS
  const grab = require("./nativo/grabaciones");
  const graba = async (id, urls) => {
    const s = Date.now() / 1000;
    grab.programar(JSON.stringify({ id, titulo: "Prueba " + id, canal: "x", clave: "x", ini: s, fin: s + 60, urls }));
    await espera(4000); grab.parar("parada"); await espera(1500);
    const g = JSON.parse(grab.grabaciones()).find(x => x.id === id); grab.borrar(id);
    return g;
  };
  require("./nativo/cuenta").guardar("ivan", "secreta");
  rep._pulsar("q"); await espera(1500);
  const ga = await graba("ga", [b + "/{U}/{P}/largo.ts"]);
  r.graba_con_cuenta = ga?.estado === "lista" && ga.bytes > 1e6 && !JSON.stringify(ga).includes("secreta");
  const gb = await graba("gb", [b + "/vivo.m3u8"]);
  r.graba_hls = gb?.estado === "lista" && gb.bytes > 1e6 && gb.bytes % 188 === 0;
  turno._olvidar();
  // Descargar con cuenta: termina entera y no guarda la contraseña
  const des = require("./nativo/descargas");
  des.descargar(JSON.stringify({ clave: "d1", titulo: "Peli", url: b + "/{U}/{P}/largo.ts", ext: "ts" }));
  await espera(2500);
  const d1 = JSON.parse(des.descargas()).find(x => x.clave === "d1");
  r.descarga = d1?.estado === "lista" && !!des.descargada("d1") && !JSON.stringify(require("./nativo/almacen").leer("descargas")).includes("secreta");
  des.borrarDescarga("d1");
  // Pausar, seguir, y volver a bajar una cuyo archivo se ha borrado a mano
  const d2 = () => JSON.parse(des.descargas()).find(x => x.clave === "d2");
  des.descargar(JSON.stringify({ clave: "d2", titulo: "Serie", sub: "S01 E02", url: b + "/ivan/secreta/largo.ts", ext: "ts" })); des.pausarDescarga("d2", true); await espera(1200);
  const parada = d2(); des.pausarDescarga("d2", false); await espera(2500); const lista2 = d2();
  fs.unlinkSync(des.descargada("d2")); const sin = d2(); des.pausarDescarga("d2", false); await espera(2500);
  r.descarga_se_pausa = parada.estado === "pausada" && parada.motivo === "mano" && parada.sub === "S01 E02" && lista2.estado === "lista" && lista2.t > 0;
  r.descarga_sin_archivo = sin.estado === "error" && !!sin.motivo && d2().estado === "lista" && !!des.descargada("d2");
  des.borrarDescarga("d2");
  nativo.llamar("reproducir", [JSON.stringify({ clave: "c1", titulo: "Canal 1", directo: true, urls: [b + "/canal1.ts"], canales: [{ c: "c1", n: "Canal 1", u: [b + "/canal1.ts"] }, { c: "c2", n: "Canal 2", u: [b + "/canal2.ts"] }], ajustes: { pantallaCompleta: false } })]);
  await espera(2500); rep._pulsar("UP"); await espera(2500); rep._pulsar("BS"); await espera(2500);
  // Una tele DLNA de mentira: se lee su ficha, se le manda el vídeo y se queda reproduciendo
  await ventana.webContents.executeJavaScript("__salidas = []; 1");
  rep._pulsar("q"); await espera(2000);
  const s = await ventana.webContents.executeJavaScript("__salidas");
  r.al_salir = !rep.abierto() && s.length === 1 && s[0][0] === "c1" && s[0][4].bien.includes("c1") && s[0][4].bien.includes("c2");
  // Serie: la tecla N (o la tarjeta del final) pide el capítulo siguiente
  await web("__salidas = []; 1");
  nativo.llamar("reproducir", [JSON.stringify({ clave: "e1", titulo: "Serie", sub: "T1 E1", sig: "T1 E2, La promesa", directo: false, urls: [b + "/peli.mp4"], canales: [], ajustes: { pantallaCompleta: false } })]);
  await espera(3000); rep._pulsar("n"); await espera(2000);
  const z = (await web("__salidas"))[0] || [];
  r.capitulo_siguiente = !rep.abierto() && z[0] === "e1" && z[3] === false && z[4]?.siguiente === true;
  // Pelis: si su servidor no contesta, la misma en otro de la cuenta; si no está en ninguno, se dice y solo entonces cuenta como caída
  const { FalloPeli } = require("./nativo/fallopeli"), peli = (clave, urls) => nativo.llamar("reproducir", [JSON.stringify({ clave, titulo: "Peli", directo: false, urls, canales: [], ajustes: { pantallaCompleta: false } })]);
  await web("__salidas = []; 1");
  peli("p2", ["http://127.0.0.1:9/movie/u/p/1.mp4", b + "/no-existe.mp4", b + "/peli.mp4"]);
  r.peli_en_otro_servidor = await hasta(x => x.intento === 2 && x.bien.has("p2") && x.va === 2, 20);        // (Windows no nota un puerto cerrado hasta los 10 s)
  // Un servidor que acepta la conexión y no manda nada: tampoco se queda esperando para siempre
  const mudo = require("net").createServer(() => {}); await new Promise(ok => mudo.listen(0, "127.0.0.1", ok));
  peli("p5", [`http://127.0.0.1:${mudo.address().port}/movie/u/p/1.mp4`, b + "/peli.mp4"]);
  r.peli_servidor_mudo = await hasta(x => x.clave === "p5" && x.bien.has("p5") && x.va === 1, 20); mudo.close();
  // …y si no hay manera se cierra, y la web recibe por qué (pantallas/nosve.js)
  await web("__salidas = []; 1"); peli("p3", [b + "/no-existe.mp4", b + "/tampoco.mp4"]); await espera(3500);
  const y = ((await web("__salidas")).find(x => x[0] === "p3") || [])[4] || {};
  r.peli_que_ya_no_esta = !rep.abierto() && !!y.fallos?.includes("p3") && y.fallo?.causa === "no_esta" && y.fallo.http === 404 && /ya no tiene/.test(y.fallo.texto);
  // «Comprobar por qué no se ve»: solo el principio, y a qué servidor redirige
  const { mirar } = require("./nativo/mirainicio"), manda = require("http").createServer((q, x) => { x.writeHead(302, { Location: b + "/peli.mp4" }); x.end(); }); await new Promise(ok => manda.listen(0, "127.0.0.1", ok));
  const m1 = await mirar(`http://127.0.0.1:${manda.address().port}/movie/u/p/1.mp4`, 2000), m2 = await mirar(b + "/no-existe.mp4", 2000), m3 = await mirar("http://127.0.0.1:9/1.mp4", 2000); manda.close();
  r.mira_el_principio = m1.http === 206 && m1.saltos.length === 2 && m1.saltos[1].a === b && Buffer.from(m1.b64, "base64").length === 2000 && m1.largo > 2000 && m2.http === 404 && m3.error === "rechaza";
  turno._olvidar(); peli("p4", ["http://no.existe.invalid/movie/u/p/1.mp4", b + "/no-existe.mp4"]);
  await web("__salidas = []; 1"); await espera(3500);
  const y4 = ((await web("__salidas")).find(x => x[0] === "p4") || [])[4] || {}; r.peli_sin_servidor = y4.fallo?.causa === "red" && !y4.fallos?.length;
  r.sin_curl = !registro.texto().includes("[curl]");
  const f1 = new FalloPeli({ causa: "rechazada", http: 403 }); r.peli_ocupada = !f1.delTitulo && f1.texto(true).includes("403");
  const ass = rep.lineasAss('<b>a</b><br><font color="#ff0000">b</font>&nbsp;{c');
  r.ass = ass.length === 2 && ass[0].includes("\\b1") && ass[0].endsWith("}a") && ass[1].includes("&H0000ff&") && ass[1].endsWith("\\h\\{c");
  r.ass_parte_lineas = rep.lineasAss("palabra ".repeat(20)).length >= 4;
  return r;
}

function pruebaDeHumo() {
  const errores = [];
  ventana.webContents.on("console-message", (e) => { if (e.level === "error") errores.push(e.message); });
  ventana.webContents.once("did-finish-load", () => setTimeout(async () => {
    let r = null;
    try { r = await ventana.webContents.executeJavaScript(process.env.TVSP_PRUEBA_JS || "({ nativo: typeof Nativo, escritorio: EN_ESCRITORIO, titulo: document.title })"); }
    catch (e) { errores.push(String(e)); }
    if (process.env.TVSP_PRUEBA_CUENTA) try { r = await require("./pruebas/conexiones")(process.env.TVSP_PRUEBA_CUENTA, nativo); } catch (e) { errores.push(String(e && e.stack || e)); }
    if (process.env.TVSP_PRUEBA_REPRODUCTOR) try { r = await pruebaReproductor(); } catch (e) { errores.push(String(e && e.stack || e)); }
    console.log("PRUEBA " + JSON.stringify({ resultado: r, errores, registro: registro.texto().split("\n").slice(-30).join("\n") }));
    saliendo = true; app.exit(errores.length ? 1 : 0);
  }, Number(process.env.TVSP_PRUEBA_ESPERA || 4000)));
}

function mostrar() {
  if (!ventana) crearVentana();
  if (ventana.isMinimized()) ventana.restore();
  ventana.show(); ventana.focus();
}

function ponerBandeja() {
  if (bandeja) return;
  bandeja = new Tray(nativeImage.createFromPath(path.join(__dirname, "icono.png")).resize({ width: 22, height: 22 }));
  bandeja.setToolTip("Telón");
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir", click: mostrar },
    { type: "separator" },
    { label: "Salir", click: () => { saliendo = true; app.quit(); } },
  ]));
  bandeja.on("click", mostrar);
}

app.on("second-instance", mostrar);
// Al salir: primero cerrar el vídeo, guardar por dónde iba y avisar a la caja; luego, de verdad
app.on("before-quit", e => {
  saliendo = true;
  if (cerrado) return;
  e.preventDefault();
  if (ventana && !ventana.isDestroyed()) ventana.hide();
  nativo.cerrar().catch(() => {}).then(() => { cerrado = true; app.quit(); });
});
app.on("window-all-closed", () => { if (saliendo || !(nativo.hayPendientes() || OCULTA)) app.quit(); });

app.whenReady().then(() => {
  app.setAppUserModelId("es.ivan.tvsp");                 // Windows: nombre en las notificaciones
  protocol.handle("tvsp", servir);
  // Lo que pide la web: síncrono (devuelve algo) o no
  ipcMain.on("nativo-sinc", (e, metodo, args) => {
    try { e.returnValue = nativo.llamar(metodo, args); }
    catch (err) { registro.apuntar(`Error en ${metodo}: ${err.message}`); e.returnValue = null; }
  });
  ipcMain.on("nativo", (e, metodo, args) => {
    try { nativo.llamar(metodo, args); } catch (err) { registro.apuntar(`Error en ${metodo}: ${err.message}`); }
  });
  nativo.empezar({ mostrar, avisoSinMpv });
  crearVentana();
});

/** Sin mpv no se puede ver nada: explicar cómo instalarlo (en Windows va dentro del instalador). */
function avisoSinMpv() {
  const linux = process.platform === "linux";
  dialog.showMessageBox(ventana, {
    type: "warning", title: "Falta el reproductor mpv",
    message: "Para ver los canales hace falta el reproductor mpv.",
    detail: linux ? "Instálalo con:\n\n  sudo apt install mpv\n\n(o desde la tienda de aplicaciones de tu Linux) y vuelve a intentarlo."
      : "Vuelve a instalar la app: mpv va incluido en el instalador.",
  });
}

module.exports = { CARPETA_WEB, version: () => app.getVersion(), nombreEquipo: () => os.hostname() };

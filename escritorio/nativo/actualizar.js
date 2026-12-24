/* =============================================================================
   nativo/actualizar.js — Actualizar la app desde la propia app (como Actualizador.java).

   Cuándo y a cuál lo decide la web (web/js/datos/actualizar.js). Aquí:
     1. solo se descarga de las versiones publicadas en el repositorio de la app (ORIGEN);
     2. la huella SHA-256 tiene que ser la que publica GitHub (si no, se borra y no se instala);
     3. se instala según cómo esté puesta la app:
          Windows    el instalador, sin preguntas, encima de la que hay; al acabar se abre sola
          .deb       con la contraseña del ordenador (la ventana del sistema, pkexec); se vuelve a abrir
          AppImage   se cambia el archivo por el nuevo y se vuelve a abrir
   Contesta en window.alActualizar(estado, valor): bajando (0-100) · instalando · error (texto).
   ============================================================================= */
const { app, net } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const web = require("./web");
const registro = require("./registro");

const PRUEBA = process.env.TVSP_PRUEBA && process.env.TVSP_PRUEBA_ACTUALIZAR;       // solo en las pruebas automáticas: servidor local
const ORIGEN = PRUEBA || "https://github.com/ivannrd12/tv-series-peliculas/releases/download/";
const carpeta = () => path.join(app.getPath("temp"), "tvsp-actualizar");
const decir = (estado, valor = "") => web.llamar("alActualizar", estado, String(valor));
let trabajando = false;
const APPIMAGE = (process.env.TVSP_PRUEBA && process.env.TVSP_PRUEBA_APPIMAGE) || process.env.APPIMAGE;

/** win · deb · appimage · "" (desde el código: no se actualiza sola) */
function tipo() {
  if (APPIMAGE) return "appimage";
  if (!app.isPackaged) return "";
  if (process.platform === "win32") return "win";
  return process.platform === "linux" && process.execPath.startsWith("/opt/") ? "deb" : "";
}

/** Descarga a disco y devuelve la huella de lo que ha llegado. */
async function descargar(url, destino, tam) {
  const r = await net.fetch(url, { redirect: "follow" });
  if (!r.ok) throw new Error(`GitHub no da el archivo (${r.status})`);
  tam = tam || Number(r.headers.get("content-length")) || 0;
  const f = await fs.promises.open(destino, "w"), h = crypto.createHash("sha256");
  let hecho = 0, antes = -1;
  try {
    for await (const t of r.body) {
      await f.write(t); h.update(t); hecho += t.length;
      const p = tam ? Math.min(100, Math.floor(hecho * 100 / tam)) : 0;
      if (p !== antes) { antes = p; decir("bajando", p); }
    }
  } finally { await f.close(); }
  return h.digest("hex");
}

const buena = d => typeof d.url === "string" && d.url.startsWith(ORIGEN) && !d.url.includes("..") && /^TVSP-[\w.-]+\.(exe|deb|AppImage)$/.test(d.url.split("/").pop()) && /^[0-9a-f]{64}$/i.test(d.sha256 || "");

async function empezar(json) {
  if (trabajando) return;
  trabajando = true;
  try {
    const d = JSON.parse(json);
    if (!buena(d)) throw new Error("La descarga no es de la página oficial de la app");
    fs.mkdirSync(carpeta(), { recursive: true, mode: 0o700 });
    const archivo = path.join(carpeta(), d.url.split("/").pop());
    if ((await descargar(d.url, archivo, d.tam)).toLowerCase() !== d.sha256.toLowerCase()) { fs.unlinkSync(archivo); throw new Error("El archivo ha llegado dañado. Vuelve a intentarlo"); }
    registro.apuntar(`Actualización descargada y comprobada: ${path.basename(archivo)}`);
    decir("instalando");
    await instalar(archivo);
  } catch (e) {
    registro.apuntar("No se ha podido actualizar: " + e.message);
    decir("error", /net::|network|fetch/i.test(e.message) ? "Se ha cortado la descarga. ¿Hay internet?" : e.message);
  } finally { trabajando = false; }
}

/** Cerrar (guardando lo suyo) y abrirse otra vez cuando esta se haya cerrado del todo. */
function reabrir(exe) { app.relaunch({ execPath: exe, args: [] }); app.quit(); }

async function instalar(archivo) {
  const t = tipo();
  if (t === "win") {
    app.once("quit", () => { spawn(archivo, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore" }).unref(); });
    return app.quit();
  }
  if (t === "appimage") {
    const actual = APPIMAGE, nuevo = actual + ".nueva";
    try { fs.copyFileSync(archivo, nuevo); fs.chmodSync(nuevo, 0o755); fs.renameSync(nuevo, actual); }
    catch (e) { throw new Error("No tengo permiso para cambiar el archivo de la app en su carpeta"); }
    fs.unlinkSync(archivo);
    return PRUEBA ? decir("hecho") : reabrir(actual);
  }
  if (t === "deb") {
    const codigo = await new Promise(ok => { const p = spawn("pkexec", ["dpkg", "-i", archivo], { stdio: "ignore" }); p.on("error", () => ok(-1)); p.on("exit", c => ok(c)); });
    if (codigo === 126 || codigo === 127) throw new Error("No se ha instalado: hace falta la contraseña del ordenador");
    if (codigo !== 0) throw new Error(`No se ha podido instalar. Puedes hacerlo a mano: sudo apt install ${archivo}`);
    return reabrir(process.execPath);
  }
  throw new Error("Esta copia de la app no se puede actualizar sola");
}

/** Al abrir la app: fuera lo descargado la otra vez. */
function limpiar() { fs.rm(carpeta(), { recursive: true, force: true }, () => {}); }

module.exports = { tipo, empezar, limpiar, buena };

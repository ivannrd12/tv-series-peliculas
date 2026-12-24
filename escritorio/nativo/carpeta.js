/* nativo/carpeta.js — «Tus vídeos»: elegir una carpeta y decir qué vídeos hay (con subcarpetas). Como CarpetaVideos.java. */
const { dialog } = require("electron");
const fs = require("fs").promises;
const path = require("path");
const web = require("./web");

const VIDEO = /\.(mkv|mp4|m4v|avi|webm|mov|ts|mpg|mpeg|wmv)$/i, MAX = 3000, HONDO = 5;

async function elegir() {
  const r = await dialog.showOpenDialog(web.ventana(), { title: "Elige la carpeta de tus vídeos", properties: ["openDirectory"] }).catch(() => null);
  const c = r && !r.canceled && r.filePaths[0];
  web.llamar("alElegirCarpeta", c ? { id: c, nombre: path.basename(c) || c } : null);
}

/** [{ n: nombre, r: subcarpeta, u: ruta }] o null si la carpeta ya no está. */
async function videos(raiz) {
  const l = [];
  const recorrer = async (dir, ruta, nivel) => {
    for (const x of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }))) {
      if (l.length >= MAX || x.name.startsWith(".")) continue;
      const p = path.join(dir, x.name);
      if (x.isDirectory()) { if (nivel < HONDO) await recorrer(p, ruta ? ruta + "/" + x.name : x.name, nivel + 1).catch(() => {}); }
      else if (x.isFile() && VIDEO.test(x.name)) l.push({ n: x.name, r: ruta, u: p });
    }
  };
  try { await recorrer(raiz, "", 0); return l; } catch (e) { return null; }
}
module.exports = { elegir, videos };

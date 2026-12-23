/* =============================================================================
   nativo/escudos.js — El dibujo de las notificaciones de deportes: un escudo, o los dos
   de un partido juntos en la misma imagen (como Escudos.java en Android).
   ============================================================================= */
const { nativeImage, net } = require("electron");

const LADO = 256;
const guardados = new Map();                     // dirección → nativeImage

async function bajar(url) {
  if (guardados.has(url)) return guardados.get(url);
  if (!/^(https|data):/.test(url)) return null;
  const im = url.startsWith("data:") ? nativeImage.createFromDataURL(url)
    : nativeImage.createFromBuffer(Buffer.from(await (await net.fetch(url, { signal: AbortSignal.timeout(5000) })).arrayBuffer()));
  if (im.isEmpty()) return null;
  if (guardados.size > 60) guardados.clear();
  guardados.set(url, im);
  return im;
}

/** Copia una imagen (BGRA) en el lienzo, en (x0, y0), respetando lo transparente. */
function pegar(lienzo, im, x0, y0) {
  const { width: w, height: h } = im.getSize(), p = im.toBitmap();
  for (let y = 0; y < h && y0 + y < LADO; y++) for (let x = 0; x < w && x0 + x < LADO; x++) {
    const d = ((y0 + y) * LADO + x0 + x) * 4, s = (y * w + x) * 4, a = p[s + 3] / 255;
    for (let k = 0; k < 4; k++) lienzo[d + k] = Math.min(255, Math.round(p[s + k] + lienzo[d + k] * (1 - a)));      // (Electron da los colores ya multiplicados por la opacidad)
  }
}

/** Imagen para la notificación con uno o dos escudos; null si no se han podido descargar. */
async function imagen(urls) {
  const l = (await Promise.all(urls.slice(0, 2).map(u => bajar(u).catch(() => null)))).filter(Boolean);
  if (!l.length) return null;
  const lado = l.length === 1 ? LADO : 150, lienzo = Buffer.alloc(LADO * LADO * 4);
  l.forEach((im, i) => {
    const { width: w, height: h } = im.getSize(), k = lado / Math.max(w, h), chico = im.resize({ width: Math.round(w * k), height: Math.round(h * k), quality: "good" });
    const hueco = (lado - chico.getSize().width) >> 1, alto = (lado - chico.getSize().height) >> 1;
    pegar(lienzo, chico, (i ? LADO - lado : 0) + hueco, (i ? LADO - lado : 0) + alto);                     // el local arriba a la izquierda; el visitante, abajo a la derecha
  });
  return nativeImage.createFromBitmap(lienzo, { width: LADO, height: LADO });
}

module.exports = { imagen };

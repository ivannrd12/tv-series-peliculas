/* =============================================================================
   nativo/hls.js — Bajar un directo en HLS (.m3u8) a un archivo .ts.
   Un .m3u8 no es vídeo: es una lista de trozos que se renueva cada pocos segundos.
   Se pide la lista, se bajan los trozos nuevos en orden y se pegan uno detrás de otro.
   (Lo mismo que Hls.java en Android.) Cifrado (EXT-X-KEY): no se puede, da error.
   ============================================================================= */

/** Lee una lista: si es maestra, { mejor: url }; si no, { trozos: [{n, url}], duracion, fin, cifrada }. */
function leer(texto, base) {
  const lineas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lineas[0] || !lineas[0].startsWith("#EXTM3U")) throw new Error("el canal no es una lista HLS");
  let mejor = null, ancho = -1, secuencia = 0, duracion = 6, fin = false, cifrada = false;
  const trozos = [];
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (l.startsWith("#EXT-X-STREAM-INF")) {
      const b = +(/[:,]BANDWIDTH=(\d+)/.exec(l) || [0, 0])[1], u = lineas.slice(i + 1).find(x => !x.startsWith("#"));
      if (u && b > ancho) { ancho = b; mejor = new URL(u, base).href; }
    } else if (l.startsWith("#EXT-X-MEDIA-SEQUENCE:")) secuencia = +l.slice(22) || 0;
    else if (l.startsWith("#EXT-X-TARGETDURATION:")) duracion = +l.slice(22) || 6;
    else if (l.startsWith("#EXT-X-KEY") && !/METHOD=NONE/.test(l)) cifrada = true;
    else if (l === "#EXT-X-ENDLIST") fin = true;
    else if (!l.startsWith("#")) trozos.push({ n: secuencia + trozos.length, url: new URL(l, base).href });
  }
  return mejor ? { mejor } : { trozos, duracion, fin, cifrada };
}

/**
 * Baja el directo hasta que se corte (lanza un error) o parar() diga que ya vale.
 *   pedir(url) → respuesta de fetch · escribir(trozo) → promesa · parar() → true para acabar
 */
async function bajar({ url, pedir, escribir, parar, dormir = ms => new Promise(ok => setTimeout(ok, ms)) }) {
  const texto = async u => { const r = await pedir(u); if (!r.ok) throw new Error("El servidor contestó " + r.status); return [await r.text(), r.url || u]; };
  let [t, base] = await texto(url), l = leer(t, base);
  if (l.mejor) { url = l.mejor; [t, base] = await texto(url); l = leer(t, base); }
  let ultimo = -1, sinNuevos = 0;
  while (!parar()) {
    if (l.cifrada) throw new Error("el canal va cifrado y no se puede grabar");
    if (l.trozos && l.trozos.length && l.trozos.at(-1).n < ultimo) ultimo = -1;       // el servidor ha empezado de cero
    let nuevos = (l.trozos || []).filter(x => x.n > ultimo);
    if (ultimo < 0) nuevos = nuevos.slice(-3);                                         // al empezar, solo lo último
    for (const x of nuevos) {
      if (parar()) return;
      const r = await pedir(x.url);
      if (!r.ok) throw new Error("El servidor contestó " + r.status);
      for await (const b of r.body) await escribir(b);
      ultimo = x.n;
    }
    if (l.fin) throw new Error("La emisión se ha cortado");
    sinNuevos = nuevos.length ? 0 : sinNuevos + 1;
    if (sinNuevos > 12) throw new Error("La emisión se ha parado");
    await dormir(Math.max(1000, l.duracion * 500));
    if (parar()) return;
    [t, base] = await texto(url); l = leer(t, base);
  }
}

module.exports = { leer, bajar };

/* =============================================================================
   nativo/dlna.js — Teles sin nuestra app pero con DLNA (Samsung, LG…), como Dlna.java.
     buscar()  pregunta en la red "¿qué teles hay?" (SSDP) y lee la ficha de cada una;
     porIp()   lo mismo, a una IP concreta (si la tele no aparece sola);
     enviar()  le dice a la tele "reproduce este enlace" y "dale al play". El vídeo lo
               descarga la tele. Muchos proveedores rechazan a las teles, así que primero
               se prueba a través de la caja de casa (/relevo), si hay una encendida.
   ============================================================================= */
const dgram = require("dgram");
const os = require("os");
const { net } = require("electron");
const registro = require("./registro");

const AVT = "urn:schemas-upnp-org:service:AVTransport:1";
const dormir = ms => new Promise(ok => setTimeout(ok, ms));

async function pedir(url, opciones = {}, ms = 4000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await net.fetch(url, { ...opciones, signal: c.signal, cache: "no-store" }); } finally { clearTimeout(t); }
}

const pregunta = (st, host) => Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: ${host}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`);

/** Manda las preguntas por cada red del ordenador y junta las direcciones de las fichas que contesten. */
async function preguntar(tipos, destino, ms) {
  const fichas = new Set(), sockets = [];
  const redes = destino === "239.255.255.250"
    ? Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => a.address) : ["0.0.0.0"];
  const mandar = s => { for (const t of tipos) s.send(pregunta(t, destino + ":1900"), 1900, destino, () => {}); };
  for (const red of redes) {
    try {
      const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
      s.on("error", () => { try { s.close(); } catch (e) { /* ya cerrado */ } });
      s.on("message", m => { const l = /^LOCATION:\s*(\S+)/im.exec(m.toString()); if (l) fichas.add(l[1]); });
      s.bind(0, red, () => mandar(s));
      sockets.push(s);
    } catch (e) { /* esa red no deja */ }
  }
  await dormir(Math.min(1200, ms / 2));
  for (const s of sockets) try { mandar(s); } catch (e) { /* se cerró */ }        // otra vez, por si se perdió
  await dormir(ms - Math.min(1200, ms / 2));
  for (const s of sockets) try { s.close(); } catch (e) { /* ya cerrado */ }
  return [...fichas];
}

const etiqueta = (xml, n) => { const m = new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`).exec(xml); return m ? m[1].trim() : null; };
const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Ficha XML de una tele → { nombre, ip, dlna } o null si no sabe reproducir. */
function leerFicha(texto, ficha) {
  const servicio = [...texto.matchAll(/<service>([\s\S]*?)<\/service>/g)].map(m => m[1]).find(s => s.includes("AVTransport"));
  const control = servicio && etiqueta(servicio, "controlURL");
  if (!control) return null;
  const u = new URL(control, etiqueta(texto, "URLBase") || ficha);
  return { nombre: (etiqueta(texto, "friendlyName") || u.hostname).replace(/&amp;/g, "&").replace(/^\[TV\]\s*/, "").trim(), ip: u.hostname, dlna: u.href };
}
async function ficha(url) { try { const r = await pedir(url, {}, 3000); return r.ok ? leerFicha(await r.text(), url) : null; } catch (e) { return null; } }

async function buscar(ms = 3500) {
  const fichas = await preguntar(["urn:schemas-upnp-org:device:MediaRenderer:1", AVT, "ssdp:all"], "239.255.255.250", ms);
  const teles = (await Promise.all(fichas.map(ficha))).filter(Boolean);
  return teles.filter((t, i) => teles.findIndex(x => x.ip === t.ip) === i);
}

async function porIp(ip) {
  const samsung = await ficha(`http://${ip}:9197/dmr`);              // dirección fija de las Samsung
  if (samsung) return samsung;
  for (const f of await preguntar(["urn:schemas-upnp-org:device:MediaRenderer:1", "ssdp:all"], ip, 2500)) { const t = await ficha(f); if (t) return t; }
  return null;
}

async function orden(control, accion, args = "") {
  const r = await pedir(control, { method: "POST", headers: { "content-type": 'text/xml; charset="utf-8"', soapaction: `"${AVT}#${accion}"` },
    body: `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${accion} xmlns:u="${AVT}"><InstanceID>0</InstanceID>${args}</u:${accion}></s:Body></s:Envelope>` }, 8000);
  if (!r.ok) throw new Error(`${accion} → ${r.status}`);
  return r.text();
}
const estado = async control => etiqueta(await orden(control, "GetTransportInfo"), "CurrentTransportState");
const PARADA = ["STOPPED", "NO_MEDIA_PRESENT"];

/** Descripción del vídeo: sin ella muchas Samsung no aceptan el enlace. */
function metadatos(original, url, titulo, directo) {
  const u = original.toLowerCase();
  const tipo = u.includes(".m3u8") ? "application/vnd.apple.mpegurl" : u.includes(".mkv") ? "video/x-mkv"
    : /\.(mp4|m4v)/.test(u) ? "video/mp4" : u.includes(".avi") ? "video/x-msvideo" : "video/mpeg";
  const extra = (directo ? "DLNA.ORG_OP=00;DLNA.ORG_CI=1" : "DLNA.ORG_OP=01;DLNA.ORG_CI=0") + ";DLNA.ORG_FLAGS=01700000000000000000000000000000";
  return `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${xml(titulo)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:${tipo}:${extra}">${xml(url)}</res></item></DIDL-Lite>`;
}
const hhmmss = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60].map((x, i) => i ? String(x).padStart(2, "0") : x).join(":");

/** {dlna, urls, titulo, inicio, directo, relevos, firma} → true si la tele se ha quedado reproduciendo. */
async function enviar(d) {
  const hls = u => /\.m3u8/i.test(u), sueltos = d.urls.filter(u => !hls(u)), cola = [];
  for (const caja of d.relevos || []) {
    try { if (!(await pedir(caja + "/hola", {}, 1500)).ok) continue; } catch (e) { continue; }
    for (const u of sueltos) cola.push([`${caja}/relevo?u=${encodeURIComponent(u)}${d.firma ? "&" + d.firma : ""}`, u]);
    break;                                                            // con una caja basta
  }
  for (const u of [...sueltos, ...d.urls.filter(hls)]) cola.push([u, u]);
  for (const [url, original] of cola) {
    try {
      await orden(d.dlna, "Stop").catch(() => {});                   // por si estaba con otra cosa
      await orden(d.dlna, "SetAVTransportURI", `<CurrentURI>${xml(url)}</CurrentURI><CurrentURIMetaData>${xml(metadatos(original, url, d.titulo, d.directo))}</CurrentURIMetaData>`);
      await orden(d.dlna, "Play", "<Speed>1</Speed>");
      let va = false;
      for (let i = 0; i < 15 && !va; i++) {
        await dormir(1000);
        const e = await estado(d.dlna);
        if (e === "PLAYING") va = true; else if (PARADA.includes(e) && i >= 5) break;
      }
      if (!va) continue;
      if (!d.directo && d.inicio > 5) await orden(d.dlna, "Seek", `<Unit>REL_TIME</Unit><Target>${hhmmss(d.inicio)}</Target>`).catch(() => {});
      // La Samsung a veces empieza y a los pocos segundos lo deja: se vigila un rato antes de darlo por bueno
      for (let i = 0; i < 6 && va; i++) { await dormir(1000); if (PARADA.includes(await estado(d.dlna))) va = false; }
      if (va) return true;
    } catch (e) { registro.apuntar("DLNA: " + e.message); }
  }
  return false;
}

module.exports = { buscar, porIp, enviar, leerFicha, metadatos };

/* =============================================================================
   nativo/mirainicio.js — Qué contesta un servidor cuando se le pide un vídeo, sin abrir mpv: solo el principio,
   siguiendo a mano las redirecciones para saber qué servidor lo manda de verdad. Igual que MiraInicio.java.
   Lo entiende (y tapa los nombres) web/js/datos/comprobar.js.
   ============================================================================= */
const http = require("http");
const https = require("https");
const turno = require("./turno");
const AGENTE = "VLC/3.0.20 LibVLC/3.0.20";

const servidor = u => `${u.protocol}//${u.hostname}:${u.port || (u.protocol === "https:" ? 443 : 80)}`;

function error(e) {
  const c = String(e.code || ""), m = `${c} ${e.message || ""}`;
  if (/ENOTFOUND|EAI_AGAIN/.test(c)) return "dns";
  if (/TIEMPO|ETIMEDOUT|ESOCKETTIMEDOUT/.test(m)) return "tiempo";
  if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|EPROTO|ERR_SSL/.test(m)) return "certificado";
  if (c === "ECONNREFUSED") return "rechaza";
  if (/ECONNRESET|EPIPE|HPE_|aborted|socket hang up/i.test(m)) return "corta";
  return "red";
}

/** Una petición: { http, va (a dónde manda), tipo, largo, rango, cuerpo }. */
function pedir(url, bytes, hasta) {
  return new Promise((ok, mal) => {
    const trozos = []; let total = 0, hecho = false;
    const r = (url.protocol === "https:" ? https : http).get(url, { agent: false, headers: { "User-Agent": AGENTE, "Accept-Encoding": "identity", Range: `bytes=0-${bytes - 1}` } }, x => {
      const fin = () => { if (hecho) return; hecho = true; clearTimeout(t); r.destroy();
        const rango = /\/(\d+)\s*$/.exec(x.headers["content-range"] || "");
        ok({ http: x.statusCode, va: x.headers.location, tipo: x.headers["content-type"] || "", rango: x.statusCode === 206, largo: +(rango ? rango[1] : x.headers["content-length"] || 0), cuerpo: Buffer.concat(trozos).subarray(0, bytes) }); };
      if (Math.floor(x.statusCode / 100) === 3 && x.headers.location) return fin();
      x.on("data", d => { trozos.push(d); total += d.length; if (total >= bytes || Date.now() > hasta) fin(); });
      x.on("end", fin); x.on("error", e => { if (total) fin(); else { hecho = true; clearTimeout(t); mal(e); } });
    });
    const t = setTimeout(() => { if (!hecho) r.destroy(new Error("TIEMPO")); }, 12_000);
    r.on("error", e => { if (!hecho) { hecho = true; clearTimeout(t); mal(e); } });
  });
}

/** { saltos: [{ http, a }], http, tipo, largo, rango, ms, b64, error } */
async function mirar(url, bytes = 262144) {
  await turno.mia.paso();
  const r = { saltos: [] }, t0 = Date.now();
  try {
    let u = new URL(url);
    for (let i = 0; i < 10; i++) {
      const salto = { http: 0, a: servidor(u) }; r.saltos.push(salto);
      const x = await pedir(u, bytes, t0 + 25_000);
      salto.http = x.http;
      if (x.va && Math.floor(x.http / 100) === 3) { u = new URL(x.va, u); continue; }
      Object.assign(r, { http: x.http, tipo: x.tipo, largo: x.largo, rango: x.rango, b64: x.cuerpo.toString("base64") });
      break;
    }
    if (!r.http) r.error = "corta";                          // no paran de mandar a otro sitio
  } catch (e) { r.error = error(e); }
  turno.mia.cerrando(turno.espera(100), r.http >= 200 && r.http < 300);
  r.ms = Date.now() - t0;
  return r;
}

module.exports = { mirar, error };

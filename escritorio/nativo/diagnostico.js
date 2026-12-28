/* =============================================================================
   nativo/diagnostico.js — «¿Por qué se corta?» (como DiagnosticoCortes.java en Android).
   Mide de verdad cada tramo del camino y dice en claro dónde está el problema:
     1. la red de casa (señal del Wi‑Fi)     2. internet (bajando 3 MB de Cloudflare)
     3. el servidor del proveedor            4. lo que llega del canal frente a lo que necesita
   Si el canal no ha llegado a abrirse, además, qué contestó el servidor y cómo está la cuenta: no es lo mismo
   «la está usando otro aparato» que «tu proveedor no da este canal».
   ============================================================================= */
const { net: red } = require("electron");
const net = require("net");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");
const registro = require("./registro");
const { AGENTE } = require("./red");

const mb = v => (v >= 10 ? v.toFixed(0) : v.toFixed(1)).replace(".", ",");

/** Señal del Wi‑Fi en % (o null si va por cable o no se sabe). */
function wifi() {
  return new Promise(ok => {
    if (process.platform === "win32") {
      execFile("netsh", ["wlan", "show", "interfaces"], { timeout: 3000, windowsHide: true }, (e, t) => {
        const m = !e && /(\d{1,3})\s?%/.exec(String(t)); ok(m ? +m[1] : null);
      });
    } else {
      try {                                        // "wlan0: 0000   54.  -56.  -256 …" (calidad sobre 70)
        const l = fs.readFileSync("/proc/net/wireless", "utf8").split("\n").slice(2).find(x => x.trim());
        ok(l ? Math.min(100, Math.round(parseFloat(l.trim().split(/\s+/)[2]) / 70 * 100)) : null);
      } catch (e) { ok(null); }
    }
  });
}

async function pedir(url, ms, leer) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await red.fetch(url, { signal: c.signal, headers: { "user-agent": AGENTE }, cache: "no-store" }); return await leer(r); }
  finally { clearTimeout(t); }
}

/** Mb/s de verdad bajando 3 MB (o -1 si no hay internet). */
async function internet() {
  const t0 = Date.now(); let bytes = 0;
  try {
    await pedir("https://speed.cloudflare.com/__down?bytes=3000000", 8000, async r => { for await (const x of r.body) bytes += x.length; });
  } catch (e) { if (!bytes) return -1; }
  return bytes * 8 / 1e6 / Math.max(0.2, (Date.now() - t0) / 1000);
}

/** Lo que tarda en contestar el servidor (ms) o -1. */
const conectar = (host, puerto) => new Promise(ok => {
  const t0 = Date.now(), s = net.connect({ host, port: puerto });
  s.setTimeout(4000);
  s.on("connect", () => { ok(Date.now() - t0); s.destroy(); });
  s.on("timeout", () => { ok(-1); s.destroy(); });
  s.on("error", () => ok(-1));
});

/** Un canal que no se abre, con la red bien: ¿es la cuenta o es ese canal? (lo mismo en DiagnosticoCortes.java y Diagnostico.swift)
 *  no: { causa, http } (fallopeli.js) · cuenta: el user_info del proveedor, o null si no lo dice. "" = no está claro. */
function deEseCanal(no, cuenta) {
  const error = no.http ? ` (error ${no.http})` : "", usa = +cuenta?.active_cons || 0, maximo = +cuenta?.max_connections || 0;
  if (no.causa === "no_esta") return `Tu proveedor no tiene ahora este canal${error}. Actualiza la lista en Ajustes o prueba con otro.`;
  if (!cuenta) return no.causa === "rechazada" ? `El servidor no deja ver este canal${error}. Puede que tu cuenta se esté usando en otro aparato, o que haya caducado.` : "";
  if (cuenta.status ? cuenta.status !== "Active" : +cuenta.auth !== 1) return "Tu cuenta no está activa: puede que haya caducado. Pregunta a tu proveedor.";
  if (maximo > 0 && usa >= maximo) return `Tu proveedor dice que la cuenta está en uso (${usa} de ${maximo})${error}. Si acabas de cerrar algo, espera un minuto y prueba otra vez.`;
  return `Tu proveedor no está dando este canal ahora${error}. Tu cuenta y tu internet van bien: prueba con otro.`;
}

/** canal: { url, recibe (bits/s, -1 = no se sabe), necesita (bits/s, 0 = no se sabe), reconexiones, no: lo que contestó si no ha llegado a verse } → { conclusion, lineas } */
async function analizar(canal) {
  const lineas = [];
  const hayRed = Object.values(os.networkInterfaces()).flat().some(a => a && !a.internal);
  let host = "", puerto = 80, codigo = 0, cuenta = null;
  try { const u = new URL(canal.url); host = u.hostname; puerto = +u.port || (u.protocol === "https:" ? 443 : 80); } catch (e) { /* rara */ }
  const [senal, mbps, ms] = await Promise.all([wifi(), internet(), host ? conectar(host, puerto) : -1]);
  const m = /^(https?:\/\/[^/]+)\/(?:live\/)?([^/]+)\/([^/]+)\/\d+/.exec(canal.url || "");
  if (m && ms >= 0) try { codigo = await pedir(`${m[1]}/player_api.php?username=${m[2]}&password=${m[3]}`, 6000, async r => { try { cuenta = JSON.parse(await r.text()).user_info || null; } catch (e) { /* no es de los que lo dicen */ } return r.status; }); } catch (e) { /* no contesta */ }

  const debil = senal !== null && senal < 40;
  if (!hayRed) lineas.push("✗ Sin conexión a ninguna red");
  else if (senal !== null) lineas.push(`${debil ? "✗" : "✓"} Wi‑Fi: señal del ${senal} %`);
  else lineas.push("✓ Conectado a la red de casa");
  lineas.push(mbps < 0 ? (ms < 0 ? "✗ Internet no responde" : "· No se ha podido medir la velocidad de internet") : `${mbps < 8 ? "✗" : "✓"} Internet: ${mb(mbps)} Mb/s`);
  const servidor = "el servidor del proveedor" + (host ? ` (${host})` : "");
  lineas.push(ms < 0 ? "✗ El servidor del proveedor no responde"
    : `${ms > 800 || codigo >= 400 ? "✗" : "✓"} Servidor del proveedor: responde en ${ms} ms${codigo >= 400 ? ` pero rechaza la cuenta (error ${codigo})` : ""}`);
  const corto = canal.recibe >= 0 && canal.necesita > 0 && canal.recibe < canal.necesita * 0.9;
  if (canal.recibe >= 0) lineas.push(`${corto ? "✗" : "✓"} Este canal llega a ${mb(canal.recibe / 1e6)} Mb/s${canal.necesita > 0 ? ` · necesita ${mb(canal.necesita / 1e6)}` : ""}`);
  if (canal.reconexiones > 0) lineas.push(`· Se ha tenido que reconectar ${canal.reconexiones} ${canal.reconexiones === 1 ? "vez" : "veces"}`);

  // De lo más cercano a casa a lo más lejano
  const delCanal = canal.no ? deEseCanal(canal.no, cuenta) : "";
  const conclusion = !hayRed ? "El ordenador no tiene conexión a la red. Revisa el Wi‑Fi o el cable."
    : debil ? `El problema está en tu casa: la señal Wi‑Fi de este ordenador es débil (${senal} %). Acércalo al router o conéctalo por cable.`
    : mbps < 0 && ms < 0 ? "No hay salida a internet. Revisa el router."
    : delCanal && ms >= 0 && ![401, 403, 404].includes(codigo) ? delCanal
    : mbps >= 0 && mbps < 8 ? `Tu conexión a internet va lenta ahora mismo (${mb(mbps)} Mb/s). Puede que otro aparato de casa esté descargando.`
    : ms < 0 ? `Tu internet va bien, pero ${servidor} no responde. Es cosa del proveedor: espera unos minutos.`
    : [401, 403, 404].includes(codigo) ? `Tu internet va bien, pero ${servidor} rechaza la cuenta. Puede que otro aparato la esté usando o que haya caducado.`
    : corto ? `Tu internet va bien${mbps > 0 ? ` (${mb(mbps)} Mb/s)` : ""}, pero el proveedor solo está enviando este canal a ${mb(canal.recibe / 1e6)} Mb/s y necesita ${mb(canal.necesita / 1e6)}. Suele pasar en partidos importantes.`
    : ms > 800 ? `Tu internet va bien, pero ${servidor} tarda mucho en responder (${ms} ms): está saturado.`
    : canal.reconexiones >= 3 ? `Tu red y el proveedor van bien, pero este canal se ha cortado ${canal.reconexiones} veces. Parece cosa de este canal: prueba otro.`
    : "Ahora mismo todo va bien (red, internet y proveedor). El corte fue momentáneo o es cosa de este canal.";
  registro.apuntar("Diagnóstico de corte: " + conclusion);
  return { conclusion, lineas };
}

module.exports = { analizar, deEseCanal };

/* =============================================================================
   nativo/hogar.js — Los aparatos de casa conectados con este, y hablar con ellos cifrado (lo mismo que Hogar.java y Hogar.swift).

     nombre() · ponerNombre(n)          cómo se llama este aparato (se cambia en Ajustes)
     lista() · olvidar(id)              con quién está conectado
     pedir(base, ruta, cuerpo, ms)      → { codigo, texto }. 401: no están conectados
     enlazar(base) … numero(n) · dejar()      conectar con otro: allí sale un número y aquí se escribe (→ window.alEnlazar)
   La parte de quien recibe (contestar, enseñar el número) está en puerta.js. Las cuentas, en cifra.js.

   Lo guardado de cada uno: { id: { nombre, papel: "tele" | "pc" | "movil", clave, por?: quién lo presentó, suya?: la clave con la que llama él, si es otra, no?: ya no nos conoce, t } }
   ============================================================================= */
const os = require("os");
const cifra = require("./cifra");

let almacen = null, traer = null, avisar = () => {};
/** almacen: { leer, guardar }; traer(url, { metodo, cuerpo (Buffer), ms }) → { codigo, cuerpo (Buffer) }; avisar(o): el estado de enlazar. */
function configurar(o) { almacen = o.almacen || almacen; traer = o.traer || traer; avisar = o.avisar || avisar; yo = null; }

let yo = null;
function mio() {
  if (yo) return yo;
  yo = almacen.leer("hogar", null) || { id: cifra.azar(8), nombre: "", aparatos: {}, fuera: {} };
  guardar();
  return yo;
}
const guardar = () => almacen.guardar("hogar", yo);
const id = () => mio().id;
const limpio = n => String(n || "").replace(/[\p{Cc}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);
const nombre = () => mio().nombre || limpio(`Ordenador ${os.hostname()}`);
function ponerNombre(n) { mio().nombre = limpio(n); guardar(); }

const de = x => mio().aparatos[x] || null;
const lista = () => Object.entries(mio().aparatos).map(([k, x]) => ({ id: k, nombre: x.nombre, papel: x.papel, por: x.por && de(x.por) ? de(x.por).nombre : "", ...(x.no ? { no: true } : {}), t: x.t }));
function poner(x, datos) { const m = mio(); m.aparatos[x] = { ...m.aparatos[x], t: Date.now(), ...datos, nombre: limpio(datos.nombre || m.aparatos[x]?.nombre) || "Un aparato" }; delete m.fuera[x]; guardar(); }
/** Fuera, y que no vuelva a entrar porque otro lo presente. */
function olvidar(x) { const m = mio(); delete m.aparatos[x]; m.fuera[x] = Date.now(); for (const k of Object.keys(m.fuera).sort((a, b) => m.fuera[b] - m.fuera[a]).slice(100)) delete m.fuera[k]; guardar(); for (const [b, s] of sesiones) if (s.id === x) sesiones.delete(b); }

// --- Pedir algo a otro -------------------------------------------------------------------------
const sesiones = new Map(), abriendo = new Map();          // base → { id, sid, k, n }
const json = r => { try { return JSON.parse(r.cuerpo.toString("utf8")); } catch (e) { return {}; } };

async function abrir(base, ms) {
  const h = json(await traer(base + "/hola", { ms }));
  if (!h.id) return { codigo: 426 };                       // una versión anterior de Telón: no sabe hablar así
  const x = de(h.id);
  if (!x) return { codigo: 401 };
  const a = cifra.azar(16), r = await traer(base + "/sesion", { metodo: "POST", cuerpo: Buffer.from(JSON.stringify({ de: id(), a, llamo: cifra.llamo(x.clave, id(), h.id, a), ...(x.por ? { por: x.por } : {}) })), ms }), d = json(r);
  if (r.codigo === 401) { if (x.por) olvidarSinMas(h.id); else if (!x.no) { x.no = true; guardar(); } return { codigo: 401 }; }
  if (r.codigo !== 200 || !/^[0-9a-f]{32}$/.test(d.b) || !/^[0-9a-f]{32}$/.test(d.s)) return { codigo: r.codigo === 200 ? 502 : r.codigo };
  return { codigo: 200, id: h.id, sid: d.s, k: cifra.sesion(x.clave, a, d.b, id(), h.id, d.s), n: 0 };
}
/** (Lo presentó otro y allí ya no vale: se vuelve a presentar solo la próxima vez, o hará falta el número.) */
function olvidarSinMas(x) { delete mio().aparatos[x]; guardar(); }

async function sesion(base, ms) {
  const s = sesiones.get(base); if (s) return s;
  if (!abriendo.has(base)) abriendo.set(base, abrir(base, ms).then(s => { if (s.codigo === 200) sesiones.set(base, s); return s; }).finally(() => abriendo.delete(base)));
  return abriendo.get(base);
}

/** Lo que se le pide a «base» (http://192.168.1.20:8738). cuerpo: texto o Buffer (con él, es POST). */
async function pedir(base, ruta, cuerpo = null, ms = 5000, otraVez = true) {
  const s = await sesion(base, ms);
  if (s.codigo !== 200) return { codigo: s.codigo, texto: "" };
  const n = ++s.n, r = await traer(`${base}/c?s=${s.sid}`, { metodo: "POST", cuerpo: cifra.cerrar(s.k.c, n, s.sid, cifra.juntar({ m: cuerpo == null ? "GET" : "POST", r: ruta, n: nombre(), p: module.exports.papel }, cuerpo)), ms });
  if (r.codigo !== 200) {                                  // 440: allí se ha cerrado la app y ha olvidado la sesión; se abre otra
    sesiones.delete(base);
    return otraVez && r.codigo === 440 ? pedir(base, ruta, cuerpo, ms, false) : { codigo: r.codigo, texto: "" };
  }
  const x = cifra.abrir(s.k.s, s.sid, r.cuerpo);
  if (x.n !== n) throw new Error("respuesta cambiada");
  if (de(s.id)?.no) { delete de(s.id).no; guardar(); }
  const { cabecera, cuerpo: c } = cifra.separar(x.claro);
  if (cabecera.nombre && de(s.id) && de(s.id).nombre !== limpio(cabecera.nombre)) { de(s.id).nombre = limpio(cabecera.nombre); guardar(); }
  return { codigo: cabecera.c, texto: c.toString("utf8") };
}

/** ¿Lo han quitado, aquí o en la tele que lo presentaba? Entonces no vale que lo presente nadie. */
const estaFuera = (x, por) => !!mio().fuera[x] || !!mio().quitados?.[por]?.includes(x);

/** A quién conoce una tele o un ordenador: los demás de casa que reciben cosas, con la clave para hablar con ellos sin otro número. */
async function presentarse(base) {
  const r = await pedir(base, "/casa"); if (r.codigo !== 200) return;
  const d = JSON.parse(r.texto), por = sesiones.get(base)?.id;
  if (!por) return;
  const m = mio(), fuera = (d.fuera || []).filter(x => /^[0-9a-f]{16}$/.test(x)).slice(0, 100);
  if (JSON.stringify(m.quitados?.[por] || []) !== JSON.stringify(fuera)) { m.quitados = { ...m.quitados, [por]: fuera }; guardar(); }
  for (const x of fuera) if (de(x)?.por === por) { olvidarSinMas(x); for (const [b, s] of sesiones) if (s.id === x) sesiones.delete(b); }
  for (const x of d.aparatos || []) if (x.id !== id() && /^[0-9a-f]{16}$/.test(x.id) && /^[0-9a-f]{64}$/.test(x.k) && !de(x.id) && !estaFuera(x.id, por)) poner(x.id, { nombre: x.nombre, papel: x.papel === "tele" ? "tele" : "pc", clave: x.k, por });
}

// --- Conectar (el que escribe el número) ----------------------------------------------------------
let enlace = null;                                          // { base, p, id, nombre, papel, pubS, compartido, pub }
async function enlazar(base) {
  dejar(); const e = enlace = { base };
  const decir = o => { if (enlace === e) avisar({ base, ...o }); };
  try {
    const mia = cifra.par(), r = await traer(base + "/enlazar", { metodo: "POST", cuerpo: Buffer.from(JSON.stringify({ paso: 1, de: id(), nombre: nombre(), papel: module.exports.papel, pub: mia.publica })), ms: 6000 }), d = json(r);
    if (enlace !== e) return;
    if (r.codigo === 404 || r.codigo === 403) return decir({ paso: "vieja" });
    if (r.codigo !== 200) return decir({ paso: r.codigo === 429 ? "espera" : "no" });
    Object.assign(e, { p: d.p, id: d.id, nombre: limpio(d.nombre), papel: d.papel, pubS: d.pub, pub: mia.publica, compartido: cifra.secreto(mia.privada, d.pub) });
    decir({ paso: "numero", nombre: e.nombre });
  } catch (x) { decir({ paso: "no" }); }
}
async function numero(texto) {
  const e = enlace, cifras = String(texto).replace(/\D/g, ""); if (!e?.p || cifras.length !== 6) return;
  const decir = o => { if (enlace === e) { if (o.paso !== "numero") enlace = null; avisar({ base: e.base, ...o }); } };
  const mandar = async o => { const r = await traer(e.base + "/enlazar", { metodo: "POST", cuerpo: Buffer.from(JSON.stringify({ p: e.p, ...o })), ms: 6000 }); if (r.codigo !== 200) throw Object.assign(new Error("no"), { codigo: r.codigo }); return json(r); };
  try {
    const azares = [];
    for (let i = 1; i <= 6; i++) {
      const n = cifra.azar(16), suyo = (await mandar({ paso: 2, i, sobre: cifra.sobre(n, "c", i, cifras[i - 1], e.pub, e.pubS) })).sobre, abre = (await mandar({ paso: 3, i, abre: n })).abre;
      if (!/^[0-9a-f]{32}$/.test(abre) || !cifra.iguales(suyo, cifra.sobre(abre, "s", i, cifras[i - 1], e.pub, e.pubS))) return decir({ paso: "mal" });
      azares.push(n, abre);
    }
    const clave = cifra.deEnlace(e.compartido, azares, id(), e.id, e.pub, e.pubS), r = await mandar({ paso: 4, confirmo: cifra.confirmo(clave, "c") });
    if (!cifra.iguales(r.confirmo, cifra.confirmo(clave, "s"))) return decir({ paso: "mal" });
    sesiones.delete(e.base);
    poner(e.id, { nombre: e.nombre, papel: e.papel === "tele" ? "tele" : "pc", clave, por: undefined, suya: undefined, no: undefined });
    await presentarse(e.base).catch(() => {});
    decir({ paso: "hecho", nombre: e.nombre, id: e.id });
  } catch (x) { decir({ paso: x.codigo === 401 ? "mal" : "no" }); }
}
function dejar() { const e = enlace; enlace = null; if (e?.p) traer(e.base + "/enlazar", { metodo: "POST", cuerpo: Buffer.from(JSON.stringify({ p: e.p, paso: 0 })), ms: 2000 }).catch(() => {}); }

module.exports = { papel: "pc", configurar, id, nombre, ponerNombre, limpio, de, mio, guardar, poner, lista, olvidar, estaFuera, pedir, presentarse, enlazar, numero, dejar, _sesiones: sesiones };

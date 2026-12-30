/* =============================================================================
   nativo/puerta.js — Quien recibe: enseña el número para conectar otro aparato y abre lo que mandan los ya conectados (lo mismo que Puerta.java).
   Lo que no venga cifrado por un aparato conectado no pasa de aquí. Las cuentas, en cifra.js; lo guardado, en hogar.js.

     enlazar(d)            los pasos de conectar (POST /enlazar) → { codigo, cuerpo }
     sesion(d)             empezar a hablar (POST /sesion) → { codigo, cuerpo }
     atender(sid, b, hacer)   una petición cifrada (POST /c?s=…): hacer({ metodo, ruta, cuerpo, quien }) → { codigo, cuerpo }; devuelve la respuesta cifrada
   ============================================================================= */
const cifra = require("./cifra");
const hogar = require("./hogar");

const HEX32 = /^[0-9a-f]{32}$/, ID = /^[0-9a-f]{16}$/;
let ensenar = () => {}, quitar = () => {};
/** ensenar(nombre, numero, alCancelar): sale el número en la pantalla; quitar(): ya no hace falta. */
function configurar(o) { ensenar = o.ensenar || ensenar; quitar = o.quitar || quitar; }

// --- Conectar
let curso = null;                  // el único que se está conectando ahora
let malos = [];                    // cuándo han fallado los últimos: con cinco en diez minutos se deja de contestar un rato
const VALE = 3 * 60_000;
function fin(e, mal) { if (curso !== e) return; curso = null; clearTimeout(e.reloj); if (mal) malos.push(Date.now()); quitar(e.puesto); }

function enlazar(d) {
  const no = codigo => ({ codigo, cuerpo: "{}" }), si = o => ({ codigo: 200, cuerpo: JSON.stringify(o) }), e = curso;
  if (d.paso === 1) {
    malos = malos.filter(t => Date.now() - t < 10 * 60_000);
    if (malos.length >= 5 || (e && e.de !== d.de)) return no(429);
    if (!ID.test(d.de) || d.de === hogar.id()) return no(400);
    if (e) fin(e, e.i > 1 || !!e.suyo);
    const mia = cifra.par(); let compartido; try { compartido = cifra.secreto(mia.privada, d.pub); } catch (x) { return no(400); }
    const n = { p: cifra.azar(16), de: d.de, nombre: hogar.limpio(d.nombre) || "Un aparato", papel: ["tele", "pc", "movil"].includes(d.papel) ? d.papel : "movil", pubC: d.pub, pubS: mia.publica, compartido, i: 1, suyo: "", azares: [],
      numero: String(require("crypto").randomInt(0, 1_000_000)).padStart(6, "0") };
    curso = n; n.reloj = setTimeout(() => fin(n), VALE);
    n.puesto = ensenar(n.nombre, n.numero, () => fin(n));
    return si({ p: n.p, id: hogar.id(), nombre: hogar.nombre(), papel: hogar.papel, pub: n.pubS });
  }
  if (!e || !cifra.iguales(d.p || "", e.p)) return no(410);
  if (d.paso === 0) { fin(e); return si({}); }
  if (d.paso === 2 && d.i === e.i && !e.suyo && /^[0-9a-f]{64}$/.test(d.sobre)) { e.suyo = d.sobre; e.n = cifra.azar(16); return si({ sobre: cifra.sobre(e.n, "s", e.i, e.numero[e.i - 1], e.pubC, e.pubS) }); }
  if (d.paso === 3 && d.i === e.i && e.suyo && HEX32.test(d.abre)) {
    if (!cifra.iguales(e.suyo, cifra.sobre(d.abre, "c", e.i, e.numero[e.i - 1], e.pubC, e.pubS))) { fin(e, true); return no(401); }          // esa cifra no es: este número ya no vale
    e.azares.push(d.abre, e.n); e.suyo = ""; e.i++;
    return si({ abre: e.n });
  }
  if (d.paso === 4 && e.i === 7) {
    const clave = cifra.deEnlace(e.compartido, e.azares, e.de, hogar.id(), e.pubC, e.pubS), bien = cifra.iguales(d.confirmo || "", cifra.confirmo(clave, "c"));
    fin(e, !bien); if (!bien) return no(401);
    malos = []; hogar.poner(e.de, { nombre: e.nombre, papel: e.papel, clave, por: undefined, suya: undefined, no: undefined }); olvidarSesiones(e.de);
    return si({ confirmo: cifra.confirmo(clave, "s") });
  }
  fin(e, true); return no(400);
}

// --- Hablar
const sesiones = new Map();        // sid → { id, k, max, vistos }
function olvidarSesiones(id) { for (const [s, x] of sesiones) if (x.id === id) sesiones.delete(s); }
function sesion(d) {
  if (!ID.test(d.de) || !HEX32.test(d.a)) return { codigo: 400, cuerpo: "{}" };
  const x = hogar.de(d.de), por = ID.test(d.por || "") && !hogar.estaFuera(d.de, d.por) && hogar.de(d.por);
  const clave = [x?.clave, x?.suya, por && cifra.presentar(por.clave, d.por, d.de, hogar.id())].find(k => k && cifra.iguales(d.llamo || "", cifra.llamo(k, d.de, hogar.id(), d.a)));        // (la última: lo presenta uno que ya conocemos)
  if (!clave) return { codigo: 401, cuerpo: "{}" };
  if (!x) hogar.poner(d.de, { nombre: "Un aparato", papel: "movil", por: d.por, clave }); else if (clave !== x.clave && clave !== x.suya) hogar.poner(d.de, { suya: clave });
  const s = cifra.azar(16), b = cifra.azar(16);
  sesiones.set(s, { id: d.de, k: cifra.sesion(clave, d.a, b, d.de, hogar.id(), s), max: 0, vistos: new Set() });
  while (sesiones.size > 64) sesiones.delete(sesiones.keys().next().value);
  return { codigo: 200, cuerpo: JSON.stringify({ s, b }) };
}
/** null: no se entiende (sesión olvidada, algo repetido o cambiado por el camino): se contesta 440 y el otro abre otra sesión. */
async function atender(sid, b, hacer) {
  const s = sesiones.get(sid); if (!s) return null;
  let x; try { x = cifra.abrir(s.k.c, sid, b); } catch (e) { return null; }
  if (x.n <= s.max - 500 || s.vistos.has(x.n)) return null;
  s.vistos.add(x.n); s.max = Math.max(s.max, x.n); if (s.vistos.size > 1000) for (const v of s.vistos) if (v <= s.max - 500) s.vistos.delete(v);
  sesiones.delete(sid); sesiones.set(sid, s);              // (las más usadas, al final: se olvidan las otras)
  const yo = hogar.de(s.id); if (!yo) { sesiones.delete(sid); return null; }
  const { cabecera: c, cuerpo } = cifra.separar(x.claro), n = hogar.limpio(c.n);
  if ((n && n !== yo.nombre) || (c.p && c.p !== yo.papel)) hogar.poner(s.id, { nombre: n || yo.nombre, papel: ["tele", "pc", "movil"].includes(c.p) ? c.p : yo.papel });
  const r = c.r === "/casa" ? { codigo: 200, cuerpo: JSON.stringify(conocidos(s.id)) } : await hacer({ metodo: c.m, ruta: String(c.r || ""), cuerpo, quien: { id: s.id, nombre: hogar.de(s.id)?.nombre || "" } });
  return cifra.cerrar(s.k.s, x.n, sid, cifra.juntar({ c: r.codigo, nombre: hogar.nombre() }, r.cuerpo));
}
/** Los demás de casa que reciben cosas, con la clave para que hablen entre ellos, y los que ya no son de fiar. */
function conocidos(para) {
  const m = hogar.mio();
  return { aparatos: Object.entries(m.aparatos).filter(([k, x]) => k !== para && x.papel !== "movil").map(([k, x]) => ({ id: k, nombre: x.nombre, papel: x.papel, k: cifra.presentar(x.clave, m.id, para, k) })), fuera: Object.keys(m.fuera) };
}

module.exports = { configurar, enlazar, sesion, atender, conocidos, olvidarSesiones, hayCurso: () => !!curso };

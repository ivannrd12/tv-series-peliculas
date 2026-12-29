/* Cuántas conexiones abre el reproductor del ordenador, con un proveedor de una sola conexión que tarda un segundo en soltarla
   (pruebas/proveedor.py). Se mira que no haya de más, que nunca haya dos a la vez y que al cerrar no quede ninguna. Lo usa humo.sh. */
module.exports = async (base, nativo) => {
  const rep = require("../nativo/reproductor"), registro = require("../nativo/registro"), turno = require("../nativo/turno");
  const espera = ms => new Promise(ok => setTimeout(ok, ms)), r = {}, tabla = [];
  const pide = async x => (await fetch(base + x)).json(), canal = (n, x = "ts") => `${base}/live/ivan/secreta/${n}.${x}`, peli = (n, x) => `${base}/movie/ivan/secreta/${n}.${x}`;
  const abrir = d => { nativo.llamar("reproducir", [JSON.stringify({ canales: [], gi: -1, ajustes: { pantallaCompleta: false }, ...d })]); return Date.now(); };
  const hasta = async (f, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { const e = rep.estadoActual(); if (e && f(e)) return Date.now() - t; await espera(30); } return 0; };
  const cerrar = async (ya = false) => { if (ya) rep._salir(); else rep._pulsar("q"); await espera(450); const i = await pide("/informe"); for (let k = 0; k < 60 && rep.estadoActual(); k++) await espera(50); return i; };
  /** Una prueba: abre, espera a que se vea, hace «mientras» y cierra. lim: { abiertas, negadas, ms (lo que tarda en verse) } */
  const caso = async (nombre, d, lim, { mientras = async () => {}, ver = 4, suelta = 1, seVe = true, limpio = true } = {}) => {
    if (limpio) turno._olvidar();
    await fetch(`${base}/cero?suelta=${suelta}`);
    const t = abrir({ clave: nombre, titulo: nombre, ...d }); await espera(50);
    const ms = await hasta(e => e.clave === nombre && e.vistoDesde > 0 && e.pos > 0, 30) && Date.now() - t;
    if (ms) await espera(ver * 1000);
    const extra = await mientras(), i = await cerrar(), va = !!ms === seVe && i.max <= 1 && i.vivas === 0 && i.abiertas <= lim.abiertas && i.negadas <= lim.negadas && (!lim.ms || ms <= lim.ms) && extra !== false;
    tabla.push(`${va ? "✓" : "✗"} ${nombre}: se ve en ${ms} ms, abiertas ${i.abiertas}, negadas ${i.negadas}, a la vez ${i.max}, vivas al cerrar ${i.vivas}${extra === false ? " · lo de en medio, mal" : ""}`);
    if (!va) tabla.push(...i.sucesos.slice(-40).map(x => "      " + x), ...registro.texto().split("\n").slice(-12).map(x => "      | " + x));
    r["conexiones: " + nombre] = va;
  };
  const pos = () => rep.estadoActual()?.pos || 0, avanza = async s => { const a = pos(); await espera(s * 1000); return pos() - a > s * .7; };
  /** Saltar y esperar a que se vea allí. */
  const saltar = async (a, s = 12) => { rep._mpv("seek", a, "absolute"); return !!(await hasta(e => e.pos > a && e.pos < a + 20 && !e.esperando, s)) && avanza(1.5); };

  await caso("canal", { directo: true, urls: [canal(1001)] }, { abiertas: 1, negadas: 0, ms: 4000 });
  const dos = [{ c: "zapping", n: "Uno", u: [canal(1001)] }, { c: "z2", n: "Dos", u: [canal(1002)] }, { c: "z3", n: "Tres", u: [canal(1001)] }, { c: "z4", n: "Cuatro", u: [canal(1002)] }];
  await caso("zapping", { directo: true, urls: [canal(1001)], canales: dos }, { abiertas: 2, negadas: 5 }, { mientras: async () => { for (let k = 0; k < 3; k++) { rep._pulsar("UP"); await espera(200); } return !!(await hasta(e => e.clave === "z4" && e.vistoDesde && e.pos > 0, 10)) && avanza(2); } });
  await caso("canal que corta cada 5 s", { directo: true, urls: [canal(1003)] }, { abiertas: 5, negadas: 5 }, { suelta: .2, ver: 3, mientras: () => avanza(13) });
  await caso("canal que se queda mudo", { directo: true, urls: [canal(1011)] }, { abiertas: 2, negadas: 0 }, { suelta: .2, ver: 22 });
  await caso("no lo da, con emisión gratuita", { directo: true, urls: [canal(1004), canal(1004, "m3u8"), `${base}/libre/cadena.m3u8`], gi: 2 }, { abiertas: 0, negadas: 1, ms: 5000 }, { ver: 1 });
  await caso("no lo da nadie", { directo: true, urls: [canal(1004), canal(1004, "m3u8")] }, { abiertas: 0, negadas: 1 }, { seVe: false });
  await caso("falla (500)", { directo: true, urls: [canal(1006)] }, { abiertas: 0, negadas: 0 }, { seVe: false, mientras: async () => (await pide("/informe")).por["1006"] <= 2 });
  await caso("no contesta, y por otra dirección sí", { directo: true, urls: [canal(1005), canal(1001)] }, { abiertas: 1, negadas: 0, ms: 11_000 });
  await caso("redirige", { directo: true, urls: [canal(1007)] }, { abiertas: 1, negadas: 0, ms: 4000 });
  await caso("HLS sin decirlo", { directo: true, urls: [canal(1008)] }, { abiertas: 0, negadas: 0 });
  await caso("película", { urls: [peli(2001, "mp4")] }, { abiertas: 3, negadas: 8, ms: 4000 }, { mientras: async () => await saltar(150) && saltar(20) });
  await caso("película con el índice al final", { urls: [peli(2002, "mp4")] }, { abiertas: 4, negadas: 6, ms: 9000 });
  await caso("película .mkv", { urls: [peli(2003, "mkv")] }, { abiertas: 4, negadas: 8, ms: 4000 }, { mientras: () => saltar(170) });
  await caso("película .avi", { urls: [peli(2004, "avi")] }, { abiertas: 4, negadas: 8, ms: 9000 });
  await caso("película con el sonido aparte", { urls: [peli(2005, "mp4")] }, { abiertas: 9, negadas: 12, ms: 12_000 }, { mientras: () => avanza(12) });
  await caso("película que corta cada 2 MB", { urls: [peli(2006, "mkv")] }, { abiertas: 60, negadas: 60 }, { suelta: 0, mientras: () => avanza(12) });
  await caso("película que redirige", { urls: [peli(2011, "mkv")] }, { abiertas: 1, negadas: 0, ms: 4000 });
  await caso("de una película a un canal", { urls: [peli(2001, "mp4")] }, { abiertas: 2, negadas: 4 }, { mientras: async () => { abrir({ clave: "luego", titulo: "luego", directo: true, urls: [canal(1001)] }); return !!(await hasta(e => e.clave === "luego" && e.vistoDesde && e.pos > 0, 10)); } });
  // Un aparato que acaba de cerrar: el proveedor aún cuenta la suya. Se espera un poco, sin acribillarle
  await fetch(`${base}/cero?suelta=4`); turno._olvidar(); const c = new AbortController(); await fetch(canal(1001), { signal: c.signal }); await espera(300); c.abort(); await espera(100);
  const t = abrir({ clave: "otro", titulo: "otro", directo: true, urls: [canal(1002)], soltado: Date.now() }), ms = await hasta(e => e.vistoDesde > 0 && e.clave === "otro", 15), io = await cerrar();
  r["conexiones: otro aparato acaba de cerrar"] = !!ms && io.negadas <= 5 && io.max <= 1 && io.vivas === 0; tabla.push(`${r["conexiones: otro aparato acaba de cerrar"] ? "✓" : "✗"} otro aparato acaba de cerrar (4 s): se ve en ${Date.now() - t > 0 ? ms : 0} ms, negadas ${io.negadas}`);
  r["conexiones: lo que tarda otro aparato no cuenta como nuestro"] = turno.mia.tarda < 1000;
  // Se cierra antes de que conteste: tampoco queda nada
  await fetch(`${base}/cero`); abrir({ clave: "x", titulo: "x", directo: true, urls: [canal(1005)] }); await espera(700); await cerrar(true);
  await fetch(`${base}/cero`); abrir({ clave: "y", titulo: "y", urls: [peli(2003, "mkv")] }); await espera(60); const iy = await cerrar(true); await espera(300); const iz = await pide("/informe");
  r["conexiones: cerrar mientras abre"] = iy.vivas === 0 && iz.vivas === 0 && iz.abiertas <= 1;
  if (!r["conexiones: cerrar mientras abre"]) tabla.push("✗ cerrar mientras abre", ...iz.sucesos.map(x => "      " + x), ...registro.texto().split("\n").slice(-6).map(x => "      | " + x), "      " + JSON.stringify([iy.vivas, iz.vivas, iz.abiertas]));
  // Si es la propia app la que espera, se dice
  turno._olvidar(); turno.mia.aperturas = Array(20).fill(Date.now() - 26_000); const av = turno.mia.aviso();
  r["conexiones: el freno se explica"] = /^Muchas aperturas seguidas\. Espero 4 s/.test(av); turno._olvidar(); r["conexiones: sin freno no se dice nada"] = turno.mia.aviso() === "";
  console.log("TABLA\n" + tabla.join("\n") + "\nFIN TABLA");
  return r;
};

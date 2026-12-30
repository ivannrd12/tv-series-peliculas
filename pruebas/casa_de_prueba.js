/* =============================================================================
   casa_de_prueba.js — Un aparato de casa de mentira (una tele o un ordenador) que habla de verdad: lo mismo que contestan las apps, con
   escritorio/nativo/{cifra,hogar,puerta,viendo}.js. Sirve para probar Java (HogarTest.java), Swift (iphone/pruebas) y los emuladores contra él.

     node casa_de_prueba.js PUERTO [tele|pc] [nombre]
     GET /_num        el número que está enseñando ({ numero, nombre }), para poder escribirlo sin pantalla
     GET /_visto      lo que le han pedido ya descifrado, lo que ha llegado sin cifrar, y con quién está conectado
     GET /_presentar?a=ID&nombre=…&k=…   conocer otro aparato (para probar las presentaciones)
     node casa_de_prueba.js cliente BASE   conectarse él con otro: escribe por la salida «numero?» y lee el número por la entrada
     node casa_de_prueba.js cuentas > datos/cifra.json   los resultados que tienen que dar todas las versiones de cifra
   ============================================================================= */
const http = require("http"), path = require("path"), crypto = require("crypto"), N = path.join(__dirname, "..", "escritorio", "nativo") + path.sep;
const cifra = require(N + "cifra"), hogar = require(N + "hogar"), puerta = require(N + "puerta"), viendo = require(N + "viendo");
const guardado = {}, almacen = { leer: (n, x) => (guardado[n] ? JSON.parse(guardado[n]) : x), guardar: (n, v) => { guardado[n] = JSON.stringify(v); } };
const leer = p => new Promise((ok, mal) => { const l = []; p.on("data", x => l.push(x)); p.on("end", () => ok(Buffer.concat(l))); p.on("error", mal); });
const traer = (url, { metodo = "GET", cuerpo = null, ms = 5000 } = {}) => new Promise((ok, mal) => { const p = http.request(url, { method: metodo }, async r => ok({ codigo: r.statusCode, cuerpo: await leer(r) })); p.setTimeout(ms, () => p.destroy(new Error("no responde"))); p.on("error", mal); p.end(cuerpo || undefined); });

if (process.argv[2] === "cuentas") {
  const hex = (n, x) => String(x).repeat(n * 2).slice(0, n * 2), idC = "0011223344556677", idS = "8899aabbccddeeff";
  const clave = n => crypto.createPrivateKey({ key: { kty: "EC", crv: "P-256", ...claves[n] }, format: "jwk" });
  const claves = [0, 1].map(() => crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" })), [c, s] = [clave(0), clave(1)];
  const pub = k => crypto.createPublicKey(k).export({ type: "spki", format: "der" }).toString("hex"), pubC = pub(c), pubS = pub(s), compartido = cifra.secreto(c, pubS), azares = [1, 2, 3, 4, 5, 6, 7, 8, 9, "a", "b", "c"].map(x => hex(16, x));
  const k = cifra.deEnlace(compartido, azares, idC, idS, pubC, pubS), a = hex(16, "5"), b = hex(16, "6"), sid = hex(16, "7"), ses = cifra.sesion(k, a, b, idC, idS, sid), claro = cifra.juntar({ m: "POST", r: "/mando", n: "Móvil de Iván" }, '{"o":"arriba"}');
  const der = q => q.export({ type: "pkcs8", format: "der" }).toString("hex");
  console.log(JSON.stringify({ idC, idS, privadaC: der(c), privadaS: der(s), pubC, pubS, compartido: compartido.toString("hex"), azares, sobre: cifra.sobre(azares[0], "c", 1, "4", pubC, pubS), clave: k, confirmo: cifra.confirmo(k, "s"),
    presentar: cifra.presentar(k, idS, idC, "1234567890abcdef"), llamo: cifra.llamo(k, idC, idS, a), a, b, sid, sesionC: ses.c.toString("hex"), sesionS: ses.s.toString("hex"), claro: claro.toString("hex"), n: 258, cerrado: cifra.cerrar(ses.c, 258, sid, claro).toString("hex"),
    corta: "ABCDE23456", cifrarLista: cifra.deCorta("ABCDE23456").cifrar.toString("hex"), sellarLista: cifra.deCorta("ABCDE23456").sellar.toString("hex") }, null, 1));
} else if (process.argv[2] === "cliente") {
  const base = process.argv[3]; hogar.configurar({ almacen, traer, avisar: async o => {
    if (o.paso === "numero") { console.log("numero?"); process.stdin.once("data", d => hogar.numero(String(d))); return; }
    console.log(o.paso); if (o.paso !== "hecho") process.exit(1);
    const r = await hogar.pedir(base, "/viendo", JSON.stringify({ que: "Canal ñ", latido: true })), v = await hogar.pedir(base, "/viendo"); console.log(r.codigo, v.texto); process.exit(0);
  } }); hogar.ponerNombre("Portátil"); hogar.enlazar(base);
} else {
  const puerto = +process.argv[2]; hogar.papel = process.argv[3] || "tele"; let ahora = null; const pedido = [], claro = []; let sync = { v: 0, datos: {} };
  hogar.configurar({ almacen, traer }); hogar.ponerNombre(process.argv[4] || (hogar.papel === "tele" ? "Tele salón" : "Ordenador"));
  puerta.configurar({ ensenar: (nombre, numero) => (ahora = { nombre, numero }), quitar: () => { ahora = null; } });
  const hacer = async ({ metodo, ruta, cuerpo, quien }) => {
    const t = cuerpo.toString("utf8"), si = o => ({ codigo: 200, cuerpo: JSON.stringify(o) }), d = () => JSON.parse(t); pedido.push({ metodo, ruta, cuerpo: t.slice(0, 400), largo: cuerpo.length, quien });
    if (ruta === "/viendo") { if (metodo === "POST") { if ("que" in d()) viendo.poner(quien.id, quien.nombre, d().que, !!d().latido); if ("partido" in d()) viendo.partido(quien.id, quien.nombre, +d().partido || 0); return si({ ok: true }); } return si(viendo.lista()); }
    if (ruta === "/sync" && hogar.papel === "tele") { if (metodo === "GET") return si(sync); if ((d().base || 0) !== sync.v) return { codigo: 409, cuerpo: '{"conflicto":true}' }; sync = { v: sync.v + 1, datos: d().datos }; return si({ v: sync.v }); }
    if (/^\/(ver|mando|lista)\b/.test(ruta)) return si({ ok: true });
    return { codigo: 404, cuerpo: "{}" };
  };
  http.createServer(async (p, r) => {
    const u = new URL(p.url, "http://x"), b = await leer(p), di = (c, t) => { r.writeHead(c, { "access-control-allow-origin": "*" }); r.end(t); };
    if (u.pathname === "/_num") return di(200, JSON.stringify(ahora || {}));
    if (u.pathname === "/_visto") return di(200, JSON.stringify({ pedido, claro, aparatos: hogar.lista(), id: hogar.id() }));
    if (u.pathname === "/_presentar") { hogar.poner(u.searchParams.get("a"), { nombre: u.searchParams.get("nombre"), papel: "pc", clave: u.searchParams.get("k") }); return di(200, "{}"); }
    claro.push([p.method, p.url, b.toString("latin1").slice(0, 200)]); if (claro.length > 400) claro.shift();
    if (u.pathname === "/hola") return di(200, JSON.stringify({ nombre: hogar.nombre(), id: hogar.id(), ...(hogar.papel === "pc" ? { rol: "pc" } : {}) }));
    try {
      if (u.pathname === "/enlazar" || u.pathname === "/sesion") { const x = puerta[u.pathname.slice(1)](JSON.parse(b)); return di(x.codigo, x.cuerpo); }
      if (u.pathname === "/c") { const x = await puerta.atender(u.searchParams.get("s"), b, hacer); return di(x ? 200 : 440, x || ""); }
    } catch (e) { return di(400, String(e)); }
    di(404, "{}");
  }).listen(puerto, () => console.log("lista", hogar.id()));
}

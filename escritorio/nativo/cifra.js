/* =============================================================================
   nativo/cifra.js — Las cuentas de «los aparatos de casa»: conectar dos con un número de 6 cifras y cifrar todo lo que se dicen.
   Lo mismo en Cifra.java, Cifra.swift y pruebas/hogar.py (las cuatro dan los resultados de pruebas/datos/cifra.json).

   Conectar (una vez). La tele enseña un número y se escribe en el otro aparato:
     1. Cada uno hace un par de claves de usar y tirar (P‑256) y se mandan la pública. De ahí sale un secreto que quien escucha la Wi‑Fi no puede saber.
     2. Por si alguien se ha puesto en medio con sus propias claves, el número se comprueba cifra a cifra: los dos mandan primero un «sobre cerrado»
        (sobre) con la cifra y las claves públicas dentro, y luego lo abren. Quien no sepa el número tiene que acertar las seis a la primera,
        y cada número vale para un solo intento. (Es el método de Bluetooth para conectar dos aparatos con un número.)
     3. Queda una clave de 32 bytes solo para esos dos aparatos (deEnlace).
   Hablar. Cada vez que se abre la app, los dos ponen algo al azar y sacan de su clave otras dos, una por sentido (sesion). Todo va con AES‑256‑GCM:
   ni se puede leer ni cambiar, y repetir algo grabado no sirve (cada petición lleva su número).
   Presentar. Dos aparatos conectados con la misma tele se fían el uno del otro sin otro número: ella le da a uno la clave que el otro sabe calcular (presentar).
   ============================================================================= */
const crypto = require("crypto");

const azar = n => crypto.randomBytes(n).toString("hex");
const hmac = (clave, texto) => crypto.createHmac("sha256", clave).update(texto).digest();
/** HKDF‑SHA256 a 32 bytes. */
function hkdf(secreto, sal, info) {
  const prk = hmac(sal.length ? sal : Buffer.alloc(32), secreto);
  return hmac(prk, Buffer.concat([Buffer.from(info), Buffer.from([1])]));
}
const iguales = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

// --- Conectar
function par() { const p = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }); return { privada: p.privateKey, publica: p.publicKey.export({ type: "spki", format: "der" }).toString("hex") }; }
function secreto(privada, publica) {
  const k = crypto.createPublicKey({ key: Buffer.from(publica, "hex"), type: "spki", format: "der" });
  if (k.asymmetricKeyType !== "ec" || k.asymmetricKeyDetails.namedCurve !== "prime256v1") throw new Error("clave rara");
  return crypto.diffieHellman({ privateKey: privada, publicKey: k });
}
/** El sobre de una cifra. quien: "c" (el que escribe el número) o "s" (el que lo enseña); i: 1 a 6; n: algo al azar (hex), que es lo que lo abre. */
const sobre = (n, quien, i, cifra, pubC, pubS) => hmac(Buffer.from(n, "hex"), `telon1|${quien}|${i}|${cifra}|${pubC}|${pubS}`).toString("hex");
/** La clave de los dos aparatos. azares: lo que ha abierto cada sobre, en orden (c1 s1 c2 s2…). */
const deEnlace = (compartido, azares, idC, idS, pubC, pubS) => hkdf(compartido, crypto.createHash("sha256").update(azares.join("")).digest(), `telon1 enlace|${idC}|${idS}|${pubC}|${pubS}`).toString("hex");
const confirmo = (clave, quien) => hmac(Buffer.from(clave, "hex"), "telon1 confirmo|" + quien).toString("hex");
/** La clave entre X e Y, que Y saca de la suya con S (quien los presenta). */
const presentar = (claveSY, idS, idX, idY) => hkdf(Buffer.from(claveSY, "hex"), "", `telon1 presentar|${idS}|${idX}|${idY}`).toString("hex");

// --- Hablar
/** Con esto el que llama demuestra que tiene la clave (y el otro sabe con cuál contestarle, si tiene más de una). */
const llamo = (clave, idC, idS, a) => hmac(Buffer.from(clave, "hex"), `telon1 llamo|${idC}|${idS}|${a}`).toString("hex");
/** { c, s }: con qué cifra el que pide y con qué el que contesta. */
function sesion(clave, a, b, idC, idS, sid) {
  const de = q => hkdf(Buffer.from(clave, "hex"), Buffer.from(a + b), `telon1 sesion|${idC}|${idS}|${sid}|${q}`);
  return { c: de("c"), s: de("s") };
}
function cerrar(clave, n, sid, claro) {
  const nonce = Buffer.alloc(12); nonce.writeBigUInt64BE(BigInt(n), 4);
  const c = crypto.createCipheriv("aes-256-gcm", clave, nonce); c.setAAD(Buffer.from(sid));
  return Buffer.concat([nonce.subarray(4), c.update(claro), c.final(), c.getAuthTag()]);
}
/** { n, claro }. Si alguien lo ha tocado, o no es para nosotros, falla. */
function abrir(clave, sid, b) {
  if (b.length < 24) throw new Error("corto");
  const nonce = Buffer.concat([Buffer.alloc(4), b.subarray(0, 8)]), d = crypto.createDecipheriv("aes-256-gcm", clave, nonce);
  d.setAAD(Buffer.from(sid)); d.setAuthTag(b.subarray(b.length - 16));
  return { n: Number(b.readBigUInt64BE(0)), claro: Buffer.concat([d.update(b.subarray(8, b.length - 16)), d.final()]) };
}
/** Lo que va dentro: una línea con los datos de la petición o de la respuesta y, detrás, el contenido tal cual. */
const juntar = (cabecera, cuerpo) => Buffer.concat([Buffer.from(JSON.stringify(cabecera) + "\n"), Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo || "")]);
function separar(b) { const i = b.indexOf(10); return { cabecera: JSON.parse(b.subarray(0, i).toString("utf8")), cuerpo: b.subarray(i + 1) }; }

// --- La lista, desde el navegador de un móvil sin Telón (la página que enseña la tele): el QR lleva una clave de un solo uso que no viaja por la red
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";                    // (sin las que se confunden: I L O 0 1)
const claveCorta = () => Array.from(crypto.randomBytes(10), x => LETRAS[x % LETRAS.length]).join("");
/** Dos mil vueltas: probar claves a ciegas cuesta dos mil veces más. → { cifrar, sellar } */
function deCorta(corta) {
  let k = Buffer.from("telon1 lista|" + corta);
  for (let i = 0; i < 2000; i++) k = crypto.createHash("sha256").update(k).digest();
  return { cifrar: hmac(k, "cifrar"), sellar: hmac(k, "sellar") };
}
/** 16 bytes al azar + AES‑256‑CTR + sello de 32. */
function abrirLista(corta, b) {
  const k = deCorta(corta), sello = b.subarray(b.length - 32), dentro = b.subarray(0, b.length - 32);
  if (b.length < 49 || !crypto.timingSafeEqual(hmac(k.sellar, dentro), sello)) throw new Error("sello");
  const d = crypto.createDecipheriv("aes-256-ctr", k.cifrar, dentro.subarray(0, 16));
  return Buffer.concat([d.update(dentro.subarray(16)), d.final()]);
}

module.exports = { azar, hmac, hkdf, iguales, par, secreto, sobre, deEnlace, confirmo, presentar, llamo, sesion, cerrar, abrir, juntar, separar, claveCorta, deCorta, abrirLista, LETRAS };

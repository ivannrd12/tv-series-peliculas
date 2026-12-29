/* =============================================================================
   nativo/cortafuegos.js — ¿Deja Windows que los móviles de casa lleguen a este ordenador?

   La primera vez que se abre la app, Windows pregunta si la deja recibir conexiones. Si se dijo que no (o solo se marcó
   una clase de red y la de casa es de la otra), el móvil no encuentra este ordenador ni lo puede manejar, y nada lo explica.
     mirar()     "bien" · "cerrado" (Windows no deja entrar) · "" (no es Windows o no se sabe)
     permitir()  abre el permiso, solo para esta app, solo desde la propia red y solo en las redes «privadas» (las de casa). Si esta aún estaba
                 como «pública» la pone como privada: antes se ha preguntado si es la de casa. Windows pide confirmarlo
   ============================================================================= */
const { execFile } = require("child_process");
const path = require("path");
const registro = require("./registro");

const REGLAS = "HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules";
const correr = (que, args, ms) => new Promise(ok => execFile(que, args, { timeout: ms, windowsHide: true, maxBuffer: 20e6 }, (e, t) => ok(e ? null : String(t))));

/** Las reglas de entrada de esa app: "v2.31|Action=Block|Active=TRUE|Dir=In|Profile=Private|App=C:\…\TVSP.exe|…" → { deja, noDeja } por clase de red. */
function leerReglas(texto, exe) {
  const nombre = "\\" + path.win32.basename(exe).toLowerCase(), r = { deja: new Set(), noDeja: new Set() };
  for (const l of texto.split("\n")) {
    const c = {}; for (const x of l.trim().split("|")) { const i = x.indexOf("="); if (i > 0) (c[x.slice(0, i)] ||= []).push(x.slice(i + 1)); }
    if (!c.App || !c.App[0].toLowerCase().endsWith(nombre) || c.Active?.[0] !== "TRUE" || c.Dir?.[0] !== "In" || c.Protocol?.[0] === "17") continue;       // (17: UDP)
    for (const p of c.Profile || ["Private", "Public", "Domain"]) (c.Action?.[0] === "Block" ? r.noDeja : r.deja).add(p);
  }
  return r;
}

async function mirar(exe = process.execPath) {
  if (process.platform !== "win32") return "";
  const [reglas, clase] = await Promise.all([correr("reg", ["query", REGLAS], 6000),
    correr("powershell", ["-NoProfile", "-Command", "(Get-NetConnectionProfile | Select-Object -First 1).NetworkCategory"], 9000)]);
  if (reglas === null) return "";
  const r = leerReglas(reglas, exe), red = /Private|Public|Domain/.exec(clase || "")?.[0] || "Private";
  if (red === "Domain") return "";                             // la red de una empresa: ahí no se toca nada
  return r.noDeja.has(red) || !r.deja.has(red) ? "cerrado" : "bien";
}

/** Lo que se hace con el permiso de Windows: quitar las reglas de esta app (la de «no dejar» gana a todas) y poner la buena. */
const guion = exe => `$app = 'program=${exe.replace(/'/g, "''")}'
netsh advfirewall firewall delete rule name=all dir=in $app
netsh advfirewall firewall add rule name=Telon dir=in action=allow $app enable=yes profile=private remoteip=localsubnet
Get-NetConnectionProfile | Select-Object -First 1 | Where-Object { $_.NetworkCategory -eq 'Public' } | Set-NetConnectionProfile -NetworkCategory Private`;

async function permitir(exe = process.execPath) {
  if (process.platform !== "win32") return "";
  const orden = Buffer.from(guion(exe), "utf16le").toString("base64");
  await correr("powershell", ["-NoProfile", "-Command", `Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile -EncodedCommand ${orden}'`], 120_000);
  const r = await mirar(exe);
  registro.apuntar(r === "bien" ? "El cortafuegos de Windows ya deja llegar a los móviles de casa" : "El cortafuegos de Windows sigue sin dejar llegar a los móviles");
  return r;
}

module.exports = { mirar, permitir, leerReglas, guion };

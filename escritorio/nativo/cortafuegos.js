/* =============================================================================
   nativo/cortafuegos.js — ¿Deja Windows que los móviles de casa lleguen a este ordenador?

   La primera vez que se abre la app, Windows pregunta si la deja recibir conexiones. Si se dijo que no (o solo se marcó
   una clase de red y la de casa es de la otra), el móvil no encuentra este ordenador ni lo puede manejar, y nada lo explica.
     mirar()     "bien" · "cerrado" (Windows no deja entrar) · "" (no es Windows o no se sabe)
     permitir()  abre el permiso, solo para esta app y solo desde la propia red de casa. Windows pide confirmarlo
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
  return r.noDeja.has(red) || !r.deja.has(red) ? "cerrado" : "bien";
}

async function permitir(exe = process.execPath) {
  if (process.platform !== "win32") return "";
  const regla = `advfirewall firewall`, app = `program="${exe}"`;
  const orden = `/c "netsh ${regla} delete rule name=all dir=in ${app} & netsh ${regla} add rule name="Telon" dir=in action=allow ${app} enable=yes profile=private,public,domain remoteip=localsubnet"`;
  await correr("powershell", ["-NoProfile", "-Command", `Start-Process cmd -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '${orden.replace(/'/g, "''")}'`], 120_000);
  const r = await mirar(exe);
  registro.apuntar(r === "bien" ? "El cortafuegos de Windows ya deja llegar a los móviles de casa" : "El cortafuegos de Windows sigue sin dejar llegar a los móviles");
  return r;
}

module.exports = { mirar, permitir, leerReglas };

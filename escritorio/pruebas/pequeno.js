/* =============================================================================
   pruebas/pequeno.js — El vídeo en pequeño, con mpv de verdad y una pantalla (en GitHub, también en Windows).
   Mide la ventana de mpv: que se haga pequeña y se vaya a la esquina sin cortarse, que vuelva a su tamaño y que al abrir otra cosa no se quede así.
     electron pruebas/pequeno.js VIDEO [CARPETA_DE_FOTOS]
   ============================================================================= */
const { app, BrowserWindow, screen } = require("electron"), { execFileSync } = require("child_process"), os = require("os"), path = require("path"), fs = require("fs");
const [video, fotos] = process.argv.slice(2).filter(a => !a.startsWith("-") && !a.endsWith("pequeno.js")), WIN = process.platform === "win32";
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "pequeno-")));
const dormir = ms => new Promise(k => setTimeout(k, ms));
let mal = 0; const mira = (que, bien, dato) => { if (!bien) mal++; console.log(`  ${bien ? "✓" : "✗"} ${que}${bien ? "" : "  " + JSON.stringify(dato)}`); };

/** Dónde está la ventana de mpv, en píxeles de verdad. */
async function ventana(pid) {
  if (!WIN) return require("../nativo/moverx11").donde(pid);
  const ps = `Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, int[] r); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [void][N.W]::SetProcessDPIAware(); $r = New-Object int[] 4; [void][N.W]::GetWindowRect((Get-Process -Id ${pid}).MainWindowHandle, $r); $r -join ','`;
  const [x, y, x2, y2] = execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString().trim().split(",").map(Number);
  return { x, y, w: x2 - x, h: y2 - y };
}

app.whenReady().then(async () => {
  const r = require("../nativo/reproductor"), web = require("../nativo/web"), v = new BrowserWindow({ width: 900, height: 600 });
  await v.loadURL("data:text/html,<body style='background:navy'>"); web.usar(v);
  const dicho = []; web.llamar = (f, ...a) => { dicho.push([f, ...a]); return Promise.resolve(); };
  let delante = 0; r.configurar({ mostrar: () => delante++, sinMpv: () => { console.log("no hay mpv"); app.exit(2); } });
  const p = screen.getPrimaryDisplay(), px = n => n * p.scaleFactor, a = p.workArea, W = px(p.bounds.width), H = px(p.bounds.height), der = px(a.x + a.width), aba = px(a.y + a.height);
  const abrir = (clave, vez) => r.abrir(JSON.stringify({ clave, titulo: "Prueba " + clave, urls: [video], inicio: 0, vez, canales: [], ajustes: { pantallaCompleta: true } }));
  const foto = n => { if (fotos) r._mpv("screenshot-to-file", path.join(fotos, `pequeno-${n}.png`), "window"); }, mide = () => ventana(r._pid());
  const enEsquina = g => g.w < W * .45 && g.w > 250 && Math.abs(g.w / g.h - 16 / 9) < .1 && der - (g.x + g.w) >= 0 && der - (g.x + g.w) < 90 && aba - (g.y + g.h) >= 0 && aba - (g.y + g.h) < 90, entera = g => g.w >= W - 2 && g.h >= H - 2 && g.x <= 0 && g.y <= 0;
  // (en Windows medir para el programa un segundo: al acabar hay que dejarle leer lo que haya dicho mpv mientras)
  const hasta = async (f, s = 6) => { let g; for (let i = 0; i < s * 5; i++) { g = await mide().catch(() => null); if (g && f(g)) { await dormir(300); return [true, g]; } await dormir(200); } return [false, g]; };

  abrir("A", 1); await dormir(3500); let [ok, g] = await hasta(entera, 10); mira("se abre a pantalla completa", ok, [g, W, H]);
  r.minimizar(); [ok, g] = await hasta(enEsquina); mira("en pequeño, a la esquina", ok && delante === 1, [g, der, aba, delante]); await dormir(700); foto("1");
  const antes = r.estadoActual().pos; await dormir(2000); mira("y sigue viéndose, sin abrirlo otra vez", r.estadoActual().pos > antes + 1.2 && r.estadoActual().bien.size === 1, [antes, r.estadoActual().pos]);
  mira("con el mando del móvil, las flechas mueven la app y la pausa es del vídeo", r.orden("arriba") === false && r.orden("play") === true); r.orden("play");
  abrir("A", 2); [ok, g] = await hasta(entera); mira("lo mismo otra vez: a su tamaño, por donde iba", ok && r.estadoActual().pos > antes && r.estadoActual().datos.vez === 2, [g, r.estadoActual().pos]);
  r._pulsar("f"); [ok, g] = await hasta(x => x.w < W * .95 && x.w > W * .4 && x.x >= 0 && x.x + x.w <= W + 2); mira("al quitar la pantalla completa, una ventana normal y centrada", ok, g);
  r._pulsar("v"); [ok, g] = await hasta(enEsquina); mira("en pequeño desde la ventana (tecla V)", ok, g); r._pulsar("v"); [ok, g] = await hasta(x => x.w > W * .4 && x.w < W * .95); mira("y vuelta a la ventana", ok, g);
  r._pulsar("f"); [ok, g] = await hasta(entera); mira("y otra vez a pantalla completa (tecla F)", ok, [g, r._ventana()]);
  r.minimizar(); await hasta(enEsquina); const v0 = r._ventana(); abrir("B", 3); [ok, g] = await hasta(entera); await dormir(1500); mira("abrir otra cosa: grande, y es la otra", ok && r.estadoActual().clave === "B" && !r.enPequeno(), [g, v0, r._ventana()]);
  r.minimizar(); await hasta(enEsquina); r._mpv("seek", -1, "absolute+exact"); const cierre = () => dicho.filter(x => x[0] === "alSalirDelReproductor" && x[1] === "B").at(-1); for (let i = 0; i < 60 && !cierre(); i++) await dormir(200); const s = cierre(); mira("al acabarse, dice cuál era", s && s[4] === true && s[5].vez === 3, s);
  abrir("C", 4); await dormir(2500); [ok, g] = await hasta(enEsquina); mira("el siguiente sale también en pequeño", ok, g); await dormir(500); foto("2"); r.ampliar(); [ok, g] = await hasta(entera); mira("y se puede ampliar", ok, g);
  await r.cerrar(); console.log(mal ? `${mal} mal` : "todo bien"); app.exit(mal ? 1 : 0);
});

// diez veces: a pantalla completa → en pequeño → abrir otra cosa. ¿Se queda siempre a pantalla completa?
const { app, BrowserWindow, screen } = require("electron"), { execFileSync } = require("child_process"), os = require("os"), path = require("path"), fs = require("fs");
const video = process.argv.at(-1); app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "vueltas-")));
const dormir = ms => new Promise(k => setTimeout(k, ms));
app.whenReady().then(async () => {
  const r = require(path.join(process.cwd(), "nativo/reproductor")), web = require(path.join(process.cwd(), "nativo/web")), registro = require(path.join(process.cwd(), "nativo/registro")), v = new BrowserWindow({ width: 900, height: 600 });
  await v.loadURL("data:text/html,<body>"); web.usar(v); web.llamar = () => Promise.resolve(); r.configurar({ mostrar: () => {}, sinMpv: () => app.exit(2) });
  const W = screen.getPrimaryDisplay().bounds.width * screen.getPrimaryDisplay().scaleFactor;
  const abrir = (c, vez) => r.abrir(JSON.stringify({ clave: c, titulo: c, urls: [video], inicio: 0, vez, canales: [], ajustes: { pantallaCompleta: true } }));
  abrir("v0", 1); await dormir(5000); let mal = 0;
  for (let i = 1; i <= 14; i++) {
    r.minimizar(); await dormir(1300 + 137 * (i % 5)); const a = JSON.stringify(r._ventana?.()); abrir("v" + i, i + 1); await dormir(600); const m = r._ventana?.()?.osd?.w; await dormir(3200);
    const [x, y, x2, y2] = execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, int[] r);'; $r = New-Object int[] 4; [void][N.W]::GetWindowRect((Get-Process -Id ${r._pid()}).MainWindowHandle, $r); $r -join ','`]).toString().trim().split(",").map(Number);
    const ok = x2 - x >= W - 2; if (!ok) mal++; console.log(`${ok ? "✓" : "✗"} vuelta ${i}: ventana ${x2 - x}x${y2 - y}, a los 600 ms ${m}, ahora ${JSON.stringify(r._ventana?.())} antes ${a}`);
  }
  console.log(registro.texto().split("\n").filter(l => /otra vez|pantalla completa/.test(l)).join("\n")); console.log(mal + " mal de 14"); await r.cerrar(); app.exit(mal ? 1 : 0);
});

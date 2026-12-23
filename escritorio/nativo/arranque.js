/* =============================================================================
   nativo/arranque.js — «Abrir al encender el ordenador» (Ajustes, desactivado por defecto).
   La app arranca escondida junto al reloj, para que las grabaciones y los avisos
   funcionen sin tener que acordarse de abrirla.
     Windows: el arranque de la sesión.   Linux: ~/.config/autostart/tvsp.desktop
   ============================================================================= */
const { app } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");

const archivo = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "autostart", "tvsp.desktop");
const programa = () => process.env.APPIMAGE || app.getPath("exe");       // (AppImage: el archivo, no la carpeta temporal)

const activo = () => process.platform === "win32" ? app.getLoginItemSettings({ args: ["--oculta"] }).openAtLogin : fs.existsSync(archivo());

function poner(si) {
  if (process.platform === "win32") return app.setLoginItemSettings({ openAtLogin: !!si, args: ["--oculta"] });
  if (!si) { try { fs.unlinkSync(archivo()); } catch (e) { /* no estaba */ } return; }
  fs.mkdirSync(path.dirname(archivo()), { recursive: true });
  fs.writeFileSync(archivo(), `[Desktop Entry]\nType=Application\nName=TV, series y películas\nExec="${programa()}" --oculta\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`);
}

module.exports = { activo, poner };

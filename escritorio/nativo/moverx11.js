/* =============================================================================
   nativo/moverx11.js — Linux (X11): llevar la ventana de mpv a un sitio.

   mpv cambia el tamaño de su ventana en marcha, pero el sitio, hasta la versión 0.38, solo al abrirse, y la de Linux Mint es más vieja.
   Se le pide al gestor de ventanas, como hacen xdotool o wmctrl. En Wayland ningún programa puede: la ventana sale donde diga el escritorio.
     mover(pid, x, y, vale) → true si se ha podido (vale: se pregunta justo antes, que encontrar la ventana lleva un rato)      donde(pid) → { x, y, w, h } (para las pruebas)
   ============================================================================= */
let x11 = null;
try { x11 = require("x11"); } catch (e) { /* sin él, la ventana se queda donde estaba */ }

const pedir = (X, orden, ...x) => new Promise((ok, mal) => X[orden](...x, (e, r) => (e ? mal(e) : ok(r))));

const mover = (pid, x, y, vale = () => true) => conSuVentana(pid, async (X, v) => { if (!vale()) return false; X.MoveWindow(v, Math.round(x), Math.round(y)); await pedir(X, "GetInputFocus"); return true; });          // (lo último, para no colgar antes de que llegue)
const donde = pid => conSuVentana(pid, async (X, v, raiz) => { const g = await pedir(X, "GetGeometry", v), t = await pedir(X, "TranslateCoordinates", v, raiz, 0, 0); return { x: t.destX, y: t.destY, w: g.width, h: g.height }; });

function conSuVentana(pid, hacer) {
  if (!x11 || !process.env.DISPLAY || process.platform !== "linux") return Promise.resolve(false);
  return new Promise(ok => {
    let cliente = null;
    const fin = bien => { clearTimeout(tope); try { cliente && cliente.terminate(); } catch (e) { /* ya cerrado */ } ok(bien); }, tope = setTimeout(() => fin(false), 1500);
    const c = x11.createClient(async (e, d) => {
      if (e) return fin(false);
      const X = cliente = d.client;
      try {
        const suyo = await pedir(X, "InternAtom", false, "_NET_WM_PID"), buscar = async (w, n) => {
          const p = await pedir(X, "GetProperty", 0, w, suyo, X.atoms.CARDINAL, 0, 1).catch(() => null);
          if (p?.data?.length >= 4 && p.data.readUInt32LE(0) === pid) return w;
          if (n > 4) return 0;
          const t = await pedir(X, "QueryTree", w).catch(() => null);
          for (const h of t?.children || []) { const r = await buscar(h, n + 1); if (r) return r; }
          return 0;
        };
        const v = await buscar(d.screen[0].root, 0);
        if (!v) return fin(false);
        fin(await hacer(X, v, d.screen[0].root));
      } catch (err) { fin(false); }
    });
    c.on("error", () => fin(false));
  });
}
module.exports = { mover, donde };

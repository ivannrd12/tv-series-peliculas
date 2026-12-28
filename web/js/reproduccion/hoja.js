/* =============================================================================
   reproduccion/hoja.js — Lo único que se ejecuta en panel.html (los datos del partido, dentro del reproductor).

   ponerPanel(html, conMando)  pinta lo que manda la web de la app (panel.js), sin perder la pestaña ni por dónde se iba
   teclaPanel("arriba" | "abajo" | "izq" | "der")   el mando o el teclado: bajar, o cambiar de pestaña («fuera»: ◀ en la primera)
   Al tocar la ✕ se le dice al reproductor (Android: PanelNativo.cerrar(); iPhone: el mensaje «panel»).
   ============================================================================= */
let hoja = "", html0 = "";
const $p = s => document.querySelector(s);

function elegirHoja(k, conFoco) {
  const hojas = [...document.querySelectorAll("[data-hoja]")], cual = hojas.find(h => h.dataset.hoja === k) || hojas[0];
  if (!cual) return;
  const cambia = cual.dataset.hoja !== hoja;
  hoja = cual.dataset.hoja;
  hojas.forEach(h => { h.hidden = h !== cual; });
  document.querySelectorAll("[data-pestana]").forEach(b => { const si = b.dataset.pestana === hoja; b.classList.toggle("activo", si); b.setAttribute("aria-selected", si); if (si && conFoco) b.scrollIntoView({ inline: "center", block: "nearest" }); });
  if (cambia) $p(".pn-hojas").scrollTop = 0;
  // En la clasificación, los dos equipos a la vista
  const suyo = cambia && cual.querySelector(".marcado"); if (suyo) { const c = $p(".pn-hojas"), y = suyo.getBoundingClientRect().bottom - c.getBoundingClientRect().bottom; if (y > 0) c.scrollTop = y + c.clientHeight / 3; }
}
window.ponerPanel = (html, conMando = false) => {
  document.documentElement.classList.toggle("tele", conMando);
  if (html === html0) return;
  const donde = $p(".pn-hojas")?.scrollTop || 0, abiertos = [...document.querySelectorAll("details")].map(d => d.open), primera = !html0;
  html0 = html; $p("#panel").innerHTML = html;
  document.querySelectorAll("details").forEach((d, i) => { d.open = conMando || !!abiertos[i]; });
  const antes = hoja; if (primera) hoja = "";
  elegirHoja(primera ? "" : antes);
  if (!primera && $p(".pn-hojas")) $p(".pn-hojas").scrollTop = donde;
};
/** Al cerrarlo: la próxima vez se empieza por el principio. */
window.cerrarPanel = () => { html0 = ""; hoja = ""; };
window.teclaPanel = t => {
  const c = $p(".pn-hojas"), l = [...document.querySelectorAll("[data-pestana]")].map(b => b.dataset.pestana);
  if (t === "arriba" || t === "abajo") c?.scrollBy({ top: (t === "arriba" ? -1 : 1) * c.clientHeight * .4, behavior: "smooth" });
  else { const i = l.indexOf(hoja) + (t === "izq" ? -1 : 1); if (l[i]) elegirHoja(l[i], true); else if (t === "izq") return "fuera"; }
  return "";
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-pestana], [data-cerrar]");
  if (!b) return;
  if (b.dataset.pestana) return elegirHoja(b.dataset.pestana, true);
  if (window.PanelNativo) PanelNativo.cerrar(); else window.webkit?.messageHandlers?.panel?.postMessage("cerrar");
});

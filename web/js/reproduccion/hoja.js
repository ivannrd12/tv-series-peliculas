/* =============================================================================
   reproduccion/hoja.js — Lo único que se ejecuta en panel.html (los datos del partido, dentro del reproductor).

   ponerPanel(html, conMando)  pinta lo que manda la web de la app (panel.js), sin perder la pestaña ni por dónde se iba: solo se toca lo que cambia
   ruedaPanel(px)  la rueda del ratón en el ordenador, donde la página no la recibe: se desliza hasta ahí, sumando los pasos que lleguen seguidos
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
  const primera = !html0, antes = hoja, nuevo = document.createElement("template"); nuevo.innerHTML = html;
  html0 = html;
  if (primera) { $p("#panel").replaceChildren(nuevo.content); hoja = ""; } else poner($p("#panel"), nuevo.content);
  if (conMando) document.querySelectorAll("details").forEach(d => { d.open = true; });
  elegirHoja(primera ? "" : antes);
};
/** Dejar «viejo» como «nuevo» cambiando solo lo que es distinto. Rehacer el panel entero cada pocos segundos volvía a cargar los escudos y daba un tirón si se
 *  estaba moviendo. Lo que ha elegido la persona (la pestaña, un desplegable abierto) no lo toca. */
const DE_LA_PERSONA = { DETAILS: ["open"], BUTTON: ["class", "aria-selected"], DIV: ["hidden"] };
function poner(viejo, nuevo) {
  const a = [...viejo.childNodes], b = [...nuevo.childNodes];
  b.forEach((n, i) => {
    const v = a[i];
    if (!v) return viejo.append(n);
    if (v.nodeName !== n.nodeName || (v.dataset?.hoja || "") !== (n.dataset?.hoja || "")) return v.replaceWith(n);
    if (v.nodeType !== 1) { if (v.nodeValue !== n.nodeValue) v.nodeValue = n.nodeValue; return; }
    const suyos = DE_LA_PERSONA[v.nodeName] || [];
    for (const { name, value } of [...n.attributes]) if (!suyos.includes(name) && v.getAttribute(name) !== value) v.setAttribute(name, value);
    for (const { name } of [...v.attributes]) if (!suyos.includes(name) && !n.hasAttribute(name) && !(v.nodeName === "IMG" && name === "style")) v.removeAttribute(name);
    poner(v, n);
  });
  a.slice(b.length).forEach(v => v.remove());
}
/** Al cerrarlo: la próxima vez se empieza por el principio. */
window.cerrarPanel = () => { html0 = ""; hoja = ""; };
let destino = 0, deslizando = 0;
window.ruedaPanel = px => {
  const c = $p(".pn-hojas"); if (!c) return;
  destino = Math.max(0, Math.min(c.scrollHeight - c.clientHeight, (deslizando ? destino : c.scrollTop) + px));
  if (deslizando) return;
  let antes = performance.now(), sitio = c.scrollTop;                 // (scrollTop redondea: la cuenta se lleva aparte)
  const paso = t => {
    sitio += (destino - sitio) * (1 - Math.exp(-(t - antes) / 55)); antes = t;
    const fin = Math.abs(destino - sitio) < .7; c.scrollTop = fin ? destino : sitio;
    deslizando = fin ? 0 : requestAnimationFrame(paso);
  };
  deslizando = requestAnimationFrame(paso);
};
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

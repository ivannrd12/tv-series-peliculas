/* =============================================================================
   reproduccion/panel.js — «Datos del partido» dentro del reproductor (Android, iPhone y ordenador).

   El reproductor es nativo: aquí se prepara el contenido y se le pasa con Nativo.panelPartido(clave, html);
   él lo enseña a la derecha del vídeo en panel.html, que tiene el mismo aspecto que la app. Los avisos de gol de otros partidos van con
   Nativo.avisoPartido(texto). Los datos salen de datos/vivo.js.
   ============================================================================= */

Eventos.escuchar("vivo", ({ avisos } = {}) => {
  if (!EN_APP || !Nativo.panelPartido || !Vivo.f) return;
  Nativo.panelPartido(Vivo.clave, htmlPanelPartido(), String(Vivo.f.id));
  for (const a of avisos || []) Nativo.avisoPartido?.(a);
});

/** El canal cambió dentro del reproductor (▲ ▼, números): datos del partido del nuevo canal. */
window.alCanalReproductor = clave => {
  const canal = (rep.enviados || []).find(x => x.c === clave);
  if (canal) Conexion.cambiarViendo(canal.g ? "" : canal.n);                  // en casa se ve qué canal es ahora (alVerseCanal lo corrige si acaba en la gratuita)
  clearTimeout(rep.quedarse); rep.quedarse = setTimeout(() => { if (Conexion.viendoAqui || canal?.g) Perfil.visto(clave); }, 20_000);      // si se queda en él, cuenta como visto (pasar de largo no)
  Vivo.empezar(clave);
  if (!Vivo.f && EN_APP && Nativo.panelPartido) Nativo.panelPartido(clave, "", "0");   // sin partido: sin botón
};

/**
 * Lo que se enseña: arriba, los dos equipos y cómo van; debajo, en pestañas, lo que ha pasado, los onces, la clasificación (con los
 * resultados de ahora) y los demás partidos. Con las mismas piezas que la ficha del partido (envivo.js y partido.js).
 */
function htmlPanelPartido() {
  const f = Vivo.f, m = Marcadores.se() && Vivo.m && Vivo.m.estado !== "pre" ? Vivo.m : null, t = Vivo.tabla, futbol = esFutbol(f.liga), R = Vivo.resumen || {}, ap = apartadosDelPartido(f, m, R.alineaciones || []);
  const bloque = ([titulo, html]) => html ? `<section class="fp-bloque"><h2>${esc(titulo)}</h2><div>${html}</div></section>` : "", c1 = colorEquipo(f.local.co, f.local.co2);
  const equipo = e => `<div class="pn-eq"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'"><b>${esc(e.n)}</b></div>`;
  // La clasificación: en fútbol, entera; en los demás, la de los grupos de los dos
  let tabla = "";
  if (t) {
    const grupos = new Set([f.local, f.visit].map(e => t.find(r => r.id === e.id)?.grupo)), juegan = !futbol ? "" : [f.local, f.visit].map(e => { const r = t.find(x => x.id === e.id);
      return r ? `<div class="fp-juega"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'"><div><b>${esc(e.n)}</b>${contextoEquipo(t, r).map(x => `<span>${esc(x)}</span>`).join("")}</div></div>` : ""; }).join("");
    tabla = bloque([Vivo.otros.length || Vivo.golesPropios() ? "Qué se juegan ahora mismo" : "Qué se juegan", juegan]) + bloque([futbol && Vivo.otros.length ? "Clasificación en directo" : "Clasificación", tablaHTML(futbol ? t : t.filter(r => grupos.has(r.grupo)), [f.local.id, f.visit.id], futbol)]);
  }
  const letras = futbol ? { W: "V", D: "E", L: "D" } : { W: "V", L: "D" }, racha = [f.local, f.visit].filter(e => R.racha?.[e.id]).map(e => `<div class="fp-racha"><span class="fp-mini"><img src="${esc(logoEquipo(e))}" alt=""><b>${esc(e.n)}</b></span><span>${[...R.racha[e.id]].map(x => `<i class="r-${x}">${letras[x] || x}</i>`).join("")}</span></div>`).join("");
  const otros = Vivo.otros.map(x => `<div class="pn-otro"><span>${esc(x.local.n)}</span><img src="${esc(logoEquipo(x.local))}" alt=""><b>${x.goles[0]}–${x.goles[1]}<small>${esc(tiempoCorto({ tiempo: "", ...x }) || "")}</small></b><img src="${esc(logoEquipo(x.visit))}" alt=""><span>${esc(x.visit.n)}</span></div>`).join("");
  const hojas = [["partido", "Partido", ["parciales", "sucesos", "ultimas", "datos", "mejores"].map(k => bloque(ap[k])).join("") + bloque(["Forma", racha])], ["alin", ap.alin[0], bloque(ap.alin)], ["tabla", "Tabla", tabla], ["otros", "Otros partidos", bloque(["Ahora mismo", otros])]].filter(x => x[2]);
  const pie = `Actualizado a las ${new Date(Vivo.hora || Date.now()).toLocaleTimeString("es-ES")}.` + (Marcadores.se() ? " Puede ir por delante de tu emisión." : !futbol ? "" : Vivo.medido >= 0 ? ` Tu emisión va ${Math.round(Vivo.medido / 1000)} s por detrás de la realidad: el resultado de este partido entra en la tabla con ese retraso y 30 s más.` : ` El resultado de este partido entra en la tabla ${Vivo.RETRASO / 60e3} min después.`);
  return `<div class="pn" style="--c1:${Color.tono(c1, .34)};--c2:${Color.tono(colorEquipo(f.visit.co, f.visit.co2, c1), .34)}"><header class="pn-cab"><p>${logoDe(f) ? `<img src="${esc(logoDe(f))}" alt="" onerror="this.remove()">` : ""}<span>${esc(f.comp)}${textoRonda(f.ronda) ? ", " + esc(textoRonda(f.ronda)) : ""}</span><button data-cerrar aria-label="Cerrar">${icono("cerrar")}</button></p>
      <div class="pn-duelo">${equipo(f.local)}<div class="pn-marca ${m ? "con-marcador" : ""}">${m ? marcadorHTML(m, "ficha") : f.ini > Date.now() / 1000 ? `<b class="mk-goles">${horaDe(f)}</b>` : `<i class="directo">En directo</i>`}</div>${equipo(f.visit)}</div>
      ${hojas.length > 1 ? `<nav class="pn-tabs" role="tablist">${hojas.map(([k, n]) => `<button role="tab" data-pestana="${k}">${esc(n)}</button>`).join("")}</nav>` : ""}</header>
    <div class="pn-hojas">${hojas.map(([k, , h]) => `<div data-hoja="${k}">${h}</div>`).join("") || `<p class="fp-nota">Los datos de este partido salen al empezar.</p>`}<p class="fp-nota pn-pie">${esc(pie)}</p></div></div>`;
}

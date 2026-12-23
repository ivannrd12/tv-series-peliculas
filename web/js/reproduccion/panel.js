/* =============================================================================
   reproduccion/panel.js — «Datos del partido» dentro del reproductor (Android).

   El reproductor es nativo: aquí solo se prepara el contenido (HTML sencillo que
   Android sabe pintar: <b>, <br>, <font color>, <tt>, <small>) y se le pasa con
   Nativo.panelPartido(clave, html). Los avisos de gol de otros partidos van con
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
  if (canal) Conexion.cambiarViendo(canal.g ? "" : canal.n);                  // en casa se ve qué canal es ahora
  clearTimeout(rep.quedarse); rep.quedarse = setTimeout(() => { if (Conexion.viendoAqui || canal?.g) Perfil.visto(clave); }, 20_000);      // si se queda en él, cuenta como visto (pasar de largo no)
  Vivo.empezar(clave);
  if (!Vivo.f && EN_APP && Nativo.panelPartido) Nativo.panelPartido(clave, "", "0");   // sin partido: sin botón
};

function htmlPanelPartido() {
  const f = Vivo.f, e = s => esc(String(s ?? ""));
  const gris = t => `<font color="#9aa0a6">${t}</font>`, h = t => `<br><b><font color="#ffcc66">${t}</font></b><br>`;
  let html = `<b>${e(f.local.n)} – ${e(f.visit.n)}</b><br>${gris(e(f.comp) + (textoRonda(f.ronda) ? " · " + e(textoRonda(f.ronda)) : ""))}<br>`;
  const t = Vivo.tabla, futbol = esFutbol(f.liga);
  if (t && futbol) {
    html += h(Vivo.otros.length || Vivo.golesPropios() ? "Qué se juegan (en directo)" : "Qué se juegan");
    for (const eq of [f.local, f.visit]) {
      const r = t.find(x => x.id === eq.id);
      if (r) html += `<b>${e(eq.n)}</b><br>${contextoEquipo(t, r).map(e).join("<br>")}<br>`;
    }
  }
  if (Vivo.otros.length) {
    html += h("Otros partidos en juego");
    html += Vivo.otros.map(x => `${e(x.local.n)} <b>${x.goles[0]}-${x.goles[1]}</b> ${e(x.visit.n)} ${gris(x.min ? x.min + "'" : "")}`).join("<br>") + "<br>";
  }
  if (t && !futbol) {                          // otros deportes: la(s) conferencia(s) de los dos, por victorias
    const grupos = new Set([f.local, f.visit].map(eq => t.find(r => r.id === eq.id)?.grupo));
    html += h("Clasificación");
    html += "<tt>" + t.filter(r => grupos.has(r.grupo)).map(r => {
      const fila = `${String(r.pos).padStart(2, " ")} ${r.n.slice(0, 14).padEnd(14, " ")} ${String(r.g).padStart(2, " ")}-${String(r.p).padEnd(2, " ")}`.replace(/ /g, "&nbsp;");
      return r.id === f.local.id || r.id === f.visit.id ? `<b><font color="#ffffff">${fila}</font></b>` : gris(fila);
    }).join("<br>") + "</tt><br>";
  }
  if (t && futbol) {
    html += h("Clasificación" + (Vivo.otros.length ? " en directo" : ""));
    const ancho = Math.min(16, Math.max(...t.map(r => r.n.length)));
    html += "<tt>" + t.map(r => {
      const flecha = r.pos < r.antes ? `<font color="#66bb6a">▲</font>` : r.pos > r.antes ? `<font color="#ef5350">▼</font>` : " ";
      const nombre = e(r.n.slice(0, ancho).padEnd(ancho, " ")).replace(/ /g, "&nbsp;");
      const fila = `${String(r.pos).padStart(2, " ").replace(/ /g, "&nbsp;")}${flecha}${nombre}&nbsp;${String(r.pj).padStart(2, " ").replace(/ /g, "&nbsp;")}&nbsp;<b>${String(r.pts).padStart(3, " ").replace(/ /g, "&nbsp;")}</b>`;
      const color = { Champions: "#64b5f6", "Europa League": "#ffb74d", Conference: "#81c784", descenso: "#e57373",
        "ascenso directo": "#64b5f6", "playoff de ascenso": "#ffb74d", octavos: "#64b5f6", "playoff de octavos": "#ffb74d" }[zonaCorta(r.zona)];
      const marcado = r.id === f.local.id || r.id === f.visit.id;
      return (color ? `<font color="${color}">▌</font>` : "&nbsp;") + (marcado ? `<b><font color="#ffffff">${fila}</font></b>` : gris(fila));
    }).join("<br>") + "</tt><br>";
  }
  {
    const rachas = Vivo.resumen?.racha || {};
    const racha = [f.local, f.visit].filter(eq => rachas[eq.id]).map(eq => ({ n: eq.n, forma: rachas[eq.id] }));
    if (racha.length) {
      html += h("Racha (la más reciente, a la derecha)");
      html += racha.map(r => `${e(r.n)}: ${[...r.forma].map(x => `<font color="${{ W: "#66bb6a", D: "#bdbdbd", L: "#ef5350" }[x] || "#fff"}"><b>${{ W: "V", D: "E", L: "D" }[x] || x}</b></font>`).join(" ")}`).join("<br>") + "<br>";
    }
  }
  const alin = Vivo.resumen?.alineaciones;
  if (alin && alin.length) {
    html += h("Alineaciones");
    for (const x of alin) html += `<b>${e(x.equipo === f.local.id ? f.local.n : f.visit.n)}</b> ${gris(e(x.formacion))}<br>${x.titulares.map(([n, nom]) => `${gris(n ?? "")} ${e(nom)}`).join("<br>")}<br>`;
  }
  if (!futbol) return html + `<br>${gris(`<small>Actualizado a las ${hora(Vivo.hora / 1000 || Date.now() / 1000)}.</small>`)}`;
  const margen = Vivo.medido >= 0
    ? `Tu emisión va ${Math.round(Vivo.medido / 1000)} s por detrás de la realidad (medido): el resultado de este partido entra en la tabla con ese retraso y 30 s más`
    : `El resultado de este partido entra en la tabla con ${Vivo.RETRASO / 60e3} min de margen`;
  html += `<br>${gris(`<small>Actualizado a las ${hora(Vivo.hora / 1000 || Date.now() / 1000)}. ${margen}, para no adelantarte nada.</small>`)}`;
  return html;
}

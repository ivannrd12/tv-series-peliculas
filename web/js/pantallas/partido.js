/* =============================================================================
   pantallas/partido.js — Ficha del partido (#/partido/<id>), fuera del reproductor.

   Arriba: escudos, competición, jornada y hora (nunca el resultado: sin spoilers).
   Botones: ver en cada canal que lo echa y, si aún no ha empezado, avisar o grabar.
   Debajo, lo que se carga de deportes.js (cada cosa por su lado, para que lo que
   ya está guardado salga al momento):
     · Qué se juegan   puesto, puntos y distancia a la zona de arriba / de abajo
     · Racha           últimos 5 partidos de cada uno (sale de la clasificación)
     · Clasificación   con los dos equipos marcados y las zonas de colores
     · Enfrentamientos los últimos 5 entre ellos (1 consulta, vale una semana)
     · Alineaciones    salen unos 40 min antes (antes de 75 min ni se pregunta)
   ============================================================================= */

async function mostrarPartido(id) {
  estado.seccion = "Partido";
  const f = Deportes.partido(id);
  const c = marco(f ? `${f.local.n} – ${f.visit.n}` : "Partido", true);
  if (!f) { c.innerHTML = `<p class="vacio">Este partido ya no está en los datos de hoy ni de mañana.</p>`; return; }
  const canales = Deportes.canalesDe(f.id);
  const ahora = Date.now() / 1000, empezado = f.ini <= ahora;
  const escudo = e => `<div class="fp-equipo" data-equipo="${e.id}">
      <img src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'">
      <b>${esc(e.n)}${Deportes.esFavorito(e.id, f.deporte) ? ' <span class="dorado">★</span>' : ""}</b><small class="fp-puesto"></small></div>`;
  c.innerHTML = `<div class="ficha-partido">
    <div class="fp-cabecera">
      ${escudo(f.local)}
      <div class="fp-centro">
        <img class="fp-comp" src="${esc(logoLiga(f.liga))}" alt="" onerror="this.remove()">
        <span>${esc(f.comp)}${textoRonda(f.ronda) ? " · " + esc(textoRonda(f.ronda)) : ""}</span>
        <b class="${empezado && !terminado(f) ? "en-juego" : ""}">${textoEstado(f)}</b>
      </div>
      ${escudo(f.visit)}
    </div>
    <div class="fp-botones">
      ${canales.map(k => `<button class="boton primario" data-ver="${esc(k.c)}">${icono("play")} ${empezado ? "Ver" : "Ir"} en ${esc(k.n)}</button>`).join("")}
      ${!empezado && canales.length && (ES_MOVIL || Grabaciones.disponible()) ? `<button class="boton" data-avisar>${icono("campana")} Avisar o grabar</button>` : ""}
      ${!canales.length ? `<p class="fp-nota">No sale en la guía de ningún canal de tu lista.</p>` : ""}
    </div>
    <section class="fp-bloque" tabindex="0" id="fp-juegan" hidden><h2>Qué se juegan</h2><div></div></section>
    <section class="fp-bloque" tabindex="0" id="fp-racha" hidden><h2>Racha</h2><div></div></section>
    <section class="fp-bloque" tabindex="0" id="fp-tabla" hidden><h2>Clasificación</h2><div></div></section>
    <section class="fp-bloque" tabindex="0" id="fp-h2h"><h2>Últimos enfrentamientos</h2><div class="fp-cargando">Cargando…</div></section>
    <section class="fp-bloque" tabindex="0" id="fp-alin"><h2>Alineaciones</h2><div class="fp-cargando">Cargando…</div></section>
  </div>`;
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => reproducir(b.dataset.ver, 0, canales.map(k => k.c)));
  const av = c.querySelector("[data-avisar]");
  if (av) av.onclick = () => dialogoProgramaFuturo(canales[0], Deportes.inicioEnGuia(f.id) || f.ini, `${f.local.n} - ${f.visit.n}`,
    () => reproducir(canales[0].c, 0, canales.map(k => k.c)));
  if (modoTele()) c.querySelector(".fp-botones .boton")?.focus();

  // Cada bloque se rellena cuando llega lo suyo (y si ya no se está en esta ficha, nada)
  const sigue = () => estado.seccion === "Partido" && location.hash.endsWith("/" + id);
  const poner = (sel, html) => { if (!sigue()) return; const s = $(sel); if (!s) return; s.hidden = !html; s.querySelector("div").innerHTML = html || ""; };

  const comp = Deportes.competiciones()[f.liga] || { tabla: COMPETICIONES[f.liga]?.[2] };
  if (comp.tabla) Deportes.clasificacion(f.liga).then(tabla => {
    if (!tabla.length) return;
    const a = tabla.find(r => r.id === f.local.id), b = tabla.find(r => r.id === f.visit.id);
    const futbol = esFutbol(f.liga);
    for (const [r, e] of [[a, f.local], [b, f.visit]]) {
      const s = $(`.fp-equipo[data-equipo="${e.id}"] .fp-puesto`);
      if (s && r) s.textContent = futbol ? `${r.pos}.º · ${r.pts} pts` : `${r.pos}.º${r.grupo ? " " + r.grupo : ""} · ${r.g}-${r.p}`;
    }
    // Otros deportes: sin «qué se juegan» (no hay puntos ni zonas); la tabla, solo sus grupos
    if (!futbol) {
      const grupos = new Set([a?.grupo, b?.grupo].filter(x => x !== undefined));
      poner("#fp-tabla", tablaHTML(tabla.filter(r => !grupos.size || grupos.has(r.grupo)), [f.local.id, f.visit.id], false));
      return;
    }
    poner("#fp-juegan", [[a, f.local], [b, f.visit]].filter(([r]) => r).map(([r, e]) =>
      `<div class="fp-juega"><img src="${esc(logoEquipo(e))}" alt=""><div><b>${esc(e.n)}</b>
        ${contextoEquipo(tabla, r).map(t => `<span>${esc(t)}</span>`).join("")}</div></div>`).join(""));
    poner("#fp-tabla", tablaHTML(tabla, [f.local.id, f.visit.id]));
    const marcado = $("#fp-tabla .marcado");
    if (marcado && !modoTele()) marcado.parentElement.parentElement.scrollTop = Math.max(0, marcado.offsetTop - 60);
  }).catch(() => {});

  // Racha (de ESPN, ordenada: el partido más reciente a la derecha)
  Deportes.racha(f).then(r => {
    poner("#fp-racha", [f.local, f.visit].filter(e => r[e.id]).map(e => `<div class="fp-racha"><b>${esc(e.n)}</b><span>${[...r[e.id]].map(x =>
      `<i class="r-${x}" title="${{ W: "Victoria", D: "Empate", L: "Derrota" }[x] || ""}">${{ W: "V", D: "E", L: "D" }[x] || x}</i>`).join("")}</span></div>`).join("")
      + (Object.keys(r).length ? `<p class="fp-nota">Últimos 5 partidos; el más reciente, a la derecha.</p>` : ""));
  }).catch(() => {});

  Deportes.enfrentamientos(f).then(l => {
    poner("#fp-h2h", l.length ? `<ul class="fp-h2h">${l.map(x => `<li><small>${new Date(x.ini * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })} · ${esc(x.comp)}</small>
      <span>${esc(x.local.n)} <b>${x.goles[0] ?? "-"} – ${x.goles[1] ?? "-"}</b> ${esc(x.visit.n)}</span></li>`).join("")}</ul>`
      : `<p class="fp-nota">No se han enfrentado en los últimos años.</p>`);
  }).catch(e => poner("#fp-h2h", `<p class="fp-nota">No se pudieron cargar (${esc(e.message)}).</p>`));

  Deportes.alineaciones(f).then(l => {
    if (!l.length) return poner("#fp-alin", `<p class="fp-nota">Salen unos 40 minutos antes del partido${f.ini - ahora > 75 * 60 ? ` (sobre las ${hora(f.ini - 40 * 60)})` : ""}.</p>`);
    const eq = x => x.equipo === f.local.id ? f.local : f.visit;
    poner("#fp-alin", `<div class="fp-alineaciones">${l.map(x => `<div><h3>${esc(eq(x).n)} <small>${esc(x.formacion)}</small></h3>
      <ol>${x.titulares.map(([n, nom]) => `<li><i>${n ?? ""}</i>${esc(nom)}</li>`).join("")}</ol>
      ${x.entrenador ? `<small>Entrenador: ${esc(x.entrenador)}</small>` : ""}</div>`).join("")}</div>`);
  }).catch(e => poner("#fp-alin", `<p class="fp-nota">No se pudieron cargar (${esc(e.message)}).</p>`));
}

// ---------------------------------------------------------------------------
const terminado = f => ["FT", "AET", "PEN"].includes(f.estado);
function textoEstado(f) {
  if (terminado(f)) return "Terminado";
  if (f.estado === "PST") return "Aplazado";
  if (f.estado === "CANC" || f.estado === "ABD") return "Suspendido";
  const ahora = Date.now() / 1000;
  if (f.ini <= ahora) return "● En directo";
  const d = new Date(f.ini * 1000), hoy = new Date();
  const dia = d.toDateString() === hoy.toDateString() ? "Hoy" : d.toDateString() === new Date(Date.now() + 864e5).toDateString() ? "Mañana"
    : d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric" });
  return `${dia} · ${hora(f.ini)}`;
}

/** "round-of-16" → "Octavos de final"; "regular-season" → "" (en liga no hace falta decirlo)… */
function textoRonda(r) {
  r = String(r || "").replace(/-/g, " ");
  const n = (r.match(/(\d+)\s*$/) || [])[1];
  if (/regular season/i.test(r)) return n ? `Jornada ${n}` : "";
  if (/league stage|league phase/i.test(r)) return `Fase de liga · J${n}`;
  const fijas = [[/round of 32/i, "Dieciseisavos"], [/round of 16/i, "Octavos de final"], [/quarter/i, "Cuartos de final"],
    [/semi/i, "Semifinales"], [/^final$/i, "Final"], [/play-?offs?/i, "Eliminatoria"], [/group/i, "Fase de grupos"]];
  for (const [re, t] of fijas) if (re.test(r)) return t;
  if (/(\d+)(st|nd|rd|th) round/i.test(r)) return `${r.match(/(\d+)/)[1]}.ª ronda`;
  return r;
}

/** De la descripción de la API a algo corto en español. */
function zonaCorta(d) {
  d = String(d || "");
  if (/champions/i.test(d)) return "Champions";
  if (/europa league/i.test(d)) return "Europa League";
  if (/conference/i.test(d)) return "Conference";
  if (/relegation/i.test(d)) return "descenso";
  if (/round of 16|top 8/i.test(d)) return "octavos";                  // fase de liga de las europeas
  if (/knockout/i.test(d)) return "playoff de octavos";
  if (/eliminat/i.test(d)) return "eliminación";
  if (/play-?off/i.test(d)) return "playoff de ascenso";
  if (/promotion/i.test(d)) return "ascenso directo";
  return "";
}
const zonaTexto = z => ({ Champions: "puestos de Champions", "Europa League": "puestos de Europa League", Conference: "puestos de Conference",
  descenso: "el descenso", "playoff de ascenso": "el playoff de ascenso", "ascenso directo": "el ascenso directo",
  octavos: "puestos de octavos", "playoff de octavos": "el playoff de octavos", "eliminación": "la eliminación" })[z] || z;
/** "de el playoff" → "del playoff"; "de puestos de Champions" se queda igual. */
const deZona = z => z.startsWith("el ") ? "del " + z.slice(3) : "de " + z;   // "de la eliminación" ya va bien

/**
 * Qué se juega un equipo, en frases cortas y con números de verdad:
 *   "3.º · 33 pts · puestos de Champions", "A 4 pts del líder", "Saca 2 pts al 5.º (fuera de puestos de Champions)"
 */
function contextoEquipo(tabla, r) {
  const z = zonaCorta(r.zona), pts = n => `${n} ${n === 1 ? "pt" : "pts"}`;
  const res = [`${r.pos}.º · ${pts(r.pts)}${z ? " · " + zonaTexto(z).replace(/^el /, "") : ""}`];
  const orden = [...tabla].sort((a, b) => a.pos - b.pos), i = orden.findIndex(x => x.id === r.id);
  if (i === 0) {
    if (orden[1]) res.push(r.pts === orden[1].pts ? "Líder, empatado a puntos con el 2.º" : `Líder con ${pts(r.pts - orden[1].pts)} de ventaja`);
  } else {
    const arriba = orden.slice(0, i).reverse().find(x => zonaCorta(x.zona) !== z);
    if (z === "descenso") res.push(`A ${pts(arriba.pts - r.pts)} de salir del descenso`);
    else if (arriba) res.push(`A ${pts(arriba.pts - r.pts)} ${deZona(zonaTexto(zonaCorta(arriba.zona)))}`);
    else res.push(`A ${pts(orden[0].pts - r.pts)} del líder`);
  }
  const abajo = orden.slice(i + 1).find(x => zonaCorta(x.zona) !== z);
  if (z && z !== "descenso" && abajo) res.push(`Saca ${pts(r.pts - abajo.pts)} al ${abajo.pos}.º (fuera ${deZona(zonaTexto(z))})`);
  else if (!z) { const d = orden.find(x => zonaCorta(x.zona) === "descenso"); if (d) res.push(`Saca ${pts(r.pts - d.pts)} al descenso`); }
  return res;
}

/**
 * Tabla de clasificación con los equipos "marcar" resaltados y la zona en color.
 * Fútbol: PJ G E P DG Pts. Otros deportes (futbol = false): G P y % de victorias, por grupos.
 */
function tablaHTML(tabla, marcar = [], futbol = true) {
  let grupo = null;
  const cab = futbol ? `<th>PJ</th><th>G</th><th>E</th><th>P</th><th>DG</th><th>Pts</th>` : `<th>G</th><th>P</th><th>%</th>`;
  return `<div class="fp-tabla-caja" tabindex="0"><table class="fp-tabla">
    <thead><tr><th></th><th></th><th class="izq">Equipo</th>${cab}</tr></thead>
    <tbody>${tabla.map(r => {
      const titulo = !futbol && r.grupo !== grupo ? `<tr class="fp-grupo"><td colspan="6">${esc(r.grupo)}</td></tr>` : "";
      grupo = r.grupo;
      const datos = futbol ? `<td>${r.pj}</td><td>${r.g}</td><td>${r.e}</td><td>${r.p}</td><td>${r.dg > 0 ? "+" : ""}${r.dg}</td><td><b>${r.pts}</b></td>`
        : `<td><b>${r.g}</b></td><td>${r.p}</td><td>${(r.pct || 0).toFixed(3).replace(/^0/, "")}</td>`;
      return titulo + `<tr class="${marcar.includes(r.id) ? "marcado" : ""} zona-${(zonaCorta(r.zona) || "media").replace(/\s+/g, "-").toLowerCase()}">
      <td class="pos">${r.pos}</td><td><img src="${esc(logoEquipo(r))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></td>
      <td class="izq">${esc(r.n)}</td>${datos}</tr>`;
    }).join("")}</tbody>
  </table></div>`;
}

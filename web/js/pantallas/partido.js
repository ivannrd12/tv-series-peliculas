/* =============================================================================
   pantallas/partido.js — Ficha del partido (#/partido/<id>), fuera del reproductor.

   Arriba: escudos, competición, jornada y hora o, si ya ha empezado, cómo va (salvo que en Ajustes no
   se quieran ver los resultados).
   Botones: ver en cada canal que lo echa y, si aún no ha empezado, avisar o grabar.
   Mientras se juega (y al acabar), lo que está pasando: goles, tarjetas y cambios, por cuartos,
   estadísticas, los mejores y los onces sobre el campo. Se pone al día solo (envivo.js y marcadores.js).
   Debajo, en dos o tres columnas en pantallas anchas (una en el móvil), lo que se carga de
   deportes.js (cada cosa por su lado, para que lo ya guardado salga al momento):
     · Qué se juegan   puesto, puntos y distancia a la zona de arriba / de abajo (fútbol)
     · Forma           últimos 5 partidos de cada uno
     · Enfrentamientos los últimos 5 ya jugados entre ellos
     · Alineaciones    salen unos 40 min antes (antes de 75 min ni se pregunta)
     · Sus goleadores  los que más marcan de cada equipo (fútbol)
     · Cara a cara     comparativa de la temporada con barras (de la clasificación)
     · Clasificación   con los dos equipos marcados y las zonas de colores
   La cabecera lleva los colores de los dos equipos y la cuenta atrás.
   Los que solo salen en la guía (baloncesto español, balonmano: clubes.js) llevan la cabecera, sus
   canales, de qué va y qué más hay de ese deporte: no hay clasificación ni alineaciones que enseñar.
   Todo es HTML y CSS: nada de imágenes nuevas ni animaciones caras.
   ============================================================================= */

async function mostrarPartido(id, pedido = false) {
  estado.seccion = "Partido";
  const f = Deportes.partido(id);
  const c = marco(f ? `${f.local.n} – ${f.visit.n}` : "Partido", true, { cartel: !!f });
  if (!f && !pedido) {                              // recién abierta la app (desde una notificación…): pedir antes los partidos
    c.innerHTML = `<div class="cargando"><span class="girando"></span></div>`;
    await Deportes.actualizar().catch(() => {});
    return location.hash.endsWith("/" + id) ? mostrarPartido(id, true) : undefined;
  }
  if (!f) { c.innerHTML = vacioHTML("deportes", "Este partido ya no está", "Solo se guardan los de hoy y los próximos días.", "Ver los partidos", "#/s/Deportes"); return; }
  const canales = Deportes.canalesDe(f.id);
  const ahora = Date.now() / 1000, empezado = f.ini <= ahora;
  const futbol = esFutbol(f.liga);
  // Grabarlo: solo si la guía dice cuándo acaba (si no, no se podría parar)
  const desde = Deportes.inicioEnGuia(f.id) || f.ini, hasta = canales[0]?.u && Grabaciones.disponible() && !terminado(f) ? (programasDe(canales[0].c).find(([a]) => a === desde) || [])[1] : 0, segraba = () => Grabaciones.programada(canales[0].c, desde);
  const escudo = (e, lado) => `<button class="fp-equipo ${lado}" data-equipo="${e.id}" ${e.id ? `title="Ver ${esc(e.n)}"` : "disabled"}>
      <img src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'">
      <b>${esc(e.n)}${Deportes.esFavorito(e.id, f.deporte) ? ' <span class="dorado">★</span>' : ""}</b>
      <small class="fp-puesto"></small><small class="fp-local">${lado === "izq" ? "Local" : "Visitante"}</small></button>`;
  // Colores de cada equipo (los da ESPN) para la cabecera y las barras de la comparativa
  const c1 = Color.tono(colorEquipo(f.local.co, f.local.co2), .34), c2 = Color.tono(colorEquipo(f.visit.co, f.visit.co2, colorEquipo(f.local.co, f.local.co2)), .34);
  const bloque = (id, titulo, cargando = false) => `<section class="fp-bloque" tabindex="0" id="${id}" ${cargando ? "" : "hidden"}><h2>${titulo}</h2><div ${cargando ? `class="fp-cargando"` : ""}>${cargando ? "Cargando…" : ""}</div></section>`;
  const directo = (...l) => l.map(k => `<section class="fp-bloque de-directo" tabindex="0" id="fp-v-${k}" hidden><h2></h2><div></div></section>`).join("");      // lo que está pasando (directoEnFicha)
  c.innerHTML = `<div class="ficha-partido" style="--c1:${c1};--c2:${c2}">
    <h1 class="leido">${esc(f.local.n)} – ${esc(f.visit.n)}</h1>
    <header class="fp-cabecera">
      ${escudo(f.local, "izq")}
      <div class="fp-centro">
        <span class="fp-comp-fila">${logoDe(f) ? `<img class="fp-comp" src="${esc(logoDe(f))}" alt="" onerror="this.remove()">` : ""}
          <span>${esc(f.comp)}${textoRonda(f.ronda) || (f.fase && f.fase !== f.comp) ? `<br><small>${esc(textoRonda(f.ronda) || f.fase)}</small>` : ""}</span></span>
        <b class="fp-estado ${empezado && !terminado(f) ? "en-juego" : ""}" ${f.propio || f.raro ? "" : `data-marcador="${f.id}" data-forma="ficha"`}>${estadoGrande(f)}</b>
        <small class="fp-cuenta"></small>
      </div>
      ${escudo(f.visit, "der")}
    </header>
    <div class="fp-botones">
      ${canales.map(k => `<button class="boton primario" data-ver="${esc(k.c)}">${icono("play")} ${empezado ? "Ver en" : "Abrir"} ${esc(k.n)}</button>`).join("")}
      ${!empezado && ES_MOVIL ? `<button class="boton" data-avisar></button>` : ""}
      ${hasta > ahora ? `<button class="boton ${segraba() ? "puesto" : ""}" data-grabar>${icono("grabar")} ${!segraba() ? "Grabar" : empezado ? "Grabándose" : "Se va a grabar"}</button>` : ""}
      ${!canales.length ? `<p class="fp-nota">No sale en la guía de ningún canal de tu lista.</p>` : ""}
    </div>
    ${f.propio ? deLaGuiaHTML(f, canales) : `<div class="fp-rejilla">
      <div class="fp-col">${directo("parciales", "sucesos", "ultimas")}
        ${bloque("fp-juegan", "Qué se juegan")}${bloque("fp-otras", "En sus otras competiciones")}${bloque("fp-racha", "Forma")}${bloque("fp-h2h", "Últimos enfrentamientos", true)}</div>
      <div class="fp-col">${directo("datos")}${bloque("fp-cara", "Cara a cara esta temporada")}${bloque("fp-mejores", "Sus goleadores")}</div>
      <aside class="fp-col fp-lado">${directo("mejores")}${bloque("fp-alin", futbol ? "Alineaciones" : "Titulares", true)}${bloque("fp-tabla", "Clasificación")}</aside>
    </div>`}
  </div>`;
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => reproducir(b.dataset.ver, 0, canales.map(k => k.c)));
  c.querySelectorAll(".fp-equipo").forEach(b => b.onclick = () => ir("#/equipo/" + Deportes.claveEquipo(+b.dataset.equipo, f.deporte).slice(2)));
  // Avisar: si ya se avisa por ser de un equipo tuyo, el botón lo dice; si no, solo de este partido
  const av = c.querySelector("[data-avisar]");
  if (av) {
    const suyo = () => Ajustes.valores.avisoPartido && Avisos.equipos().find(e => e.dep === f.deporte && (e.id === f.local.id || e.id === f.visit.id));
    const pintar = () => { const e = suyo(), si = Avisos.tienePartido(f.id); av.classList.toggle("puesto", !!(e || si));
      av.innerHTML = `${icono("campana")} ${e ? "Te avisaré" : si ? "Te avisaré · quitar" : "Avisarme"}`; };
    pintar();
    av.onclick = () => { if (suyo()) return ir("#/avisos"); const on = Avisos.alternarPartido(f); pintar();
      nota(on ? `Te avisaré a las ${hora(f.ini - (Ajustes.valores.avisoAntes ?? 10) * 60)}` : "Aviso quitado"); };
  }
  const gr = c.querySelector("[data-grabar]");
  if (gr) gr.onclick = () => segraba() ? ir("#/s/Guardado") : grabarPrograma(canales[0], desde, hasta, `${f.local.n} - ${f.visit.n}`);
  if (conTeclado()) c.querySelector(".fp-botones .boton")?.focus();

  // Cada bloque se rellena cuando llega lo suyo (y si ya no se está en esta ficha, nada)
  const sigue = () => estado.seccion === "Partido" && location.hash.endsWith("/" + id);
  const poner = (sel, html) => { if (!sigue()) return; const s = $(sel); if (!s) return; s.hidden = !html; s.querySelector("div").innerHTML = html || ""; };

  // Cuenta atrás hasta el comienzo (un reloj por minuto mientras se está en la ficha)
  const cuenta = () => {
    if (!sigue()) return clearInterval(reloj);
    const falta = f.ini - Date.now() / 1000, s = $(".fp-cuenta");
    if (s) s.textContent = !f.sinHora && falta > 0 && falta < 36 * 3600 ? "Empieza en " + duracionTexto(falta) : "";
  };
  const reloj = setInterval(cuenta, 30_000); cuenta();
  if (f.propio) return void c.querySelectorAll("[data-px]").forEach(b => { b.onclick = () => ir("#/partido/" + b.dataset.px); });
  Marcadores.alDia(); directoEnFicha(f, sigue);

  const comp = Deportes.competiciones()[f.liga] || { tabla: COMPETICIONES[f.liga]?.[2] };
  if (comp.tabla) Deportes.clasificacion(f.liga).then(tabla => {
    if (!tabla.length) return;
    const a = tabla.find(r => r.id === f.local.id), b = tabla.find(r => r.id === f.visit.id);
    for (const [r, e] of [[a, f.local], [b, f.visit]]) {
      const s = $(`.fp-equipo[data-equipo="${e.id}"] .fp-puesto`);
      if (s && r) s.textContent = futbol ? `${r.pos}.º, ${r.pts} puntos` : `${r.pos}.º${r.grupo ? " " + r.grupo : ""}, ${r.g}-${r.p}`;
    }
    if (a && b) poner("#fp-cara", caraACaraHTML(a, b, futbol));
    // Otros deportes: sin «qué se juegan» (no hay puntos ni zonas); la tabla, solo sus grupos
    if (!futbol) {
      const grupos = new Set([a?.grupo, b?.grupo].filter(x => x !== undefined));
      poner("#fp-tabla", tablaHTML(tabla.filter(r => !grupos.size || grupos.has(r.grupo)), [f.local.id, f.visit.id], false));
      centrarEnTablas($("#fp-tabla"));
      return;
    }
    poner("#fp-juegan", [[a, f.local], [b, f.visit]].filter(([r]) => r).map(([r, e]) =>
      `<div class="fp-juega"><img src="${esc(logoEquipo(e))}" alt=""><div><b>${esc(e.n)}</b>
        ${contextoEquipo(tabla, r).map(t => `<span>${esc(t)}</span>`).join("")}</div></div>`).join(""));
    poner("#fp-tabla", tablaHTML(tabla, [f.local.id, f.visit.id]));
    centrarEnTablas($("#fp-tabla"));
  }).catch(() => {});

  // Y cómo van en las otras competiciones que sigues (en Champions, su puesto en LaLiga; en Copa, el de los dos)
  if (futbol) Promise.all(Object.entries(Deportes.competiciones()).filter(([s, x]) => x.tabla && s !== f.liga && familiaDe(s) === f.deporte)
    .map(async ([s, x]) => [x.n, await Deportes.clasificacion(s).catch(() => [])])).then(tablas => {
    poner("#fp-otras", [f.local, f.visit].map(e => {
      const l = tablas.map(([n, t]) => [n, t.find(r => r.id === e.id)]).filter(([, r]) => r);
      return l.length ? `<div class="fp-juega"><img src="${esc(logoEquipo(e))}" alt=""><div><b>${esc(e.n)}</b>
        ${l.map(([n, r]) => `<span>${esc(n)}: ${r.pos}.º, ${r.pts} pts</span>`).join("")}</div></div>` : "";
    }).join(""));
  }).catch(() => {});

  // Los que más marcan de cada equipo (de las plantillas, que se guardan un día)
  if (futbol) Promise.all([f.local, f.visit].map(e => Deportes.plantilla(f.liga, e.id).catch(() => []))).then(l => {
    const top = l.map(p => p.filter(j => j.goles > 0).sort((a, b) => b.goles - a.goles).slice(0, 4));
    if (!top[0].length && !top[1].length) return;
    poner("#fp-mejores", `<div class="eq-mejores">${[f.local, f.visit].map((e, i) => `<div><h3>${esc(e.n)}</h3>${top[i].map(j => `<p><span>${esc(j.n)}</span><b>${j.goles}<small>${j.asis ? `, ${j.asis} asist.` : ""}</small></b></p>`).join("") || `<p class="fp-nota">Sin datos</p>`}</div>`).join("")}</div>`);
  });

  // Forma: últimos 5 de cada uno (de ESPN, el más reciente a la derecha)
  Deportes.racha(f).then(r => {
    const letras = futbol ? { W: "V", D: "E", L: "D" } : { W: "V", L: "D" };
    poner("#fp-racha", [f.local, f.visit].filter(e => r[e.id]?.length).map(e => `<div class="fp-racha">
        <span class="fp-mini"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()"><b>${esc(e.n)}</b></span>
        <span>${[...r[e.id]].map(x => `<i class="r-${x}" title="${{ W: "Victoria", D: "Empate", L: "Derrota" }[x] || ""}">${letras[x] || x}</i>`).join("")}</span></div>`).join("")
      + ([f.local, f.visit].some(e => r[e.id]?.length) ? `<p class="fp-nota">Últimos 5 partidos; el más reciente, a la derecha.</p>` : ""));
  }).catch(() => {});

  // Enfrentamientos ya jugados: fecha, escudos y marcador (gana en negrita)
  Deportes.enfrentamientos(f).then(l => {
    const lado = (e, gana) => `<span class="fp-h2h-eq ${gana ? "gana" : ""}"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()">${esc(e.n)}</span>`;
    poner("#fp-h2h", l.length ? `<ul class="fp-h2h">${l.map(x => {
      const [g1, g2] = x.goles.map(Number), hay = !isNaN(g1) && !isNaN(g2);
      return `<li><small>${new Date(x.ini * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}${x.comp ? ", " + esc(x.comp) : ""}</small>
        <div>${lado(x.local, hay && g1 > g2)}<b class="fp-marcador">${x.goles[0] ?? "-"} – ${x.goles[1] ?? "-"}</b>${lado(x.visit, hay && g2 > g1)}</div></li>`;
    }).join("")}</ul>` : `<p class="fp-nota">No se han enfrentado ${futbol ? "en los últimos años" : "todavía esta temporada"}.</p>`);
  }).catch(e => poner("#fp-h2h", `<p class="fp-nota">No se pudieron cargar (${esc(e.message)}).</p>`));

  if (Baloncesto.tiene(f.liga)) poner("#fp-alin", "");              // sus fuentes no dan los quintetos
  else Deportes.alineaciones(f).then(l => {
    if ($(".fp-rejilla.en-vivo") && l.length) return;                 // (ya están, con lo que ha hecho cada uno)
    if (!l.length && f.ini <= ahora) return poner("#fp-alin", `<p class="fp-nota">No están disponibles.</p>`);
    if (!l.length) return poner("#fp-alin", `<p class="fp-nota">Salen unos 40 minutos antes del partido${f.ini - ahora > 75 * 60 ? ` (sobre las ${hora(f.ini - 40 * 60)})` : ""}.</p>`);
    poner("#fp-alin", alineacionesHTML(l, f, null));
  }).catch(e => poner("#fp-alin", `<p class="fp-nota">No se pudieron cargar (${esc(e.message)}).</p>`));
}

/** Lo que está pasando en un partido que ha empezado, puesto al día mientras se mire la ficha. */
async function directoEnFicha(f, sigue) {
  let vez = 0;
  const mirar = async () => {
    if (!sigue()) return;
    const ahora = Date.now() / 1000;
    if (Marcadores.se() && f.ini <= ahora && !document.hidden && !reproductorAbierto()) {
      const m = await Marcadores.detalle(f, { prisa: vez++ > 0 }).catch(() => null), al = m && !Baloncesto.tiene(f.liga) ? (await Deportes.resumen(f).catch(() => null))?.alineaciones || [] : [];
      const zona = $(".fp-rejilla");
      if (!sigue() || !zona) return;
      Marcadores.pintar();
      if (m && m.estado !== "pre") {
        zona.classList.add("en-vivo");
        for (const [k, [titulo, html]] of Object.entries(apartadosDelPartido(f, m, al))) {
          const e = $(k === "alin" ? "#fp-alin" : "#fp-v-" + k);
          if (k === "alin" && !html) continue;
          e.hidden = !html; e.querySelector("h2").textContent = titulo; e.lastElementChild.className = ""; ponerSiCambia(e.lastElementChild, html);
        }
      }
    }
    if (f.ini > ahora ? f.ini - ahora < 3 * 3600 : Marcadores.enJuego(f)) setTimeout(mirar, f.ini > ahora ? Math.min(60e3, (f.ini - ahora) * 1000 + 2000) : Marcadores.CADA);
  };
  mirar();
}

/** La ficha de un partido que solo sale en la guía: lo que cuenta de él y qué más hay de ese deporte hoy y mañana. */
function deLaGuiaHTML(f, canales) {
  const texto = canales.map(k => Catalogo.extra[k.c]?.[Deportes.inicioEnGuia(f.id)]?.[1]).find(Boolean) || "";
  const otros = Deportes.propios().filter(p => p.id !== f.id && p.juego === f.juego).sort((a, b) => (b.comp === f.comp) - (a.comp === f.comp) || a.ini - b.ini).slice(0, 12);
  return `<div class="fp-guia">${texto ? `<p>${esc(texto)}</p>` : ""}
    ${otros.length ? `<div class="fila-titulo">Más ${esc((NOMBRE_DEPORTE[f.juego] || "deporte").toLowerCase())} en tus canales</div><div class="px-rejilla">${otros.map(m => tarjetaProximo({ m, ini: m.ini, canales: Deportes.canalesDe(m.id), fav: false }, true)).join("")}</div>` : ""}</div>`;
}

/** "1 h 32 min", "25 min", "2 días" */
function duracionTexto(seg) {
  const m = Math.round(seg / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
  const d = Math.round(m / 1440);
  return d === 1 ? "1 día" : `${d} días`;
}

/** Color de un equipo (hex de ESPN, sin #) para la ficha; si es casi negro o casi blanco, el alternativo o uno neutro. */
function colorEquipo(hex, alt, otro = "") {
  const ok = h => /^[0-9a-f]{6}$/i.test(h || "") && (() => { const n = parseInt(h, 16), l = ((n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11); return l > 40 && l < 225; })();
  const c = ok(hex) ? "#" + hex : ok(alt) ? "#" + alt : "#5b6170";
  return c.toLowerCase() === String(otro).toLowerCase() && ok(alt) ? "#" + alt : c;
}

/**
 * Comparativa de la temporada con barras (de la clasificación, sin consultas extra).
 * Fútbol: puesto, puntos, victorias, goles a favor y en contra. Otros: victorias, %, puntos por
 * partido y encajados, en casa (local) / fuera (visitante), últimos 10 y racha.
 */
function caraACaraHTML(a, b, futbol) {
  const filas = futbol ? [
    ["Puesto", a.pos, b.pos, true], ["Puntos", a.pts, b.pts], ["Victorias", a.g, b.g], ["Empates", a.e, b.e, null],
    ["Derrotas", a.p, b.p, true], ["Goles a favor", a.gf, b.gf], ["Goles en contra", a.gc, b.gc, true], ["Diferencia", a.dg, b.dg],
  ] : [
    ["Victorias", a.g, b.g], ["Derrotas", a.p, b.p, true], ["% victorias", +(a.pct * 100).toFixed(1), +(b.pct * 100).toFixed(1)],
    ["Puntos por partido", +(+a.ppg).toFixed(1), +(+b.ppg).toFixed(1)], ["Encajados por partido", +(+a.oppg).toFixed(1), +(+b.oppg).toFixed(1), true],
  ];
  const html = filas.filter(([, x, y]) => x || y).map(([t, x, y, menosEsMejor]) => {
    const mx = Math.max(Math.abs(x), Math.abs(y)) || 1, mejor = menosEsMejor === null || x === y ? 0 : (menosEsMejor ? x < y : x > y) ? 1 : 2;
    return `<div class="fp-cara"><b class="${mejor === 1 ? "mejor" : ""}">${x}</b><span>${t}</span><b class="${mejor === 2 ? "mejor" : ""}">${y}</b>
      ${t === "Puesto" ? "" : `<i class="izq" style="width:${Math.abs(x) / mx * 50}%"></i><i class="der" style="width:${Math.abs(y) / mx * 50}%"></i>`}</div>`;
  }).join("");
  const texto = futbol ? [] : [["En casa / fuera", a.casa, b.fuera], ["Últimos 10", a.l10, b.l10], ["Racha", a.racha, b.racha]]
    .filter(([, x, y]) => x || y).map(([t, x, y]) => `<div class="fp-cara texto"><b>${esc(x || "–")}</b><span>${t}</span><b>${esc(y || "–")}</b></div>`).join("");
  return html + texto;
}

// ---------------------------------------------------------------------------
const terminado = f => ["post", "FT", "AET", "PEN"].includes(f.estado);
function textoEstado(f) {
  if (f.raro) return f.raro;                                         // aplazado, cancelado… (ESPN los da como acabados)
  if (terminado(f)) return "Terminado";
  const ahora = Date.now() / 1000;
  if (f.ini <= ahora) return "● En directo";
  const d = new Date(f.ini * 1000), hoy = new Date();
  const dia = d.toDateString() === hoy.toDateString() ? "Hoy" : d.toDateString() === new Date(Date.now() + 864e5).toDateString() ? "Mañana"
    : d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric" });
  return `${dia}, ${horaDe(f)}`;
}

/** El de la cabecera: la hora en grande con el día encima, o la marca de directo. */
function estadoGrande(f) {
  const [dia, h] = textoEstado(f).split(/, (?=\d+:|sin hora)/);
  return h ? `<small>${dia}</small>${h}` : /directo/i.test(dia) ? `<span class="directo">En directo</span>` : esc(dia);
}

/** "round-of-16" → "Octavos de final"; "regular-season" → "" (en liga no hace falta decirlo)… */
function textoRonda(r) {
  r = String(r || "").replace(/-/g, " ");
  const n = (r.match(/(\d+)\s*$/) || [])[1];
  if (/regular season/i.test(r)) return n ? `Jornada ${n}` : "";
  if (/league stage|league phase/i.test(r)) return `Fase de liga, J${n}`;
  const fijas = [[/round of 32/i, "Dieciseisavos"], [/round of 16/i, "Octavos de final"], [/quarter/i, "Cuartos de final"],
    [/semi/i, "Semifinales"], [/^final$/i, "Final"], [/play-?offs?/i, "Eliminatoria"], [/group/i, "Fase de grupos"]];
  for (const [re, t] of fijas) if (re.test(r)) return t;
  if (/(\d+)(st|nd|rd|th) round/i.test(r)) return `${r.match(/(\d+)/)[1]}.ª ronda`;
  return r;
}

/** De la descripción de la API a algo corto en español. (ESPN mezcla inglés y español, incluso en la misma tabla.) */
function zonaCorta(d) {
  d = String(d || "");
  if (/por el t[ií]tulo/i.test(d)) return "playoff";                                 // Liga Endesa: los ocho primeros
  if (/champions/i.test(d)) return "Champions";
  if (/europa league/i.test(d)) return "Europa League";
  if (/conference/i.test(d)) return "Conference";
  if (/relegation|descenso/i.test(d)) return "descenso";
  if (/round of 16|top 8|para octavos/i.test(d)) return "octavos";                  // fase de liga de las europeas
  if (/knockout/i.test(d)) return "playoff de octavos";
  if (/elimina[td]/i.test(d)) return "eliminación";
  if (/play-?off|promoci[oó]n de ascenso/i.test(d)) return "playoff de ascenso";
  if (/promotion|ascenso/i.test(d)) return "ascenso directo";
  return "";
}
const zonaTexto = z => ({ Champions: "puestos de Champions", "Europa League": "puestos de Europa League", Conference: "puestos de Conference",
  descenso: "el descenso", "playoff de ascenso": "el playoff de ascenso", "ascenso directo": "el ascenso directo",
  octavos: "puestos de octavos", "playoff de octavos": "el playoff de octavos", "eliminación": "la eliminación" })[z] || z;
/** "de el playoff" → "del playoff"; "de puestos de Champions" se queda igual. */
const deZona = z => z.startsWith("el ") ? "del " + z.slice(3) : "de " + z;   // "de la eliminación" ya va bien

/**
 * Qué se juega un equipo, en frases cortas y con números de verdad:
 *   "3.º con 33 pts, puestos de Champions", "A 4 pts del líder", "Saca 2 pts al 5.º (fuera de puestos de Champions)"
 */
function contextoEquipo(tabla, r) {
  const z = zonaCorta(r.zona), pts = n => `${n} ${n === 1 ? "pt" : "pts"}`;
  const res = [`${r.pos}.º con ${pts(r.pts)}${z ? ", " + zonaTexto(z).replace(/^el /, "") : ""}`];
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

/** En las tablas largas, que se vea al equipo marcado sin tener que buscarlo. */
function centrarEnTablas(zona) {
  zona?.querySelectorAll(".fp-tabla-caja").forEach(t => { const m = t.querySelector(".marcado"); if (m) t.scrollTop = Math.max(0, m.offsetTop - 60); });
}

/**
 * Tabla de clasificación con los equipos "marcar" resaltados y la zona en color.
 * (con los resultados de ahora, una flecha si sube o baja). Fútbol: PJ G E P DG Pts. Otros deportes (futbol = false): G P y % de victorias, por grupos.
 */
function tablaHTML(tabla, marcar = [], futbol = true) {
  let grupo = null;
  const cab = futbol ? `<th>PJ</th><th>G</th><th>E</th><th>P</th><th class="ancha">GF</th><th class="ancha">GC</th><th>DG</th><th>Pts</th>` : `<th>G</th><th>P</th><th>%</th>`;
  return `<div class="fp-tabla-caja" tabindex="0"><table class="fp-tabla">
    <thead><tr><th><span class="leido">Puesto</span></th><th><span class="leido">Escudo</span></th><th class="izq">Equipo</th>${cab}</tr></thead>
    <tbody>${tabla.map(r => {
      const titulo = !futbol && r.grupo && r.grupo !== grupo ? `<tr class="fp-grupo"><td colspan="6">${esc(r.grupo)}</td></tr>` : "";
      grupo = r.grupo;
      const datos = futbol ? `<td>${r.pj}</td><td>${r.g}</td><td>${r.e}</td><td>${r.p}</td><td class="ancha">${r.gf}</td><td class="ancha">${r.gc}</td><td>${r.dg > 0 ? "+" : ""}${r.dg}</td><td><b>${r.pts}</b></td>`
        : `<td><b>${r.g}</b></td><td>${r.p}</td><td>${(r.pct || 0).toFixed(3).replace(/^0/, "")}</td>`;
      return titulo + `<tr class="${marcar.includes(r.id) ? "marcado" : ""} zona-${(zonaCorta(r.zona) || "media").replace(/\s+/g, "-").toLowerCase()}">
      <td class="pos">${r.pos}${r.antes && r.antes !== r.pos ? `<i class="${r.pos < r.antes ? "sube" : "baja"}"></i>` : ""}</td><td><img src="${esc(logoEquipo(r))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></td>
      <td class="izq">${esc(r.n)}</td>${datos}</tr>`;
    }).join("")}</tbody>
  </table></div>`;
}

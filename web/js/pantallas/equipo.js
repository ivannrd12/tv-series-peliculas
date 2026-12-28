/* =============================================================================
   pantallas/equipo.js — Ficha de un equipo (#/equipo/<id> o #/equipo/<familia>:<id>).

   Junta lo de TODAS las competiciones que sigues en las que juega (LaLiga, Champions…):
     · Cabecera         nombre, competiciones y, si se encuentra, una foto de su estadio
     · Próximo partido  en grande: hora, canal, cómo va el rival y las últimas veces que jugaron
     · Siguientes       mezclados por fecha
     · La temporada     puesto, puntos, goles (y si es de los que más) y cómo va en casa y fuera
     · Clasificación    con el equipo marcado; si juega en varias, se elige cuál
     · Destacados       máximos goleadores y asistentes del equipo, y goleadores de su liga (fútbol)
     · Resultados       solo si se pulsa el botón (sin spoilers)
     · Plantilla        por puestos (en pantallas pequeñas, al pulsar)
   En el móvil va todo seguido; en pantallas anchas, en dos columnas y en las muy anchas, en tres
   (estilo.css, .eq-rejilla).
   Lo primero sale en cuanto llega; lo demás se va rellenando. Se llega desde Inicio (tus
   equipos) y desde el escudo en la ficha de un partido. Los datos: datos/deportes.js.
   ============================================================================= */

/** Un club de los que solo se conocen por la guía (balonmano, fútbol sala…: datos/clubes.js), o de baloncesto si su liga no contesta. */
function fichaClub(c, id) {
  const e = Clubes.lista().find(x => x.id === id);
  if (!e) { c.innerHTML = vacioHTML("trofeo", "No se encuentra este equipo", "Puede que el enlace sea de otra versión.", "Ver los partidos", "#/s/Deportes"); return; }
  const deporte = Clubes.porId.get(id).deporte, de = p => p.local.id === id || p.visit.id === id, todos = Deportes.propios().filter(p => p.juego === deporte).sort((a, b) => a.ini - b.ini);
  const suyos = todos.filter(de), otros = todos.filter(p => !de(p)).slice(0, 12), color = colorDeEquipo(e);
  const lista = l => `<div class="px-rejilla">${l.map(m => tarjetaProximo({ m, ini: m.ini, canales: Deportes.canalesDe(m.id), fav: false }, true)).join("")}</div>`;
  $("#titulo").textContent = e.n;
  c.innerHTML = `<div class="ficha-partido ficha-equipo" ${color ? `style="--c1:${color}"` : ""}>
    <header class="eq-cabecera"><div class="eq-fondo" style="background-image:url(&quot;${esc(logoEquipo(e))}&quot;)"></div>
      <img class="eq-escudo" src="${esc(logoEquipo(e))}" alt=""><div class="eq-nombre"><h2>${esc(e.n)}</h2><small>${esc(e.liga)}</small></div>
      <div class="eq-botones"><button class="boton" id="eq-fav" data-clave="eq-fav"></button>${ES_MOVIL ? `<button class="boton" id="eq-avisar">${icono("campana")} Avisos</button>` : ""}</div></header>
    <div class="fp-guia"><div class="fila-titulo">Sus próximos partidos</div>${suyos.length ? lista(suyos) : `<p class="fp-nota">Salen aquí unos días antes, con su hora y su canal, en cuanto los trae la guía.</p>`}
      ${otros.length ? `<div class="fila-titulo">Más ${esc(NOMBRE_DEPORTE[deporte].toLowerCase())} en tus canales</div>${lista(otros)}` : ""}</div></div>`;
  const pintarFav = () => { const si = Deportes.esFavorito(id, "club"); $("#eq-fav").innerHTML = `<b class="dorado">${si ? "★" : "☆"}</b> ${si ? "Favorito" : "Hacer favorito"}`; };
  pintarFav();
  $("#eq-fav").onclick = () => { Deportes.alternarFavorito(e); pintarFav(); };
  const av = $("#eq-avisar"); if (av) av.onclick = () => { if (!avisaDe(e)) Avisos.seguirEquipo(e); avisosDeEquipo(e, pintarFav); };
  c.querySelectorAll("[data-px]").forEach(b => { b.onclick = () => ir("#/partido/" + b.dataset.px); });
  if (conTeclado()) seleccionar($("#eq-fav"));
}

async function mostrarEquipo(clave) {
  const [dep, id] = clave.includes(":") ? [clave.split(":")[0], +clave.split(":")[1]] : ["soccer", +clave];
  const sabido = Deportes.favoritos().find(e => e.id === id && e.dep === dep);
  estado.seccion = "Partido";
  const c = marco(sabido ? sabido.n : "Equipo", true, { cartel: true }), ruta = location.hash;
  const sigue = () => location.hash === ruta && document.contains(c);          // ¿se sigue en esta pantalla?
  if (dep === "club" && !Object.keys(Baloncesto.deClub(id)).length) return fichaClub(c, id);
  c.innerHTML = `<div class="cargando arriba"><span class="girando"></span></div>`;
  let d;
  try { d = await Deportes.delEquipo(id, dep); }
  catch (e) { if (sigue() && dep === "club") return fichaClub(c, id); if (sigue()) c.innerHTML = vacioHTML("trofeo", "No se han podido cargar los datos", "Comprueba tu conexión y vuelve a entrar."); return; }
  if (!sigue()) return;
  if (dep === "club" && (!d.equipo || !d.comps.some(k => k.fila))) return fichaClub(c, id);
  if (!d.equipo || !d.comps.length) {
    c.innerHTML = vacioHTML("trofeo", "No sigues su competición", "Elige la competición en la que juega este equipo para ver sus partidos y su clasificación.", "Ir a Ajustes", "#/ajustes");
    return;
  }
  const e = d.equipo, futbol = dep === "soccer";
  // Su liga: de ahí salen la plantilla, el balance y el estadio
  const liga = d.comps.find(k => k.fila && !/^(uefa|conmebol|fifa)\./.test(k.slug)) || d.comps.find(k => k.fila) || d.comps[0];
  $("#titulo").textContent = e.n;
  const lado = x => `<img src="${esc(logoEquipo(x))}" alt="" onerror="this.remove()"><span>${esc(x.n)}</span>`;
  const fecha = ({ ini, sinHora }, conHora = true) => { const x = new Date(ini * 1000), dia = x.toDateString();
    return (dia === new Date().toDateString() ? "Hoy" : dia === new Date(Date.now() + 864e5).toDateString() ? "Mañana"
      : x.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })) + (conHora ? ", " + horaDe({ ini, sinHora }) : ""); };
  const clasificacion = k => {
    const contexto = !k.fila ? "" : futbol ? contextoEquipo(k.tabla, k.fila).map(t => `<span>${esc(t)}</span>`).join("")
      : `<span>${k.fila.pos}.º${k.fila.grupo ? " " + esc(k.fila.grupo) : ""}, ${k.fila.g}-${k.fila.p}</span>`;
    return `<div class="fp-juega"><div>${contexto}</div></div>${tablaHTML(futbol ? k.tabla : k.tabla.filter(r => r.grupo === k.fila.grupo), [id], futbol)}`;
  };
  const conTabla = [liga, ...d.comps.filter(k => k !== liga)].filter(k => k.fila);
  const proximo = p => { const canales = Deportes.partido(p.id) ? Deportes.canalesDe(p.id) : [];
    return `<button class="eq-partido" data-p="${p.id}" ${Deportes.partido(p.id) ? "" : "disabled"}><small>${fecha(p)}, ${esc(p.comp)}${canales.length ? ` en <b>${esc(canales[0].n)}</b>` : ""}</small>
      <span class="eq-lados">${lado(p.local)}<i>–</i>${lado(p.visit)}</span></button>`; };
  const [primero, ...resto] = d.proximos;
  const cartel = p => {
    const f = Deportes.partido(p.id), canales = f ? Deportes.canalesDe(p.id) : [], falta = p.ini - Date.now() / 1000;
    const puesto = x => { const r = p.liga === liga.slug && liga.tabla?.find(y => y.id === x.id); return r ? (futbol ? `${r.pos}.º, ${r.pts} pts` : `${r.pos}.º, ${r.g}-${r.p}`) : ""; };
    const eq = x => `<div class="eq-px"><img src="${esc(logoEquipo(x))}" alt="" onerror="this.style.visibility='hidden'"><b>${esc(x.n)}</b><small>${puesto(x)}</small></div>`;
    return `<div class="eq-cartel">${eq(p.local)}<div class="eq-cuando"><small>${esc(p.comp)}</small><b ${f && !f.propio && falta <= 0 ? `data-marcador="${p.id}"` : ""}>${falta > 0 ? fecha(p).replace(/, (?=\d+:|sin hora)/, "<br>") : `<span class="directo">En directo</span>`}</b>
        ${!p.sinHora && falta > 0 && falta < 7 * 864e2 ? `<small>Empieza en ${duracionTexto(falta)}</small>` : ""}</div>${eq(p.visit)}</div>
      <div class="eq-acciones">${canales.slice(0, 2).map(k => `<button class="boton" data-ver="${esc(k.c)}">${icono("play")} ${falta > 0 ? "" : "Ver en "}${esc(k.n)}</button>`).join("")}
        ${f ? `<button class="boton" data-p="${p.id}">${icono("deportes")} Ficha del partido</button>` : ""}</div>
      <div id="eq-antes"></div>`;
  };
  c.innerHTML = `<div class="ficha-partido ficha-equipo">
    <header class="eq-cabecera"><div class="eq-fondo" style="background-image:url('${esc(logoEquipo(e))}')"></div>
      <img class="eq-escudo" src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'">
      <div class="eq-nombre"><h2>${esc(e.n)}</h2><small>${esc(d.comps.map(k => k.n).join(", "))}</small><small id="eq-campo"></small></div>
      <div class="eq-botones"><button class="boton" id="eq-fav" data-clave="eq-fav"></button>${ES_MOVIL ? `<button class="boton" id="eq-avisar"></button>` : ""}</div>
      <a class="eq-credito" id="eq-credito" hidden></a></header>
    <div class="eq-rejilla">
      <div class="eq-a">
        <section class="fp-bloque" ${primero && Deportes.partido(primero.id) ? "" : `tabindex="0"`}><h2>Próximo partido</h2><div>${primero ? cartel(primero) : `<p class="fp-nota">No hay partidos anunciados.</p>`}</div></section>
        ${resto.length ? `<section class="fp-bloque" ${resto.some(p => Deportes.partido(p.id)) ? "" : `tabindex="0"`}><h2>Después</h2><div>${resto.map(proximo).join("")}</div></section>` : ""}
        <section class="fp-bloque" id="eq-resultados" hidden><h2>Últimos resultados</h2><div></div></section>
      </div>
      <div class="eq-b">
        <section class="fp-bloque" ${conTabla.length > 1 ? "" : `tabindex="0"`} id="eq-clasif"><h2 class="eq-comp"><img src="${esc(logoLiga((conTabla[0] || liga).slug))}" alt="" onerror="this.remove()">Clasificación${conTabla.length === 1 ? " de " + esc(conTabla[0].n) : ""}</h2>
          ${conTabla.length > 1 ? `<nav class="chips">${conTabla.map((k, i) => `<button class="chip ${i ? "" : "activo"}" data-tabla="${i}">${esc(k.n)}</button>`).join("")}</nav>` : ""}
          <div>${conTabla.length ? clasificacion(conTabla[0]) : `<p class="fp-nota">Sin clasificación por ahora.</p>`}</div></section>
      </div>
      <div class="eq-c">
        <section class="fp-bloque" tabindex="0" id="eq-temporada" hidden><h2>La temporada${d.comps.length > 1 ? ` en ${esc(liga.n)}` : ""}</h2><div></div></section>
        <section class="fp-bloque" tabindex="0" id="eq-destacados" hidden><h2>Los mejores del equipo</h2><div></div></section>
        <section class="fp-bloque" tabindex="0" id="eq-goleadores" hidden><h2>Goleadores de ${esc(liga.n)}</h2><div></div></section>
      </div>
      <section class="fp-bloque eq-d" id="eq-plantilla" hidden><h2>Plantilla</h2><div></div></section>
    </div></div>`;
  const pintarFav = () => { const si = Deportes.esFavorito(id, dep); $("#eq-fav").innerHTML = `<b class="dorado">${si ? "★" : "☆"}</b> ${si ? "Favorito" : "Hacer favorito"}`; };
  pintarFav();
  const bAvisar = $("#eq-avisar"), avisa = () => Deportes.esFavorito(id, dep) && Avisos.algoDeEquipos() && !Avisos.callado(e);
  const pintarAvisar = () => { if (bAvisar) { bAvisar.innerHTML = `${icono("campana")} ${avisa() ? "Te avisa" : "Avisarme"}`; bAvisar.classList.toggle("puesto", avisa()); } };
  pintarAvisar();
  $("#eq-fav").onclick = () => { Deportes.alternarFavorito(e); pintarFav(); pintarAvisar(); };
  // «Avisarme» lo enciende ya, y enseña de qué avisa por si se quiere cambiar
  if (bAvisar) bAvisar.onclick = () => { if (!avisa()) Avisos.seguirEquipo({ ...e, id, dep }); avisosDeEquipo({ ...e, id, dep }, () => { pintarFav(); pintarAvisar(); }); };
  c.querySelectorAll("button[data-p]:not([disabled])").forEach(b => b.onclick = () => ir("#/partido/" + b.dataset.p));
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => reproducir(b.dataset.ver, 0, Deportes.canalesDe(primero.id).map(k => k.c)));
  c.querySelectorAll("[data-tabla]").forEach(b => b.onclick = () => {
    c.querySelectorAll("[data-tabla]").forEach(x => x.classList.toggle("activo", x === b));
    $("#eq-clasif > div").innerHTML = clasificacion(conTabla[+b.dataset.tabla]); centrarEnTablas($("#eq-clasif"));
  });
  centrarEnTablas(c);
  // Las últimas veces que jugaron contra el próximo rival
  if (primero) Deportes.enfrentamientos(primero).then(l => {
    const s = sigue() && $("#eq-antes"); if (!s || !l.length) return;
    s.innerHTML = `<h3>Las últimas veces</h3>${l.slice(0, 3).map(x => `<p><small>${new Date(x.ini * 1000).toLocaleDateString("es-ES", { month: "short", year: "numeric" })}</small>
      <span>${esc(x.local.n)}</span><b>${esc(x.goles[0])} – ${esc(x.goles[1])}</b><span>${esc(x.visit.n)}</span></p>`).join("")}`;
  }).catch(() => {});
  if (futbol) Deportes.goleadores(liga.slug).then(l => {
    const s = l.length && sigue() && $("#eq-goleadores"); if (!s) return;
    s.hidden = false;
    s.querySelector("div").innerHTML = `<div class="eq-mejores"><div>${l.slice(0, 10).map((j, i) => `<p class="${j.eq.id === id ? "suyo" : ""}"><i>${i + 1}</i><img src="${esc(logoEquipo(j.eq))}" alt="" title="${esc(j.eq.n)}" loading="lazy" onerror="this.style.visibility='hidden'"><span>${esc(j.n)}</span><b>${j.goles}<small> en ${j.pj}</small></b></p>`).join("")}</div></div>`;
  }).catch(() => {});
  if (conTeclado()) seleccionar($("#eq-fav"));

  const poner = (sel, html) => { const s = sigue() && $(sel); if (s) { s.hidden = !html; s.querySelector("div").innerHTML = html || ""; } return s; };

  // Colores y balance
  const info = Deportes.infoEquipo(liga.slug, id).catch(() => null);
  info.then(i => {
    if (!sigue()) return;
    if (i && (i.co || i.co2)) { const f = c.querySelector(".ficha-equipo"), c1 = colorEquipo(i.co, i.co2);
      f.style.setProperty("--c1", Color.tono(c1, .24)); f.style.setProperty("--c2", colorEquipo(i.co2, i.co, c1)); }
    poner("#eq-temporada", temporadaHTML(liga.fila, i, futbol, liga.tabla || []));
  });

  // Estadio (el campo donde juega en casa) y su foto; y los resultados, que solo se enseñan si se piden
  Promise.all(d.comps.map(k => Deportes.jugados(k.slug, id).then(x => ({ ...x, k })).catch(() => null))).then(async l => {
    if (!sigue()) return;
    const jugados = l.filter(Boolean).flatMap(x => x.partidos).sort((a, b) => b.ini - a.ini).slice(0, 8);
    if (jugados.length) {
      const s = poner("#eq-resultados", `<button class="boton" id="eq-ver-res">Ver los resultados</button>`);
      if (s) $("#eq-ver-res").onclick = () => {
        poner("#eq-resultados", `<ul class="fp-h2h">${jugados.map(p => { const [a, b] = p.goles, mio = p.local.id === id ? a - b : b - a;
          const eq = (x, gana) => `<span class="fp-h2h-eq ${gana ? "gana" : ""}"><img src="${esc(logoEquipo(x))}" alt="" onerror="this.remove()">${esc(x.n)}</span>`;
          return `<li><small><i class="eq-res r-${mio > 0 ? "W" : mio < 0 ? "L" : "D"}"></i>${fecha(p, false)}, ${esc(p.comp)}</small>
            <div>${eq(p.local, a > b)}<b class="fp-marcador">${a} – ${b}</b>${eq(p.visit, b > a)}</div></li>`; }).join("")}</ul>`);
        const r = $("#eq-resultados"); r.tabIndex = 0; if (conTeclado()) seleccionar(r);
      };
    }
    const campo = l.find(x => x && x.k === liga)?.campo || l.find(x => x?.campo)?.campo || (await info)?.campo;
    if (!campo || !sigue()) return;
    $("#eq-campo").textContent = `${campo.n}${campo.ciudad && !campo.n.includes(campo.ciudad) ? `, ${campo.ciudad}` : ""}`;
    const foto = await Deportes.fotoCampo(campo).catch(() => ({}));
    if (!foto.img || !sigue()) return;
    const im = new Image();                                      // cuando esté descargada entera, sin parpadeos
    im.onload = () => { const f = sigue() && c.querySelector(".eq-fondo"); if (!f) return;
      f.style.backgroundImage = `url('${foto.img.replace(/'/g, "%27")}')`; f.classList.add("foto");
      const cr = $("#eq-credito"); cr.hidden = false; cr.textContent = "Foto: Wikipedia"; if (!ES_TELE) { cr.href = foto.pagina; cr.onclick = ev => { ev.preventDefault(); abrirFuera(foto.pagina); }; } };
    im.src = foto.img;
  }).catch(() => {});

  // Plantilla y destacados
  Deportes.plantilla(liga.slug, id).then(l => {
    if (!sigue() || !l.length) return;
    const mejores = (k, uno, varios) => { const m = l.filter(j => j[k] > 0).sort((a, b) => b[k] - a[k]).slice(0, 5);
      return m.length ? `<div><h3>${varios}</h3>${m.map((j, i) => `<p><i>${i + 1}</i><span>${esc(j.n)}</span><b>${j[k]}<small> ${j[k] === 1 ? uno : varios.toLowerCase()}</small></b></p>`).join("")}</div>` : ""; };
    if (futbol) poner("#eq-destacados", (h => h && `<div class="eq-mejores">${h}</div>`)(mejores("goles", "gol", "Goles") + mejores("asis", "asistencia", "Asistencias")));
    const verPlantilla = () => {
      const orden = ["Porteros", "Defensas", "Centrocampistas", "Delanteros"], grupos = [...new Set(l.map(j => j.pos))].sort((a, b) => (orden.indexOf(a) + 1 || 9) - (orden.indexOf(b) + 1 || 9));
      poner("#eq-plantilla", grupos.map(g => `<section class="eq-grupo" tabindex="0"><h3>${esc(g)}</h3>${l.filter(j => j.pos === g).sort((a, b) => (+a.num || 99) - (+b.num || 99)).map(j =>
        `<p class="${j.goles + j.asis > 0 ? "con" : ""}"><i>${esc(j.num) || "–"}</i>${j.bandera ? `<img src="${esc(j.bandera)}" alt="" title="${esc(j.pais)}" loading="lazy" onerror="this.remove()">` : ""}<span>${esc(j.n)}</span>
          <small>${[j.edad ? j.edad + " años" : "", j.pj ? j.pj + " part." : "", j.goles ? j.goles + (j.goles === 1 ? " gol" : " goles") : ""].filter(Boolean).join(", ")}</small></p>`).join("")}</section>`).join(""));
    };
    if (innerWidth >= 1000 && !modoTele()) return verPlantilla();                  // hay sitio: a la vista
    const s = poner("#eq-plantilla", `<button class="boton" id="eq-ver-plan">Ver los ${l.length} jugadores</button>`);
    if (s) $("#eq-ver-plan").onclick = () => { verPlantilla(); if (conTeclado()) seleccionar($(".eq-grupo")); };
  }).catch(() => {});
}

/** Las cifras de la temporada en cuadritos: de la clasificación (r) y del balance en casa y fuera (i). */
function temporadaHTML(r, i, futbol, tabla = []) {
  if (!r) return "";
  // Entre los de su tabla: "3.º que más marca" (solo si dice algo: entre los 5 primeros o los 3 últimos)
  const entre = (k, menos, bien, mal) => { const n = tabla.length, o = tabla.filter(x => menos ? x[k] < r[k] : x[k] > r[k]).length + 1, peor = tabla.filter(x => menos ? x[k] > r[k] : x[k] < r[k]).length + 1;
    return n < 8 ? "" : o <= 5 ? `${o === 1 ? "el" : o + ".º"} que ${bien}` : peor <= 3 ? `${peor === 1 ? "el" : peor + ".º"} que ${mal}` : ""; };
  const balance = (x, t) => !x ? null : typeof x === "string" ? [t, x] : [t, `${x.g}-${x.e}-${x.p}`, x.gf || x.gc ? `${x.gf} a favor, ${x.gc} en contra` : ""];
  const media = r.pj ? n => (n / r.pj).toFixed(1).replace(".", ",") : () => "";
  const datos = futbol ? [["Puesto", r.pos + ".º"], ["Puntos", r.pts, r.pj ? `en ${r.pj} partidos` : ""], ["Balance", `${r.g}-${r.e}-${r.p}`, "ganados, empatados y perdidos"],
    r.gf ? ["Goles a favor", r.gf, [`${media(r.gf)} por partido`, entre("gf", false, "más marca", "menos marca")].filter(Boolean).join(", ")] : null, r.gc ? ["Goles en contra", r.gc, [`${media(r.gc)} por partido`, entre("gc", true, "menos encaja", "más encaja")].filter(Boolean).join(", ")] : null,
    balance(i?.casa, "En casa"), balance(i?.fuera, "Fuera")]
    : [["Puesto", r.pos + ".º", r.grupo], ["Balance", `${r.g}-${r.p}`, r.pct ? `${(r.pct * 100).toFixed(0)} % de victorias` : ""],
      +r.ppg ? ["Puntos por partido", (+r.ppg).toFixed(1).replace(".", ",")] : null, +r.oppg ? ["Encajados", (+r.oppg).toFixed(1).replace(".", ","), "por partido"] : null,
      balance(r.casa || i?.casa, "En casa"), balance(r.fuera || i?.fuera, "Fuera"), r.l10 ? ["Últimos 10", r.l10] : null];
  return `<div class="eq-cifras">${datos.filter(Boolean).map(([t, v, s]) => `<div><small>${esc(t)}</small><b>${esc(v)}</b>${s ? `<small>${esc(s)}</small>` : ""}</div>`).join("")}</div>`;
}

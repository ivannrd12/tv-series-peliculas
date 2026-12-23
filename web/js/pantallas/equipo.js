/* =============================================================================
   pantallas/equipo.js — Ficha de un equipo (#/equipo/<id> o #/equipo/<familia>:<id>).

   Junta lo de TODAS las competiciones que sigues en las que juega (LaLiga, Champions…):
     · Cabecera         los colores del equipo y, si se encuentra, una foto de su estadio
     · Próximos         mezclados por fecha
     · La temporada     puesto, puntos, goles y cómo va en casa y fuera
     · Destacados       máximos goleadores y asistentes (fútbol)
     · Resultados       solo si se pulsa el botón (sin spoilers)
     · Clasificaciones  una por competición, con el equipo marcado
     · Plantilla        por puestos, al pulsar
   Lo primero sale en cuanto llega; lo demás se va rellenando. Se llega desde Inicio (tus
   equipos) y desde el escudo en la ficha de un partido. Los datos: datos/deportes.js.
   ============================================================================= */

async function mostrarEquipo(clave) {
  const [dep, id] = clave.includes(":") ? [clave.split(":")[0], +clave.split(":")[1]] : ["soccer", +clave];
  const sabido = Deportes.favoritos().find(e => e.id === id && e.dep === dep);
  estado.seccion = "Partido";
  const c = marco(sabido ? sabido.n : "Equipo", true), ruta = location.hash;
  const sigue = () => location.hash === ruta && document.contains(c);          // ¿se sigue en esta pantalla?
  c.innerHTML = `<div class="cargando"><span class="girando"></span></div>`;
  let d;
  try { d = await Deportes.delEquipo(id, dep); }
  catch (e) { if (sigue()) c.innerHTML = `<p class="vacio">No se pudieron cargar los datos (${esc(e.message)}).</p>`; return; }
  if (!sigue()) return;
  if (!d.equipo || !d.comps.length) {
    c.innerHTML = `<p class="vacio">No sigues ninguna competición de este equipo.<br>Se eligen en Ajustes → Deportes → Competiciones.</p>`;
    return;
  }
  const e = d.equipo, futbol = dep === "soccer";
  // Su liga: de ahí salen la plantilla, el balance y el estadio
  const liga = d.comps.find(k => k.fila && !/^(uefa|conmebol|fifa)\./.test(k.slug)) || d.comps.find(k => k.fila) || d.comps[0];
  $("#titulo").textContent = e.n;
  const lado = x => `<img src="${esc(logoEquipo(x))}" alt="" onerror="this.remove()"><span>${esc(x.n)}</span>`;
  const fecha = (ini, conHora = true) => { const x = new Date(ini * 1000), dia = x.toDateString();
    return (dia === new Date().toDateString() ? "Hoy" : dia === new Date(Date.now() + 864e5).toDateString() ? "Mañana"
      : x.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })) + (conHora ? " · " + hora(ini) : ""); };
  const bloque = k => {
    const contexto = !k.fila ? "" : futbol ? contextoEquipo(k.tabla, k.fila).map(t => `<span>${esc(t)}</span>`).join("")
      : `<span>${k.fila.pos}.º${k.fila.grupo ? " " + esc(k.fila.grupo) : ""} · ${k.fila.g}-${k.fila.p}</span>`;
    return `<section class="fp-bloque" tabindex="0"><h2 class="eq-comp"><img src="${esc(logoLiga(k.slug))}" alt="" onerror="this.remove()">${esc(k.n)}</h2>
      <div>${contexto ? `<div class="fp-juega"><div>${contexto}</div></div>` : `<p class="fp-nota">Sin clasificación${k.prox.length ? "" : " por ahora"}.</p>`}
      ${k.fila ? tablaHTML(futbol ? k.tabla : k.tabla.filter(r => r.grupo === k.fila.grupo), [id], futbol) : ""}</div></section>`;
  };
  const proximo = p => { const canales = Deportes.partido(p.id) ? Deportes.canalesDe(p.id) : [];
    return `<button class="eq-partido" data-p="${p.id}" ${Deportes.partido(p.id) ? "" : "disabled"}><small>${fecha(p.ini)} · ${esc(p.comp)}${canales.length ? ` · <b>${esc(canales[0].n)}</b>` : ""}</small>
      <span class="eq-lados">${lado(p.local)}<i>–</i>${lado(p.visit)}</span></button>`; };
  c.innerHTML = `<div class="ficha-partido ficha-equipo">
    <header class="eq-cabecera"><div class="eq-fondo" style="background-image:url('${esc(logoEquipo(e))}')"></div>
      <img class="eq-escudo" src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'">
      <div class="eq-nombre"><h2>${esc(e.n)}</h2><small>${esc(d.comps.map(k => k.n).join(" · "))}</small><small id="eq-campo"></small></div>
      <button class="boton" id="eq-fav" data-clave="eq-fav"></button><a class="eq-credito" id="eq-credito" hidden></a></header>
    <div class="fp-rejilla">
      <div class="fp-col">
        <section class="fp-bloque" ${d.proximos.some(p => Deportes.partido(p.id)) ? "" : `tabindex="0"`}><h2>Próximos partidos</h2><div>${d.proximos.length ? d.proximos.map(proximo).join("") : `<p class="fp-nota">No hay partidos anunciados.</p>`}</div></section>
        <section class="fp-bloque" tabindex="0" id="eq-temporada" hidden><h2>La temporada${d.comps.length > 1 ? ` en ${esc(liga.n)}` : ""}</h2><div></div></section>
        <section class="fp-bloque" tabindex="0" id="eq-destacados" hidden><h2>Destacados</h2><div></div></section>
        <section class="fp-bloque" id="eq-resultados" hidden><h2>Últimos resultados</h2><div></div></section>
      </div>
      <aside class="fp-col">${d.comps.map(bloque).join("")}
        <section class="fp-bloque" id="eq-plantilla" hidden><h2>Plantilla</h2><div></div></section></aside>
    </div></div>`;
  const pintarFav = () => { const si = Deportes.esFavorito(id, dep); $("#eq-fav").innerHTML = `<b class="dorado">${si ? "★" : "☆"}</b> ${si ? "Favorito" : "Hacer favorito"}`; };
  pintarFav();
  $("#eq-fav").onclick = () => { Deportes.alternarFavorito(e); pintarFav(); };
  c.querySelectorAll(".eq-partido:not([disabled])").forEach(b => b.onclick = () => ir("#/partido/" + b.dataset.p));
  centrarEnTablas(c);
  if (conTeclado()) seleccionar($("#eq-fav"));

  const poner = (sel, html) => { const s = sigue() && $(sel); if (s) { s.hidden = !html; s.querySelector("div").innerHTML = html || ""; } return s; };

  // Colores y balance
  const info = Deportes.infoEquipo(liga.slug, id).catch(() => null);
  info.then(i => {
    if (!sigue()) return;
    if (i && (i.co || i.co2)) { const f = c.querySelector(".ficha-equipo"), c1 = colorEquipo(i.co, i.co2);
      f.style.setProperty("--c1", c1); f.style.setProperty("--c2", colorEquipo(i.co2, i.co, c1)); }
    poner("#eq-temporada", temporadaHTML(liga.fila, i, futbol));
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
          return `<li><small><i class="eq-res r-${mio > 0 ? "W" : mio < 0 ? "L" : "D"}"></i>${fecha(p.ini, false)} · ${esc(p.comp)}</small>
            <div>${eq(p.local, a > b)}<b class="fp-marcador">${a} – ${b}</b>${eq(p.visit, b > a)}</div></li>`; }).join("")}</ul>`);
        const r = $("#eq-resultados"); r.tabIndex = 0; if (conTeclado()) seleccionar(r);
      };
    }
    const campo = l.find(x => x && x.k === liga)?.campo || l.find(x => x?.campo)?.campo || (await info)?.campo;
    if (!campo || !sigue()) return;
    $("#eq-campo").textContent = `${campo.n}${campo.ciudad && !campo.n.includes(campo.ciudad) ? ` · ${campo.ciudad}` : ""}`;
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
    const s = poner("#eq-plantilla", `<button class="boton" id="eq-ver-plan">Ver los ${l.length} jugadores</button>`);
    if (s) $("#eq-ver-plan").onclick = () => {
      const orden = ["Porteros", "Defensas", "Centrocampistas", "Delanteros"], grupos = [...new Set(l.map(j => j.pos))].sort((a, b) => (orden.indexOf(a) + 1 || 9) - (orden.indexOf(b) + 1 || 9));
      poner("#eq-plantilla", grupos.map(g => `<section class="eq-grupo" tabindex="0"><h3>${esc(g)}</h3>${l.filter(j => j.pos === g).sort((a, b) => (+a.num || 99) - (+b.num || 99)).map(j =>
        `<p><i>${esc(j.num) || "–"}</i>${j.bandera ? `<img src="${esc(j.bandera)}" alt="" title="${esc(j.pais)}" loading="lazy" onerror="this.remove()">` : ""}<span>${esc(j.n)}</span>
          <small>${[j.edad ? j.edad + " años" : "", j.goles ? j.goles + (j.goles === 1 ? " gol" : " goles") : ""].filter(Boolean).join(" · ")}</small></p>`).join("")}</section>`).join(""));
      if (conTeclado()) seleccionar($(".eq-grupo"));
    };
  }).catch(() => {});
}

/** Las cifras de la temporada en cuadritos: de la clasificación (r) y del balance en casa y fuera (i). */
function temporadaHTML(r, i, futbol) {
  if (!r) return "";
  const balance = (x, t) => !x ? null : typeof x === "string" ? [t, x] : [t, `${x.g}-${x.e}-${x.p}`, x.gf || x.gc ? `${x.gf} a favor, ${x.gc} en contra` : ""];
  const media = r.pj ? n => (n / r.pj).toFixed(1).replace(".", ",") : () => "";
  const datos = futbol ? [["Puesto", r.pos + ".º"], ["Puntos", r.pts, r.pj ? `en ${r.pj} partidos` : ""], ["Balance", `${r.g}-${r.e}-${r.p}`, "ganados, empatados y perdidos"],
    r.gf ? ["Goles a favor", r.gf, `${media(r.gf)} por partido`] : null, r.gc ? ["Goles en contra", r.gc, `${media(r.gc)} por partido`] : null,
    balance(i?.casa, "En casa"), balance(i?.fuera, "Fuera")]
    : [["Puesto", r.pos + ".º", r.grupo], ["Balance", `${r.g}-${r.p}`, r.pct ? `${(r.pct * 100).toFixed(0)} % de victorias` : ""],
      +r.ppg ? ["Puntos por partido", (+r.ppg).toFixed(1).replace(".", ",")] : null, +r.oppg ? ["Encajados", (+r.oppg).toFixed(1).replace(".", ","), "por partido"] : null,
      balance(r.casa || i?.casa, "En casa"), balance(r.fuera || i?.fuera, "Fuera"), r.l10 ? ["Últimos 10", r.l10] : null];
  return `<div class="eq-cifras">${datos.filter(Boolean).map(([t, v, s]) => `<div><small>${esc(t)}</small><b>${esc(v)}</b>${s ? `<small>${esc(s)}</small>` : ""}</div>`).join("")}</div>`;
}

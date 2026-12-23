/* =============================================================================
   pantallas/equipo.js — Ficha de un equipo (#/equipo/<id> o #/equipo/<familia>:<id>).

   Junta lo de TODAS las competiciones que sigues en las que juega (LaLiga, Champions…):
   cómo va en cada una y sus próximos partidos, mezclados por fecha. Sin resultados
   (sin spoilers). Se llega desde Inicio (tus equipos) y desde el escudo en la ficha
   de un partido. Los datos: Deportes.delEquipo (datos/deportes.js).
   ============================================================================= */

async function mostrarEquipo(clave) {
  const [dep, id] = clave.includes(":") ? [clave.split(":")[0], +clave.split(":")[1]] : ["soccer", +clave];
  const sabido = Deportes.favoritos().find(e => e.id === id && e.dep === dep);
  estado.seccion = "Partido";
  const c = marco(sabido ? sabido.n : "Equipo", true), ruta = location.hash;
  c.innerHTML = `<div class="cargando"><span class="girando"></span></div>`;
  let d;
  try { d = await Deportes.delEquipo(id, dep); }
  catch (e) { if (location.hash === ruta) c.innerHTML = `<p class="vacio">No se pudieron cargar los datos (${esc(e.message)}).</p>`; return; }
  if (location.hash !== ruta || !document.contains(c)) return;               // ya se está en otra pantalla
  if (!d.equipo || !d.comps.length) {
    c.innerHTML = `<p class="vacio">No sigues ninguna competición de este equipo.<br>Se eligen en Ajustes → Deportes → Competiciones.</p>`;
    return;
  }
  const e = d.equipo, futbol = dep === "soccer";
  $("#titulo").textContent = e.n;
  const lado = x => `<img src="${esc(logoEquipo(x))}" alt="" onerror="this.remove()"><span>${esc(x.n)}</span>`;
  const fecha = ini => { const x = new Date(ini * 1000), dia = x.toDateString();
    return (dia === new Date().toDateString() ? "Hoy" : dia === new Date(Date.now() + 864e5).toDateString() ? "Mañana"
      : x.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })) + " · " + hora(ini); };
  const bloque = k => {
    const contexto = !k.fila ? "" : futbol ? contextoEquipo(k.tabla, k.fila).map(t => `<span>${esc(t)}</span>`).join("")
      : `<span>${k.fila.pos}.º${k.fila.grupo ? " " + esc(k.fila.grupo) : ""} · ${k.fila.g}-${k.fila.p}</span>`;
    return `<section class="fp-bloque" tabindex="0"><h2 class="eq-comp"><img src="${esc(logoLiga(k.slug))}" alt="" onerror="this.remove()">${esc(k.n)}</h2>
      <div>${contexto ? `<div class="fp-juega"><div>${contexto}</div></div>` : `<p class="fp-nota">Sin clasificación${k.prox.length ? "" : " por ahora"}.</p>`}
      ${k.fila ? tablaHTML(futbol ? k.tabla : k.tabla.filter(r => r.grupo === k.fila.grupo), [id], futbol) : ""}</div></section>`;
  };
  c.innerHTML = `<div class="ficha-partido ficha-equipo">
    <header class="eq-cabecera"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.style.visibility='hidden'">
      <div><h2>${esc(e.n)}</h2><small>${esc(d.comps.map(k => k.n).join(" · "))}</small></div>
      <button class="boton" id="eq-fav" data-clave="eq-fav"></button></header>
    <div class="fp-rejilla">
      <div class="fp-col"><section class="fp-bloque"><h2>Próximos partidos</h2><div>${d.proximos.length ? d.proximos.map(p =>
        `<button class="eq-partido" data-p="${p.id}" ${Deportes.partido(p.id) ? "" : "disabled"}><small>${fecha(p.ini)} · ${esc(p.comp)}</small>
          <span class="eq-lados">${lado(p.local)}<i>–</i>${lado(p.visit)}</span></button>`).join("") : `<p class="fp-nota">No hay partidos anunciados.</p>`}</div></section></div>
      <aside class="fp-col">${d.comps.map(bloque).join("")}</aside>
    </div></div>`;
  const pintarFav = () => { const si = Deportes.esFavorito(id, dep); $("#eq-fav").innerHTML = `<b class="dorado">${si ? "★" : "☆"}</b> ${si ? "Favorito" : "Hacer favorito"}`; };
  pintarFav();
  $("#eq-fav").onclick = () => { Deportes.alternarFavorito(e); pintarFav(); };
  c.querySelectorAll(".eq-partido:not([disabled])").forEach(b => b.onclick = () => ir("#/partido/" + b.dataset.p));
  // En cada tabla, que se vea el equipo sin tener que buscarlo
  centrarEnTablas(c);
  if (conTeclado()) seleccionar($("#eq-fav"));
}

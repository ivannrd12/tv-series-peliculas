/* =============================================================================
   pantallas/ficha.js — Ficha de una película o serie. Arriba, su imagen de borde a borde
   con el título dibujado (TMDB; sin ella, su cartel sobre su color) y los botones; debajo,
   los episodios con su foto, el reparto, dónde más está y las que se parecen de tu lista.
   Lo que llega de internet se va poniendo en su sitio, sin repintar la pantalla.
   ============================================================================= */

async function mostrarFicha(clave) {
  const it = Catalogo.porClave.get(clave);
  if (it) estado.seccion = it.t;                            // en el menú, la sección de lo que se ve (aunque se venga de Inicio)
  const c = marco(it?.t || "", true, { cartel: !!it });
  if (!it) { c.innerHTML = vacioHTML("peliculas", "Ya no está en tus listas", "Tu proveedor la ha quitado o ha cambiado de nombre.", "Buscarla", "#/buscar"); return; }
  const sigue = () => location.hash === "#/ficha/" + encodeURIComponent(clave) && document.contains(c);
  Novedades.visto(it.c);                                   // ya se ha visto que hay capítulos nuevos
  // Sin carátula/sinopsis todavía: buscarla ya en TMDB y repintar la ficha si sigue abierta
  if (!Meta.datos.has(it.c)) Meta.ahora(it).then(hay => { if (hay && sigue()) mostrarFicha(clave); });
  const prog = Perfil.progreso(clave), serie = it.t === "Series";
  const d = { c: it.c, n: it.n, l: Catalogo.imagen(it.l, "w780"), a: it.a, r: it.r, f: Perfil.esFav(it.c), u: it.u, x: extension(it.u), pos: prog ? prog.pos : 0 };
  let epVer = null;
  if (serie) {
    const ultimo = Perfil.ult[it.c];
    d.temporadas = it.temps.map(t => ({ t, eps: it.eps.filter(e => e.temp === t).map(e => {
      const p = Perfil.progreso(e.c);
      return { c: e.c, n: e.n, t: e.t, u: e.u, x: extension(e.u), tit: e.tit, p: p ? p.pos / p.dur : 0, falta: p ? p.dur - p.pos : 0,
        pos: p ? p.pos : 0, ultimo: e.c === ultimo };
    }) }));
    const todos = d.temporadas.flatMap(t => t.eps);
    // El que se dejó a medias más recientemente; si después se vio otro hasta el final, el siguiente a ese
    const cuandoSe = e => Perfil.prog[e.c]?.[2] || 0;
    const aMedias = todos.filter(e => e.p > 0).sort((a, b) => cuandoSe(b) - cuandoSe(a))[0];
    const i = todos.findIndex(e => e.ultimo), horaUltimo = (Perfil.U[it.c]?.[1] || 0) / 1000;
    if (aMedias && (i < 0 || todos[i] === aMedias || cuandoSe(aMedias) >= horaUltimo)) epVer = aMedias;
    else epVer = i >= 0 ? (todos[i + 1] || todos[i]) : todos[0];
  }
  const reanudar = serie ? epVer && epVer.pos > 0 : d.pos > 0, va = serie ? epVer?.p : prog ? prog.pos / prog.dur : 0;
  const textoPlay = serie ? `${reanudar ? "Reanudar" : "Ver"} ${epVer ? capituloCorto(epVer.t) : ""}` : reanudar ? `Reanudar en ${tiempo(d.pos)}` : "Reproducir";
  // Sin repetir: la categoría a veces es también uno de los géneros
  const grupo = it.cat || it.g, generos = [...it.gen, grupo && !it.gen.some(g => g.toLowerCase() === String(grupo).toLowerCase()) ? grupo : ""].filter(Boolean).slice(0, 4);
  const datos = x => [d.r ? `<span class="nota-tmdb">★ ${String(d.r).replace(".", ",")}</span>` : "", ...[d.a, x.duracion, serie ? `${it.temps.length} ${it.temps.length === 1 ? "temporada" : "temporadas"}` : ""].filter(Boolean).map(t => `<span>${esc(t)}</span>`),
    generos.length ? `<span>${esc(generos.join(", "))}</span>` : ""].join("");
  const escena = x => { const v = Destacado.vertical(), f = v && x.limpia ? Img.tmdb(x.limpia, "w780") : x.fondo ? Img.fondo(x.fondo) : "";
    return f ? Img.html(f, "f-imagen") : d.l ? Img.html(d.l, "f-poster") : cartelLetras(it); };
  const titulo = x => (x.logo ? `<img class="d-dibujado" src="${esc(Img.tmdb(x.logo, "w500"))}" alt="${esc(d.n)}" onerror="this.nextElementSibling.classList.remove('leido');this.remove()">` : "") + `<h1 class="${x.logo ? "leido" : ""} l${d.n.length < 18 ? 1 : d.n.length < 34 ? 2 : 3}">${esc(d.n)}</h1>`;
  const x = Detalle.sabido(it) || {}, tinte = Color.tono(Color.sabido(it.l), .16) || Color.tono(Color.deNombre(d.n), .16);
  c.innerHTML = `<div class="ficha ${x.fondo || x.limpia ? "con-fondo" : ""}" style="--c:${tinte}">
    <div class="f-escena">${escena(x)}</div>
    <div class="f-datos">
      <div class="f-titulo">${titulo(x)}</div><div class="datos">${datos(x)}</div>
      ${va ? `<div class="d-barra"><i style="transform:scaleX(${va.toFixed(3)})"></i></div>` : ""}
      <div class="botones">
        <button class="boton principal" id="play">${icono("play")}${esc(textoPlay)}</button>
        ${reanudar ? `<button class="boton" id="cero">${icono("reiniciar")}Desde el principio</button>` : ""}
        <button class="boton" id="fav"></button>
        ${puedeBajar() && !serie ? `<button class="boton" id="bajar"></button>` : ""}
        <button class="boton" id="trailer">${icono("trailer")}Tráiler</button>
      </div>
      ${it.sin ? `<p class="sinopsis">${esc(it.sin)}</p>` : ""}<p class="gente" id="f-gente"></p>
      ${it.fu ? `<p class="gente origen">${esc({ gratis: "Canal oficial en abierto" }[it.fu] || "De «" + (Fuentes.de(it.fu)?.nombre || "") + "»")}</p>` : ""}
      <div id="tambien"></div>
    </div>
    ${serie ? `<section class="episodios"><div class="cab"><h3>Episodios</h3>
        <select id="temp" aria-label="Temporada">${d.temporadas.map(t => `<option value="${t.t}">Temporada ${t.t}</option>`).join("")}</select></div><div id="eps"></div></section>` : ""}
    <section id="f-reparto" hidden></section><section id="f-parecidas" hidden></section></div>`;

  const ponerGente = x => {
    if (x.direccion?.length) $("#f-gente").innerHTML = `${serie ? "Creada por" : "Dirigida por"} ${esc(x.direccion.join(" y "))}`;
    if (x.reparto?.length) { const s = $("#f-reparto"); s.hidden = false;
      s.innerHTML = `<h3>Reparto</h3><div class="carril"><div class="fila reparto">${x.reparto.map((p, i) => `<button class="actor" data-actor="${i}" data-clave="actor:${i}"><span class="cara-a">${p.f ? Img.html(Img.tmdb(p.f, "w185"), "", `loading="lazy"`) : ""}<i>${esc(iniciales(p.n))}</i></span><b>${esc(p.n)}</b><small>${esc(p.p)}</small></button>`).join("")}</div></div>`;
      s.querySelectorAll("[data-actor]").forEach(b => b.onclick = () => buscarTexto(x.reparto[+b.dataset.actor].n)); flechasEnFilas(s); }
  };
  const ponerParecidas = () => {
    const l = Detalle.parecidas(it).map(i => vista(i)), s = $("#f-parecidas");
    if (l.length < 4 || !s) return;
    s.hidden = false; s.innerHTML = `<h3>${serie ? "Series parecidas" : "Películas parecidas"} de tu lista</h3><div class="carril"><div class="fila">${l.map(tarjeta).join("")}</div></div>`;
    activarTarjetas(s, l); flechasEnFilas(s);
  };
  ponerGente(x);
  if (Detalle.sabido(it) || !Detalle.puede(it)) ponerParecidas();
  else Detalle.de(it).then(x => {                           // fondo, título dibujado, reparto…: al llegar, cada cosa en su sitio
    if (!sigue()) return;
    if (x) {
      const f = c.querySelector(".ficha"), e = f.querySelector(".f-escena");
      if (x.fondo || x.limpia) { f.classList.add("con-fondo"); e.insertAdjacentHTML("beforeend", escena(x)); }
      if (x.logo) f.querySelector(".f-titulo").innerHTML = titulo(x);
      f.querySelector(".datos").innerHTML = datos(x);
      ponerGente(x); if (serie) pintarEpisodios();
    }
    ponerParecidas();
  }).catch(() => ponerParecidas());
  if (!Color.sabe(it.l) && Img.CORS.test(d.l)) Color.de(it.l).then(k => { k = Color.tono(k, .16); if (k && sigue()) c.querySelector(".ficha").style.setProperty("--c", k); });
  pintarTambien(it);

  // Con "Ver en la tele" elegido, todo se manda a la tele (reproducir lo envía)
  $("#play").onclick = () => serie ? reproducir(epVer.c, epVer.pos || 0) : reproducir(d.c, d.pos || 0);
  if ($("#cero")) $("#cero").onclick = () => reproducir(serie ? epVer.c : d.c, 0);
  $("#trailer").onclick = async () => { nota("Buscando el tráiler…"); abrirFuera(await Meta.trailer(it)); };
  const pintarFav = () => { $("#fav").innerHTML = `${icono(d.f ? "estrella_llena" : "estrella")}${d.f ? "En favoritos" : "Favorito"}`; $("#fav").classList.toggle("puesto", d.f); };
  pintarFav(); $("#fav").onclick = () => { d.f = Perfil.alternarFav(d.c); pintarFav(); };

  /** Los episodios de la temporada elegida: su foto (TMDB) o su número en grande, título, resumen y por dónde ibas. */
  function pintarEpisodios() {
    const sel = $("#temp"); if (!sel) return;
    const t = d.temporadas.find(x => String(x.t) === sel.value), info = Proveedor.capitulosSabidos(it.c), tm = Detalle.temporadaSabida(it, t.t);
    $("#eps").innerHTML = t.eps.map(e => {
      const p = info[`${t.t}|${e.n}`] || (e.tit ? { titulo: limpiarTituloCapitulo(e.tit, d.n) } : {}), m = tm[e.n] || {}, titulo = m.titulo || p.titulo, resumen = m.resumen || p.resumen;
      return `<button class="episodio ${e.c === epVer?.c ? "toca" : ""}" data-c="${esc(e.c)}" data-pos="${e.pos}" data-u="${esc(e.u)}" data-x="${esc(e.x)}">
        <span class="ep-foto"><i>${e.n}</i>${m.foto ? Img.html(Img.tmdb(m.foto, "w300"), "", `loading="lazy"`) : ""}<span class="seguir">${icono("play")}</span>${e.p ? `<span class="progreso"><i style="transform:scaleX(${e.p.toFixed(3)})"></i></span>` : ""}</span>
        <span class="ep-txt"><span class="titulo-ep">${e.n}. ${esc(titulo || "Episodio " + e.n)}</span>
          <span class="visto">${e.p ? "Quedan " + minutos(e.falta / 60) : e.ultimo ? "Último visto" : m.min ? minutos(m.min) : ""}</span>
          ${resumen ? `<small class="resumen-ep">${esc(resumen)}</small>` : ""}</span>
        ${puedeBajar() ? `<span class="bajar" data-bajar="${esc(e.c)}"></span>` : ""}</button>`; }).join("");
    $("#eps").querySelectorAll(".episodio").forEach(b => b.onclick = ev => {
      const bj = ev.target.closest(".bajar");                // el icono de descargar del episodio
      if (bj) {
        const e = t.eps.find(x => x.c === bj.dataset.bajar);
        accionBajada({ clave: e.c, titulo: d.n, sub: e.t, url: e.u, ext: e.x || "mp4", imagen: d.l }, bajadas()[e.c]);
        return refrescarBajadas();
      }
      reproducir(b.dataset.c, parseFloat(b.dataset.pos) || 0);
    });
    refrescarBajadas();
    Detalle.temporada(it, t.t).then(hay => { if (hay && document.contains(sel) && sel.value === String(t.t)) sinPerderFoco(pintarEpisodios); }).catch(() => {});
  }
  const sinPerderFoco = f => { const k = document.activeElement?.closest?.(".episodio")?.dataset.c; f(); if (k) document.querySelector(`.episodio[data-c="${CSS.escape(k)}"]`)?.focus({ preventScroll: true }); };
  if (serie) {
    const sel = $("#temp");
    if (epVer) sel.value = String(d.temporadas.find(t => t.eps.some(e => e.c === epVer.c)).t);
    sel.onchange = pintarEpisodios; pintarEpisodios();
    // Títulos y resúmenes de los capítulos (del proveedor): cuando lleguen, repintar los episodios
    if (!it.fu) Proveedor.capitulosDe(it).then(hay => { if (hay && document.contains(sel)) sinPerderFoco(pintarEpisodios); });
  }
  // Descargas: pintar su estado y, mientras alguna se esté bajando, actualizar cada 2 s
  function refrescarBajadas() {
    if (!puedeBajar()) return;
    const b = bajadas();
    const peli = $("#bajar");
    if (peli) {
      peli.innerHTML = textoBajada(b[d.c]);
      peli.onclick = () => { accionBajada({ clave: d.c, titulo: d.n, sub: d.a || "", url: d.u, ext: d.x || "mp4", imagen: d.l }, bajadas()[d.c]); refrescarBajadas(); };
    }
    document.querySelectorAll("[data-bajar]").forEach(x => {
      const e = b[x.dataset.bajar];
      x.innerHTML = !e ? icono("bajar") : e.estado === "lista" ? icono("visto") : e.estado === "bajando" ? Math.round((e.progreso || 0) * 100) + "%" : e.estado === "error" ? icono("recargar") : "…";
      x.title = e ? textoBajada(e).replace(/<[^>]+>/g, "") : "Descargar";
    });
    clearTimeout(estado.relojBajadas);
    if (Object.values(b).some(x => x.estado === "bajando" || x.estado === "pausada"))
      estado.relojBajadas = setTimeout(() => { if (document.contains(peli || $("#eps"))) refrescarBajadas(); }, 2000);
  }
  refrescarBajadas();
  estado.refrescarBajadas = refrescarBajadas;
  if (conTeclado()) restaurarFoco();
}
/** «Dónde verla»: en qué plataformas está ahora mismo en España (TMDB, con datos de JustWatch). */
async function pintarTambien(it) {
  const m = Meta.datos.get(it.c), caja = $("#tambien");
  if (!m || !caja || !claveTmdb()) return;
  const p = await Donde.plataformas(it.t === "Series" ? "tv" : "movie", m[0]).catch(() => null);
  if (!p || !document.contains(caja)) return;
  const grupo = (texto, l) => { const u = [...new Map((l || []).map(x => [x.provider_name, x])).values()].slice(0, 6);
    return u.length ? `<div class="tb-grupo"><span>${texto}</span>${u.map(x => `<img src="https://image.tmdb.org/t/p/w92${esc(x.logo_path || "")}" alt="${esc(x.provider_name)}" title="${esc(x.provider_name)}" loading="lazy" onerror="this.replaceWith(this.alt)">`).join("")}</div>` : ""; };
  const html = grupo("Con suscripción", p.flatrate) + grupo("Gratis", [...(p.free || []), ...(p.ads || [])]) + grupo("Alquiler o compra", [...(p.rent || []), ...(p.buy || [])]);
  if (html) caja.innerHTML = `<div class="tambien"><h3>Dónde más está</h3>${html}<small>Datos de JustWatch, a través de TMDB</small></div>`;
}

Eventos.escuchar("bajadas", () => estado.refrescarBajadas?.());

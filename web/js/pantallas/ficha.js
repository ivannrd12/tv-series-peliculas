/* =============================================================================
   pantallas/ficha.js — Ficha de una película o serie. Arriba, su imagen de borde a borde
   con el título dibujado (TMDB; sin ella, su cartel sobre su color) y los botones; debajo,
   los episodios con su foto, el reparto, dónde más está y las que se parecen de tu lista.
   Lo que llega de internet se va poniendo en su sitio, sin repintar la pantalla: el cartel espera enmarcado y a su
   tamaño, y la imagen grande solo sale cuando ya se ha bajado entera (nada de estirar el cartel ni de huecos en negro).
   ============================================================================= */

async function mostrarFicha(clave) {
  const it = Catalogo.porClave.get(clave);
  if (it) estado.seccion = it.t;                            // en el menú, la sección de lo que se ve (aunque se venga de Inicio)
  const c = marco(it?.t || "", true, { cartel: !!it });
  if (!it) { c.innerHTML = vacioHTML("peliculas", "Ya no está en tus listas", "Tu proveedor la ha quitado o ha cambiado de nombre.", "Buscarla", "#/buscar"); return; }
  const sigue = () => location.hash === "#/ficha/" + encodeURIComponent(clave) && document.contains(c);
  Novedades.visto(it.c);                                   // ya se ha visto que hay capítulos nuevos
  const otra = Catalogo.otroIdioma(it);                    // la misma en el otro idioma, si está en la lista
  if (otra) { Meta.compartir(it, otra); Detalle.compartir(it, otra); }
  const prog = Perfil.progreso(clave), serie = it.t === "Series";
  const d = { c: it.c, n: it.n, l: Catalogo.imagen(it.l, "w780"), a: it.a, f: Perfil.esFav(it.c), u: it.u, x: extension(it.u), pos: prog ? prog.pos : 0 };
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
  const grupo = otra ? "" : it.cat || it.g, generos = () => [...it.gen, grupo && !it.gen.some(g => g.toLowerCase() === String(grupo).toLowerCase()) ? grupo : ""].filter(Boolean).slice(0, 4);
  const datos = x => [it.r ? `<span class="nota-tmdb">★ ${String(it.r).replace(".", ",")}</span>` : "", ...[it.a, x.duracion, serie ? `${it.temps.length} ${it.temps.length === 1 ? "temporada" : "temporadas"}` : ""].filter(Boolean).map(t => `<span>${esc(t)}</span>`),
    generos().length ? `<span class="de-que">${esc(generos().join(", "))}</span>` : ""].join("");
  // Arriba, a sangre, solo lo que es de esa forma: de pie, el cartel sin letras; apaisado, el fondo. Si no lo hay, el cartel enmarcado
  const grandes = x => Destacado.vertical() ? (x.limpia ? Img.alto(x.limpia) : []) : x.fondo ? [Img.fondo(x.fondo), Img.tmdb(x.fondo, "w1280")] : [];
  // El cartel: el que ya se ha visto en la lista (sale al momento) o, si no llega, uno de su tamaño
  const cartel = () => { if (!it.l) return cartelLetras(it);
    const visto = Img.cartel(it.l), justo = Img.aAncho(it.l, Destacado.vertical() ? innerWidth * .46 : innerHeight * .42), src = Img.vistas.has(visto) ? visto : justo;
    if (src !== justo) Img.traer(justo).then(s => { const i = c.querySelector(".f-poster"); if (s && i) i.src = s; });
    return Img.html(src, "f-poster suelto"); };
  const titulo = x => (x.logo ? `<img class="d-dibujado" src="${esc(Img.tmdb(x.logo, "w500"))}" alt="${esc(d.n)}" onerror="this.nextElementSibling.classList.remove('leido');this.remove()">` : "") + `<h1 class="${x.logo ? "leido" : ""} l${d.n.length < 18 ? 1 : d.n.length < 34 ? 2 : 3}">${esc(d.n)}</h1>`;
  const x = Detalle.sabido(it) || {}, tinte = Color.tono(Color.sabido(it.l), .16) || Color.tono(Color.deNombre(d.n), .16);
  const puesta = grandes(x).find(s => Img.vistas.has(s));   // ya vista: de golpe
  c.innerHTML = `<div class="ficha ${puesta ? "con-fondo" : grandes(x).length ? "espera" : ""}" style="--c:${tinte}">
    <div class="f-escena">${cartel()}${puesta ? Img.html(puesta, "f-imagen") : ""}</div>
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
      ${selectorIdioma(it, otra)}
      <p class="sinopsis">${esc(it.sin || "")}</p><p class="gente" id="f-gente"></p>
      ${it.fu ? `<p class="gente origen">${esc({ gratis: "Canal oficial en abierto" }[it.fu] || "De «" + (Fuentes.de(it.fu)?.nombre || "") + "»")}</p>` : ""}
      <div id="tambien"></div>
    </div>
    ${serie ? `<section class="episodios"><div class="cab"><h2>Episodios</h2>
        <select id="temp" aria-label="Temporada">${d.temporadas.map(t => `<option value="${t.t}">Temporada ${t.t}</option>`).join("")}</select></div><div id="eps"></div></section>` : ""}
    <section id="f-reparto" hidden></section><section id="f-parecidas" hidden></section></div>`;

  const ponerGente = x => {
    if (x.direccion?.length) $("#f-gente").innerHTML = `${serie ? "Creada por" : "Dirigida por"} ${esc(x.direccion.join(" y "))}`;
    if (x.reparto?.length) { const s = $("#f-reparto"); s.hidden = false;
      s.innerHTML = `<h2>Reparto</h2><div class="carril"><div class="fila reparto">${x.reparto.map((p, i) => `<button class="actor" data-actor="${i}" data-clave="actor:${i}"><span class="cara-a">${p.f ? Img.html(Img.tmdb(p.f, "w185"), "", `loading="lazy"`) : ""}<i>${esc(iniciales(p.n))}</i></span><b>${esc(p.n)}</b><small>${esc(p.p)}</small></button>`).join("")}</div></div>`;
      s.querySelectorAll("[data-actor]").forEach(b => b.onclick = () => buscarTexto(x.reparto[+b.dataset.actor].n)); flechasEnFilas(s); }
  };
  const ponerParecidas = () => {
    const l = Detalle.parecidas(it).map(i => vista(i)), s = $("#f-parecidas");
    if (l.length < 4 || !s) return;
    s.hidden = false; s.innerHTML = `<h2>${serie ? "Series parecidas" : "Películas parecidas"} de tu lista</h2><div class="carril"><div class="fila">${l.map(tarjeta).join("")}</div></div>`;
    activarTarjetas(s, l); flechasEnFilas(s);
  };
  const f = c.querySelector(".ficha"), e = f.querySelector(".f-escena");
  /** La imagen grande, cuando ya está bajada: sale fundiéndose encima del cartel. Si no carga, se queda el cartel. */
  const ponerGrande = async x => {
    const src = await Img.traer(...grandes(x));
    f.classList.remove("espera");
    if (!src || !document.contains(e)) return f.classList.toggle("con-fondo", !!src);
    const vieja = e.querySelector(".f-imagen");
    if (vieja?.getAttribute("src") === src) return;
    e.insertAdjacentHTML("beforeend", Img.html(src, "f-imagen llega")); f.classList.add("con-fondo");
    if (vieja) setTimeout(() => vieja.remove(), 400);
  };
  const ponerTitulo = async x => { if (x.logo && await Img.traer(Img.tmdb(x.logo, "w500")) && document.contains(f)) f.querySelector(".f-titulo").innerHTML = titulo(x); };
  ponerGente(x); if (!puesta) ponerGrande(x);
  // Al girar el móvil la que toca es otra
  estado.girarFicha = () => { if (document.contains(f)) { const y = Detalle.sabido(it) || {}; if (grandes(y).length) ponerGrande(y); else { f.classList.remove("con-fondo"); e.querySelector(".f-imagen")?.remove(); } } };
  (async () => {
    // Sin sinopsis ni nota todavía: se buscan ya en TMDB
    if (!Meta.datos.has(it.c)) {
      const sinCartel = !it.l;
      if (await Meta.ahora(it)) {
        if (!sigue()) return;
        f.querySelector(".datos").innerHTML = datos({}); f.querySelector(".sinopsis").textContent = it.sin || "";
        if (sinCartel && it.l) { d.l = Catalogo.imagen(it.l, "w780"); e.querySelector(".marca")?.remove(); e.insertAdjacentHTML("afterbegin", cartel()); }
      }
    }
    pintarTambien(it);
    if (Detalle.sabido(it) || !Detalle.puede(it)) { if (sigue()) ponerParecidas(); return; }
    const x = await Detalle.de(it).catch(() => null);        // fondo, título dibujado, reparto…: al llegar, cada cosa en su sitio
    if (!sigue()) return;
    if (x) { ponerGrande(x); ponerTitulo(x); f.querySelector(".datos").innerHTML = datos(x); ponerGente(x); if (serie) pintarEpisodios(); }
    ponerParecidas();
  })();
  if (!Color.sabe(it.l) && Img.CORS.test(d.l)) Color.de(it.l).then(k => { k = Color.tono(k, .16); if (k && sigue()) f.style.setProperty("--c", k); });

  // Con "Ver en la tele" elegido, todo se manda a la tele (reproducir lo envía)
  $("#play").onclick = () => serie ? reproducir(epVer.c, epVer.pos || 0) : reproducir(d.c, d.pos || 0);
  if ($("#cero")) $("#cero").onclick = () => reproducir(serie ? epVer.c : d.c, 0);
  $("#trailer").onclick = async () => { nota("Buscando el tráiler…"); abrirFuera(await Meta.trailer(it)); };
  const pintarFav = () => { $("#fav").innerHTML = `${icono(d.f ? "estrella_llena" : "estrella")}${d.f ? "En favoritos" : "Favorito"}`; $("#fav").classList.toggle("puesto", d.f); };
  c.querySelectorAll("[data-idi]").forEach(b => b.onclick = () => { if (b.dataset.c !== it.c) cambiarIdioma(b.dataset.c); });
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
/** Está en los dos idiomas: dos botones pequeños para pasar de una a otra. */
function selectorIdioma(it, otra) {
  if (!otra) return "";
  const boton = i => `<button class="${i === it ? "activo" : ""}" data-idi="${Catalogo.idioma(i)}" data-c="${esc(i.c)}" data-clave="idi:${Catalogo.idioma(i)}" aria-pressed="${i === it}">${Catalogo.idioma(i)}</button>`;
  return `<div class="f-idiomas" role="group" aria-label="Idioma">${[it, otra].sort((a, b) => Catalogo.idioma(a).localeCompare(Catalogo.idioma(b))).map(boton).join("")}</div>`;
}
/** La ficha de la otra, en el mismo sitio (Atrás vuelve a donde se estaba, no a la de antes). */
async function cambiarIdioma(clave) {
  const idi = document.activeElement?.closest?.("[data-idi]") && Catalogo.idioma(Catalogo.porClave.get(clave)), y = $("#contenido")?.scrollTop || 0, yt = scrollY;
  estado.rutaPintada = "#/ficha/" + encodeURIComponent(clave);          // (es la misma película: sin volver a entrar en escena)
  await ir(estado.rutaPintada, { reemplazar: true });
  if ($("#contenido")) $("#contenido").scrollTop = y; scrollTo(0, yt);
  if (idi) document.querySelector(`[data-idi="${idi}"]`)?.focus({ preventScroll: true });
}
let _girado = 0;
addEventListener("resize", () => { clearTimeout(_girado); _girado = setTimeout(() => { if (location.hash.startsWith("#/ficha/")) estado.girarFicha?.(); }, 120); });

/** «Dónde verla»: en qué plataformas está ahora mismo en España (TMDB, con datos de JustWatch). */
async function pintarTambien(it) {
  const m = Meta.datos.get(it.c), caja = $("#tambien");
  if (!m || !caja || !claveTmdb()) return;
  const p = await Donde.plataformas(it.t === "Series" ? "tv" : "movie", m[0]).catch(() => null);
  if (!p || !document.contains(caja)) return;
  const grupo = (texto, l) => { const u = [...new Map((l || []).map(x => [x.provider_name, x])).values()].slice(0, 6);
    return u.length ? `<div class="tb-grupo"><span>${texto}</span>${u.map(x => `<img src="https://image.tmdb.org/t/p/w92${esc(x.logo_path || "")}" alt="${esc(x.provider_name)}" title="${esc(x.provider_name)}" loading="lazy" onerror="this.replaceWith(this.alt)">`).join("")}</div>` : ""; };
  const html = grupo("Con suscripción", p.flatrate) + grupo("Gratis", [...(p.free || []), ...(p.ads || [])]) + grupo("Alquiler o compra", [...(p.rent || []), ...(p.buy || [])]);
  if (html) caja.innerHTML = `<div class="tambien"><h2>Dónde más está</h2>${html}<small>Datos de JustWatch, a través de TMDB</small></div>`;
}

Eventos.escuchar("bajadas", () => estado.refrescarBajadas?.());

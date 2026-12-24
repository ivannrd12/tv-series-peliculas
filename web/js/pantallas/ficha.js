/* =============================================================================
   pantallas/ficha.js — Ficha de una película o serie: carátula, datos, sinopsis,
   reproducir/reanudar, favorito, descargar, tráiler y (series) sus episodios.
   ============================================================================= */

async function mostrarFicha(clave) {
  const que = Catalogo.porClave.get(clave)?.t;
  if (que === "Series" || que === "Películas") estado.seccion = que;         // en el menú, la sección de lo que se ve (aunque se venga de Inicio)
  const c = marco(que || "", true);
  c.innerHTML = `<div class="cargando"><div class="girando"></div></div>`;
  const it = Catalogo.porClave.get(clave);
  if (!it) { c.innerHTML = `<div class="cargando">No encontrado.</div>`; return; }
  if (it.fu === "cine" && !it.u) {                        // cine gratis: averiguar cuál es su vídeo (para verlo y descargarlo)
    await CineGratis.preparar(clave);
    if (location.hash !== "#/ficha/" + encodeURIComponent(clave)) return;
    if (Catalogo.porClave.get(clave)?.u) return mostrarFicha(clave);
  }
  Novedades.visto(it.c);                                   // ya se ha visto que hay capítulos nuevos
  // Sin carátula/sinopsis todavía: buscarla ya en TMDB y repintar la ficha si sigue abierta
  if (!Meta.datos.has(it.c)) Meta.ahora(it).then(hay => {
    if (hay && location.hash === "#/ficha/" + encodeURIComponent(clave)) mostrarFicha(clave);
  });
  const prog = Perfil.progreso(clave);
  const d = { c: it.c, t: it.t, n: it.n, l: Catalogo.imagen(it.l, "w500"), a: it.a, g: it.cat || it.g,
    r: it.r, s: it.s, generos: it.gen.join(", "), sinopsis: it.sin, f: Perfil.esFav(it.c),
    u: it.u, x: extension(it.u), pos: prog ? prog.pos : 0 };
  if (it.t === "Series") {
    const ultimo = Perfil.ult[it.c];
    d.temporadas = it.temps.map(t => ({ t, eps: it.eps.filter(e => e.temp === t).map(e => {
      const p = Perfil.progreso(e.c);
      return { c: e.c, n: e.n, t: e.t, u: e.u, x: extension(e.u), tit: e.tit, p: p ? p.pos / p.dur : 0, falta: p ? p.dur - p.pos : 0,
        pos: p ? p.pos : 0, ultimo: e.c === ultimo };
    }) }));
  }
  const serie = d.t === "Series";
  let epVer = null;
  if (serie) {
    const todos = d.temporadas.flatMap(t => t.eps);
    // El que se dejó a medias más recientemente; si después se vio otro hasta el final, el siguiente a ese
    const cuandoSe = e => Perfil.prog[e.c]?.[2] || 0;
    const aMedias = todos.filter(e => e.p > 0).sort((a, b) => cuandoSe(b) - cuandoSe(a))[0];
    const i = todos.findIndex(e => e.ultimo), horaUltimo = (Perfil.U[it.c]?.[1] || 0) / 1000;
    if (aMedias && (i < 0 || todos[i] === aMedias || cuandoSe(aMedias) >= horaUltimo)) epVer = aMedias;
    else epVer = i >= 0 ? (todos[i + 1] || todos[i]) : todos[0];
  }
  const reanudar = serie ? epVer && epVer.pos > 0 : d.pos > 0;
  const textoPlay = serie ? `${reanudar ? "Reanudar" : "Ver"} ${epVer ? epVer.t : ""}`
    : reanudar ? `Reanudar ${tiempo(d.pos)}` : "Reproducir";
  // Sin repetir: la categoría a veces es también uno de los géneros ("Drama · … · Drama")
  const grupo = d.g && !d.generos.toLowerCase().split(", ").includes(String(d.g).toLowerCase()) ? d.g : "";
  const mas = Detalle.sabido(it) || {};
  const datos = [d.a, mas.duracion, d.s, d.generos, grupo].filter(Boolean).map(esc).join('<i class="sep">·</i>');
  const gente = [mas.direccion?.length ? `<b>${serie ? "Creada por" : "Dirección"}</b> ${esc(mas.direccion.join(", "))}` : "",
    mas.reparto?.length ? `<b>Reparto</b> ${esc(mas.reparto.join(", "))}` : ""].filter(Boolean).join("<br>");
 c.innerHTML = `<div class="ficha ${mas.fondo ? "con-fondo" : ""}">
    <div class="fondo ${mas.fondo ? "nitido" : ""}" style="background-image:url('${esc(mas.fondo || d.l)}')"></div>
    <div class="cuerpo">
      ${d.l ? `<img class="poster" src="${esc(d.l)}" alt="" onerror="this.nextElementSibling.hidden=false;this.remove()">` : ""}<div class="poster sin" ${d.l ? "hidden" : ""} style="background:linear-gradient(135deg,hsl(${colorDe(d.n)} 45% 22%),#14161c)">${esc(iniciales(d.n))}</div>
      <div style="flex:1;min-width:0">
        <h2>${esc(d.n)}</h2><div class="datos">${d.r ? `<span class="nota-tmdb">★ ${String(d.r).replace(".", ",")}</span>` : ""}${datos}</div>
        <div class="botones">
          <button class="boton principal" id="play">${icono("play")}${esc(textoPlay)}</button>
          ${reanudar ? `<button class="boton" id="cero">${icono("reiniciar")}Desde el principio</button>` : ""}
          <button class="boton" id="fav">${icono(d.f ? "estrella_llena" : "estrella")}${d.f ? "En favoritos" : "Favorito"}</button>
          ${puedeBajar() && !serie ? `<button class="boton" id="bajar"></button>` : ""}
          <button class="boton" id="trailer">${icono("trailer")}Tráiler</button>
        </div>
        ${d.sinopsis ? `<p class="sinopsis">${esc(d.sinopsis)}</p>` : ""}
        ${gente ? `<p class="gente">${gente}</p>` : ""}
        ${it.fu ? `<p class="gente origen">${esc({ cine: "Cine gratis de Internet Archive", gratis: "Canal oficial en abierto" }[it.fu] || "De «" + (Fuentes.de(it.fu)?.nombre || "") + "»")}</p>` : ""}
        <div id="tambien"></div>
        ${serie ? `<div class="episodios"><div class="cab"><div class="fila-titulo" style="margin:0">Episodios</div>
          <select id="temp">${d.temporadas.map(t => `<option value="${t.t}">Temporada ${t.t}</option>`).join("")}</select></div>
          <div id="eps"></div></div>` : ""}
      </div></div></div>`;
  // Fondo, duración y reparto: al llegar, se repinta sin perder el sitio (una sola vez)
  if (!Detalle.sabido(it)) Detalle.de(it).then(x => {
    if (x && location.hash === "#/ficha/" + encodeURIComponent(clave) && !$(".dialogo-capa") && !reproductorAbierto()) repintarSinMover();
  }).catch(() => {});
  pintarTambien(it);
  // Con "Ver en la tele" elegido, todo se manda a la tele (reproducir lo envía)
  $("#play").onclick = () => serie ? reproducir(epVer.c, epVer.pos || 0) : reproducir(d.c, d.pos || 0);
  if ($("#cero")) $("#cero").onclick = () => reproducir(serie ? epVer.c : d.c, 0);
  $("#trailer").onclick = async () => {
    nota("Buscando el tráiler…");
    abrirFuera(await Meta.trailer(it));
  };
  $("#fav").onclick = () => {
    d.f = Perfil.alternarFav(d.c); $("#fav").innerHTML = `${icono(d.f ? "estrella_llena" : "estrella")}${d.f ? "En favoritos" : "Favorito"}`;
  };
  if (serie) {
    const sel = $("#temp");
    const pintar = () => {
      const t = d.temporadas.find(x => String(x.t) === sel.value);
      const info = Proveedor.capitulosSabidos(it.c);           // título y resumen del proveedor (si los da)
      $("#eps").innerHTML = t.eps.map(e => { const x = info[`${t.t}|${e.n}`] || (e.tit ? { titulo: limpiarTituloCapitulo(e.tit, d.n) } : {}); return `<button class="episodio" data-c="${esc(e.c)}" data-pos="${e.pos}" data-u="${esc(e.u)}" data-x="${esc(e.x)}">
        <span class="num">${e.n}</span><span style="flex:1;min-width:0"><span class="titulo-ep">${esc(e.t)}${x.titulo ? ` · ${esc(x.titulo)}` : ""}</span>
        ${x.resumen ? `<small class="resumen-ep">${esc(x.resumen)}</small>` : ""}
        ${e.p ? `<div class="barra"><i style="width:${Math.round(e.p * 100)}%"></i></div>` : ""}</span>
        <span class="visto">${e.p ? "quedan " + minutos(e.falta / 60) : e.ultimo ? "✓ último visto" : ""}</span>
        ${puedeBajar() ? `<span class="bajar" data-bajar="${esc(e.c)}"></span>` : ""}
        ${icono("play")}</button>`; }).join("");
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
    };
    if (epVer) sel.value = String(d.temporadas.find(t => t.eps.some(e => e.c === epVer.c)).t);
    sel.onchange = pintar; pintar();
    // Títulos y resúmenes de los capítulos (del proveedor): cuando lleguen, repintar los episodios
    if (!it.fu) Proveedor.capitulosDe(it).then(hay => { if (hay && document.contains(sel)) pintar(); });   // (si la ficha se repintó, la nueva ya los usa)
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
      x.textContent = !e ? "⬇" : e.estado === "lista" ? "✓" : e.estado === "bajando" ? Math.round((e.progreso || 0) * 100) + "%" : e.estado === "error" ? "⚠" : "…";
      x.title = e ? textoBajada(e).replace(/<[^>]+>/g, "") : "Descargar";
    });
    clearTimeout(estado.relojBajadas);
    if (Object.values(b).some(x => x.estado === "bajando" || x.estado === "pausada"))
      estado.relojBajadas = setTimeout(() => { if (document.contains(peli || $("#eps"))) refrescarBajadas(); }, 2000);
  }
  refrescarBajadas();
  estado.refrescarBajadas = refrescarBajadas;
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
  if (html) caja.innerHTML = `<div class="tambien"><h3>También en</h3>${html}<small>Datos de JustWatch, a través de TMDB</small></div>`;
}

Eventos.escuchar("bajadas", () => estado.refrescarBajadas?.());

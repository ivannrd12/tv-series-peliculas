/* =============================================================================
   pantallas/ficha.js — Ficha de una película o serie: carátula, datos, sinopsis,
   reproducir/reanudar, favorito, descargar, tráiler y (series) sus episodios.
   ============================================================================= */

async function mostrarFicha(clave) {
  const c = marco("", true);
  c.innerHTML = `<div class="cargando"><div class="girando"></div></div>`;
  const it = Catalogo.porClave.get(clave);
  if (!it) { c.innerHTML = `<div class="cargando">No encontrado.</div>`; return; }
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
      return { c: e.c, n: e.n, t: e.t, u: e.u, x: extension(e.u), p: p ? p.pos / p.dur : 0,
        pos: p ? p.pos : 0, ultimo: e.c === ultimo };
    }) }));
  }
  $("#titulo").textContent = d.n;
  const serie = d.t === "Series";
  let epVer = null;
  if (serie) {
    const todos = d.temporadas.flatMap(t => t.eps);
    epVer = todos.filter(e => e.p > 0).pop();
    if (!epVer) { const i = todos.findIndex(e => e.ultimo); epVer = i >= 0 ? (todos[i + 1] || todos[i]) : todos[0]; }
  }
  const reanudar = serie ? epVer && epVer.pos > 0 : d.pos > 0;
  const textoPlay = serie ? `${reanudar ? "Reanudar" : "Ver"} ${epVer ? epVer.t : ""}`
    : reanudar ? `Reanudar ${tiempo(d.pos)}` : "Reproducir";
  // Sin repetir: la categoría a veces es también uno de los géneros ("Drama · … · Drama")
  const grupo = d.g && !d.generos.toLowerCase().split(", ").includes(String(d.g).toLowerCase()) ? d.g : "";
  const datos = [d.r ? "★ " + d.r : "", d.a, d.generos, d.s, grupo].filter(Boolean).join("  ·  ");
  c.innerHTML = `<div class="ficha">
    <div class="fondo" style="background-image:url('${esc(d.l)}')"></div>
    <div class="cuerpo">
      ${d.l ? `<img class="poster" src="${esc(d.l)}" alt="" onerror="this.style.visibility='hidden'">` : `<div class="poster"></div>`}
      <div style="flex:1;min-width:0">
        <h2>${esc(d.n)}</h2><div class="datos">${esc(datos)}</div>
        <div class="botones">
          <button class="boton principal" id="play">${icono("play")}${esc(textoPlay)}</button>
          ${reanudar ? `<button class="boton" id="cero">${icono("reiniciar")}Desde el principio</button>` : ""}
          <button class="boton" id="fav">${icono(d.f ? "estrella_llena" : "estrella")}${d.f ? "En favoritos" : "Favorito"}</button>
          ${puedeBajar() && !serie ? `<button class="boton" id="bajar"></button>` : ""}
          <button class="boton" id="trailer">${icono("trailer")}Tráiler</button>
        </div>
        ${d.sinopsis ? `<p class="sinopsis">${esc(d.sinopsis)}</p>` : ""}
        ${serie ? `<div class="episodios"><div class="cab"><div class="fila-titulo" style="margin:0">Episodios</div>
          <select id="temp">${d.temporadas.map(t => `<option value="${t.t}">Temporada ${t.t}</option>`).join("")}</select></div>
          <div id="eps"></div></div>` : ""}
      </div></div></div>`;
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
      $("#eps").innerHTML = t.eps.map(e => { const x = info[`${t.t}|${e.n}`] || {}; return `<button class="episodio" data-c="${esc(e.c)}" data-pos="${e.pos}" data-u="${esc(e.u)}" data-x="${esc(e.x)}">
        <span class="num">${e.n}</span><span style="flex:1;min-width:0"><span class="titulo-ep">${esc(e.t)}${x.titulo ? ` · ${esc(x.titulo)}` : ""}</span>
        ${x.resumen ? `<small class="resumen-ep">${esc(x.resumen)}</small>` : ""}
        ${e.p ? `<div class="barra"><i style="width:${Math.round(e.p * 100)}%"></i></div>` : ""}</span>
        <span class="visto">${e.p ? Math.round(e.p * 100) + " %" : e.ultimo ? "✓ último visto" : ""}</span>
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
    Proveedor.capitulosDe(it).then(hay => { if (hay && document.contains(sel)) pintar(); });   // (si la ficha se repintó, la nueva ya los usa)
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
}

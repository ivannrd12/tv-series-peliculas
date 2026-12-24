/* =============================================================================
   pantallas/cine.js — «Cine y series»: la portada (destacado y filas por género) y «Gratis»
   (cine libre de Internet Archive, datos/cinegratis.js). Las listas completas, con sus
   filtros, son las pestañas Películas y Series (pantallas/secciones.js).
   ============================================================================= */

/** Las filas de la portada se calculan una vez por catálogo (con listas de miles de títulos cuesta). */
const FilasCine = { version: null, filas: [] };
Eventos.escuchar("catalogo", () => { FilasCine.version = null; });

function filasCine() {
  const firma = Catalogo.items.length + ":" + Meta.datos.size + ":" + Ajustes.valores.ocultarCaidos;
  if (FilasCine.version === firma) return FilasCine.filas;
  const pelis = Catalogo.filtrar("Películas"), series = Catalogo.filtrar("Series"), filas = [];
  const n = (l, orden) => Catalogo.ordenar(l, orden).slice(0, 24);
  filas.push({ titulo: "Películas recién añadidas", items: n(pelis, "recientes"), ver: "#/s/Películas" }, { titulo: "Series", items: n(series, "recientes"), ver: "#/s/Series" });
  const buenas = pelis.concat(series).filter(i => i.r >= 7.5);
  if (buenas.length > 8) filas.push({ titulo: "Las mejor valoradas", items: n(buenas, "valoradas") });
  for (const g of Catalogo.generos("Películas").slice(0, 7)) {
    const l = pelis.filter(i => i.gen.includes(g));
    if (l.length >= 8) filas.push({ titulo: g, items: n(l, "recientes"), genero: g });
  }
  if (!Catalogo.generos("Películas").length) for (const [cat, k] of Catalogo.categorias("Películas").slice(0, 7))      // sin datos de TMDB: por los grupos de la lista
    if (k >= 8) filas.push({ titulo: cat, items: n(pelis.filter(i => i.cat === cat), "recientes"), cat });
  FilasCine.version = firma;
  return (FilasCine.filas = filas.filter(f => f.items.length));
}

function mostrarCine() {
  estado.seccion = "Cine";
  const c = marco("Cine y series");
  const seguir = aMedias().filter(v => !v.d);
  const filas = [...(seguir.length ? [{ titulo: "Seguir viendo", items: seguir }] : []), ...filasCine().map(f => ({ ...f, items: f.items.map(i => vista(i)) })),
    { titulo: "Cine gratis", ver: "#/gratis", items: CineGratis.seleccion().slice(0, 20).map(i => ({ ...vista(i), fila: i.fila })) }];
  // Destacado: de lo nuevo con buena nota y sinopsis, uno distinto cada día
  const dia = Math.floor(Date.now() / 864e5), buenos = filasCine().slice(0, 3).flatMap(f => f.items).filter(i => i.sin && i.l && i.r >= 6.5);
  const elegidos = buenos.length ? [0, 1, 2, 3].map(k => buenos[(dia * 3 + k * 5) % buenos.length]) : filas.at(-1).items.slice(0, 4);
  const destacados = [...new Map(elegidos.map(i => [i.c, i])).values()].map(i => Destacado.deVista(i.fila ? i : vista(i)));
  c.innerHTML = `<div class="portada">${Destacado.html(destacados)}</div>${filas.map((f, i) => filaHTML(f, i).replace("</div>", f.genero || f.cat ? `<button class="ver-todo" data-filtro="${i}">Ver todo ${icono("flecha_der")}</button></div>` : "</div>")).join("")}`;
  activarFilas(c, filas);
  c.querySelectorAll("[data-filtro]").forEach(b => b.onclick = () => {
    const f = filas[+b.dataset.filtro];
    FILTROS["Películas"] = { cat: f.cat || "", genero: f.genero || "", idioma: "" }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS));
    ir("#/s/Películas");
  });
  Destacado.activar(c, destacados, filas.flatMap(f => f.items));
  flechasEnFilas(c);
}

// ---------------------------------------------------------------------
// Cine gratis
// ---------------------------------------------------------------------
let turnoGratis = 0;
async function mostrarCineGratis() {
  estado.seccion = "Cine gratis";
  const c = marco("Cine gratis"), idioma = (FILTROS["Cine gratis"] || {}).idioma || "", turno = ++turnoGratis, q = estado.q;
  c.innerHTML = `<div class="filtros"><select id="idioma-gratis" title="Idioma">${CineGratis.IDIOMAS.map(([v, t]) => `<option value="${v}" ${v === idioma ? "selected" : ""}>${t}</option>`).join("")}</select>
      <button class="boton-texto" id="que-es-gratis">${icono("ficha")}¿Qué hay aquí?</button></div>
    ${!q && !idioma ? `<div class="fila-titulo">Para empezar</div><div class="carril"><div class="fila" id="gratis-seleccion"></div></div><div class="fila-titulo">Lo más visto</div>` : ""}
    <div class="aviso-resultados" id="gratis-aviso"></div><div class="rejilla" id="gratis-rejilla"></div><div class="cargando" id="gratis-mas"><div class="girando"></div></div>`;
  const pintar = (caja, items) => { const l = items.map(i => ({ ...vista(i), fila: i.fila })), t = document.createElement("div"); t.innerHTML = l.map(tarjeta).join(""); activarTarjetas(t, l); caja.append(...t.children); };
  if ($("#gratis-seleccion")) { pintar($("#gratis-seleccion"), CineGratis.seleccion()); flechasEnFilas(c); }
  $("#idioma-gratis").onchange = e => { FILTROS["Cine gratis"] = { idioma: e.target.value }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarCineGratis().then(() => { if (conTeclado()) $("#idioma-gratis")?.focus(); }); };
  $("#que-es-gratis").onclick = explicarGratis;
  if (conTeclado()) restaurarFoco();
  let pagina = 0, puestas = 0, total = 1, cargando = false;
  const mas = async () => {
    if (cargando || puestas >= total || turno !== turnoGratis) return;
    cargando = true;
    try {
      const r = await CineGratis.buscar(q, idioma, ++pagina);
      if (turno !== turnoGratis || !$("#gratis-rejilla")) return;
      total = Math.min(r.total, 600); puestas = pagina * 60;
      const ya = new Set([...document.querySelectorAll("#gratis-rejilla [data-clave]")].map(b => b.dataset.clave));
      pintar($("#gratis-rejilla"), r.items.filter(i => !ya.has(i.c)));
      $("#contador").textContent = r.total ? `${r.total.toLocaleString("es-ES")} títulos` : "";
      $("#gratis-mas").textContent = puestas < total ? "Cargando más…" : r.total ? "" : `Nada${q ? ` con «${q}»` : ""}${idioma ? " en ese idioma. Prueba con «Cualquier idioma»." : "."}`;
    } catch (e) { if ($("#gratis-mas") && turno === turnoGratis) { $("#gratis-mas").textContent = "Internet Archive no contesta ahora mismo. Prueba en un rato."; total = 0; } }
    cargando = false;
    const v = $("#gratis-mas"); if (estado.vigia && v && puestas < total) { estado.vigia.unobserve(v); estado.vigia.observe(v); }
  };
  estado.vigia = new IntersectionObserver(e => { if (e[0].isIntersecting) mas(); }, { root: modoTele() ? null : c, rootMargin: "600px" });
  await mas();
  if (turno === turnoGratis && $("#gratis-mas")) estado.vigia.observe($("#gratis-mas"));
}

function explicarGratis() {
  abrirDialogo(`<h3>Cine gratis</h3>
    <p>Películas y cortos de <b>Internet Archive</b>, una biblioteca pública, para ver o descargar${puedeBajar() ? "" : " (la descarga, en el móvil y el ordenador)"}.</p>
    <ul class="bv-puntos"><li>Clásicos hasta 1930 marcados como dominio público y obras modernas con licencia Creative Commons. No hay estrenos.</li>
      <li>En español hay poco; el cine mudo se entiende en cualquier idioma.</li>
      <li>Se descarga directamente de su servidor, solo archivos de vídeo, y no compartes nada con nadie.</li>
      <li>Los derechos de una obra antigua pueden cambiar de un país a otro.</li></ul>
    <div class="dlg-botones"><button class="boton primario" data-no>Entendido</button></div>`, dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); });
}

/* =============================================================================
   pantallas/cine.js — «Cine y series»: la portada, con la cartelera y las filas por género.
   Las listas completas, con sus filtros, son las pestañas Películas y Series
   (pantallas/secciones.js).
   ============================================================================= */

/** Las filas de la portada se calculan una vez por catálogo (con listas de miles de títulos cuesta). */
const FilasCine = { version: null, filas: [] };
Eventos.escuchar("catalogo", () => { FilasCine.version = null; });

function filasCine() {
  const firma = Catalogo.items.length + ":" + Meta.datos.size + ":" + Ajustes.valores.ocultarCaidos + ":" + Diez.hoy?.dia + Diez.hoy?.tmdb;
  if (FilasCine.version === firma) return FilasCine.filas;
  const pelis = Catalogo.sinRepetir(Catalogo.filtrar("Películas")), series = Catalogo.sinRepetir(Catalogo.filtrar("Series")), filas = [];        // (en los dos idiomas: una vez; en la ficha se elige)
  const n = (l, orden, k = 24) => Catalogo.ordenar(l, orden).slice(0, k);
  filas.push({ titulo: "Películas recién añadidas", items: n(pelis, "recientes"), ver: "#/s/Películas", nuevas: true });
  const diez = Diez.items();                       // otras cada día (datos/diez.js)
  if (diez.length >= 8) filas.push({ titulo: "Las diez de hoy", items: diez, clase: "diez" });
  filas.push({ titulo: "Series recién añadidas", items: n(series, "recientes"), ver: "#/s/Series", nuevas: true });
  for (const g of Catalogo.generos("Películas").slice(0, 9)) {
    const l = pelis.filter(i => i.gen.includes(g));
    if (l.length >= 8) filas.push({ titulo: g, items: n(l, "recientes"), genero: g });
  }
  if (!Catalogo.generos("Películas").length) for (const [cat, k] of Catalogo.categorias("Películas").slice(0, 9))      // sin datos de TMDB: por los grupos de la lista
    if (k >= 8) filas.push({ titulo: cat, items: n(pelis.filter(i => i.cat === cat), "recientes"), cat });
  FilasCine.version = firma;
  return (FilasCine.filas = filas.filter(f => f.items.length));
}

function mostrarCine() {
  estado.seccion = "Cine";
  const seguir = aMedias().filter(v => !v.d);
  const filas = [...(seguir.length ? [{ titulo: "Seguir viendo", items: seguir }] : []),
    ...filasCine().map(f => ({ ...f, items: f.items.map((i, k) => vista(i, f.clase === "diez" ? { puesto: k + 1 } : {})) }))];
  let elegidos = paraDestacar(5);
  if (!elegidos.length) elegidos = (filas.at(-1)?.items || []).filter(v => v.l).slice(0, 4);
  const destacados = elegidos.map(v => Destacado.deVista(v)), c = marco("Cine y series", false, { cartel: destacados.length > 0 });
  if (!filas.length) { c.innerHTML = vacioHTML("peliculas", "No tienes películas ni series", "Tu lista solo trae canales. Puedes añadir otra, tus propios vídeos o tu Jellyfin.", "Añadir contenido", "#/fuentes"); return; }
  c.innerHTML = `${Destacado.html(destacados)}<div class="debajo">${filas.map((f, i) => filaHTML({ ...f, filtro: f.genero || f.cat ? String(i) : "" }, i)).join("")}</div>`;
  activarFilas(c, filas);
  c.querySelectorAll("[data-filtro]").forEach(b => b.onclick = () => {
    const f = filas[+b.dataset.filtro];
    FILTROS["Películas"] = { cat: f.cat || "", genero: f.genero || "", idioma: "" }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS));
    ir("#/s/Películas");
  });
  Destacado.activar(c, destacados, filas.flatMap(f => f.items));
  flechasEnFilas(c);
  Diez.preparar().then(async cambia => {
    if (!cambia || estado.seccion !== "Cine" || $(".dialogo-capa") || reproductorAbierto()) return;
    await repintarSinMover(async () => mostrarCine()); if (conTeclado()) restaurarFoco();
  });
}

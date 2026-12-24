/* =============================================================================
   pantallas/secciones.js — Canales, Películas, Series, Favoritos y Vistos: filtros
   (categoría, género, orden) y una rejilla que se va cargando a trozos según se baja.
   La misma rejilla la usan Deportes (pantallas/deportes.js) y Buscar (pantallas/buscar.js).
   ============================================================================= */

/** Filtros elegidos en cada sección (mientras la app esté abierta). */
const FILTROS = JSON.parse(sessionStorage.getItem("filtros") || "{}");

function recordarFiltros(seccion) {
  FILTROS[seccion] = { cat: estado.filtros.cat, genero: estado.filtros.genero, idioma: estado.filtros.idioma };
  sessionStorage.setItem("filtros", JSON.stringify(FILTROS));
}

async function mostrarSeccion(nombre) {
  if (nombre === "Deportes") return mostrarDeportes();
  estado.seccion = estado.tipo = nombre;
  const c = marco(nombre);
  c.innerHTML = rejillaHTML(nombre);
  await activarRejilla(c, nombre);
}

/** Los filtros de una sección y la rejilla vacía (la llena cargarItems). */
function rejillaHTML(nombre) {
  const vod = ["Películas", "Series"].includes(nombre), directo = ["TV", "Deportes"].includes(nombre);
  let filtros = { categorias: [], generos: [] };
  const conDeportes = nombre === "TV" ? Catalogo.items.filter(i => i.t === "Deportes").length : 0;       // en Directo están también los de deportes
  if (vod || directo) filtros = { categorias: [...Catalogo.categorias(nombre)], generos: vod ? Catalogo.generos(nombre) : [] };
  const guardado = localStorage.getItem("orden:" + nombre);
  // El filtro elegido (chip y género) se recuerda: al volver de un canal o una ficha sigue puesto
  const previo = FILTROS[nombre] || {};
  if (conDeportes && !filtros.categorias.some(([n]) => n === "Deportes")) filtros.categorias.push(["Deportes", conDeportes]);
  if (previo.cat && !filtros.categorias.some(([n]) => n === previo.cat)) previo.cat = "";
  estado.filtros = { cat: previo.cat || "", genero: previo.genero || "", idioma: "", orden: guardado || "" };
  const ordenes = vod ? ORDENES_VOD : nombre === "Deportes" ? ORDENES_DEPORTES : directo ? ORDENES_DIRECTO : [];
  // Castellano / Latino: si la lista ya lo trae como categorías, son los filtros de siempre; si no, se enseña aparte
  const idi = vod ? Catalogo.idiomas(nombre) : null;
  const conIdioma = idi && (idi.Castellano || idi.Latino) && !filtros.categorias.slice(0, filtros.categorias.length > 1 ? 99 : 0).some(([n]) => n === "Latino");
  if (conIdioma) estado.filtros.idioma = idi[previo.idioma] ? previo.idioma : "";
  const chipsIdioma = !conIdioma ? "" : `<div class="chips">${[["", "Todas"], ["Castellano", "Castellano", idi.Castellano], ["Latino", "Latino", idi.Latino]]
    .map(([v, t, k]) => `<button class="chip ${v === estado.filtros.idioma ? "activo" : ""}" data-idioma="${v}">${t}${v ? `<small>${k}</small>` : ""}</button>`).join("")}</div>`;
  const desplegables = `${filtros.generos.length ? `<select id="genero"><option value="">Todos los géneros</option>${filtros.generos.map(g => `<option ${g === estado.filtros.genero ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>` : ""}
      ${ordenes.length ? `<select id="orden">${ordenes.map(([v, t]) => `<option value="${v}" ${v === guardado ? "selected" : ""}>${t}</option>`).join("")}</select>` : ""}`;
  return `<div class="filtros">
      ${filtros.categorias.length > 1 ? `<div class="chips">${[["", "Todos"]].concat(filtros.categorias.map(([n, k]) => [n, n, k]))
        .map(([v, t, k]) => `<button class="chip ${v === estado.filtros.cat ? "activo" : ""}" data-cat="${esc(v)}">${esc(t)}${k ? `<small>${k}</small>` : ""}</button>`).join("")}</div>` : ""}${chipsIdioma}
      ${desplegables.trim() ? `<div class="desplegables">${desplegables}</div>` : ""}</div>${rejillaVacia(directo ? "canales" : vod ? "carteles" : "carteles mixta")}`;
}
const rejillaVacia = clase => `<div class="aviso-resultados" id="aviso-busqueda"></div><div class="rejilla ${clase}" id="rejilla"></div><div class="cargando" id="mas"></div>`;

async function activarRejilla(c, nombre) {
  c.querySelectorAll("[data-idioma]").forEach(b => b.onclick = () => {
    const v = b.dataset.idioma;
    if (v && !Catalogo.idiomas(nombre)[v]) return nota(`En tu lista no hay ${nombre.toLowerCase()} marcadas como ${v === "Latino" ? "latino" : "castellano"}`);
    c.querySelectorAll("[data-idioma]").forEach(x => x.classList.toggle("activo", x === b));
    estado.filtros.idioma = v; recordarFiltros(nombre); cargarItems(true);
  });
  c.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => {
    c.querySelectorAll("[data-cat]").forEach(x => x.classList.toggle("activo", x === b));
    estado.filtros.cat = b.dataset.cat; recordarFiltros(nombre); cargarItems(true);
  });
  const g = $("#genero"), o = $("#orden");
  if (g) g.onchange = () => { estado.filtros.genero = g.value; recordarFiltros(nombre); cargarItems(true); };
  const chip = c.querySelector(".chip.activo"); if (chip) chip.parentElement.scrollLeft = chip.offsetLeft - 120;
  if (o) o.onchange = () => { estado.filtros.orden = o.value; localStorage.setItem("orden:" + nombre, o.value); cargarItems(true); };
  await llenarRejilla(c);
}
/** Primera tanda y, al acercarse al final, las siguientes (scroll infinito). */
async function llenarRejilla(c) {
  estado.vigia?.disconnect();
  estado.vigia = new IntersectionObserver(e => { if (e[0].isIntersecting) cargarItems(false); },
    { root: modoTele() ? null : c, rootMargin: "800px" });   // en la tele se desplaza la página entera
  estado.vigia.observe($("#mas"));
  await cargarItems(true, true);
}

/** Al cambiar un filtro se vuelve al principio de la lista (en Deportes la rejilla está debajo de los partidos: ahí, sin moverse). */
function subirARejilla(rejilla) {
  const z = modoTele() ? document.scrollingElement : $("#contenido"), y = rejilla.getBoundingClientRect().top;
  if (estado.tipo !== "Deportes") z.scrollTop = 0; else if (y < 0) z.scrollTop += y - 120;
}

/** La misma lista con los datos de ahora (vistos, favoritos…), sin perder el sitio ni lo seleccionado. */
async function refrescarLista() {
  if (!$("#rejilla")) return;
  const s = guardarSitio(), cuantos = estado.items.length;
  await cargarItems(true);
  while (estado.items.length < Math.min(cuantos, estado.total)) { const n = estado.items.length; await cargarItems(false); if (estado.items.length === n) break; }
  await volverAlSitio(s);
  if (conTeclado()) restaurarFoco(true);
}

/** reiniciar: desde el principio (filtro u orden nuevos). quieta: sin subir arriba (la pantalla se acaba de pintar). */
async function cargarItems(reiniciar, quieta = false) {
  if (estado.cargandoMas && !reiniciar) return;
  if (!reiniciar && estado.items.length >= estado.total) return;
  estado.cargandoMas = true;
  const desde = reiniciar ? 0 : estado.items.length;
  if (reiniciar) {                       // filtrar y ordenar aquí mismo, en el dispositivo
    let lista;
    if (estado.tipo === "Favoritos") {
      lista = Perfil.fav.map(c => Catalogo.porClave.get(c)).filter(Boolean).sort((a, b) => b.d - a.d);       // los canales, juntos y primero
      if (estado.q) { const ok = new Set(Catalogo.filtrar("Todo", estado.q).map(i => i.c)); lista = lista.filter(i => ok.has(i.c)); }
    } else if (estado.tipo === "Vistos") {
      const suya = c => Catalogo.episodios.get(c)?.serie || Catalogo.porClave.get(c);
      lista = [...new Set([...Perfil.seguirViendo().map(([c]) => suya(c)), ...Perfil.rec.map(suya)].filter(Boolean))].sort((a, b) => b.d - a.d);
      if (estado.q) { const ok = new Set(Catalogo.filtrar("Todo", estado.q).map(i => i.c)); lista = lista.filter(i => ok.has(i.c)); }
    } else {
      const deportes = estado.tipo === "TV" && estado.filtros.cat === "Deportes";
      lista = Catalogo.filtrar(deportes ? "Deportes" : estado.tipo, estado.q, deportes ? "" : estado.filtros.cat, estado.filtros.genero, estado.filtros.idioma);
      lista = Catalogo.ordenar(lista, estado.filtros.orden || (["TV", "Deportes"].includes(estado.tipo) ? "lista" : "recientes"));
      // Al buscar, primero lo que se llama justo así o empieza así ("peli 1" antes que "peli 31")
      if (estado.q && !estado.filtros.orden) lista = Catalogo.porRelevancia(lista, estado.q);
    }
    estado.lista = lista;
  }
  const r = { total: estado.lista.length, items: estado.lista.slice(desde, desde + (desde ? 90 : 42)).map(i => vista(i)) };
  const rejilla = $("#rejilla");
  if (!rejilla) { estado.cargandoMas = false; return; }
  if (reiniciar) { estado.items = []; rejilla.innerHTML = ""; if (!quieta) subirARejilla(rejilla); }
  estado.items = estado.items.concat(r.items); estado.total = r.total;
  const tmp = document.createElement("div"); tmp.innerHTML = r.items.map(tarjeta).join("");
  activarTarjetas(tmp, estado.items);
  // Favoritos y Vistos: los canales primero y las pelis y series empiezan en su propia fila
  if (rejilla.classList.contains("mixta")) { const k = r.items.findIndex(x => !x.d); if (k >= 0 && !rejilla.querySelector(".corte") && (k || desde)) tmp.children[k].classList.add("corte"); }
  rejilla.append(...tmp.children);
  $("#contador").textContent = r.total ? r.total.toLocaleString("es-ES") : "";
  // Búsqueda con faltas: se dice encima de los resultados (en la cabecera taparía el título)
  const aviso = $("#aviso-busqueda");
  if (aviso) aviso.innerHTML = estado.q && Catalogo.aproximada
    ? `No hay nada exacto con <b>«${esc(estado.q)}»</b>: estos son los más parecidos.` : "";
  const mas = $("#mas");
  mas.textContent = estado.items.length < r.total ? "Cargando más…" : (r.total ? "" : ({ Favoritos: "Aún no tienes favoritos. Deja pulsado un canal, una peli o una serie para guardarlo aquí.", Vistos: "Lo que vayas viendo saldrá aquí." })[estado.q ? "" : estado.tipo] || "Nada por aquí.");
  estado.cargandoMas = false;
  // Si el final sigue a la vista (pantalla grande o scroll rápido), volver a vigilarlo
  // para que salte otra vez y cargue el siguiente bloque (antes se quedaba "pensando").
  if (estado.vigia && estado.items.length < r.total) { estado.vigia.unobserve(mas); estado.vigia.observe(mas); }
}

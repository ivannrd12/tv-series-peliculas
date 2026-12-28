/* =============================================================================
   pantallas/secciones.js — Canales, Películas, Series, Favoritos y Vistos: sus filtros
   (categoría, idioma, género, orden; el botón y el selector, en pantallas/filtros.js) y
   una rejilla que se va cargando a trozos según se baja.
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
  const vod = ["Películas", "Series"].includes(nombre), rejilla = rejillaHTML(nombre), suyas = vod ? Recomendar.de(nombre) : [], filas = suyas.length ? [{ titulo: nombre === "Series" ? "Series para ti" : "Películas para ti", items: suyas.map(i => vista(i)) }] : [];
  c.innerHTML = `${filas.length ? `<div class="para-ti">${filaHTML(filas[0], 0)}<div class="fila-titulo">Todas</div></div>` : ""}${rejilla}`;
  if (filas.length) { const caja = c.querySelector(".para-ti"); activarFilas(caja, filas); flechasEnFilas(caja); }
  verParaTi();
  await activarRejilla(c, nombre);
}
/** Las recomendadas de arriba, solo mientras no se está buscando algo concreto con los filtros. */
function verParaTi() { const c = $(".para-ti"), f = estado.filtros; if (c) c.hidden = !!(f.cat || f.genero || f.idioma || f.orden); }

/** Lo que se dice cuando una sección no tiene nada. */
function nadaEn(tipo) {
  const f = estado.filtros || {}, tiene = Catalogo.items.some(i => i.t === tipo);
  if (estado.q) return vacioHTML("buscar", "Nada por aquí", "Prueba con menos palabras.");
  if (tipo === "Favoritos") return vacioHTML("estrella", "Aún no tienes favoritos", `${COMO_MENU} un canal, una peli o una serie y elige «Añadir a favoritos».`, "Ver los canales", "#/s/TV");
  if (tipo === "Vistos") return vacioHTML("historial", "Aún no has visto nada", "Aquí tendrás lo último que veas, para volver a ello.", "Ver qué hay ahora", "#/s/TV");
  if (tiene && (f.cat || f.genero || f.idioma)) return vacioHTML("filtro", "Nada con estos filtros", "Elige otro género o vuelve a «Todos».");
  const que = { TV: "canales", Deportes: "canales de deportes", Películas: "películas", Series: "series" }[tipo] || "contenido";
  return vacioHTML(tipo === "TV" || tipo === "Deportes" ? "tv" : "peliculas", `No tienes ${que}`, tipo === "TV" ? "Añade los canales que emiten en abierto, que son gratis, o la lista de tu proveedor." : `Tu lista no trae ${que}. Puedes añadir otra.`, "Añadir contenido", "#/fuentes");
}

const IDIOMAS = ["Castellano", "Latino"];
const enDirecto = nombre => nombre === "TV" || nombre === "Deportes";

/** Lo elegido la última vez en una sección (al volver de un canal o de una ficha sigue puesto), si es que sigue existiendo. */
function recuperarFiltros(nombre) {
  const vod = ["Películas", "Series"].includes(nombre), previo = { ...FILTROS[nombre] };
  if (vod && IDIOMAS.includes(previo.cat)) { previo.idioma = previo.cat; previo.cat = ""; }        // en muchas listas los grupos son los idiomas
  if (!Catalogo.generos(nombre).includes(previo.genero)) previo.genero = "";
  const vale = !previo.cat || (nombre === "TV" && [SOLO_TV, "Deportes"].includes(previo.cat)) || Catalogo.categorias(nombre).some(([n]) => n === previo.cat);
  estado.filtros = { cat: vale ? previo.cat || "" : "", genero: previo.genero, idioma: vod ? previo.idioma || "" : "", orden: localStorage.getItem("orden:" + nombre) || "" };
}

/** Qué canales ver, igual en Canales y en la guía. Los de deportes están arriba, a la vista. cuantos(valor): cuántos hay de cada. */
const SOLO_TV = "~TV", deDeportes = i => i.t === "Deportes" || (i.t === "TV" && i.cat === "Deportes");
function filtroCanales(valor, cuantos, elegir) {
  const cats = Catalogo.categorias("TV").filter(([n]) => n !== "Deportes"), deportes = Catalogo.items.some(deDeportes), tv = Catalogo.items.some(i => i.t === "TV");
  const fijas = [["", "Todos los canales", "cuadricula"], ...(deportes && tv ? [["Deportes", "Deportes", "deportes"], [SOLO_TV, "TV, sin deportes", "tv"]] : [])];
  if (fijas.length < 2 && cats.length < 2) return null;
  return { id: "cat", titulo: "Qué canales ver", rotulo: "Todos los canales", corto: "Todos", valor, texto: valor === SOLO_TV ? "TV" : valor, elegir,
    opciones: () => { const con = l => l.map(([v, t, ic]) => [v, t, cuantos(v), ic]).filter(([v, , n]) => n || v === valor), resto = cats.length > 1 ? porNombre(con(cats.map(([n]) => [n, n]))) : [];
      return [...con(fijas), ...(resto.length ? [null, ...resto] : [])]; } };
}
/** Pocas, de la más llena a la menos; muchas (listas con decenas de grupos), por orden alfabético. */
const porNombre = l => l.length > 15 ? [...l].sort((a, b) => a[0].localeCompare(b[0], "es", { numeric: true })) : l;

/** Los canales de Directo: sin elegir nada, todos (los de deportes, detrás). */
const canalesDe = (cat, q = "") => cat === "Deportes" ? Catalogo.filtrar("Canales", q).filter(deDeportes) : cat === SOLO_TV ? Catalogo.filtrar("TV", q) : cat ? Catalogo.filtrar("TV", q, cat) : [...Catalogo.filtrar("TV", q), ...Catalogo.filtrar("Deportes", q)];

/** El filtro de idioma de Películas o Series, para Catalogo.filtrar: sin tocarlo, el tuyo. */
const idiomaElegido = (tipo, v) => v === "todos" ? "" : v || (Gustos.de(tipo) ? "tuyo" : "");

/** Los filtros de una sección: solo los que de verdad dan a elegir. */
function filtrosDe(nombre) {
  const f = estado.filtros, vod = ["Películas", "Series"].includes(nombre), res = [];
  const elegir = campo => v => { f[campo] = v; recordarFiltros(nombre); trasFiltrar(nombre); };
  // Cuántos quedarían con cada opción, contando los demás filtros puestos: las que no dejarían nada no salen
  const contar = (campo, de) => { const x = { ...f, [campo]: "" }, l = Catalogo.filtrar(nombre, "", x.cat, x.genero, campo === "idioma" ? "" : idiomaElegido(nombre, x.idioma)), n = new Map(); for (const i of l) for (const k of de(i)) if (k) n.set(k, (n.get(k) || 0) + 1); return [n, l.length]; };
  const poner = (campo, titulo, todos, nombres, de, rotulo = titulo) => res.push({ id: campo, titulo, rotulo, corto: rotulo === titulo ? "" : "Todos", valor: f[campo], texto: f[campo], elegir: elegir(campo),
    opciones: () => { const [n, total] = contar(campo, de); return [["", todos, total], null, ...porNombre(nombres.map(k => [k, k, n.get(k) || 0]).filter(([k, , c]) => c || k === f[campo]))]; } });
  if (nombre === "TV") { const canales = filtroCanales(f.cat, v => canalesDe(v).length, elegir("cat")); if (canales) res.push(canales); else f.cat = ""; }
  else if (vod || nombre === "Deportes") {
    const cats = Catalogo.categorias(nombre).map(([n]) => n).filter(n => !vod || !IDIOMAS.includes(n)), generos = vod ? Catalogo.generos(nombre) : [];
    if (vod) {
      const idi = Catalogo.idiomas(nombre), total = Catalogo.items.filter(i => i.t === nombre).length, hay = IDIOMAS.filter(k => idi[k] && idi[k] < total);
      const mio = Gustos.de(nombre);
      if (!hay.includes(f.idioma) && !(mio && f.idioma === "todos")) f.idioma = "";
      // Con un idioma preferido, lo normal es ver ese: aquí se elige ver también lo demás
      if (mio) res.push({ id: "idioma", titulo: "Idioma", rotulo: mio, valor: f.idioma, texto: f.idioma === "todos" ? "Los dos idiomas" : f.idioma, elegir: elegir("idioma"),
        opciones: () => { const [n, t] = contar("idioma", i => [Catalogo.idioma(i)]), otro = hay.find(k => k !== mio); return [["", `${mio}, tu idioma`, t - (n.get(otro) || 0)], [otro, otro, n.get(otro) || 0], ["todos", "Los dos idiomas", t]].filter(([v, , c]) => c || v === f.idioma); } });
      else if (hay.length) poner("idioma", "Idioma", "Todos los idiomas", hay, i => [Catalogo.idioma(i)]);
    }
    if (cats.length > 1) vod ? poner("cat", "Categoría", "Todas las categorías", cats, i => [i.cat]) : poner("cat", "Qué canales ver", "Todos los canales", cats, i => [i.cat], "Todos los canales");
    if (generos.length > 1) poner("genero", "Género", "Todos los géneros", generos, i => i.gen);
  }
  const ordenes = vod ? ORDENES_VOD : nombre === "Deportes" ? ORDENES_DEPORTES : nombre === "TV" ? ORDENES_DIRECTO : [], nada = ordenes[0]?.[0];
  if (!ordenes.some(([v]) => v === f.orden)) f.orden = "";                         // (uno de una versión anterior que ya no está)
  if (ordenes.length && Catalogo.items.filter(i => i.t === nombre || (nombre === "TV" && i.d)).length > 1) res.push({ id: "orden", titulo: "Orden", rotulo: "Orden", icono: "ordenar", discreto: true, nada, valor: f.orden || nada, texto: ordenes.find(([v]) => v === f.orden)?.[1] || "",
    opciones: () => ordenes, elegir: v => { f.orden = v; localStorage.setItem("orden:" + nombre, v); trasFiltrar(nombre); } });
  return res;
}
/** La línea de los filtros: junto a las pestañas; si no cabe (o en Deportes, donde los canales van al final), al principio del contenido. */
const cajaFiltros = () => $("#contenido .filtros") || $("#filtros");
function trasFiltrar(nombre) { verParaTi(); Filtros.poner(cajaFiltros(), filtrosDe(nombre)); return cargarItems(true); }

/** El hueco de los filtros, si van en el contenido, y la rejilla vacía (la llena cargarItems). */
function rejillaHTML(nombre) {
  recuperarFiltros(nombre);
  const conFiltros = enDirecto(nombre) || ["Películas", "Series"].includes(nombre);
  return `${conFiltros && (nombre === "Deportes" || !Filtros.junto()) ? `<div class="filtros"></div>` : ""}${rejillaVacia(enDirecto(nombre) ? "canales" : conFiltros ? "carteles" : "")}`;
}
/** clase "": mezcla de canales y pelis (Favoritos, Vistos), cada cosa en su grupo. */
const GRUPOS = `<section hidden><h2 class="fila-titulo">Canales</h2><div class="rejilla canales"></div></section><section hidden><h2 class="fila-titulo">Películas y series</h2><div class="rejilla carteles"></div></section>`;
const rejillaVacia = clase => `<div class="aviso-resultados" id="aviso-busqueda" role="status"></div><div class="${clase ? "rejilla " + clase : "grupos"}" id="rejilla"></div><div class="cargando" id="mas"></div>`;

async function activarRejilla(c, nombre) {
  const caja = cajaFiltros(), titulo = caja.previousElementSibling;
  if (titulo?.matches(".fila-titulo")) titulo.append(caja);          // Deportes: en la misma línea que «Canales de deportes»
  Filtros.poner(caja, filtrosDe(nombre));
  await llenarRejilla(c);
}
/** Primera tanda y, al acercarse al final, las siguientes (scroll infinito). */
async function llenarRejilla(c) {
  estado.vigia?.disconnect();
  estado.vigia = new IntersectionObserver(e => { if (e.at(-1).isIntersecting) cargarItems(false); },      // (el último aviso: en una tele lenta llegan varios juntos, y con el primero no se cargaba nunca más)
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
  if (conTeclado()) volverALoElegido(s);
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
      lista = estado.tipo === "TV" ? canalesDe(estado.filtros.cat, estado.q) : Catalogo.filtrar(estado.tipo, estado.q, estado.filtros.cat, estado.filtros.genero, estado.q ? estado.filtros.idioma : idiomaElegido(estado.tipo, estado.filtros.idioma));
      lista = Catalogo.ordenar(lista, estado.filtros.orden || (["TV", "Deportes"].includes(estado.tipo) ? "lista" : "recientes"));
      // Al buscar, primero lo que se llama justo así o empieza así ("peli 1" antes que "peli 31")
      if (estado.q && !estado.filtros.orden) lista = Catalogo.porRelevancia(lista, estado.q);
    }
    estado.lista = lista;
  }
  const r = { total: estado.lista.length, items: estado.lista.slice(desde, desde + (desde ? 90 : 42)).map(i => vista(i)) };
  const rejilla = $("#rejilla");
  if (!rejilla) { estado.cargandoMas = false; return; }
  const grupos = rejilla.classList.contains("grupos");
  if (reiniciar) { estado.items = []; rejilla.innerHTML = grupos ? GRUPOS : ""; if (!quieta) subirARejilla(rejilla); }
  estado.items = estado.items.concat(r.items); estado.total = r.total;
  const tmp = document.createElement("div"); tmp.innerHTML = r.items.map(tarjeta).join("");
  activarTarjetas(tmp, estado.items);
  if (grupos) {
    const [canales, otros] = rejilla.children, tarjetas = [...tmp.children];
    r.items.forEach((x, k) => { const s = x.d ? canales : otros; s.hidden = false; s.lastElementChild.append(tarjetas[k]); });
  } else rejilla.append(...tmp.children);
  rejilla.classList.toggle("apretada", !grupos && !estado.items.some(i => !i.d || i.e || i.m));        // canales sin guía: en el móvil, de dos en dos
  $("#contador").textContent = r.total ? r.total.toLocaleString("es-ES") : "";
  // Búsqueda con faltas: se dice encima de los resultados (en la cabecera taparía el título)
  const aviso = $("#aviso-busqueda");
  if (aviso) aviso.innerHTML = estado.q && Catalogo.aproximada
    ? `No hay nada exacto con <b>«${esc(estado.q)}»</b>: estos son los más parecidos.` : "";
  const mas = $("#mas");
  if (r.total) mas.textContent = estado.items.length < r.total ? "Cargando más…" : ""; else mas.innerHTML = nadaEn(estado.tipo);
  estado.cargandoMas = false;
  // Si el final sigue a la vista (pantalla grande o scroll rápido), volver a vigilarlo
  // para que salte otra vez y cargue el siguiente bloque (antes se quedaba "pensando").
  if (estado.vigia && estado.items.length < r.total) { estado.vigia.unobserve(mas); estado.vigia.observe(mas); }
}

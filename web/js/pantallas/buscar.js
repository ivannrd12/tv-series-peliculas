/* =============================================================================
   pantallas/buscar.js — Buscar: una sola pantalla para todo.

   Sin escribir nada   lo último que buscaste, los temas (géneros y tipos de canal) y algo que ver ya
   Al escribir         a la vez, canales, partidos y equipos, programas de la guía,
                       películas, series, «Con <actor>» y «Dónde ver»; arriba, un filtro
                       para ver solo un tipo (#/buscar/Películas…)
   En la tele hay un teclado en pantalla: se escribe sin salir de los resultados.
   Con lo mismo (el campo, la voz, el teclado) se busca en la guía: #/s/Guía/buscar (guia.js).
   ============================================================================= */

/** [tipo (el de la ruta), cómo se llama] */
const TIPOS_BUSCAR = [["", "Todo"], ["Canales", "Canales"], ["Deportes", "Deportes"], ["Programas", "Programas"], ["Películas", "Películas"], ["Series", "Series"]];

/** El campo de la cabecera (se crea una vez, en marco()). */
function prepararBuscador() {
  const q = $("#q");
  let reloj;
  q.addEventListener("input", () => { clearTimeout(reloj); reloj = setTimeout(() => alEscribir(q.value.trim()), 200); });
  q.addEventListener("keydown", e => { if (e.key === "Enter" && !q.readOnly) { recordarBusqueda(q.value.trim()); if (!EN_ESCRITORIO) q.blur(); } });
}
function alEscribir(texto) {
  const antes = estado.q;
  if (texto === antes || !esDeBuscar()) return;
  estado.q = texto;
  // Buscar es un «paso» más: Atrás quita lo escrito y deja la pantalla
  if (texto && !antes && !history.state?.busqueda) history.pushState({ ...history.state, busqueda: 1 }, "");
  if (!texto && antes && history.state?.busqueda) {
    if (history.state.directa) history.replaceState({ ...history.state, busqueda: 0, directa: 0 }, ""); else { quitandoBusqueda = true; history.back(); }
  }
  pintarBusqueda();
  if (conTeclado()) restaurarFoco();                     // (escrito con la voz o desde el móvil: lo elegido era de lo que había antes)
}
/** Busca un texto desde cualquier sitio (la voz, el móvil como mando, una búsqueda reciente). */
function buscarTexto(texto) {
  const deFuera = !esDeBuscar();
  if (deFuera) ir("#/buscar");
  const q = $("#q"); if (!q) return;
  q.value = texto;
  if (!deFuera) return alEscribir(texto);
  estado.q = texto; pintarBusqueda();                    // se ha llegado con ello puesto: Atrás vuelve a donde se estaba, no a un Buscar vacío
  if (conTeclado()) { seleccionar($(".b-res :is(.tarjeta, .partido, .resultado)")); restaurarFoco(); }        // y ya en lo encontrado, no en el teclado
}

const Buscadas = {
  get clave() { return "buscado:" + estado.perfil; },
  get lista() { try { return JSON.parse(localStorage.getItem(this.clave) || "[]"); } catch (e) { return []; } },
  poner(l) { localStorage.setItem(this.clave, JSON.stringify(l.slice(0, 12))); },
};
function recordarBusqueda(t = estado.q) { if (t && t.length > 1) Buscadas.poner([t, ...Buscadas.lista.filter(x => normalizar(x) !== normalizar(t))]); }

function mostrarBuscar(tipo = "") {
  estado.seccion = "Buscar"; estado.buscarTipo = TIPOS_BUSCAR.some(([t]) => t === tipo) ? tipo : "";
  pantallaDeBuscar(marco("Buscar"));
}
/** El hueco de los resultados (y en la tele, el teclado a su lado): igual para buscar en todo y en la guía. */
function pantallaDeBuscar(c) {
  const tele = modoTele();
  c.innerHTML = `${tele ? `<div class="buscar-tele">${tecladoTele()}<div id="b-res" class="b-res"></div></div>` : `<div id="b-res" class="b-res"></div>`}`;
  if (tele) activarTecladoTele(c);
  c.addEventListener("click", e => { if (estado.q && e.target.closest(".b-res :is(.tarjeta, .partido, .chip-equipo, .resultado)")) recordarBusqueda(); }, true);
  pintarBusqueda();
  const q = $("#q");
  if (EN_ESCRITORIO && !conTeclado()) { q.readOnly = false; q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  else if (conTeclado()) restaurarFoco();
}

// ---------------------------------------------------------------------
// Sin nada escrito: recientes y temas
// ---------------------------------------------------------------------
/** Bloques de color para ojear: los géneros de tus pelis y los tipos de canal, cada uno con una imagen suya. */
function temas() {
  const res = [], imagen = l => { const i = l.find(x => x.l && x.r >= 6) || l.find(x => x.l); return i ? Catalogo.imagen(i.l) : ""; };
  const pelis = Catalogo.filtrar("Películas"), usadas = new Set();
  for (const g of Catalogo.generos("Películas").slice(0, 12)) {
    const l = pelis.filter(i => i.gen.includes(g) && !usadas.has(i.c)).slice(-60).reverse(), img = imagen(l), de = l.find(x => Catalogo.imagen(x.l) === img); if (de) usadas.add(de.c);
    res.push({ n: g, img, ir: () => { FILTROS["Películas"] = { cat: "", genero: g, idioma: "" }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); ir("#/s/Películas"); } });
  }
  for (const [cat] of Catalogo.categorias("TV").slice(0, 8)) {
    const l = Catalogo.filtrar("TV", "", cat).filter(i => Catalogo.logo(i)).slice(0, 1);
    res.push({ n: cat, logo: l[0] ? Catalogo.logo(l[0]) : "", ir: () => { FILTROS.TV = { cat }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); ir("#/s/TV"); } });
  }
  return res;
}
let losTemas = [];
/** Lo último que se buscó, para repetirlo de un toque. */
const recientesHTML = l => !l.length ? "" : `<div class="fila-titulo">Lo último que buscaste<button class="ver-todo" data-olvidar>Borrar</button></div>
      <div class="recientes">${l.map((t, i) => `<button class="reciente" data-rec="${i}">${icono("historial")}${esc(t)}</button>`).join("")}</div>`;
function activarRecientes(caja, l, repintar) {
  caja.querySelectorAll("[data-rec]").forEach(b => b.onclick = () => buscarTexto(l[+b.dataset.rec]));
  caja.querySelector("[data-olvidar]")?.addEventListener("click", () => { Buscadas.poner([]); repintar(); if (conTeclado()) restaurarFoco(); });
}
/** Debajo de los temas, algo que ver ya: lo que echan ahora y las diez de hoy. */
function ideas() {
  const diez = filasCine().find(f => f.clase === "diez");
  return [{ titulo: "Ahora en directo", items: canalesAhora(12).map(i => vista(i)), ver: "#/s/TV" },
    diez && { ...diez, items: diez.items.map((i, k) => vista(i, { puesto: k + 1 })) }].filter(f => f && f.items.length);
}
function inicioBuscar(caja) {
  const recientes = Buscadas.lista;
  losTemas = temas();
  const filas = ideas();
  caja.innerHTML = `${recientesHTML(recientes)}
    ${losTemas.length ? `<div class="fila-titulo">Por temas</div><div class="temas">${losTemas.map((t, i) => `<button class="tema" data-tema="${i}" data-clave="tema:${esc(t.n)}" style="--c:${Color.RESERVA[i % Color.RESERVA.length]}"><b class="${t.n.split(/\s+/).some(p => p.length > 9) ? "largo" : ""}">${esc(t.n)}</b>${Img.html(t.img || t.logo, t.img ? "" : "es-logo", `loading="lazy"`)}</button>`).join("")}</div>` : ""}`;
  if (filas.length) { caja.insertAdjacentHTML("beforeend", filas.map((f, i) => filaHTML(f, i)).join("")); activarFilas(caja, filas); flechasEnFilas(caja); }
  activarRecientes(caja, recientes, () => inicioBuscar(caja));
  caja.querySelectorAll("[data-tema]").forEach(b => b.onclick = () => losTemas[+b.dataset.tema].ir());
}

// ---------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------
const botonAvisarme = q => `<button class="boton avisar-siempre" data-avisar-q>${icono("campana")}Avisarme siempre de «${esc(q)}»</button>`;
/** Solo un tipo, o todo: cambia lo que se enseña sin dejar rastro en el historial. */
function elegirTipo(tipo) {
  estado.buscarTipo = tipo;
  history.replaceState(history.state, "", "#/buscar" + (tipo ? "/" + encodeURIComponent(tipo) : "")); estado.rutaPintada = location.hash;
  pintarBusqueda();
  if (conTeclado()) seleccionar($('.b-res [data-f="tipo"]') || $(".b-res :is(.tarjeta, .partido, .resultado)"));
}
function pintarBusqueda() {
  const caja = $("#b-res"), q = estado.q, tipo = estado.buscarTipo;
  if (!caja) return;
  estado.vigia?.disconnect();
  $(".zona").classList.toggle("buscando", !!q);
  if (estado.seccion === "Guía") return pintarBusquedaEnGuia(caja, q);
  if (!q) return inicioBuscar(caja);
  const todo = Catalogo.porRelevancia(Catalogo.filtrar("Todo", q), q), aprox = Catalogo.aproximada;
  const palabras = normalizar(q).split(/\s+/).filter(Boolean);
  const programas = programasCon(q), partidos = [...partidosConDatos()].filter(p => { const t = normalizar(p.equipos + " " + p.competicion); return palabras.every(x => t.includes(x)); });
  const hay = { Canales: todo.filter(i => i.d), Películas: todo.filter(i => i.t === "Películas"), Series: todo.filter(i => i.t === "Series"), Programas: programas, Deportes: partidos };
  const con = TIPOS_BUSCAR.filter(([t]) => !t || hay[t].length || t === tipo), nombre = t => TIPOS_BUSCAR.find(x => x[0] === t)[1];
  const filtro = { id: "tipo", titulo: "Qué buscar", rotulo: "Todo", valor: tipo, texto: nombre(tipo), elegir: elegirTipo, opciones: () => con.map(([t, n]) => [t, n, t && hay[t].length]) };
  const aviso = aprox && todo.length ? `<div class="aviso-resultados">Nada exacto con <b>«${esc(q)}»</b>. Esto es lo más parecido.</div>` : "";
  const avisarme = ES_MOVIL && tipo === "Programas" ? botonAvisarme(q) : "", cab = con.length > 2 || avisarme ? `<div class="filtros"><span class="f-sitio"></span>${avisarme}</div>` : "";
  if (["Canales", "Películas", "Series"].includes(tipo)) {
    estado.tipo = tipo; estado.filtros = { cat: "", genero: "", idioma: "", orden: "" };
    caja.innerHTML = cab + rejillaVacia(tipo === "Canales" ? "canales" : "carteles");
    llenarRejilla($("#contenido"));
  } else if (tipo === "Programas") {
    caja.innerHTML = cab + (programas.length ? listaProgramas(programas.slice(0, 150)) : vacioHTML("guia", `Nada con «${esc(q)}»`, "Ningún canal de tu guía lo echa en los próximos días."));
  } else {
    const fila = (titulo, items, t) => ({ titulo, items: items.slice(0, 20).map(i => vista(i)), t, filtro: items.length > 3 ? t : "" });
    const suelta = todo[0] && normalizar(todo[0].n) === normalizar(q) ? todo[0].t : "";          // se ha escrito el nombre justo: eso, lo primero
    const filas = [fila("Canales", hay.Canales, "Canales"), fila("Películas", hay.Películas, "Películas"), fila("Series", hay.Series, "Series")].filter(f => f.items.length && !tipo)
      .sort((a, b) => (b.t === suelta) - (a.t === suelta));
    const nada = !filas.length && !partidos.length && !programas.length;
    caja.innerHTML = `${cab}${tipo ? "" : aviso}<div id="b-equipos"></div>${filaPartidos(partidos, "Partidos")}
      ${filas.slice(0, 1).map((f, i) => filaHTML(f, i)).join("")}
      ${programas.length && !tipo ? `<div class="fila-titulo">En la programación${programas.length > 5 ? botonVer({ filtro: "Programas" }) : ""}</div>${listaProgramas(programas.slice(0, 5))}` : ""}
      ${filas.slice(1).map((f, i) => filaHTML(f, i + 1)).join("")}
      ${tipo ? "" : `<div id="persona"></div><div id="donde"></div>`}
      ${nada ? `<div id="b-nada">${vacioHTML("buscar", `Nada con «${esc(q)}»`, tipo === "Deportes" ? "No juega hoy en las competiciones que sigues." : "No está en tus listas ni en la programación. Prueba con menos palabras.")}</div>` : ""}`;
    activarFilas(caja, filas); activarPartidos(caja, partidos); flechasEnFilas(caja);
    pintarEquipos(q);
    if (!tipo) pintarDonde(q);
  }
  if (con.length > 2) Filtros.poner(caja.querySelector(".f-sitio"), [filtro]);
  caja.querySelectorAll("[data-filtro]").forEach(b => b.onclick = () => ir("#/buscar/" + b.dataset.filtro));      // «Ver todo»: solo ese tipo (y Atrás vuelve a todo)
  caja.querySelectorAll(".guia-resultados").forEach(l => l.onclick = e => abrirDesdeGuia(e, [...new Set(programas.slice(0, 150).map(r => r.it.c))]));
  caja.querySelector("[data-avisar-q]")?.addEventListener("click", () => elegirTipoAviso(q));
}

/** Equipos que se llaman así (de las competiciones que sigues): sus escudos, que llevan a su ficha. */
async function pintarEquipos(q) {
  const caja = $("#b-equipos"), t = normalizar(q);
  if (!caja || !Deportes.activo() || t.length < 3) return;
  const l = [...Deportes.favoritos(), ...await Deportes.equipos().catch(() => [])], ya = new Set();
  const res = l.filter(e => (normalizar(e.n).startsWith(t) || normalizar(e.n).split(/\s+/).some(p => p.startsWith(t))) && !ya.has(e.dep + e.id) && ya.add(e.dep + e.id)).slice(0, 10);
  if (!res.length || estado.q !== q || !document.contains(caja)) return;
  caja.innerHTML = `<div class="fila-titulo">Equipos</div><div class="mis-equipos">${res.map(e => { const k = Deportes.claveEquipo(e.id, e.dep).slice(2);
    return `<button class="chip-equipo" data-equipo="${esc(k)}" data-clave="equipo:${esc(k)}">${Img.html(logoEquipo(e))}<span><b>${esc(e.n)}</b>${suDeporte(e, res)}</span></button>`; }).join("")}</div>`;
  caja.querySelectorAll(".chip-equipo").forEach(b => b.onclick = () => ir("#/equipo/" + b.dataset.equipo));
  $("#b-nada")?.remove();
}

// ---------------------------------------------------------------------
// Tele: teclado en pantalla
// ---------------------------------------------------------------------
const TECLAS_TELE = "abcdefghijklmnñopqrstuvwxyz1234567890";
const tecladoTele = () => `<div class="teclado-tele"><div class="t-teclas">${[...TECLAS_TELE].map(l => `<button data-t="${l}">${l}</button>`).join("")}</div>
  <div class="t-mas"><button data-t=" " title="Espacio">${icono("espacio")}</button><button data-t="borrar" title="Borrar la última letra">${icono("borrar")}</button><button data-t="todo" title="Borrarlo todo">${icono("cerrar")}</button>${HAY_VOZ ? `<button data-t="voz" title="Con la voz">${icono("voz")}</button>` : ""}</div></div>`;
function activarTecladoTele(c) {
  c.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    const q = $("#q"), t = b.dataset.t;
    c.querySelector(".ultima")?.classList.remove("ultima"); if (b.closest(".t-teclas")) b.classList.add("ultima");      // (a la que se vuelve desde los resultados)
    if (t === "voz") return escucharVoz();
    q.value = t === "borrar" ? q.value.slice(0, -1) : t === "todo" ? "" : (q.value + t).replace(/^\s+/, "");
    q.dispatchEvent(new Event("input"));
  });
}

// ---------------------------------------------------------------------
// Buscar con la voz (botón del micrófono en el buscador)
//   App Android (tele y móviles): el reconocimiento de voz de Google, a través de la app.
//   Navegador (tele LG…): el reconocimiento de voz del propio navegador, si lo tiene.
// Lo que se oye se escribe en el buscador como si se hubiera tecleado.
// ---------------------------------------------------------------------
const ReconocimientoWeb = window.SpeechRecognition || window.webkitSpeechRecognition;

// (la app de escritorio no trae reconocimiento de voz: sin micrófono)
const HAY_VOZ = EN_APP ? !!Nativo.voz : !!ReconocimientoWeb;

function escucharVoz() {
  if (EN_APP) return Nativo.voz();                    // al terminar, Android llama a alOirVoz
  const r = new ReconocimientoWeb();
  r.lang = "es-ES";
  r.interimResults = false;
  r.onresult = e => window.alOirVoz(e.results[0][0].transcript);
  r.onerror = () => nota("No te he entendido. Prueba otra vez.");
  r.start();
  nota("Te escucho…");
}

window.alOirVoz = texto => { if (texto) buscarTexto(texto.trim()); };

// ---------------------------------------------------------------------
// Al buscar, además de tu lista: «Con <actor>» (lo suyo que hay en tu lista) y
// «Dónde ver» (en qué plataformas legales está en España, aunque no esté en tu lista).
// Los datos los da Donde (datos/tmdb.js).
// ---------------------------------------------------------------------
/** Buscar un actor o director: "Brad Pitt" -> sus pelis y series que están en TU lista. */
async function pintarPersona(texto) {
  let r;
  try { r = await Donde.persona(texto); } catch (e) { return; }
  const caja = $("#persona");
  if (!r || !r.items.length || estado.q !== texto || !document.contains(caja)) return;
  const vistas = r.items.map(i => vista(i));
  caja.innerHTML = `<div class="fila-titulo">Con ${esc(r.nombre)}<small class="nota-fila">${r.oficio}, en tu lista</small></div>
    <div class="carril"><div class="fila">${vistas.map(tarjeta).join("")}</div></div>`;
  activarTarjetas(caja, vistas); flechasEnFilas(caja);
}


/** Fila "Dónde ver «…»" al principio de los resultados de búsqueda. */
async function pintarDonde(texto) {
  const caja = $("#donde");
  if (!caja || !claveTmdb() || texto.trim().length < 3) return;
  pintarPersona(texto);
  let lista;
  try { lista = await Donde.buscar(texto); } catch (e) { return; }   // sin internet: no se enseña nada
  if (!lista.length || estado.q !== texto || !document.contains(caja)) return;
  caja.innerHTML = `<div class="fila-titulo">Dónde ver «${esc(texto)}»<small class="nota-fila">también lo que no está en tu lista</small></div>
    <div class="carril"><div class="fila donde">${lista.map((x, i) => `<button class="donde-item" data-i="${i}">
      ${x.poster_path ? `<img src="${Img.cartel(x.poster_path)}" alt="" loading="lazy">` : `<div class="sin-poster">${esc(iniciales(x.title || x.name))}</div>`}
      <b>${esc(x.title || x.name)}</b><small>${x.media_type === "tv" ? "Serie" : "Película"} ${esc(((x.release_date || x.first_air_date || "").slice(0, 4)))}</small>
    </button>`).join("")}</div></div><div id="donde-detalle"></div>`;
  caja.querySelectorAll(".donde-item").forEach(b => b.onclick = () => verDonde(lista[+b.dataset.i]));
}

/** Detalle: en qué plataformas está (y si además está en tu lista). */
async function verDonde(x) {
  const det = $("#donde-detalle");
  const titulo = x.title || x.name, tipo = x.media_type;
  det.innerHTML = `<div class="donde-detalle"><div class="girando"></div></div>`;
  let p;
  try { p = await Donde.plataformas(tipo, x.id); } catch (e) { det.innerHTML = ""; return nota("No se pudo consultar. ¿Hay internet?"); }
  const grupos = [["flatrate", "Incluida en la suscripción"], ["free", "Gratis"], ["ads", "Gratis con anuncios"],
                  ["rent", "Alquiler"], ["buy", "Compra"]];
  const filas = grupos.filter(([k]) => p[k]?.length).map(([k, nombre]) => `<div class="donde-grupo"><span>${nombre}</span>
    <div class="logos">${p[k].map(pr => `<span class="plataforma">${pr.logo_path ? `<img src="https://image.tmdb.org/t/p/w92${pr.logo_path}" alt="">` : ""}${esc(pr.provider_name)}</span>`).join("")}</div></div>`).join("");
  // ¿Está también en tu lista?
  const n = normalizar(titulo), anio = (x.release_date || x.first_air_date || "").slice(0, 4);
  const enLista = Catalogo.items.find(i => i.t === (tipo === "tv" ? "Series" : "Películas")
    && normalizar(i.n).replace(/\s*\(\d{4}\)\s*$/, "") === n && (!anio || !i.a || String(i.a) === anio));
  det.innerHTML = `<div class="donde-detalle"><h3>${esc(titulo)} ${anio ? `<small>(${anio})</small>` : ""}</h3>
    ${enLista ? `<button class="boton principal" id="en-lista">${icono("play")}Está en tu lista</button>` : ""}
    ${filas || `<p class="datos">No está en ninguna plataforma en España ahora mismo${enLista ? "" : " (ni en tu lista)"}.</p>`}
    <p class="fuente">Datos de plataformas: JustWatch, a través de TMDB.</p></div>`;
  if (enLista) $("#en-lista").onclick = () => ir("#/ficha/" + encodeURIComponent(enLista.c));
  det.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

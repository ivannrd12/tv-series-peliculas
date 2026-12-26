/* =============================================================================
   pantallas/navegacion.js — Moverse entre pantallas.

   · Cada pantalla tiene una ruta (#/inicio, #/s/Películas, #/ficha/<clave>…) y es
     una entrada del historial: el botón Atrás (mando de la tele o del móvil) vuelve
     exactamente a la anterior. Abrir un vídeo, una ventanita o buscar también es
     un "paso" del historial, así Atrás los cierra sin cambiar de pantalla.
   · Al irse de una pantalla se apunta por dónde iba (altura, filas, temporada y, con el
     mando, lo elegido) y al volver se deja igual: guardarSitio() / volverAlSitio().
   · Para añadir una pantalla nueva: una línea en RUTAS.
   ============================================================================= */

/** [cómo empieza la ruta, qué pantalla la pinta (recibe lo que va detrás)] — la primera que encaje */
const RUTAS = [
  ["ficha/", clave => mostrarFicha(clave)],
  ["s/Guía/buscar", () => mostrarBuscarEnGuia()],
  ["s/Guía", () => mostrarGuia()],
  ["s/Guardado", () => mostrarGuardado()],
  ["cine", () => mostrarCine()],
  ["buscar", tipo => mostrarBuscar(tipo.replace("/", ""))],
  ["mio", () => mostrarMio()],
  ["fuentes", () => mostrarFuentes()],
  ["guia/", clave => mostrarGuiaCanal(clave)],
  ["ajustes", () => mostrarAjustes()],
  ["lista", () => pantallaLista()],
  ["mando", () => HAY_MANDO ? mostrarMando() : ir("#/inicio", { reemplazar: true })],
  ["avisos", () => mostrarAvisos()],
  ["grabaciones", () => mostrarGuardado()],               // (dirección de versiones anteriores)
  ["partido/", id => mostrarPartido(id)],
  ["equipo/", clave => mostrarEquipo(clave)],
  ["s/", seccion => mostrarSeccion(seccion)],
];

/** ¿Es la pantalla en la que ya se está? (el navegador guarda «Guía» como «Gu%C3%ADa»: comparar tal cual decía siempre que no) */
const mismaRuta = ruta => { try { return decodeURIComponent(location.hash) === decodeURIComponent(ruta); } catch (e) { return location.hash === ruta; } };
/** Las pantallas donde se escribe para buscar: en todo (#/buscar…) y en la guía. */
const esDeBuscar = (ruta = location.hash) => /^#\/(buscar|s\/Gu(í|%C3%AD)a\/buscar)/.test(ruta || "");

/**
 * Dos toques seguidos: el segundo caía en lo que acababa de salir debajo del dedo (abría una película sin querer o cerraba la ventanita
 * recién abierta). Nada más cambiar de pantalla o abrir una ventanita, ese toque no cuenta. El mando y el menú de abajo, siempre.
 */
const Toques = { hasta: 0, esperar() { this.hasta = performance.now() + 260; } };
addEventListener("click", e => {
  if (e.detail && e.timeStamp < Toques.hasta && !e.target.closest(".pestanas, .sub-pestanas, .lateral")) { e.stopPropagation(); e.preventDefault(); }
}, true);

/** Ir a otra pantalla. reemplazar: sin dejar la actual en el historial. */
function ir(ruta, { reemplazar = false } = {}) {
  ruta = ruta || "#/inicio";
  if (!mismaRuta(ruta)) Toques.esperar();
  history.replaceState({ ...history.state, sitio: guardarSitio() }, "");     // para volver al mismo sitio
  if (reemplazar || mismaRuta(ruta)) history.replaceState({ app: 1 }, "", ruta);
  else { history.pushState({ app: 1 }, "", ruta); if (/^#\/(ficha|partido|equipo|guia)\//.test(ruta)) delete focoPorRuta[location.hash]; }      // (una ficha que se abre empieza por lo principal; solo al volver atrás, por donde se iba)
  return enrutar();
}

/**
 * La carátula que se pulsa «vuela» hasta su sitio en la ficha, donde espera enmarcada: una copia va de un sitio al otro
 * y deja paso a la de verdad (nunca crece más de lo que mide). Si la ficha ya tiene la imagen grande, no hace falta.
 * Solo transform; en la tele no (allí, un fundido).
 */
function volar(img, irA) {
  if (!img || modoTele() || matchMedia("(prefers-reduced-motion: reduce)").matches) return irA();
  const a = img.getBoundingClientRect(), copia = img.cloneNode();
  copia.removeAttribute("onload"); copia.removeAttribute("onerror"); copia.className = "vuela ok";
  Object.assign(copia.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.height + "px" });
  document.body.append(copia);
  setTimeout(() => copia.remove(), 900);
  irA();
  requestAnimationFrame(() => {
    const cartel = $(".ficha:not(.con-fondo, .espera) .f-poster");
    if (!cartel || !copia.animate) return copia.remove();
    if (cartel.getAttribute("src") === copia.getAttribute("src")) cartel.style.maxHeight = img.naturalHeight + "px";
    const d = cartel.getBoundingClientRect(), fin = () => { cartel.style.visibility = ""; copia.remove(); };
    if (!d.width) return copia.remove();
    cartel.style.visibility = "hidden";
    copia.animate([{ transform: "none" }, { transform: `translate(${d.left - a.left}px, ${d.top - a.top}px) scale(${d.width / a.width})` }],
      { duration: 360, easing: "cubic-bezier(.3, .7, .2, 1)", fill: "forwards" }).onfinish = () => { if (cartel.complete) fin(); else { cartel.addEventListener("load", fin); setTimeout(fin, 500); } };
    setTimeout(fin, 900);
  });
}

function atras() { history.back(); }

/** Pinta la pantalla de la ruta actual. */
async function enrutar() {
  try {
    await pintarRuta();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="cargando fallo"><p>Algo ha fallado al abrir esta pantalla (${esc(e.message)}).</p>
      <button class="boton primario" onclick="location.reload()">Reintentar</button><button class="boton" onclick="location.hash = '#/inicio'; location.reload()">Ir a Inicio</button></div>`;
  }
  if (conTeclado()) restaurarFoco();                 // mando: dejar algo seleccionado
}

async function pintarRuta() {
  if (!estado.perfil) return pantallaPerfiles();
  const h = decodeURIComponent(location.hash.slice(2));
  // Lo escrito en Buscar se olvida al ir a otro apartado; al abrir una ficha desde los resultados, no (al volver siguen ahí)
  if (estado.q && !/^(buscar|s\/Guía\/buscar|ficha\/|partido\/|equipo\/|guia\/)/.test(h)) olvidarBusqueda();
  for (const [inicio, pintar] of RUTAS) if (h.startsWith(inicio)) return pintar(h.slice(inicio.length));
  return mostrarInicio();
}

history.scrollRestoration = "manual";                // el sitio lo pone volverAlSitio(): el navegador lo cambiaba después, y lo elegido se quedaba fuera de la pantalla
let quitandoBusqueda = false;
/** Quitar la búsqueda escrita (al volver atrás o al cambiar de pantalla). */
function olvidarBusqueda() {
  estado.q = "";
  const q = $("#q"); if (q) q.value = "";
}

// El botón Atrás cambia la entrada del historial y aquí se decide qué hacer: quitar la
// búsqueda, cerrar la ventanita o el vídeo, o pintar la pantalla anterior donde se dejó.
addEventListener("popstate", async () => {
  if (cerrandoDialogo) { cerrandoDialogo = false; alCerrarDialogo?.(); alCerrarDialogo = null; return; }   // lo ha quitado cerrarDialogo()
  if (quitandoBusqueda) { quitandoBusqueda = false; return; }   // se borró a mano: ya está pintado
  if ($(".dialogo-capa")) { cerrarDialogo(false, true); return; }                // lo de encima, lo primero
  if (estado.q && !history.state?.busqueda && esDeBuscar() && esDeBuscar(estado.rutaPintada)) {
    olvidarBusqueda(); await enrutar(); return;                 // atrás con algo escrito: borrarlo
  }
  if (reproductorAbierto()) return cerrarReproductor();
  if (estado.q && esDeBuscar(estado.rutaPintada) && !esDeBuscar()) olvidarBusqueda();      // se sale de Buscar hacia atrás: lo buscado ya no hace falta
  Toques.esperar();
  if (!estado.perfil && estado.perfilAntes) await abrirPerfil(estado.perfilAntes);        // «Cambiar de perfil» y Atrás: sigue el que estaba
  const s = history.state?.sitio;
  await enrutar();
  await volverAlSitio(s);
  if (conTeclado()) volverALoElegido(s);          // la tarjeta de la que se salió
  const { agenda, ...resto } = history.state || {};
  if (agenda) { history.replaceState(resto, ""); Agenda.abrir(agenda); }                    // se abrió un partido desde la agenda: otra vez en ella
});

// ---------------------------------------------------------------------
// Volver al mismo sitio
// ---------------------------------------------------------------------
/** Por dónde va la pantalla: altura (en el móvil se desplaza "#contenido"; en la tele, la
 *  página), lo desplazada que está cada fila horizontal y la temporada elegida en una ficha. */
function guardarSitio() {
  const c = $("#contenido");
  return { ruta: location.hash, y: scrollY, c: c ? c.scrollTop : 0,
    filas: [...document.querySelectorAll("#contenido .fila")].map(f => f.scrollLeft),
    temp: $("#temp")?.value || "", foco: conTeclado() ? senasDe() : null, cuantos: cuantosHay() };
}

/** Cuántos hay pintados en una lista que va a trozos (los canales, las películas, la guía). */
const cuantosHay = () => document.querySelectorAll("#rejilla .tarjeta, .guia-fila").length;

/** Vuelve al mismo sitio; si la pantalla se va pintando a trozos (secciones, guía), pinta
 *  lo que haga falta hasta llegar. */
async function volverAlSitio(s) {
  if (!s || (s.ruta && s.ruta !== location.hash)) return;
  if (s.filas?.some(x => x)) Resto.ya();
  const sel = $("#temp");
  if (s.temp && sel && sel.value !== s.temp && [...sel.options].some(o => o.value === s.temp)) {
    sel.value = s.temp; sel.dispatchEvent(new Event("change"));
  }
  const c = $("#contenido");
  const cabe = () => (c && s.c <= c.scrollHeight - c.clientHeight + 1) && s.y <= document.documentElement.scrollHeight - innerHeight + 1;
  while (!cabe() && traerMas());
  if (c) c.scrollTop = s.c;
  scrollTo(0, s.y);
  document.querySelectorAll("#contenido .fila").forEach((f, i) => { if (s.filas?.[i]) f.scrollLeft = s.filas[i]; });
}

/** Con el mando: lo que estaba elegido allí; si ya no está, lo que ha quedado en su sitio; y si no se sabe, lo último que se eligió en esa pantalla. */
function volverALoElegido(s) {
  if ($(".dialogo-capa") || reproductorAbierto()) return;
  const h = s && (!s.ruta || s.ruta === location.hash) ? s.foco : null;
  if (!h) return restaurarFoco(true);
  while (!porSenas(h) && cuantosHay() < s.cuantos && traerMas());
  const e = porSenas(h) || enSuSitio(h);
  if (e) seleccionar(e); else restaurarFoco(true);
}

/** Repinta la pantalla actual (datos nuevos, al volver del vídeo…) sin perder el sitio ni lo elegido. */
let repintando = null;
async function repintarSinMover(pintar = enrutar) {
  // Si llega otro repintado con uno a medias, vale el sitio del primero (el de ahora sería «arriba del todo»)
  const s = repintando?.ruta === location.hash ? repintando : { ...guardarSitio(), veces: 0, desde: performance.now() };
  repintando = s; s.veces++;
  try {
    await pintar();
    if (conTeclado() && ultimaFlecha > s.desde) return;                    // mientras tanto alguien se ha movido: donde haya ido
    await volverAlSitio(s);
    if (conTeclado() && s.foco) volverALoElegido(s);
  } finally { if (!--s.veces && repintando === s) repintando = null; }
}

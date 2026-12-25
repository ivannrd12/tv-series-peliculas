/* =============================================================================
   pantallas/navegacion.js — Moverse entre pantallas.

   · Cada pantalla tiene una ruta (#/inicio, #/s/Películas, #/ficha/<clave>…) y es
     una entrada del historial: el botón Atrás (mando de la tele o del móvil) vuelve
     exactamente a la anterior. Abrir un vídeo, una ventanita o buscar también es
     un "paso" del historial, así Atrás los cierra sin cambiar de pantalla.
   · Al irse de una pantalla se apunta por dónde iba (altura, filas, temporada) y al
     volver se deja igual: guardarSitio() / volverAlSitio().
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

/** Ir a otra pantalla. reemplazar: sin dejar la actual en el historial. */
function ir(ruta, { reemplazar = false } = {}) {
  ruta = ruta || "#/inicio";
  history.replaceState({ ...history.state, sitio: guardarSitio() }, "");     // para volver al mismo sitio
  if (reemplazar || mismaRuta(ruta)) history.replaceState({ app: 1 }, "", ruta);
  else history.pushState({ app: 1 }, "", ruta);
  return enrutar();
}

/**
 * La carátula que se pulsa «vuela» hasta la ficha: una copia crece desde su sitio hasta la imagen
 * de arriba y se funde con ella. Solo transform y opacity; en la tele no (allí, un fundido).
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
    const cartel = $(".ficha:not(.con-fondo) .f-poster"), d = (cartel || $(".f-escena"))?.getBoundingClientRect();
    if (!d || !copia.animate) return copia.remove();
    const k = d.width / a.width;
    copia.animate([{ transform: "none", opacity: 1 }, { opacity: cartel ? 1 : .85, offset: .6 }, { transform: `translate(${d.left - a.left}px, ${d.top - a.top}px) scale(${k})`, opacity: 0 }],
      { duration: 380, easing: "cubic-bezier(.3, .7, .2, 1)", fill: "forwards" }).onfinish = () => copia.remove();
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
  await enrutar();
  await volverAlSitio(history.state?.sitio);
  if (conTeclado()) {                             // volver a la tarjeta de la que se salió
    for (let i = 0; i < 20 && focoPorRuta[location.hash] && !elegidoEnRuta() && estado.items.length < estado.total && $("#rejilla"); i++)
      await cargarItems(false);
    restaurarFoco(true);
  }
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
    temp: $("#temp")?.value || "" };
}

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
  for (let i = 0; i < 25 && !cabe(); i++) {
    if ($("#rejilla") && estado.items.length < estado.total) await cargarItems(false);
    else if ($("#mas")?.textContent || $("#mas")?.childElementCount === 0) {      // guía: se pinta al asomar "#mas"
      if (c) c.scrollTop = c.scrollHeight; scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
    } else break;
  }
  if (c) c.scrollTop = s.c;
  scrollTo(0, s.y);
  document.querySelectorAll("#contenido .fila").forEach((f, i) => { if (s.filas?.[i]) f.scrollLeft = s.filas[i]; });
}

/** Repinta la pantalla actual (datos nuevos, al volver del vídeo…) sin perder el sitio. */
async function repintarSinMover(pintar = enrutar) {
  const s = guardarSitio();
  await pintar();
  await volverAlSitio(s);
}

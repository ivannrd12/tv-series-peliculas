/* =============================================================================
   pantallas/teclado.js — Manejar la app con el mando de la tele (o un teclado).

   Las flechas mueven una "selección" de botón en botón (como en Netflix): se busca
   el elemento más cercano en esa dirección (vecino). OK lo pulsa. Atrás es el del
   navegador (navegacion.js). Al volver a una pantalla se selecciona lo último
   elegido en ella (focoPorRuta / restaurarFoco).
   ============================================================================= */
const TECLAS_ATRAS = ["Escape", "GoBack", "BrowserBack", "Back"];

const DIRECCIONES = { ArrowUp: "arriba", ArrowDown: "abajo", ArrowLeft: "izq", ArrowRight: "der" };

const ENFOCABLES = "button, a[href], input, select, pre.diag, section[tabindex]";

/** Con las flechas no hacen falta: a la cartelera se le da la vuelta con ◀ ▶ y «Ver todo» está al final de cada fila. */
const SOLO_RATON = "#abrir-menu, .d-puntos button, .d-flecha, .ver-todo[data-ver], .ver-todo[data-filtro], .ver-todo[data-dias]";

const reproductorAbierto = () => !!$(".reproductor:not(.oculto)");

/** Elementos que se pueden seleccionar ahora mismo (visibles y de la capa de arriba). */
const seVe = e => {
  if (e.disabled || e.closest(".oculto") || e.type === "range") return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const seleccionables = (raiz = $(".dialogo-capa") || (reproductorAbierto() ? $(".reproductor") : app)) => [...raiz.querySelectorAll(ENFOCABLES)].filter(e => seVe(e) && !e.matches(SOLO_RATON));

/** Busca el elemento más cercano en una dirección (lo que hacen las teles). */
/** estricto (solo ◀ ▶): únicamente lo que está a la misma altura (se solapan en vertical). */
function vecino(actual, dir, lista, estricto = false) {
  const a = actual.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let mejor = null, puntos = Infinity;
  for (const e of lista) {
    if (e === actual || actual.contains(e)) continue;
    const r = e.getBoundingClientRect();
    if (estricto && Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) <= 4) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let lejos, lado;
    // En horizontal, "de lado" = cuánto NO se solapan en altura (0 si están a la misma altura,
    // aunque uno sea más alto que el otro)
    const solapeV = Math.max(0, Math.max(r.top - a.bottom, a.top - r.bottom));
    if (dir === "der")   { if (x <= ax + 2) continue; lejos = Math.max(0, r.left - a.right); lado = solapeV; }
    if (dir === "izq")   { if (x >= ax - 2) continue; lejos = Math.max(0, a.left - r.right); lado = solapeV; }
    if (dir === "abajo") { if (y <= ay + 2) continue; lejos = Math.max(0, r.top - a.bottom); lado = Math.abs(x - ax); }
    if (dir === "arriba"){ if (y >= ay - 2) continue; lejos = Math.max(0, a.top - r.bottom); lado = Math.abs(x - ax); }
    // En horizontal se prefiere quedarse en la misma fila; en vertical, en la misma columna
    const p = lejos + lado * (dir === "der" || dir === "izq" ? 4 : 1.5);
    if (p < puntos) { puntos = p; mejor = e; }
  }
  return mejor;
}

/** La pantalla, de arriba abajo: la cabecera con sus pestañas, la cartelera y lo demás. Y a la izquierda, el menú. */
const ZONA = { menu: 0, techo: 1, cartel: 2, cuerpo: 3 };
const zonaDe = e => e.closest(".dialogo-capa") ? ZONA.cuerpo : e.closest(".lateral") ? ZONA.menu : e.closest(".techo") ? ZONA.techo : e.closest("#destacado") ? ZONA.cartel : ZONA.cuerpo;
/** ▲ ▼ cuando en su zona ya no queda nada: la de encima o la de debajo. */
function otraZona(zona, abajo, desde, lista) {
  const r = desde.getBoundingClientRect(), x = r.left + r.width / 2, cerca = l => l.sort((p, q) => Math.abs(centro(p) - x) - Math.abs(centro(q) - x))[0];
  const centro = e => { const c = e.getBoundingClientRect(); return c.left + c.width / 2; };
  for (let z = zona + (abajo ? 1 : -1); z >= ZONA.techo && z <= ZONA.cuerpo; z += abajo ? 1 : -1) {
    const suyos = lista.filter(e => zonaDe(e) === z);
    if (!suyos.length) continue;
    if (z === ZONA.cartel) return suyos.find(e => e.matches(".principal")) || suyos[0];
    if (z === ZONA.techo) return suyos.find(e => e.matches(".sub-pestanas .activo")) || cerca(suyos);
    const arriba = suyos[0].getBoundingClientRect();                       // la primera línea de lo de debajo
    return cerca(suyos.filter(e => { const c = e.getBoundingClientRect(); return Math.min(c.bottom, arriba.bottom) - Math.max(c.top, arriba.top) > 4; }));
  }
  return null;
}

function seleccionar(e) {
  if (!e) return;
  e.focus({ preventScroll: true });
  Lateral.mirar();
  if (e.closest(".lateral")) return;               // (puede estar aún entrando desde fuera: mover la página lo descolocaría todo)
  e.scrollIntoView({ block: "nearest", inline: "nearest" });
  // En la tele la página entera se desplaza: al llegar al primer o al último elemento,
  // llevarla del todo arriba / abajo (si no, se quedan títulos o filas a medio ver)
  // (en el ordenador, lo mismo con la zona de contenido, que es la que se desplaza)
  if (conTeclado() && !e.closest(".dialogo-capa, .reproductor")) {
    const lista = [...app.querySelectorAll(ENFOCABLES)].filter(x => x.closest("#contenido") && !x.matches(SOLO_RATON)), c = modoTele() ? window : $("#contenido");
    if (lista.find(seVe) === e) c.scrollTo({ top: 0 });
    else if (lista.reverse().find(seVe) === e) c.scrollTo({ top: 1e7 });
  }
}

/** Lo último que se eligió en la pantalla actual (si sigue en ella). */
function elegidoEnRuta() {
  const c = focoPorRuta[location.hash], buscar = () => [...app.querySelectorAll("[data-clave],[data-c]")].find(e => (e.dataset.clave || e.dataset.c) === c && e.matches(ENFOCABLES));       // (la portada también lleva la clave de lo que enseña, y no se puede elegir)
  if (!c) return null;
  return buscar() || (Resto.la(c) ? buscar() : null);
}

/** Qué se selecciona al llegar a una pantalla: lo último que se eligió en ella, o lo principal. */
const focoPorRuta = {};

document.addEventListener("focusin", e => {
  const c = e.target.dataset?.clave || e.target.dataset?.c;
  if (c && !e.target.closest(".dialogo-capa")) focoPorRuta[location.hash] = c;
  Lateral.mirar();
});

/** forzar: al volver atrás, ir a lo que se eligió en esa pantalla aunque haya algo seleccionado arriba. */
function restaurarFoco(forzar = false) {
  const ya = document.activeElement;
  const valido = ya && ya !== document.body && document.contains(ya) && seVe(ya);
  if (reproductorAbierto() || $(".dialogo-capa") || (valido && !forzar)) return;
  // El primero que se deje: si uno no se puede elegir (está escondido, lo tapa algo…) y no se mirara, las flechas se quedarían mudas
  const probar = e => { if (e) seleccionar(e); return !!e && document.activeElement === e; };
  if (probar(elegidoEnRuta())) return;
  for (const s of ["#play", "#destacado .principal", ".t-teclas button", "#guia-filas .guia-tarjeta", "#contenido :is(.tarjeta, .partido, .fp-botones .boton, .resultado, .acceso, .aj-fila)",
    "#contenido .vacio .boton", ".perfil", "#contenido .chip.activo", "#sub .activo"]) if (probar($(s))) return;
  const l = seleccionables();
  probar(l.find(e => e.matches("[data-s].activo"))) || probar(l.find(e => e.closest("#contenido") && !e.matches("input"))) || l.some(probar);
}

document.addEventListener("keydown", e => {
  if (reproductorAbierto()) return;                // el reproductor tiene sus propias teclas
  const dir = DIRECCIONES[e.key], ya = document.activeElement;
  const escribiendo = ya && ya.tagName === "INPUT" && !ya.readOnly;
  if (dir) {
    if (escribiendo && (dir === "izq" || dir === "der")) return;  // mover el cursor del texto
    e.preventDefault();
    if (!modoTele()) document.documentElement.classList.add("teclado");
    Resto.ya();
    // Dentro de una fila, ◀ ▶ solo miran esa fila: mantener la tecla pulsada va fluido hasta en la caja más lenta
    const suya = (dir === "izq" || dir === "der") && ya?.closest(".fila, .guia-fila");
    if (suya && !$(".dialogo-capa") && seVe(ya)) { const d = vecino(ya, dir, seleccionables(suya)); if (d) return seleccionar(d); }
    const lista = seleccionables();
    if (!ya || ya === document.body || !lista.includes(ya)) return dir === "izq" && !$(".dialogo-capa") && $(".lateral") ? Lateral.entrar() : restaurarFoco();
    if (escribiendo) ya.readOnly = true;
    if (dir === "izq" && ya.closest(".lateral")) return;        // el menú ya está a la izquierda del todo
    // Diagnóstico y clasificaciones largas: ▲ ▼ las desplazan; al llegar al principio o al final, se sale
    const caja = ya.matches("pre.diag") ? ya : ya.matches("section") ? ya.querySelector(".fp-tabla-caja") : null;
    if (caja && (dir === "arriba" || dir === "abajo")) {
      const antes = caja.scrollTop;
      caja.scrollTop += dir === "abajo" ? 240 : -240;
      if (caja.scrollTop !== antes) return;
    }
    // Un bloque más alto que la pantalla: primero se recorre entero
    if (ya.matches("section") && (dir === "arriba" || dir === "abajo")) {
      const r = ya.getBoundingClientRect(), z = modoTele() ? document.scrollingElement : $("#contenido"), fin = modoTele() ? innerHeight : z.getBoundingClientRect().bottom;
      const ini = modoTele() ? 0 : z.getBoundingClientRect().top, antes = z.scrollTop;
      if (dir === "abajo" && r.bottom > fin + 8) z.scrollTop += Math.min(260, r.bottom - fin + 8);
      if (dir === "arriba" && r.top < ini - 8) z.scrollTop -= Math.min(260, ini - r.top + 8);
      if (z.scrollTop !== antes) return;
    }
    const horizontal = dir === "izq" || dir === "der", zona = zonaDe(ya), enDialogo = !!$(".dialogo-capa");
    // Del menú lateral al contenido: a lo último elegido en esta pantalla (o lo de al lado)
    if (dir === "der" && zona === ZONA.menu) {
      const fuera = lista.filter(e => zonaDe(e) !== ZONA.menu);
      return seleccionar(elegidoEnRuta() || vecino(ya, dir, fuera, true) || fuera.find(e => e.closest("#contenido")) || fuera[0]);
    }
    // Lo que está a la misma altura (◀ ▶) o en la misma columna (▲ ▼), siempre dentro de su zona: la cartelera y la cabecera
    // se quedan quietas mientras las filas pasan por debajo, y comparar sus posiciones llevaba a sitios sin sentido
    const suyos = lista.filter(e => zonaDe(e) === zona);
    const fila = ya.closest(".fila, .guia-fila");
    let destino = (fila && horizontal && vecino(ya, dir, suyos.filter(e => fila.contains(e)))) || vecino(ya, dir, suyos, horizontal);
    // Buscar en la tele: del teclado en pantalla se pasa a los resultados con ▶ y se vuelve con ◀, estén a la altura que estén
    if (dir === "der" && !destino && ya.closest(".teclado-tele")) destino = lista.find(e => e.matches(".b-res :is(.tarjeta, .partido, .resultado, .chip-equipo, .tema, .reciente)") && e.getBoundingClientRect().bottom > 60);
    if (dir === "izq" && ya.closest(".b-res") && (!destino || destino.closest(".teclado-tele"))) destino = $(".t-teclas .ultima") || $(".t-teclas button:nth-child(6)") || destino;
    if (!destino && !enDialogo) {
      // La cartelera: ▶ en su último botón pasa a la siguiente. ◀, cuando ya no hay nada a la izquierda, lleva SIEMPRE al menú
      if (dir === "der" && zona === ZONA.cartel) return Destacado.conFlechas();
      if (dir === "izq") return Lateral.entrar();
      else if (!horizontal && zona !== ZONA.menu) destino = otraZona(zona, dir === "abajo", ya, lista);
    }
    if (destino) seleccionar(destino);
    return;
  }
  if (e.key === "Enter" && conTeclado()) {
    if (ya?.tagName === "SELECT") { e.preventDefault(); abrirDesplegable(ya); }
    else if (ya?.id === "q" && ya.readOnly) {       // el buscador solo saca el teclado al pulsar OK
      e.preventDefault(); ya.blur(); ya.dataset.abrir = "1"; ya.readOnly = false; ya.focus();
    }
    return;
  }
  // Atrás con un teclado (en la tele lo hace el propio botón Atrás del mando)
  if ((TECLAS_ATRAS.includes(e.key) || (e.key === "Backspace" && !escribiendo)) && !ES_TELE) {
    e.preventDefault();
    if (escribiendo && !$(".dialogo-capa")) {                    // en el buscador: borra lo escrito y sale de él
      if (ya.value && ya.id === "q") { ya.value = ""; ya.dispatchEvent(new Event("input")); }
      if (conTeclado()) ya.readOnly = true;
      ya.blur();
      return;
    }
    if ($(".dialogo-capa")) return void cerrarDialogo();
    if (["", "#/inicio"].includes(location.hash) && !estado.q) return;      // ya se está en Inicio
    reproductorAbierto() ? cerrarReproductor() : history.back();
    return;
  }
  // Con teclado de verdad: "/" o Ctrl+F, a buscar
  if (!ES_TELE && estado.perfil && $(".marco") && !$(".dialogo-capa") && ((e.key === "/" && !escribiendo) || (e.key.toLowerCase() === "f" && e.ctrlKey))) {
    e.preventDefault();
    if (estado.seccion !== "Buscar") ir("#/buscar");
    const q = $("#q"); q.dataset.abrir = "1"; q.readOnly = false; q.focus(); q.select();
  }
});

// En la tele, pasar por el buscador no debe sacar el teclado: solo al pulsar OK en él
document.addEventListener("focusin", e => {
  if (e.target.id !== "q" || !conTeclado()) return;
  if (e.target.dataset.abrir) delete e.target.dataset.abrir; else e.target.readOnly = true;
});

document.addEventListener("focusout", e => { if (e.target.id === "q" && conTeclado()) e.target.readOnly = true; });

// Ordenador: al mover el ratón se deja el manejo con flechas (fuera el marco de "seleccionado")
let ratonEn = null;
document.addEventListener("mousemove", e => {
  if (!document.documentElement.classList.contains("teclado")) return;
  if (ratonEn && Math.hypot(e.clientX - ratonEn[0], e.clientY - ratonEn[1]) > 12) {
    document.documentElement.classList.remove("teclado"); ratonEn = null;
    const q = $("#q"); if (q) q.readOnly = false;
  } else ratonEn ||= [e.clientX, e.clientY];
});
document.addEventListener("keydown", () => { ratonEn = null; }, true);
// El botón «atrás» del ratón
document.addEventListener("mouseup", e => { if (e.button === 3) { e.preventDefault(); if ($(".dialogo-capa")) cerrarDialogo(); else if (!["", "#/inicio"].includes(location.hash) || estado.q) history.back(); } });

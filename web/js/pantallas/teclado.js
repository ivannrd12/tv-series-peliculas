/* =============================================================================
   pantallas/teclado.js — Manejar la app con el mando de la tele (o un teclado).

   Las flechas mueven una "selección" de botón en botón (como en Netflix):
     ▲ ▼  la línea siguiente, sin saltarse ninguna, y en ella lo que quede en la misma vertical (otraLinea)
     ◀ ▶  lo de al lado, a la misma altura (vecino)
   OK lo pulsa. Atrás es el del navegador (navegacion.js). Las listas que se pintan a trozos se
   alargan al llegar al final (traerMas). Al volver a una pantalla, o si se repinta sola, se
   selecciona lo que estaba elegido (senasDe / porSenas; focoPorRuta / restaurarFoco).
   Que se llega a todo y se sale de todo lo comprueba pruebas/pruebas_mando.py.
   ============================================================================= */
const TECLAS_ATRAS = ["Escape", "GoBack", "BrowserBack", "Back"];

const DIRECCIONES = { ArrowUp: "arriba", ArrowDown: "abajo", ArrowLeft: "izq", ArrowRight: "der" };

const ENFOCABLES = "button, a[href], input, textarea, select, pre.diag, section[tabindex]";

/** Con las flechas no hacen falta: a la cartelera se le da la vuelta con ◀ ▶ y «Ver todo» está al final de cada fila. */
const SOLO_RATON = "#abrir-menu, .d-puntos button, .d-flecha, .ver-todo[data-ver], .ver-todo[data-filtro], .ver-todo[data-dias]";

const reproductorAbierto = () => !!$(".reproductor:not(.oculto)");

const seVe = e => {
  if (e.disabled || e.closest(".oculto") || e.type === "range") return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
/** Dónde se mueve la selección: en lo que esté encima de todo. */
const raizFoco = () => $(".dialogo-capa") || (reproductorAbierto() ? $(".reproductor") : document.activeElement?.closest(".aviso-dentro") || app);
const elegible = e => e.matches(ENFOCABLES) && seVe(e) && !e.matches(SOLO_RATON);
/** Las que pueden tener miles de cosas: de ellas solo se mira lo que queda cerca (así una pulsación tarda lo mismo con 40 canales que con 3.000). */
const LARGAS = ".rejilla, .guia2, .guia-resultados, .lista-equipos";

/** Elementos que se pueden seleccionar ahora mismo (visibles y de la capa de arriba). cerca: en las listas largas, solo los de alrededor de ese. */
function seleccionables(raiz = raizFoco(), cerca = null) {
  const largas = cerca ? [...raiz.querySelectorAll(LARGAS)].filter(l => l.childElementCount > 60) : [];
  if (!largas.length) return [...raiz.querySelectorAll(ENFOCABLES)].filter(elegible);
  const res = [], a = cerca.getBoundingClientRect(), mete = e => { if (e.matches(ENFOCABLES)) res.push(e); else res.push(...e.querySelectorAll(ENFOCABLES)); };
  (function entra(e) {
    if (largas.includes(e)) return trozoCerca(e.children, a).forEach(mete);
    if (!largas.some(l => e.contains(l))) return mete(e);
    for (const h of e.children) entra(h);
  })(raiz);
  return res.filter(elegible);
}
/** De una lista larga (sus hijos van de arriba abajo): los que están a menos de una pantalla, y siempre los primeros y los últimos. */
function trozoCerca(hijos, a) {
  const n = hijos.length, primero = pasa => { let i = 0, j = n; while (i < j) { const m = (i + j) >> 1; if (pasa(hijos[m].getBoundingClientRect())) j = m; else i = m + 1; } return i; };
  const de = primero(r => r.bottom > a.top - innerHeight), hasta = primero(r => r.top > a.bottom + innerHeight), res = new Set();
  for (let i = 0; i < Math.min(12, n); i++) res.add(hijos[i]);
  for (let i = de; i < hasta; i++) res.add(hijos[i]);
  for (let i = Math.max(0, n - 12); i < n; i++) res.add(hijos[i]);
  return [...res];
}

/** ◀ ▶: lo más cercano a ese lado. estricto: únicamente lo que está a la misma altura (se solapan en vertical). */
function vecino(actual, dir, lista, estricto = false) {
  const a = actual.getBoundingClientRect(), ax = a.left + a.width / 2;
  let mejor = null, puntos = Infinity;
  for (const e of lista) {
    if (e === actual || actual.contains(e)) continue;
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2;
    if (dir === "der" ? x <= ax + 2 : x >= ax - 2) continue;
    if (estricto && Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top) <= 4) continue;
    // "de lado" = cuánto NO se solapan en altura (0 si están a la misma altura, aunque uno sea más alto que el otro)
    const p = Math.max(0, dir === "der" ? r.left - a.right : a.left - r.right) + 4 * Math.max(0, r.top - a.bottom, a.top - r.bottom);
    if (p < puntos) { puntos = p; mejor = e; }
  }
  return mejor;
}

/** Por qué vertical se va: subiendo y bajando se recuerda la de partida, aunque por el camino haya filas cortas o botones anchos. */
let rumbo = { e: null, x: 0 };
const verticalDe = e => { if (rumbo.e === e) return rumbo.x; const r = e.getBoundingClientRect(); return r.width > innerWidth * .6 ? r.left + 120 : r.left + r.width / 2; };
/** De los que están en una línea, el que cae en esa vertical (o el que menos se aparta). */
function enVertical(linea, x) {
  let mejor = null, puntos = Infinity;
  for (const e of linea) {
    const r = e.getBoundingClientRect(), p = Math.max(0, r.left - x, x - r.right) + Math.abs(r.left + r.width / 2 - x) / 1e4;
    if (p < puntos) { puntos = p; mejor = e; }
  }
  return mejor;
}
/** ¿Van uno al lado del otro (dos columnas)? Se mira en lo que los contiene a los dos: ▲ ▼ no saltan de una columna a otra. */
function alLado(a, b) {
  let p = a.parentElement;
  while (p && !p.contains(b)) p = p.parentElement;
  const hijo = e => { while (e.parentElement !== p) e = e.parentElement; return e.getBoundingClientRect(); };
  if (!p) return false;
  const x = hijo(a), y = hijo(b);
  return Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4 && (x.right <= y.left + 4 || y.right <= x.left + 4);
}
/**
 * ▲ ▼: la línea de encima o la de debajo y, en ella, lo que quede en la misma vertical. Antes se puntuaba todo por distancia,
 * y una fila corta o un botón ancho (tus equipos, «Elige tus equipos») se saltaba si lo de más abajo caía más recto.
 */
function otraLinea(ya, abajo, lista) {
  const a = ya.getBoundingClientRect(), cajas = [];
  for (const e of lista) {
    if (e === ya || ya.contains(e) || e.contains(ya)) continue;
    const r = e.getBoundingClientRect(), lejos = abajo ? r.top - a.bottom : a.top - r.bottom;
    if (lejos > -8 && (abajo ? r.bottom > a.bottom + 2 : r.top < a.top - 2)) cajas.push({ e, r, lejos });
  }
  cajas.sort((p, q) => p.lejos - q.lejos);
  const i = cajas.findIndex(c => !alLado(ya, c.e));
  if (i < 0) return null;
  const l = cajas[i].r;                                    // la más cercana marca la línea: lo que está a su altura es la misma
  return enVertical(cajas.slice(i).filter(c => Math.min(c.r.bottom, l.bottom) - Math.max(c.r.top, l.top) > 4 && !alLado(ya, c.e)).map(c => c.e), verticalDe(ya));
}

/** La lista que se desplaza por dentro de una ventanita y que tiene dentro a e (null si no está en ninguna). */
function cajaQueSeMueve(e) {
  for (let p = e.parentElement; p && !p.matches(".dialogo, .dialogo-capa"); p = p.parentElement) if (p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}
/**
 * En una ventanita, lo que ha quedado escondido en su lista «está» en el mismo sitio que lo de debajo de ella (los avatares de más abajo y los colores).
 * Desde dentro, primero lo suyo; desde fuera, solo lo que se ve.
 */
function enVentanita(ya, lista, busca) {
  const caja = cajaQueSeMueve(ya), cajas = new Map(), deQuien = e => { const p = e.parentElement; if (!cajas.has(p)) cajas.set(p, cajaQueSeMueve(e)); return cajas.get(p); };
  if (caja) return busca(lista.filter(e => caja.contains(e))) || busca(lista.filter(e => !caja.contains(e)));
  return busca(lista.filter(e => { const c = deQuien(e); if (!c) return true; const r = e.getBoundingClientRect(), v = c.getBoundingClientRect(); return Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top) > 4; }));
}

/** Las listas que se pintan a trozos (los canales, las películas, la guía): el siguiente, ya. true si había más.
 *  Lo normal es que se alarguen solas al acercarse al final (estado.vigia), pero con ▼ sostenido en una tele lenta se llega antes. */
function traerMas() {
  if ($("#rejilla")) { const n = estado.items.length; if (n < estado.total) cargarItems(false); return estado.items.length > n; }
  return !!estado.pintarMas?.();
}

/** La pantalla, de arriba abajo: la cabecera con sus pestañas, la cartelera y lo demás. Y a la izquierda, el menú. */
const ZONA = { menu: 0, techo: 1, cartel: 2, cuerpo: 3 };
const zonaDe = e => e.closest(".dialogo-capa") ? ZONA.cuerpo : e.closest(".lateral") ? ZONA.menu : e.closest(".techo") ? ZONA.techo : e.closest("#destacado") ? ZONA.cartel : ZONA.cuerpo;
/** ▲ ▼ cuando en su zona ya no queda nada: la de encima o la de debajo. */
function otraZona(zona, abajo, desde, lista) {
  const x = verticalDe(desde);
  for (let z = zona + (abajo ? 1 : -1); z >= ZONA.techo && z <= ZONA.cuerpo; z += abajo ? 1 : -1) {
    const suyos = lista.filter(e => zonaDe(e) === z);
    if (!suyos.length) continue;
    if (z === ZONA.cartel) return suyos.find(e => e.matches(".principal")) || suyos[0];
    if (z === ZONA.techo) {                                               // lo que quede justo encima, si son los filtros; si no, las pestañas
      const filtros = suyos.filter(e => e.closest(".filtros"));
      if (filtros.length && x > filtros[0].getBoundingClientRect().left - 20) return enVertical(filtros, x);
      return suyos.find(e => e.matches(".sub-pestanas .activo")) || enVertical(suyos, x);
    }
    const arriba = suyos[0].getBoundingClientRect();                       // la primera línea de lo de debajo
    return enVertical(suyos.filter(e => { const c = e.getBoundingClientRect(); return Math.min(c.bottom, arriba.bottom) - Math.max(c.top, arriba.top) > 4; }), x);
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
  if (conTeclado() && e.closest("#contenido")) {
    const c = modoTele() ? window : $("#contenido");
    const alBorde = esExtremo(e, "previousElementSibling") ? 0 : esExtremo(e, "nextElementSibling") ? 1e7 : -1;
    if (alBorde < 0) return;
    c.scrollTo({ top: alBorde });
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: "nearest", inline: "nearest" });        // (lo primero puede estar muy abajo, con cosas encima que no se eligen)
  }
}
/** ¿Es lo primero (o lo último) que se puede elegir de la pantalla? Se mira lo que tiene antes (o después), no la lista entera. */
function esExtremo(e, lado) {
  for (let x = e; x && x.id !== "contenido"; x = x.parentElement)
    for (let h = x[lado]; h; h = h[lado]) if (h.matches(ENFOCABLES) ? elegible(h) : [...h.querySelectorAll(ENFOCABLES)].some(elegible)) return false;
  return true;
}

/** Lo último que se eligió en la pantalla actual (si sigue en ella). */
function elegidoEnRuta() {
  const c = focoPorRuta[location.hash], buscar = () => [...app.querySelectorAll("[data-clave],[data-c]")].find(e => (e.dataset.clave || e.dataset.c) === c && e.matches(ENFOCABLES));       // (la portada también lleva la clave de lo que enseña, y no se puede elegir)
  if (!c) return null;
  return buscar() || (Resto.la(c) ? buscar() : null);
}

/** Las señas de lo elegido, para encontrarlo cuando la pantalla se pinte otra vez: sus datos y, si hay varios con los mismos (una peli en dos filas), cuál es. */
function senasDe(e = document.activeElement) {
  const c = $("#contenido");
  if (!c || !e || e === c || !c.contains(e)) return null;
  const d = Object.entries(e.dataset), una = ([k, v]) => `[data-${k.replace(/[A-Z]/g, m => "-" + m.toLowerCase())}="${CSS.escape(v)}"]`, r = e.getBoundingClientRect();
  const s = e.dataset.clave ? una(["clave", e.dataset.clave]) : e.id ? "#" + CSS.escape(e.id) : d.length ? d.map(una).join("") : e.tagName.toLowerCase() + [...e.classList].map(k => "." + CSS.escape(k)).join("");
  return { s, n: [...c.querySelectorAll(s)].filter(elegible).indexOf(e), x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function porSenas(h) {
  const buscar = () => [...$("#contenido").querySelectorAll(h.s)].filter(elegible);
  let l = buscar();
  if (Resto.cola.length && (h.n || !l[0])) { Resto.ya(); l = buscar(); }        // (si está en varias filas, con todas pintadas: si no, se confunde de fila)
  return l[h.n] || l.at(-1) || null;
}
/** Ya no está (ha acabado el partido, se ha quitado de la lista…): lo que ha quedado en su sitio. */
function enSuSitio(h) {
  let mejor = null, puntos = Infinity;
  for (const e of seleccionables()) {
    if (!e.closest("#contenido")) continue;
    const r = e.getBoundingClientRect(), p = Math.max(0, r.left - h.x, h.x - r.right) + 2 * Math.max(0, r.top - h.y, h.y - r.bottom);
    if (p < puntos) { puntos = p; mejor = e; }
  }
  return mejor;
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
  const ya = document.activeElement, raiz = raizFoco(), vale = ya && raiz.contains(ya) && elegible(ya);
  if (reproductorAbierto() || (vale && (!forzar || raiz !== app))) return;
  // El primero que se deje: si uno no se puede elegir (está escondido, lo tapa algo…) y no se mirara, las flechas se quedarían mudas
  const probar = e => { if (!e || !elegible(e)) return false; seleccionar(e); return document.activeElement === e; };
  if (raiz !== app) return void (probar(raiz.querySelector(".activa, .activo, .elegido")) || seleccionables(raiz).some(probar));      // una ventanita que se ha repintado por dentro
  const ruta = location.hash, c = focoPorRuta[ruta];
  if (probar(elegidoEnRuta())) return;
  const l = seleccionables(), cuerpo = l.filter(e => e.closest("#contenido"));
  for (const s of ["#play", "#destacado .principal", ".t-teclas button", "#guia-filas .guia-tarjeta", "#contenido :is(.tarjeta, .partido, .fp-botones .boton, .resultado, .acceso, .aj-fila)",
    "#contenido .vacio .boton", "#canal-ver", ".perfil", "#contenido .chip.activo"]) if (probar($(s))) break;
  if (!elegible(document.activeElement) || !raiz.contains(document.activeElement))      // (si en la pantalla no hay nada, la pestaña o el menú: nunca nada)
    cuerpo.find(e => !e.matches("input") && probar(e)) || probar($("#sub .activo")) || probar(l.find(e => e.matches("[data-s].activo"))) || l.some(probar);
  if (c) focoPorRuta[ruta] = c;                      // aún no está (la lista se pinta a trozos): que no se olvide por haber elegido otra cosa mientras tanto
}

/** ¿Queda texto hacia ese lado? (si no, la flecha sale del campo) */
const enMedioDelTexto = (t, dir) => ["izq", "der"].includes(dir) || (dir === "arriba" ? t.value.slice(0, t.selectionStart).includes("\n") || t.selectionStart > 0 : t.selectionEnd < t.value.length);

let pintada = true, ultimaFlecha = 0;                // ¿se ha visto ya el último paso?, y cuándo se dio: si alguien se mueve mientras algo se repinta, manda la persona

document.addEventListener("keydown", e => {
  if (reproductorAbierto()) return;                // el reproductor tiene sus propias teclas
  const dir = DIRECCIONES[e.key], ya = document.activeElement;
  const escribiendo = ya && (ya.tagName === "INPUT" && !ya.readOnly || ya.tagName === "TEXTAREA");
  if (dir) {
    if (ya?.tagName === "TEXTAREA" && enMedioDelTexto(ya, dir)) return;      // dentro de un texto de varias líneas, las flechas son del texto hasta el principio o el final
    if (escribiendo && (dir === "izq" || dir === "der")) return;  // mover el cursor del texto
    e.preventDefault();
    if (!modoTele()) document.documentElement.classList.add("teclado");
    // Con la tecla sostenida, un paso por imagen pintada: en una tele lenta se juntaban, la pantalla se quedaba quieta y al soltar seguía sola
    if (e.repeat && !pintada && performance.now() - ultimaFlecha < 300) return;
    pintada = false; requestAnimationFrame(() => { pintada = true; });
    ultimaFlecha = performance.now();
    Resto.ya();
    // Dentro de una fila, ◀ ▶ solo miran esa fila: mantener la tecla pulsada va fluido hasta en la caja más lenta
    const suya = (dir === "izq" || dir === "der") && ya?.closest(".fila, .guia-fila");
    if (suya && !$(".dialogo-capa") && seVe(ya)) { const d = vecino(ya, dir, seleccionables(suya)); if (d) { rumbo = { e: null }; return seleccionar(d); } }
    let lista = ya && ya !== document.body ? seleccionables(raizFoco(), ya) : [];
    if (!lista.includes(ya)) return dir === "izq" && !$(".dialogo-capa") && $(".lateral") ? Lateral.entrar() : restaurarFoco();
    if (escribiendo && (modoTele() || ya.id === "q")) ya.readOnly = true;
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
    const horizontal = dir === "izq" || dir === "der", abajo = dir === "abajo", zona = zonaDe(ya), enDialogo = !!$(".dialogo-capa"), x = verticalDe(ya);
    // Del menú lateral al contenido: a lo último elegido en esta pantalla (o lo de al lado)
    if (dir === "der" && zona === ZONA.menu) {
      const fuera = lista.filter(e => zonaDe(e) !== ZONA.menu);
      return seleccionar(elegidoEnRuta() || vecino(ya, dir, fuera, true) || fuera.find(e => e.closest("#contenido")) || fuera[0]);
    }
    // Lo que está a la misma altura (◀ ▶) o en la misma columna (▲ ▼), siempre dentro de su zona: la cartelera y la cabecera
    // se quedan quietas mientras las filas pasan por debajo, y comparar sus posiciones llevaba a sitios sin sentido
    // (y en Buscar, dentro de su columna: el teclado o los resultados)
    const columna = ya.closest(".teclado-tele, .b-res"), suyos = () => lista.filter(e => zonaDe(e) === zona && (!columna || columna.contains(e))), fila = ya.closest(".fila, .guia-fila");
    const busca = l => horizontal ? vecino(ya, dir, l, true) : otraLinea(ya, abajo, l);
    let destino = horizontal ? (fila && vecino(ya, dir, suyos().filter(e => fila.contains(e)))) : null;
    destino ||= enDialogo ? enVentanita(ya, suyos(), busca) : busca(suyos());
    // Al final de una lista que se pinta a trozos: el siguiente, sin esperar (con ▼ sostenido se llegaba al final y ahí se quedaba)
    if (!destino && abajo && !enDialogo && ya.closest("#contenido") && traerMas()) { lista = seleccionables(raizFoco(), ya); destino = otraLinea(ya, true, suyos()); }
    // Buscar en la tele: del teclado en pantalla se pasa a los resultados con ▶ y se vuelve con ◀, estén a la altura que estén
    if (dir === "der" && !destino && ya.closest(".teclado-tele")) destino = lista.find(e => e.matches(".b-res :is(.tarjeta, .partido, .resultado, .chip-equipo, .tema, .reciente)") && e.getBoundingClientRect().bottom > 60);
    if (dir === "izq" && !destino && ya.closest(".b-res")) destino = $(".t-teclas .ultima") || $(".t-teclas button:nth-child(6)");
    if (!destino && !enDialogo) {
      // La cartelera: ▶ en su último botón pasa a la siguiente. ◀, cuando ya no hay nada a la izquierda, lleva SIEMPRE al menú
      if (dir === "der" && zona === ZONA.cartel) return Destacado.conFlechas();
      if (dir === "izq" && $(".lateral")) return Lateral.entrar();
      if (ya.closest(".aviso-dentro")) { ya.blur(); return restaurarFoco(); }      // de la tarjeta del aviso se vuelve a la pantalla
      if (!horizontal && zona !== ZONA.menu) destino = otraZona(zona, abajo, ya, lista);
    }
    // La ficha de un partido o de un equipo, en columnas: al acabar una, sigue por la otra si llega más abajo
    if (!destino && abajo && ya.matches("section")) { const fin = ya.getBoundingClientRect().bottom + 8, alto = e => e.getBoundingClientRect().top; destino = suyos().filter(e => e.matches("section") && e.getBoundingClientRect().bottom > fin).sort((p, q) => alto(p) - alto(q))[0]; }
    // Sin menú (la primera vez, los perfiles) no hay zonas: a la otra columna, aunque no esté a la misma altura; y al acabar una, sigue por la otra
    if (!destino && !enDialogo && !$(".lateral")) destino = horizontal ? vecino(ya, dir, lista) : lista[lista.indexOf(ya) + (abajo ? 1 : -1)];
    if (!destino) return;
    if (modoTele() && destino.matches("input")) destino.readOnly = true;          // pasar por un campo no saca el teclado: solo OK
    seleccionar(destino);
    rumbo = horizontal ? { e: null } : { e: destino, x };
    return;
  }
  if (e.key === "Enter" && conTeclado()) {
    if (ya?.tagName === "SELECT") { e.preventDefault(); abrirDesplegable(ya); }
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
    if (!hayDondeVolver()) return;                                  // ya se está en Inicio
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

// En la tele, pasar por el buscador o por cualquier campo no saca el teclado: solo al pulsar OK en él (antes que nadie: en un campo, OK también es «aceptar»)
document.addEventListener("keydown", e => {
  const ya = document.activeElement;
  if (e.key !== "Enter" || !conTeclado() || reproductorAbierto() || ya?.tagName !== "INPUT" || !ya.readOnly) return;
  e.preventDefault(); e.stopPropagation();
  ya.blur(); ya.dataset.abrir = "1"; ya.readOnly = false; ya.focus(); delete ya.dataset.abrir;
}, true);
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
/** Con Atrás (teclado o ratón): en Inicio no hay nada detrás; en los perfiles, solo si se venía de «Cambiar de perfil». */
const hayDondeVolver = () => !["", "#/inicio"].includes(location.hash) || !!estado.q || (!estado.perfil && !!estado.perfilAntes);
// El botón «atrás» del ratón
document.addEventListener("mouseup", e => { if (e.button === 3) { e.preventDefault(); if ($(".dialogo-capa")) cerrarDialogo(); else if (hayDondeVolver()) history.back(); } });

/**
 * El teclado en pantalla del iPhone no encoge la página: la tapa. Aquí se mide lo que ocupa (--teclado, en estilo.css) para que las
 * ventanitas se queden encima y lo que se escribe esté siempre a la vista. (En Android ya la encoge el sistema: no hace nada.)
 */
if (window.visualViewport && !ES_TELE) {
  let antes = 0;
  const medir = () => {
    const v = visualViewport, tapa = v.scale > 1.05 ? 0 : Math.round(Math.max(0, innerHeight - v.height)), si = tapa > 120, h = document.documentElement;
    if (Math.abs(tapa - antes) < 2) return;
    antes = tapa;
    h.style.setProperty("--teclado", si ? tapa + "px" : "0px"); h.classList.toggle("con-teclado", si);
    if (scrollY || v.offsetTop) scrollTo(0, 0);                       // (iOS sube la página entera y a veces la deja así)
    const e = document.activeElement;
    if (si && e?.matches("input, textarea")) requestAnimationFrame(() => e.scrollIntoView({ block: e.closest(".dialogo") ? "nearest" : "center" }));
  };
  visualViewport.addEventListener("resize", medir); visualViewport.addEventListener("scroll", medir);
  addEventListener("focusout", () => setTimeout(medir, 120));
}

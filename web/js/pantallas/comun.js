/* =============================================================================
   pantallas/comun.js — Lo que comparten todas las pantallas.

   estado     qué se está viendo (perfil, sección, búsqueda, filtros…)
   vista() / tarjeta() / activarTarjetas()   las tarjetas de canales, pelis y series
   marco()    la estructura fija (menú, pestañas, cabecera con el buscador) y el
              hueco "#contenido" donde cada pantalla pinta lo suyo
   nota()     mensajito abajo que se va solo

   Sin frameworks: JavaScript normal, para que se entienda entero.
   Cada pantalla es una función mostrarX() que llama a marco() y rellena el contenido.
   Las rutas (#/inicio, #/s/Películas, #/ficha/<clave>…) están en navegacion.js.
   ============================================================================= */

/** El menú: el mismo en el móvil (abajo), la tele y el ordenador (a la izquierda). [nombre, icono, sus pestañas]
 *  Cada pestaña: [sección (estado.seccion), texto, ruta]. La primera es la que se abre; después, la última usada. */
const HAY_GUARDADO = ES_MOVIL && !!(Nativo.programarGrabacion || Nativo.descargar);
const MENU = [
  ["Inicio", "inicio", [["Inicio", "", "#/inicio"]]],
  ["Directo", "tv", [["TV", "Canales", "#/s/TV"], ["Guía", "Guía", "#/s/Guía"]]],
  ["Deportes", "deportes", [["Deportes", "", "#/s/Deportes"]]],
  ["Cine y series", "peliculas", [["Cine", "Destacado", "#/cine"], ["Películas", "Películas", "#/s/Películas"], ["Series", "Series", "#/s/Series"], ["Cine gratis", "Gratis", "#/gratis"]]],
  ["Lo mío", "favoritos", [["Favoritos", "Favoritos", "#/s/Favoritos"], ["Vistos", "Vistos", "#/s/Vistos"],
    // Grabaciones y descargas juntas (pantallas/guardado.js): solo donde se puede (móvil y ordenador)
    ...(HAY_GUARDADO ? [["Guardado", "Guardado", "#/s/Guardado"]] : [])]],
];
/** El apartado del menú al que pertenece una sección ("Guía" → "Directo"). */
const menuDe = seccion => MENU.find(([, , p]) => p.some(([s]) => s === seccion)) || null;
/** A dónde lleva un botón del menú: la última pestaña que se usó en él. */
function rutaMenu(nombre) {
  const m = MENU.find(([n]) => n === nombre), ultima = localStorage.getItem("pestana:" + nombre);
  return (m[2].find(([s]) => s === ultima) || m[2][0])[2];
}

const ORDENES_VOD = [["recientes", "Recién añadidas"], ["nuevas", "Más nuevas"],
  ["antiguas", "Más antiguas"], ["valoradas", "Mejor valoradas"], ["vistos", "Vistas hace poco"], ["az", "A–Z"], ["za", "Z–A"]];

const ORDENES_DIRECTO = [["lista", "Orden de la lista"], ["favoritos", "Favoritos primero"], ["vistos", "Vistos hace poco"],
  ["calidad", "Mejor calidad primero"], ["guia", "Con programación primero"], ["tema", "Por temática"], ["anadidos", "Añadidos hace poco"],
  ["az", "A–Z"], ["za", "Z–A"]];
const ORDENES_DEPORTES = [ORDENES_DIRECTO[0], ["partidos", "Con partido primero"], ...ORDENES_DIRECTO.slice(1)];

const COLORES = ["#e5484d", "#3e8cf0", "#30a46c", "#f5a524", "#8e4ec6", "#12a594"];

const estado = {
  perfil: localStorage.getItem("perfil") || "",
  seccion: "Inicio", filtros: { cat: "", genero: "", orden: "" }, q: "",
  items: [], total: 0, cargandoMas: false,
};

// ---------------------------------------------------------------------
// Tarjetas
// ---------------------------------------------------------------------
/** Convierte un elemento del catálogo local en los datos que pinta una tarjeta. */
function vista(i, extra = {}) {
  const prog = Perfil.progreso(extra.c || i.c);
  const [ahora] = i.d ? Catalogo.ahora(i.c) : [null];
  const min = ahora ? (Date.now() / 1000 - Catalogo.epg.base) / 60 : 0;
  return Object.assign({ c: i.c, t: i.t, n: i.n, l: Catalogo.imagen(i.l), a: i.a, g: i.cat || i.g,
    d: i.d, u: i.u, f: Perfil.esFav(i.c), s: i.s, r: i.r, k: Caidos.es(i.c),
    p: prog ? prog.pos / prog.dur : 0, falta: prog ? prog.dur - prog.pos : 0, e: ahora ? ahora[2] : "", web: i.u ? "" : i.web,
    // lo que echan ahora: por dónde va y cuántos minutos le quedan
    pa: ahora ? Math.min(1, (min - ahora[0]) / Math.max(1, ahora[1] - ahora[0])) : 0, qa: ahora ? Math.max(1, Math.ceil(ahora[1] - min)) : 0, m: i.d ? Deportes.enCanal(i.c) : null }, extra);
}

/**
 * Carátula de partido para un canal (deportes.js): los dos escudos, la competición
 * arriba a la izquierda y el logo del canal abajo a la derecha (solo si cabe: en
 * tarjetas estrechas se quita, ver estilo.css).
 */
function cajaPartido(it) {
  const m = it.m, esc2 = x => esc(x || "");
  const img = (src, cls) => src ? `<img class="${cls}" loading="lazy" src="${esc2(src)}" alt="" onerror="this.remove()">` : "";
  return `<div class="caja partido-caja ${m.enJuego ? "en-juego" : ""}">
      <div class="escudos">${img(logoEquipo(m.local), "escudo")}<span class="vs">${m.enJuego ? "●" : hora(m.ini)}</span>${img(logoEquipo(m.visit), "escudo")}</div>
      ${img(logoLiga(m.liga), "comp")}${img(it.l, "logo-canal")}
      ${m.fav || it.f ? `<span class="fav">★</span>` : ""}
      ${it.k ? `<span class="caido">⚠ No funciona</span>` : ""}
    </div>`;
}

/** 45 → "45 min" · 95 → "1 h 35 min" */
const minutos = m => (m = Math.max(1, Math.round(m)), m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);

function tarjeta(it) {
  const canal = it.d;
  if (canal && it.m) {
    const m = it.m;
    return `<button class="tarjeta canal con-partido" data-clave="${esc(it.c)}" data-ep="">
    ${cajaPartido(it)}
    <div class="titulo">${esc(m.local.n)} – ${esc(m.visit.n)}</div>
    <div class="meta">${m.enJuego ? "● En directo" : (new Date(m.ini * 1000).getDate() === new Date().getDate() ? "Hoy " : "Mañana ") + hora(m.ini)} · ${esc(it.n)}</div></button>`;
  }
  // Las iniciales empiezan ocultas si hay carátula: solo se enseñan si la imagen falla.
  // (Antes se veían un instante cada vez que se cambiaba de pestaña, hasta que cargaba la imagen.)
  const marca = `<div class="marca" style="background:linear-gradient(135deg,hsl(${colorDe(it.n)} 45% 22%),#14161c)${it.l ? ";visibility:hidden" : ""}">${esc(iniciales(it.n))}</div>`;
  const img = it.l ? `<img loading="lazy" decoding="async" src="${esc(it.l)}" alt="" onerror="this.previousElementSibling.style.visibility='visible';this.remove()">` : "";
  const queda = it.falta > 60 ? `quedan ${minutos(it.falta / 60)}` : "";
  const meta = it.nov ? it.nov : it.ep ? [it.ep, queda].filter(Boolean).join(" · ") : canal ? (it.web ? (/youtu/i.test(it.web) ? "En YouTube" : "En la web de la cadena") : it.e || "En directo")
    : it.p && queda ? queda[0].toUpperCase() + queda.slice(1)
    : [it.a, it.r ? "★ " + it.r : "", it.s].filter(Boolean).join(" · ") || it.g;
  return `<button class="tarjeta ${canal ? "canal" : ""} ${it.k ? "caida" : ""}" data-clave="${esc(it.c)}" data-ep="${it.ep ? 1 : ""}">
    <div class="caja">${marca}${img}
      ${it.s && !canal ? `<span class="etiqueta">${esc(it.s)}</span>` : ""}
      ${it.f ? `<span class="fav">★</span>` : ""}
      ${it.k ? `<span class="caido">⚠ No funciona</span>` : ""}
      ${canal && it.web ? `<span class="fuera">${icono("ampliar")}</span>` : ""}
      ${canal && it.e ? `<span class="queda">${minutos(it.qa)}</span><div class="progreso aire"><i style="width:${Math.round(it.pa * 100)}%"></i></div>` : ""}
      ${it.p ? `<div class="progreso"><i style="width:${Math.round(it.p * 100)}%"></i></div>` : ""}
    </div>
    <div class="titulo">${esc(it.n)}</div><div class="meta">${esc(meta)}</div></button>`;
}

function activarTarjetas(contenedor, items) {
  contenedor.querySelectorAll(".tarjeta").forEach(b => b.addEventListener("click", () => {
    const it = items.find(x => x.c === b.dataset.clave);
    if (!it) return;
    if (it.fila && !Catalogo.porClave.has(it.c)) return CineGratis.abrir(it);           // cine gratis que aún no se había abierto
    if (it.d) reproducir(it.c, 0, items.filter(x => x.d).map(x => x.c));
    else if (it.ep) reproducir(it.c, -1);                 // episodio de "Seguir viendo": reanudar
    else ir("#/ficha/" + encodeURIComponent(it.c));
  }));
}

function nota(texto) {
  let n = $(".nota");
  if (!n) { n = document.createElement("div"); n.className = "nota"; document.body.appendChild(n); }
  n.textContent = texto; n.classList.add("visible");
  clearTimeout(n.t); n.t = setTimeout(() => n.classList.remove("visible"), 2500);
}

/** Los desplegables (orden, género, temporada) con OK: se abre la lista;
 *  si el navegador no deja abrirla, cada OK pasa a la siguiente opción. */
function abrirDesplegable(s) {
  try { if (s.showPicker) { s.showPicker(); return; } } catch (e) {}
  s.selectedIndex = (s.selectedIndex + 1) % s.options.length;
  s.dispatchEvent(new Event("change"));
}

// ---------------------------------------------------------------------
// Marco: menú lateral (tele), pestañas (móvil), cabecera y contenido
// ---------------------------------------------------------------------
/** Crea la estructura (menú, pestañas, cabecera) UNA sola vez y después solo cambia
 *  el título y el contenido. Así al pasar de una pestaña a otra no parpadea la pantalla. */
function marco(titulo, conAtras = false) {
  if (!$(".marco")) {
    const nav = MENU.map(([n, ic]) => `<button class="nav" data-s="${n}">${icono(ic)}<span>${n}</span></button>`).join("");
    const tabs = MENU.map(([n, ic]) => `<button data-s="${n}">${icono(ic)}<span>${n}</span></button>`).join("");
    app.innerHTML = `<div class="marco">
      <aside class="lateral"><div class="logo"><span>TV, series<br>y <b>películas</b></span></div>${nav}
        <div class="pie"><button id="ir-ajustes">${icono("ajustes")}<span>Ajustes</span></button>
          <button id="cambiar"></button>
          ${EN_APP ? `<button id="salir-app">${icono("cerrar")}<span>Salir de la app</span></button>` : ""}</div></aside>
      <main class="zona">
        <header class="cabecera">
          <button class="boton-icono oculto" id="atras" title="Volver">${icono("volver")}</button>
          <h1 id="titulo"></h1><span class="contador" id="contador"></span>
          <label class="buscador">${icono("buscar")}<input id="q" type="search" enterkeyhint="search">
            ${HAY_VOZ ? `<button class="voz" id="voz" type="button" title="Buscar con la voz">${icono("voz")}</button>` : ""}</label>
          <button class="boton-icono oculto-escritorio" id="abrir-buscar" title="Buscar">${icono("buscar")}</button>
          ${ES_TELE ? "" : `<button class="boton-icono destino" id="destino" title="Dónde ver">${icono("tv")}<span id="destino-nombre"></span></button>`}
          <button class="boton-icono oculto-escritorio" id="ajustes2" title="Ajustes">${icono("ajustes")}</button>
          <button class="boton-icono oculto-escritorio" id="cambiar2" title="Cambiar perfil">${icono("perfil")}</button>
        </header>
        ${EN_APP ? `<div class="estado-cuenta" id="estado-cuenta"></div>` : ""}
        <div class="sub-pestanas" id="sub"></div>
        <div class="contenido" id="contenido"></div>
      </main></div>
      <nav class="pestanas">${tabs}</nav>`;
    app.querySelectorAll("[data-s]").forEach(b => b.onclick = () => {
      estado.q = ""; $("#q").value = "";
      ir(rutaMenu(b.dataset.s));
    });
    $("#abrir-buscar").onclick = () => { $(".cabecera").classList.add("buscando"); $("#q").focus(); };
    $("#q").addEventListener("blur", () => { if (!$("#q").value) $(".cabecera").classList.remove("buscando"); });
    $("#cambiar").onclick = $("#cambiar2").onclick = salirDelPerfil;
    $("#ir-ajustes").onclick = $("#ajustes2").onclick = () => ir("#/ajustes");
    if (EN_APP) $("#salir-app").onclick = () => Nativo.salir();     // cerrar la app
    if (!ES_TELE) { $("#destino").onclick = menuDestino; pintarDestino(); }
    $("#atras").onclick = atras;
    if (HAY_VOZ) $("#voz").onclick = escucharVoz;
    let temporizador;
    $("#q").addEventListener("input", e => {
      clearTimeout(temporizador);
      temporizador = setTimeout(() => {
        const antes = estado.q;
        estado.q = e.target.value.trim();
        estado.rutaBusqueda = location.hash;
        // Buscar es un "paso" más: Atrás quita la búsqueda y deja la pantalla
        if (estado.q && !antes && !history.state?.busqueda) history.pushState({ ...history.state, busqueda: 1 }, "");
        if (!estado.q && antes && history.state?.busqueda) { quitandoBusqueda = true; history.back(); }
        if (estado.seccion === "Guía") mostrarGuia();                    // buscar en la programación
        else if (estado.seccion === "Guardado") mostrarGuardado();
        else if (estado.seccion === "Cine gratis") mostrarCineGratis();
        else if (estado.seccion === "Cine") { estado.q ? mostrarSeccion("Todo", true) : mostrarCine(); }
        else if (estado.seccion === "Inicio") { estado.q ? mostrarSeccion("Todo", true) : mostrarInicio(); }
        else cargarItems(true);
      }, 220);
    });
  }
  // Actualizar solo lo que cambia
  pintarAvatarCabecera();
  pintarEstadoCuenta();
  const menu = menuDe(estado.seccion), suyas = menu && !conAtras ? menu[2] : [];
  app.querySelectorAll("[data-s]").forEach(b => b.classList.toggle("activo", b.dataset.s === menu?.[0]));
  if (suyas.length > 1) localStorage.setItem("pestana:" + menu[0], estado.seccion);
  // Las pestañas del apartado (Directo: Canales y Guía…). Solo se tocan si cambian: así no se pierde lo seleccionado
  const sub = $("#sub"), firma = suyas.length > 1 ? menu[0] : "";
  if (sub.dataset.de !== firma) {
    sub.dataset.de = firma;
    sub.innerHTML = firma ? suyas.map(([s, t, r]) => `<button data-sub="${s}" data-r="${r}">${t}</button>`).join("") : "";
    sub.querySelectorAll("button").forEach(b => b.onclick = () => { olvidarBusqueda(); ir(b.dataset.r); });
  }
  sub.querySelectorAll("button").forEach(b => b.classList.toggle("activo", b.dataset.sub === estado.seccion));
  if (!conAtras && menu) titulo = menu[0];
  document.documentElement.dataset.pantalla = estado.seccion;
  $("#titulo").textContent = titulo;
  $("#contador").textContent = "";
  $("#atras").classList.toggle("oculto", !conAtras);
  // «Dónde ver» (este aparato o una tele) solo en Inicio, las secciones y los resultados de buscar:
  // en Ajustes, Grabaciones, una ficha… no pinta nada
  $("#destino")?.classList.toggle("oculto", conAtras && titulo !== "Resultados");
  // En el móvil, "Cambiar perfil" solo en Inicio: en las secciones deja sitio al título
  $("#cambiar2").classList.toggle("solo-inicio", titulo !== "Inicio");
  $("#ajustes2").classList.toggle("solo-inicio", titulo !== "Inicio");
  const q = $("#q");
  q.placeholder = estado.seccion === "Guía" ? "Buscar programas, equipos…" : estado.seccion === "Cine gratis" ? "Buscar cine gratis…" : `Buscar en ${["Inicio", "Cine"].includes(estado.seccion) ? "todo" : estado.seccion === "TV" ? "canales" : estado.seccion}…`;
  if (document.activeElement !== q) q.value = estado.q;
  for (const b of [".buscador", "#abrir-buscar"]) $(b)?.classList.toggle("oculto", conAtras && titulo !== "Resultados");
  $(".cabecera").classList.toggle("buscando", !!estado.q || document.activeElement === q);   // en una ficha, Ajustes, Avisos… no hay nada que buscar
  const viejo = $("#contenido"), nuevo = viejo.cloneNode(false);   // contenido nuevo, sin restos
  viejo.replaceWith(nuevo);
  if (modoTele() && estado.rutaPintada !== location.hash) scrollTo(0, 0);   // pantalla nueva: arriba
  estado.rutaPintada = location.hash;
  return nuevo;
}

/** Ordenador: flechas a los lados de cada fila para moverla con el ratón (en el móvil se desliza y en la tele se va con el mando). */
function flechasEnFilas(c) {
  if (!EN_ESCRITORIO) return;
  c.querySelectorAll(".carril").forEach(carril => {
    const fila = carril.querySelector(".fila");
    if (!fila || carril.querySelector(".mover")) return;
    const boton = (clase, signo, ic) => {
      const b = document.createElement("div");
      b.className = "mover " + clase; b.innerHTML = icono(ic);
      b.onclick = () => fila.scrollBy({ left: signo * fila.clientWidth * .85, behavior: "smooth" });
      carril.append(b); return b;
    };
    const izq = boton("izq", -1, "flecha_izq"), der = boton("der", 1, "flecha_der");
    const ver = () => { izq.hidden = fila.scrollLeft < 8; der.hidden = fila.scrollLeft + fila.clientWidth > fila.scrollWidth - 8; };
    fila.addEventListener("scroll", ver, { passive: true }); carril.addEventListener("mouseenter", ver); ver();
  });
}

/** El avatar del perfil abierto en el botón «Cambiar perfil» (así se ve quién está viendo). */
function pintarAvatarCabecera() {
  if (!$(".marco") || !Perfil.ficha) return;
  $("#cambiar2").innerHTML = avatarHTML(Perfil.ficha, true);
  $("#cambiar").innerHTML = `${avatarHTML(Perfil.ficha, true)}<span>${esc(Perfil.ficha.nombre)}<small>Cambiar perfil</small></span>`;
  $("#cambiar2").title = `${Perfil.ficha.nombre} · Cambiar perfil`;
}

/** ¿Se está viendo la portada (y nada encima)? Solo entonces se refresca sola. */
const enPortada = () => (!location.hash || location.hash === "#/inicio") && !estado.q
  && !$(".reproductor:not(.oculto)") && !!estado.perfil;

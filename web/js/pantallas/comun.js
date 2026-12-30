/* =============================================================================
   pantallas/comun.js — Lo que comparten todas las pantallas.

   estado     qué se está viendo (perfil, sección, búsqueda, filtros…)
   vista() / tarjeta() / activarTarjetas()   las tarjetas de canales, partidos, pelis y series
   marco()    la estructura fija (menú, cabecera y pestañas) y el hueco "#contenido"
              donde cada pantalla pinta lo suyo
   nota()     mensajito abajo que se va solo

   Sin frameworks: JavaScript normal, para que se entienda entero.
   Cada pantalla es una función mostrarX() que llama a marco() y rellena el contenido.
   Las rutas (#/inicio, #/s/Películas, #/ficha/<clave>…) están en navegacion.js.
   ============================================================================= */

/** El menú: el mismo en el móvil (abajo), la tele y el ordenador (a la izquierda). [nombre, icono, sus pestañas]
 *  Cada pestaña: [sección (estado.seccion), texto, ruta]. El botón abre la primera («Cine y series», la última que se usó).
 *  «Lo mío» no es un botón más: es el avatar (arriba en el móvil, al pie del menú en la tele y el ordenador). */
const HAY_GUARDADO = ES_MOVIL && !!(Nativo.programarGrabacion || Nativo.descargar);
const MENU = [
  ["Inicio", "inicio", [["Inicio", "", "#/inicio"]]],
  ["Directo", "vivo", [["TV", "Canales", "#/s/TV"], ["Guía", "Guía", "#/s/Guía"]]],
  ["Deportes", "deportes", [["Deportes", "", "#/s/Deportes"]]],
  ["Cine y series", "peliculas", [["Cine", "Destacado", "#/cine"], ["Películas", "Películas", "#/s/Películas"], ["Series", "Series", "#/s/Series"]]],
  ["Buscar", "buscar", [["Buscar", "", "#/buscar"]]],
  ["Lo mío", "perfil", [["Mío", "Lo mío", "#/mio"], ["Favoritos", "Favoritos", "#/s/Favoritos"], ["Vistos", "Vistos", "#/s/Vistos"],
    // Grabaciones y descargas juntas (pantallas/guardado.js): solo donde se puede (móvil y ordenador)
    ...(HAY_GUARDADO ? [["Guardado", "Guardado", "#/s/Guardado"]] : [])]],
];
const MENU_BOTONES = MENU.filter(([n]) => n !== "Lo mío");
/** El apartado del menú al que pertenece una sección ("Guía" → "Directo"). */
const menuDe = seccion => MENU.find(([, , p]) => p.some(([s]) => s === seccion)) || null;
/** A dónde lleva un botón del menú. «Directo» va siempre a los canales: recordar aquí la última pestaña hacía que, después de
 *  haber mirado la guía una vez (también desde «Esta noche», en Inicio), el botón abriera la guía. */
function rutaMenu(nombre) {
  const m = MENU.find(([n]) => n === nombre), ultima = nombre === "Cine y series" ? localStorage.getItem("pestana:" + nombre) : "";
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
  const prog = Perfil.progreso(extra.c || i.c), p = i.d ? Catalogo.programa(i.c) : null;
  return Object.assign({ c: i.c, t: i.t, n: i.n, l: i.d ? Catalogo.logo(i) : Catalogo.imagen(i.l), a: i.a, g: i.cat || i.g,
    idi: !i.d && !Gustos.vale(i) ? Catalogo.idioma(i) : "",                          // no está en tu idioma: se dice en cuál
    d: i.d, u: i.u, f: Perfil.esFav(i.c), s: i.s, r: i.r, k: Caidos.es(i.c),
    p: prog ? prog.pos / prog.dur : 0, falta: prog ? prog.dur - prog.pos : 0, web: i.u ? "" : i.web,
    // lo que echan ahora: qué es, su foto, por dónde va y cuántos minutos le quedan
    e: p ? p.t : "", foto: p ? p.foto : "", pa: p ? p.va : 0, qa: p ? p.queda : 0, m: i.d ? Deportes.enCanal(i.c) : null }, extra);
}
/** El color de un canal: el de su logo (se aprende la primera vez que se ve) o uno fijo por su nombre. */
const colorCanal = v => Color.bloque(Color.sabido(v.l)) || Color.deNombre(v.n);
/** Los de un partido, oscurecidos lo justo para que el texto blanco se lea encima. */
const coloresDuelo = m => { const a = colorEquipo(m.local.co, m.local.co2), b = colorEquipo(m.visit.co, m.visit.co2, a); return `--c1:${Color.tono(a, .34)};--c2:${Color.tono(b, .34)}`; };

/**
 * Un partido: el campo partido en dos con el color de cada equipo, sus escudos y la hora en grande.
 * canal: dónde se ve (texto); logo: el del canal, si es la tarjeta de un canal.
 */
function duelo(m, { canal = "", logo = "", fav = false, caido = false, mas = "" } = {}) {
  const lado = (e, c) => `<span class="lado ${c}">${Img.html(logoEquipo(e), "escudo", `loading="lazy"`)}<b>${esc(e.n)}</b></span>`;
  return `<div class="caja duelo ${m.enJuego && !m.raro ? "en-juego" : ""}" style="${coloresDuelo(m)}">
      ${lado(m.local, "izq")}<span class="vs" ${m.id && !m.propio && !m.raro ? `data-marcador="${m.id}"` : ""}>${m.raro ? `<b class="px-raro">${esc(m.raro)}</b>` : m.enJuego ? `<i class="directo">En directo</i>` : hora(m.ini)}</span>${lado(m.visit, "der")}
      <span class="d-pie">${logoDe(m) ? `<img class="comp" loading="lazy" src="${esc(logoDe(m))}" alt="" onerror="this.remove()">` : ""}<small class="d-donde">${esc([diaSiNoHoy(m.ini), canal].filter(Boolean).join(", "))}${mas}</small>
        ${logo ? Img.html(logo, "logo-canal", `loading="lazy"`) : ""}</span>
      ${m.fav || fav ? `<span class="fav">${icono("estrella_llena")}</span>` : ""}${caido ? `<span class="caido">No funciona</span>` : ""}
    </div>`;
}
const diaSiNoHoy = ini => ini * 1000 <= Date.now() || new Date(ini * 1000).toDateString() === new Date().toDateString() ? "" : "Mañana";      // (lo que empezó anoche y sigue no es «mañana»)

/** 45 → "45 min" · 95 → "1 h 35 min" */
const minutos = m => (m = Math.max(1, Math.round(m)), m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);

/** En un móvil no se pasa por encima de nada: el nombre que sale al hacerlo no hace falta (tarjetas con la mitad de piezas). */
const CON_NOMBRE = ES_TELE || EN_ESCRITORIO || !matchMedia("(hover: none)").matches;

/** El cartel de lo que no tiene carátula: su nombre, en grande y condensado, como un cartel de cine. */
const cartelLetras = it => `<div class="marca l${it.n.length < 14 ? 1 : it.n.length < 30 ? 2 : 3}" style="--c:${Color.deNombre(it.n)}"><b>${esc(it.n)}</b>${it.a ? `<small>${esc(it.a)}</small>` : ""}</div>`;

/**
 * Las cinco tarjetas de la app:
 *   canal    bloque del color de la cadena, con la foto de lo que echan y por dónde va
 *   partido  el duelo (dos colores y los escudos), en el canal que lo da
 *   ancha    lo que dejaste a medias: imagen apaisada, por dónde ibas y qué capítulo es
 *   programa lo de esta noche: la foto del programa, a qué hora y en qué canal
 *   cartel   una peli o serie: su carátula entera; el nombre sale al pasar por encima o seleccionarla
 */
function tarjeta(it) {
  if (it.prog) return `<button class="tarjeta programa" data-clave="${esc(it.c)}" style="--c:${colorCanal({ l: it.l, n: it.de.n })}"><div class="caja">${Img.html(it.foto, "", `loading="lazy"`)}
      <span class="logo-c">${Img.logo(it.l)}<b>${esc(it.de.n)}</b></span>${it.prog[0] <= Date.now() / 1000 ? `<i class="directo">En directo</i>` : `<b class="p-hora">${hora(it.prog[0])}</b>`}</div><div class="titulo">${esc(it.n)}</div><div class="meta">${esc(it.sub || it.de.n)}</div></button>`;
  const canal = it.d, clave = `data-clave="${esc(it.c)}" data-ep="${it.ep ? 1 : ""}"`;
  if (canal && it.m) {
    const m = it.m;
    return `<button class="tarjeta canal con-partido" ${clave} aria-label="${esc(`${m.local.n} – ${m.visit.n}, ${it.n}`)}">${duelo(m, { canal: it.n, logo: it.l, fav: it.f, caido: it.k })}</button>`;
  }
  const marcas = `${it.f ? `<span class="fav">${icono("estrella_llena")}</span>` : ""}${it.k ? `<span class="caido">No funciona</span>` : ""}`;
  if (canal) {
    const que = it.web ? (/youtu/i.test(it.web) ? "En YouTube" : "En la web de la cadena") : it.e;
    const cors = Img.CORS.test(it.l);
    return `<button class="tarjeta canal ${it.k ? "caida" : ""} ${it.foto ? "con-foto" : ""} ${que ? "" : "sin-guia"} ${it.l ? "" : "sin-logo-c"}" ${clave}>
    <div class="caja" ${cors && !Color.sabe(it.l) ? "data-tinte" : ""} style="--c:${colorCanal(it)}">${Img.html(it.foto, "foto", `loading="lazy"`)}
      <span class="logo-c">${Img.logo(it.l)}<b>${esc(it.n)}</b></span>
      <span class="c-pie">${que ? `<b class="meta">${esc(que)}</b>` : ""}<small><span class="titulo">${esc(it.n)}</span>${it.e && !it.web ? `<span class="queda">${minutos(it.qa)}</span>` : ""}</small></span>
      ${marcas}${it.web ? `<span class="fuera">${icono("ampliar")}</span>` : ""}
      ${it.e && !it.web ? `<div class="progreso aire"><i style="transform:scaleX(${it.pa.toFixed(3)})"></i></div>` : ""}
    </div></button>`;
  }
  const queda = it.falta > 60 ? `quedan ${minutos(it.falta / 60)}` : "";
  const progreso = it.p ? `<div class="progreso"><i style="transform:scaleX(${it.p.toFixed(3)})"></i></div>` : "";
  if (it.ancha) return `<button class="tarjeta ancha" ${clave}><div class="caja">${it.l || it.fondo ? "" : cartelLetras(it)}${Img.html(it.fondo || it.l, it.fondo ? "" : "de-cartel", `loading="lazy"`)}
      <span class="seguir">${icono("play")}</span>${progreso}</div>
    <div class="titulo">${esc(it.n)}</div><div class="meta">${esc([it.ep ? capituloCorto(it.ep) : "", queda].filter(Boolean).join(", ").replace(/^q/, "Q") || it.nov || "")}</div></button>`;
  const meta = it.nov || (it.p && queda ? queda[0].toUpperCase() + queda.slice(1) : [it.a, it.r ? "★ " + String(it.r).replace(".", ",") : "", it.s].filter(Boolean).join("  ")) || it.g || "";
  return `<button class="tarjeta cartel" ${clave} aria-label="${esc(it.n)}" data-a="${esc(it.a || "")}">
    ${it.puesto ? `<span class="puesto-n">${it.puesto}</span>` : ""}<div class="caja">${it.l ? "" : cartelLetras(it)}${Img.html(it.l, "", `loading="lazy"`)}
      ${marcas}${it.nov ? `<span class="etiqueta nueva">${esc(it.nov)}</span>` : it.idi ? `<span class="etiqueta nueva lat">${it.idi}</span>` : ""}
      ${CON_NOMBRE ? `<span class="c-pie"><b class="titulo">${esc(it.n)}</b><small class="meta">${esc(meta)}</small></span>` : ""}${progreso}
    </div></button>`;
}
/** "S02 E05" → "T2 E5" */
const capituloCorto = t => String(t).replace(/S0*(\d+) E0*(\d+)/, "T$1 E$2");

function activarTarjetas(contenedor, items) {
  contenedor.querySelectorAll(".tarjeta").forEach(b => b.addEventListener("click", () => {
    const it = items.find(x => x.c === b.dataset.clave);
    if (!it) return;
    if (it.prog) return dialogoPrograma(it.de, it.prog[0], it.n, () => reproducir(it.de.c, 0, [it.de.c]));
    if (it.d) reproducir(it.c, 0, (b.closest("#rejilla") && estado.lista || items).filter(x => x.d).map(x => x.c));      // (▲ ▼ siguen por toda la lista, también por lo que aún no se ha pintado)
    else if (it.ep) reproducir(it.c, -1);                 // episodio de "Seguir viendo": reanudar
    else volar(b.querySelector(".caja > img.ok"), () => ir("#/ficha/" + encodeURIComponent(it.c)));
  }));
}

/** Cómo se abre el menú de una tarjeta en este aparato. */
const COMO_MENU = ES_TELE ? "Mantén pulsado OK sobre" : EN_ESCRITORIO ? "Haz clic derecho en" : "Deja pulsado";
/** Una pantalla sin nada que enseñar: qué pasa, por qué y un botón para arreglarlo. ir: la ruta a la que lleva. */
const vacioHTML = (ic, titulo, texto = "", boton = "", ruta = "") => `<div class="vacio"><span class="v-icono">${icono(ic)}</span><h2>${titulo}</h2>${texto ? `<p>${texto}</p>` : ""}${boton ? `<button class="boton principal" data-va="${esc(ruta)}">${boton}</button>` : ""}</div>`;
app.addEventListener("click", e => { const b = e.target.closest("[data-va]"); if (b) ir(b.dataset.va); });

function nota(texto, ms = 2500) {
  let n = $(".nota");
  if (!n) { n = document.createElement("div"); n.className = "nota"; n.setAttribute("role", "status"); document.body.appendChild(n); }
  n.textContent = texto; n.classList.add("visible");
  clearTimeout(n.t); n.t = setTimeout(() => n.classList.remove("visible"), ms);
}

/** Los desplegables (orden, género, temporada) con OK: se abre la lista;
 *  si el navegador no deja abrirla, cada OK pasa a la siguiente opción. */
function abrirDesplegable(s) {
  // En la tele, el panel de los filtros: el del sistema es blanco, pequeño y se queda con las flechas (dentro de una ventanita, no: la quitaría)
  if (modoTele() && !s.closest(".dialogo-capa")) return Filtros.abrir({ titulo: s.getAttribute("aria-label") || "", valor: s.value, opciones: () => [...s.options].map(o => [o.value, o.textContent]), elegir: v => { s.value = v; s.dispatchEvent(new Event("change")); } }, s);
  try { if (s.showPicker) { s.showPicker(); return; } } catch (e) {}
  s.selectedIndex = (s.selectedIndex + 1) % s.options.length;
  s.dispatchEvent(new Event("change"));
}

// ---------------------------------------------------------------------
// Marco: menú lateral (tele), pestañas (móvil), cabecera y contenido
// ---------------------------------------------------------------------
/** El rótulo de la app: la T que deja el telón al abrirse, y el nombre. */
const MARCA = `<svg class="marca-t" viewBox="0 0 64 64" aria-hidden="true"><path d="M6 8h52v13C45 21 38 27 38 38v18H26V38C26 27 19 21 6 21z"/></svg>`;

/** El menú de la izquierda (tele y ordenador): escondido hasta que hace falta, para que lo que se ve ocupe toda la pantalla.
 *    Mando y flechas   ◀ desde el borde izquierdo
 *    Ratón             llevarlo al borde izquierdo o a la T de arriba (y un clic en ella)
 *  Sin ratón (una tableta) o si se elige en Ajustes, se queda siempre a la vista. */
const Lateral = {
  puede: () => modoTele() || matchMedia("(hover: hover) and (pointer: fine)").matches,
  aplicar() { document.documentElement.classList.toggle("menu-oculto", this.puede() && Ajustes.valores.menuOculto !== false); },
  preparar() {
    this.aplicar();
    const l = $(".lateral"), t = $("#abrir-menu"), abrir = si => l.classList.toggle("abierto", si);
    t.onclick = () => getComputedStyle(l).display === "none" ? ir("#/inicio") : abrir(!l.classList.contains("abierto"));
    if (modoTele()) {                                     // una vez: que nadie se quede sin saber dónde está
      if (this.puede() && Ajustes.valores.menuOculto !== false && localStorage.getItem("bienvenida") && !localStorage.getItem("pista-menu"))
        setTimeout(function decir() { if ($(".dialogo-capa")) return setTimeout(decir, 3000); localStorage.setItem("pista-menu", "1"); nota("El menú está escondido: pulsa ◀ para abrirlo", 6000); }, 1800);
      return;
    }
    let espera = 0;                                      // que no salte solo por pasar por encima
    for (const e of [t, $(".tirador")]) { e.onmouseenter = () => { espera = setTimeout(() => abrir(true), 110); }; e.onmouseleave = () => clearTimeout(espera); }
    l.onmouseleave = () => abrir(false);
    $(".zona").addEventListener("mousedown", e => { if (!e.target.closest("#abrir-menu")) abrir(false); });
  },
  /** Con las flechas: entrar en él, siempre por la sección en la que se está. */
  entrar() { seleccionar($(".lateral .nav.activo") || $(".lateral .nav")); },
  /** Abierto mientras lo elegido esté dentro. Se apunta en una clase, sin fiarlo a :focus-within: en la tele, si Android le
   *  quita un momento el foco a la página, :focus-within deja de valer y el menú no salía aunque las flechas ya estuvieran en él. */
  mirar() { const l = $(".lateral"); if (l && conTeclado()) l.classList.toggle("abierto", l.contains(document.activeElement)); },
  /** Al elegir una sección: fuera, y lo elegido pasa a la pantalla nueva (enrutar → restaurarFoco). */
  cerrar() {
    $(".lateral")?.classList.remove("abierto");
    if (!conTeclado() || document.documentElement.classList.contains("menu-oculto")) document.activeElement?.blur();
  },
};
/** Atrás en la tele (lo pregunta Android antes de volver): con el menú abierto, solo se cierra. true: ya está hecho. */
window.alPulsarAtras = () => {
  if (!estado.perfil && $(".perfiles") && !$(".dialogo-capa")) { Nativo.salir(); return true; }        // en «¿Quién está viendo?» no hay nada detrás: salir (volvía por las pantallas del perfil anterior sin que se viera nada)
  const l = $(".lateral");
  if (!l || !l.contains(document.activeElement) || !document.documentElement.classList.contains("menu-oculto")) return false;
  document.activeElement.blur(); l.classList.remove("abierto"); restaurarFoco();
  return true;
};

/** Crea la estructura (menú, cabecera) UNA sola vez y después solo cambia el título y el contenido.
 *  Así al pasar de una pestaña a otra no parpadea la pantalla.
 *  conAtras: pantalla de dentro (ficha, ajustes…), con el botón de volver.
 *  cartel: la imagen de arriba ocupa toda la pantalla y la cabecera va encima, transparente.
 *  buscar: la cabecera es el campo de buscar, y esto es lo que pone cuando está vacío. */
function marco(titulo, conAtras = false, { cartel = false, buscar = "" } = {}) {
  if (!$(".marco")) {
    const boton = ([n, ic]) => `<button class="nav" data-s="${n}">${icono(ic, "linea")}${icono(ic + "_lleno", "lleno")}<span>${n}</span></button>`;
    app.innerHTML = `<div class="marco">
      <i class="tirador" aria-hidden="true"></i><aside class="lateral" aria-label="Menú"><div class="logo">${MARCA}<span>Telón</span></div>${MENU_BOTONES.map(boton).join("")}
        <div class="pie"><button class="nav" id="ir-ajustes" title="Ajustes">${icono("ajustes", "linea")}${icono("ajustes_lleno", "lleno")}<span>Ajustes</span></button>
          <button class="nav" id="ir-mio" data-s="Lo mío"></button></div></aside>
      <main class="zona">
        <div class="techo" id="techo"><header class="cabecera">
          <button class="boton-icono oculto" id="atras" title="Volver" aria-label="Volver">${icono("volver")}</button>
          <button class="logo" id="abrir-menu" aria-label="Telón, menú">${MARCA}<span>Telón</span></button>
          <h1 id="titulo"></h1><span class="contador" id="contador"></span>
          <label class="buscador oculto">${icono("buscar")}<input id="q" type="search" enterkeyhint="search" autocomplete="off" aria-label="Buscar">
            ${HAY_VOZ ? `<button class="voz" id="voz" type="button" title="Buscar con la voz">${icono("voz")}</button>` : ""}</label>
          <span class="hueco"></span>
          <button class="boton-icono" id="abrir-buscar" title="Buscar aquí" aria-label="Buscar aquí">${icono("buscar")}</button>
          ${ES_TELE ? "" : `<button class="boton-icono destino" id="destino" title="Transmitir" aria-label="Transmitir">${icono("transmitir")}<span id="destino-nombre"></span></button>`}
          ${EN_APP ? (ES_TELE ? `<div class="estado-cuenta" id="estado-cuenta" role="status"></div>` : `<button class="estado-cuenta" id="estado-cuenta"></button>`) : ""}
          <button class="boton-icono" id="mio2" data-s="Lo mío" title="Lo mío" aria-label="Lo mío"></button>
        </header>
        <div class="linea-sub"><div class="sub-pestanas" id="sub"></div><div class="filtros" id="filtros"></div></div></div>
        <div class="contenido" id="contenido"></div>
      </main></div>
      ${HAY_EMISOR ? `<div class="transmitiendo" id="transmitiendo" hidden></div>` : ""}<nav class="pestanas">${MENU_BOTONES.map(boton).join("")}</nav>`;
    app.querySelectorAll("[data-s]").forEach(b => b.onclick = () => {
      const r = rutaMenu(b.dataset.s), misma = mismaRuta(r);
      if (misma && !modoTele() && !estado.q && $("#contenido").childElementCount) return $("#contenido").scrollTo({ top: 0, behavior: "smooth" });      // ya se está ahí: arriba (y si ya lo está, nada: volver a pintarlo todo daba un salto)
      if (b.closest(".lateral")) Lateral.cerrar();
      olvidarBusqueda(); ir(r);
      if (misma && conTeclado()) restaurarFoco();
    });
    Lateral.preparar();
    if (EN_APP && !ES_TELE) $("#estado-cuenta").onclick = verConexion;
    $("#abrir-buscar").onclick = () => ir("#/buscar/" + (["Películas", "Series"].includes(estado.seccion) ? estado.seccion : "Canales"));
    $("#ir-ajustes").onclick = () => { const ya = location.hash === "#/ajustes"; Lateral.cerrar(); ir("#/ajustes"); if (ya && conTeclado()) restaurarFoco(); };
    if (!ES_TELE) { $("#destino").onclick = menuDestino; pintarDestino(); }
    if (HAY_EMISOR) Transmitir.pintar();
    $("#atras").onclick = atras;
    if (HAY_VOZ) $("#voz").onclick = escucharVoz;
    prepararBuscador();
  }
  // Actualizar solo lo que cambia
  pintarAvatarCabecera();
  pintarEstadoCuenta();
  const nueva = estado.rutaPintada !== location.hash, zona = $(".zona");
  const menu = menuDe(estado.seccion), suyas = menu && !conAtras ? menu[2] : [];
  app.querySelectorAll("[data-s]").forEach(b => b.classList.toggle("activo", b.dataset.s === menu?.[0]));
  $("#ir-ajustes").classList.toggle("activo", location.hash === "#/ajustes");
  if (suyas.length > 1 && menu[0] === "Cine y series") localStorage.setItem("pestana:" + menu[0], estado.seccion);
  // Las pestañas del apartado (Directo: Canales y Guía…). Solo se tocan si cambian: así no se pierde lo seleccionado
  const sub = $("#sub"), firma = suyas.length > 1 ? menu[0] : "";
  if (sub.dataset.de !== firma) {
    sub.dataset.de = firma;
    sub.innerHTML = firma ? suyas.map(([s, t, r]) => `<button data-sub="${s}" data-r="${r}">${t}</button>`).join("") + `<i class="raya"></i>` : "";
    sub.querySelectorAll("button").forEach(b => b.onclick = () => { olvidarBusqueda(); ir(b.dataset.r); });
  }
  sub.querySelectorAll("button").forEach(b => b.classList.toggle("activo", b.dataset.sub === estado.seccion));
  if (nueva) $("#filtros").replaceChildren();                      // los pone cada pantalla (filtros.js); al repintar la misma se quedan, para no perder lo seleccionado
  if (!conAtras && menu) titulo = menu[0];
  document.documentElement.dataset.pantalla = buscar ? "Buscar en " + estado.seccion : estado.seccion;
  zona.classList.toggle("con-cartel", cartel); zona.classList.toggle("dentro", conAtras); zona.classList.remove("bajado");
  requestAnimationFrame(() => moverRaya(sub));                     // (después de cambiar el contenido: medir antes obligaba a recolocar el viejo)
  $("#titulo").textContent = titulo; $("#titulo").classList.toggle("largo", titulo.length > 14);
  $("#contador").textContent = "";
  $("#atras").classList.toggle("oculto", !conAtras);
  // «Dónde ver» (este aparato o una tele) solo en Inicio, las secciones y los resultados de buscar: en Ajustes, una ficha… no pinta nada
  $("#destino")?.classList.toggle("oculto", conAtras);
  $("#abrir-buscar").classList.toggle("oculto", conAtras || !["TV", "Películas", "Series"].includes(estado.seccion));      // (la guía tiene el suyo, junto a sus filtros)
  const buscando = estado.seccion === "Buscar" || !!buscar, q = $("#q");
  q.placeholder = buscar || (innerWidth < 600 ? "¿Qué quieres ver?" : "Canales, programas, equipos, películas, series, actores");
  $(".buscador").classList.toggle("oculto", !buscando);
  if (document.activeElement !== q) q.value = estado.q;
  const viejo = $("#contenido"), nuevo = viejo.cloneNode(false);   // contenido nuevo, sin restos
  nuevo.style.cssText = "";
  nuevo.className = "contenido" + (nueva ? " entra" : "");          // al llegar a una pantalla, sus tarjetas entran en escena; al refrescarla, no
  viejo.replaceWith(nuevo);
  if (!modoTele()) nuevo.addEventListener("scroll", () => { const b = nuevo.scrollTop > (cartel ? innerHeight * .35 : 8); if (b !== zona.bajada) zona.classList.toggle("bajado", zona.bajada = b); }, { passive: true });
  zona.bajada = false;
  if (modoTele() && nueva) scrollTo(0, 0);                         // pantalla nueva: arriba
  estado.rutaPintada = location.hash;
  return nuevo;
}
/** Un botón de una tira que se desliza, a la vista: solo se mueve la tira (scrollIntoView movería también la página, y en la tele se perdía lo elegido). */
function aLaVista(b) {
  const t = b.parentElement;
  if (b.offsetLeft + b.offsetWidth > t.scrollLeft + t.clientWidth || b.offsetLeft < t.scrollLeft) t.scrollLeft = b.offsetLeft - 40;
}
/** La raya roja se desliza de una pestaña a otra. */
function moverRaya(sub) {
  const b = sub.querySelector(".activo"), r = sub.querySelector(".raya");
  if (b && r) { r.style.transform = `translateX(${b.offsetLeft}px) scaleX(${b.offsetWidth / 100})`; aLaVista(b); }
}

addEventListener("resize", () => requestAnimationFrame(() => { const s = $("#sub"); if (s) moverRaya(s); }));      // (al girar el móvil las pestañas cambian de sitio)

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
    izq.hidden = true;
    fila.addEventListener("scroll", ver, { passive: true }); carril.addEventListener("mouseenter", ver);
  });
}

/** El avatar del perfil abierto: en él está «Lo mío» (así se ve quién está viendo). */
function pintarAvatarCabecera() {
  if (!$(".marco") || !Perfil.ficha) return;
  $("#mio2").innerHTML = avatarHTML(Perfil.ficha, true);
  $("#ir-mio").innerHTML = `${avatarHTML(Perfil.ficha, true)}<span>Lo mío</span>`;
  $("#mio2").title = `${Perfil.ficha.nombre}: lo mío`;
}

/** ¿Se está viendo la portada (y nada encima)? Solo entonces se refresca sola. */
const enPortada = () => (!location.hash || location.hash === "#/inicio") && !estado.q
  && !$(".reproductor:not(.oculto)") && !!estado.perfil;

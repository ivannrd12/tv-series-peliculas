/* =============================================================================
   pantallas/inicio.js — Inicio: el destacado (pantallas/destacado.js), lo que echan
   ahora, los partidos y las filas (seguir viendo, capítulos nuevos, favoritos…).
   ============================================================================= */

// Lista nueva: avisar de capítulos nuevos y refrescar Inicio si se está viendo
Eventos.escuchar("catalogo", ({ nuevas } = {}) => {
  if (nuevas?.length) nota(nuevas.length === 1 ? `Capítulos nuevos de ${nuevas[0].n}` : `Capítulos nuevos en ${nuevas.length} series que sigues`);
  if (enPortada()) repintarSinMover(() => mostrarInicio(true));
});
// Datos de deportes nuevos (escudos, favoritos): repintar donde salgan canales
Eventos.escuchar("deportes", () => {
  if (reproductorAbierto() || $(".dialogo-capa")) return;
  if (enPortada()) repintarSinMover(() => mostrarInicio(true));
  else if (["TV", "Deportes", "Favoritos", "Vistos"].includes(estado.seccion)) repintarSinMover();
});
// Guía nueva: los "ahora en…" y los partidos cambian
Eventos.escuchar("guia", () => { if (enPortada()) repintarSinMover(() => mostrarInicio(true)); });

/** La tarjeta de un partido: el duelo si hay datos (colores y escudos); si no, los nombres en un bloque de color. */
function tarjetaPartido(p, i) {
  const m = p.m, enJuego = p.ini <= Date.now() / 1000 && !m?.raro, mas = p.canales.length > 1 ? ` y ${p.canales.length - 1} más` : "", canal = p.canales[0]?.n || "";
  if (m) return `<button class="partido ${enJuego ? "en-juego" : ""} ${m.fav ? "favorito" : ""}" data-p="${i}" data-clave="partido:${m.id}" data-suyo="${m.id}" aria-label="${esc(`${m.local.n} – ${m.visit.n}, ${m.raro || (enJuego ? "en directo" : hora(p.ini))}${canal ? ", " + canal : ""}`)}">${duelo({ ...m, ini: p.ini, enJuego }, { canal, mas })}</button>`;
  if (p.prueba) return `<button class="partido prueba-hoy ${enJuego ? "en-juego" : ""}" data-p="${i}" data-clave="prueba:${esc(p.equipos)}"><div class="caja duelo" style="--c1:${Color.deNombre(p.que)};--c2:${Color.deNombre(p.que)}">
    <span class="pr-que">${esc(p.que)}</span><b class="pr-t l${p.equipos.length < 22 ? 1 : 2}">${esc(p.equipos)}</b>${p.competicion ? `<small class="pr-sub">${esc(p.competicion)}</small>` : ""}<span class="vs">${enJuego ? `<i class="directo">En directo</i>` : hora(p.ini)}</span>
    <span class="d-pie"><small class="d-donde">${esc([diaSiNoHoy(p.ini), canal].filter(Boolean).join(", "))}${mas}</small></span></div></button>`;
  const [a, b] = p.equipos.split(SEPARA_EQUIPOS), color = Color.deNombre(p.competicion || p.equipos);
  return `<button class="partido ${enJuego ? "en-juego" : ""}" data-p="${i}" data-clave="partido:${esc(p.equipos)}"><div class="caja duelo sin-datos" style="--c1:${color};--c2:${Color.deNombre(b || a)}">
    <span class="lado izq"><b>${esc(a)}</b></span><span class="vs">${enJuego ? `<i class="directo">En directo</i>` : hora(p.ini)}</span><span class="lado der"><b>${esc(b || "")}</b></span>
    <span class="d-pie"><small class="d-donde">${esc([diaSiNoHoy(p.ini), canal].filter(Boolean).join(", "))}${mas}</small></span></div></button>`;
}

/** Partidos de hoy: con datos de deportes, sus escudos; los de tus equipos, primero. (Los que ya han acabado, no, aunque al canal le quede un rato.)
 *  Solo los de los deportes que se siguen, salvo que se pidan todos (al buscar). */
function partidosConDatos(todos = false) {
  return partidosDeHoy().map(p => {
    const f = Deportes.emparejar(p);
    return f && (f.estado === "post" || Marcadores._de.get(f.id)?.estado === "post") && !f.raro ? null : f ? { ...p, m: { ...f, fav: Deportes.esFavorito(f.local.id, f.deporte) || Deportes.esFavorito(f.visit.id, f.deporte) } } : p;
  }).filter(p => p && (todos || Deportes.interesa(p))).sort((a, b) => (b.m?.fav ? 1 : 0) - (a.m?.fav ? 1 : 0) || a.ini - b.ini);
}
/** Partido: con datos de fútbol, su ficha; si no, si ya ha empezado se abre (con sus canales para cambiar con ▲ ▼) y si no, se dice la hora. */
function abrirPartido(p) {
  if (p.m) return ir("#/partido/" + p.m.id);
  if (p.ini > Date.now() / 1000 + 5 * 60)
    return dialogoPrograma(p.canales[0], p.ini, p.equipos, () => reproducir(p.canales[0].c, 0, p.canales.map(x => x.c)));
  reproducir(p.canales[0].c, 0, p.canales.map(x => x.c));
}
/** ver: a dónde lleva «Ver todo» · agenda: en su lugar, el botón de la agenda (va detrás de la fila para que, con las flechas, ▼ lleve a los partidos y ▲ desde ellos, a él). */
const filaPartidos = (partidos, titulo = "Partidos de hoy", id = "partidos", ver = "", agenda = false) => partidos.length ? `<div class="fila-titulo">${titulo}${botonVer({ ver })}</div>
    <div class="carril"><div class="fila partidos" id="${id}">${partidos.map(tarjetaPartido).join("")}${agenda ? Agenda.boton(true) : botonVer({ ver }, true)}</div>${agenda ? Agenda.boton() : ""}</div>` : "";
function activarPartidos(c, partidos) {
  activarEquipos(c); Marcadores.alDia(); Funciona.luego();
  c.querySelectorAll(".partido").forEach(b => { b.partido = partidos[+b.dataset.p]; b.onclick = () => abrirPartido(b.partido); });
}

/** Lo que dejaste a medias, listo para pintar: tarjetas apaisadas con la imagen de la peli o serie. */
function aMedias() {
  return Perfil.seguirViendo().map(([clave, [pos, dur]]) => {
    const it = Catalogo.porClave.get(clave), x = it ? null : Catalogo.episodios.get(clave), de = it || x?.serie;
    if (!de) return null;
    const v = { ancha: !de.d, fondo: fondoDe(de) };
    return it ? vista(it, v) : vista(de, { ...v, c: clave, ep: x.ep.t, p: pos / dur, falta: dur - pos });
  }).filter(Boolean);
}
const fondoDe = i => { const f = Detalle.sabido(i)?.fondo; return f ? Img.tmdb(f, "w780") : ""; };
/** Las tarjetas anchas que aún no tienen su imagen: se pide a TMDB (una vez) y se cambia con un fundido. */
function completarAnchas(c) {
  c.querySelectorAll(".tarjeta.ancha img.de-cartel").forEach(img => {
    const b = img.closest(".tarjeta"), it = Catalogo.episodios.get(b.dataset.clave)?.serie || Catalogo.porClave.get(b.dataset.clave);
    if (!it || !Detalle.puede(it) || Detalle.sabido(it)) return;
    Detalle.de(it).then(x => { if (x?.fondo && document.contains(img)) img.insertAdjacentHTML("afterend", Img.html(Img.tmdb(x.fondo, "w780"))); }).catch(() => {});
  });
}

/** «Ahora»: tus canales favoritos, los que más ves y, si faltan, los primeros de la lista. Solo los que tienen programación. */
function canalesAhora(n = 12) {
  const P = Catalogo.porClave, res = new Map();
  const meter = i => { if (i?.d && i.u && res.size < n && !res.has(i.c) && !Caidos.es(i.c) && Catalogo.ahora(i.c)[0]) res.set(i.c, i); };
  Perfil.fav.forEach(c => meter(P.get(c))); Perfil.rec.forEach(c => meter(P.get(c)));
  if (res.size < n) for (const i of Catalogo.items) { if (res.size >= n) break; if (i.t === "TV") meter(i); }
  return [...res.values()];
}

/** «Esta noche»: lo más largo con foto que empieza en la franja de máxima audiencia en cada canal (los tuyos, primero). De madrugada y ya empezada la noche, nada. */
function estaNoche(n = 16, d = new Date()) {
  const ahora = d.getTime() / 1000;
  if (d.getHours() < 6) return [];
  const ini = d.setHours(20, 50, 0, 0) / 1000, fin = ini + 3.2 * 3600, P = Catalogo.porClave, res = new Map(), titulos = new Set();
  const meter = i => {
    if (!i?.d || res.size >= n || res.has(i.c) || !Catalogo.extra[i.c]) return;
    const p = programasDe(i.c).filter(([a, b]) => a >= Math.max(ini, ahora) && a <= fin && b - a >= 2400 && Catalogo.extra[i.c][a]?.[0]).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
    if (!p || titulos.has(p[2]) || partidoDe(i, p[0])) return;
    titulos.add(p[2]); res.set(i.c, { c: `prog:${i.c}|${p[0]}`, prog: p, de: i, n: tituloPrograma(p[2]), foto: Guia.foto(Catalogo.extra[i.c][p[0]][0]), l: Catalogo.logo(i) });
  };
  Perfil.fav.forEach(c => meter(P.get(c))); Perfil.rec.forEach(c => meter(P.get(c)));
  for (const i of Catalogo.items) { if (res.size >= n) break; if (i.t === "TV") meter(i); }
  return res.size < 4 ? [] : [...res.values()].sort((a, b) => a.prog[0] - b.prog[0]);
}

/** Una fila de tarjetas con su título; ver: a dónde lleva «Ver todo»; clase: "diez" (con el puesto en grande). */
/** Cuántas tarjetas de esas se ven de una vez (y una más). */
const caben = it => Math.ceil(innerWidth / (it.d || it.ancha ? 236 : innerWidth < 700 ? 116 : 148)) + 1;
const filaHTML = (f, i) => `<div class="fila-titulo">${esc(f.titulo)}${botonVer(f)}</div>
    <div class="carril"><div class="fila ${f.clase || ""}" data-fila="${i}">${f.items.slice(0, caben(f.items[0])).map(tarjeta).join("")}${botonVer(f, true)}</div></div>`;
/** «Ver todo»: junto al título (dedo y ratón) y al final de la fila (también con el mando: se llega con ▶). ver: a dónde lleva; filtro: el género o el grupo. */
const botonVer = ({ ver, filtro }, alFinal = false) => ver || filtro ? `<button class="${alFinal ? "ver-mas" : "ver-todo"}" ${ver ? `data-ver="${esc(ver)}"` : `data-filtro="${esc(filtro)}"`}>${alFinal ? icono("flecha_der") + "<b>Ver todo</b>" : "Ver todo"}</button>` : "";
/** Cuántas tarjetas tiene ya puestas una fila. */
const puestas = fila => fila.children.length - fila.querySelectorAll(".ver-mas").length;
/** Las tarjetas que quedan a la derecha, fuera de la vista: se ponen después, fila a fila, cuando la pantalla ya se ha enseñado. */
const Resto = {
  cola: [],
  seguir() { if (this.cola.length) (window.requestIdleCallback || (f => setTimeout(f, 40)))(() => { this.una(); this.seguir(); }, { timeout: 300 }); },
  una() {
    const [fila, items] = this.cola.shift() || [];
    if (!fila?.isConnected) return;
    const tmp = document.createElement("div"); tmp.innerHTML = items.slice(puestas(fila)).map(tarjeta).join("");
    const mas = fila.querySelector(".ver-mas");
    activarTarjetas(tmp, items); completarAnchas(tmp); mas ? mas.before(...tmp.children) : fila.append(...tmp.children);
  },
  /** La fila donde está esa tarjeta, ya (si es de las que faltan). */
  la(c) {
    const i = this.cola.findIndex(([, items]) => items.some(x => x.c === c));
    if (i >= 0) { this.cola.unshift(...this.cola.splice(i, 1)); this.una(); }
    return i >= 0;
  },
  /** Todas, ya (para volver a donde se estaba, o si se va a mover con las flechas). */
  ya() { while (this.cola.length) this.una(); },
};
function activarFilas(c, filas) {
  Resto.cola = [];
  filas.forEach((f, i) => { const fila = c.querySelector(`[data-fila="${i}"]`); activarTarjetas(fila, f.items); if (f.items.length > puestas(fila)) Resto.cola.push([fila, f.items]); });
  Resto.seguir();
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => ir(b.dataset.ver));
  completarAnchas(c);
}

async function mostrarInicio(suave = false) {
  estado.seccion = "Inicio";
  const P = Catalogo.porClave, item = c => P.get(c), hay = t => Catalogo.items.some(i => i.t === t);
  const primeros = (tipo, orden) => Catalogo.ordenar(tipo === "TV" ? Catalogo.filtrar(tipo) : Gustos.mios(Catalogo.filtrar(tipo)), orden).slice(0, 24).map(i => vista(i));
  const novedades = Novedades.delPerfil().map(([c, { n }]) => P.has(c)
    ? vista(P.get(c), { nov: n === 1 ? "1 capítulo nuevo" : `${n} capítulos nuevos` }) : null).filter(Boolean);
  const seguir = aMedias(), partidos = partidosConDatos().slice(0, 24), noche = estaNoche();
  // Cada cosa, una sola vez: el canal que da un partido sale en «Partidos de hoy», y tus canales van los primeros de «Ahora en directo»
  const conPartido = new Set(partidos.flatMap(p => p.canales.map(k => k.c))), todosAhora = canalesAhora(16).map(i => vista(i)), ahora = todosAhora.filter(i => !(i.m && conPartido.has(i.c)));
  // Lo que se recomienda (recomendar.js): «Para ti», lo parecido a lo último que viste y dos o tres ideas para hoy
  const reco = Recomendar.filas(), paraTi = reco.find(f => f.clave === "para-ti"), como = reco.find(f => f.clave.startsWith("como:")), otras = reco.filter(f => f !== paraTi && f !== como).slice(0, 3);
  const favoritos = Perfil.fav.map(item).filter(Boolean).slice(0, 40), yaSale = new Set(todosAhora.map(i => i.c));
  const filas = [
    ahora.length ? { titulo: "Ahora en directo", items: ahora, ver: "#/s/TV" } : { titulo: "Canales", items: hay("TV") ? primeros("TV", "lista") : [], ver: "#/s/TV" },
    { titulo: "Seguir viendo", items: seguir },
    { titulo: "Esta noche", items: noche, ver: "#/s/Guía" },
    { titulo: "Capítulos nuevos", items: novedades },
    paraTi && { ...paraTi, items: paraTi.items.map(i => vista(i)), ver: "#/cine" },
    { titulo: "Descargas", ver: "#/s/Guardado", items: Object.values(bajadas()).map(b => {
      if (P.has(b.clave)) return vista(P.get(b.clave));
      const x = Catalogo.episodios.get(b.clave);
      return x ? vista(x.serie, { c: b.clave, ep: x.ep.t, ancha: true, fondo: fondoDe(x.serie) }) : null;
    }).filter(Boolean) },
    { titulo: ahora.length ? "Más canales tuyos" : "Tus canales", items: favoritos.filter(i => i.d && !yaSale.has(i.c)).map(i => vista(i)), ver: "#/s/Favoritos" },
    { titulo: "Películas recién añadidas", items: hay("Películas") ? primeros("Películas", "recientes") : [], ver: "#/s/Películas" },
    como && { ...como, items: como.items.map(i => vista(i)) },
    { titulo: "Tu lista de pelis y series", items: favoritos.filter(i => !i.d).map(i => vista(i)), ver: "#/s/Favoritos" },
    { titulo: "Series", items: hay("Series") ? primeros("Series", "recientes") : [], ver: "#/s/Series" },
    ...otras.map(f => ({ ...f, items: f.items.map(i => vista(i)) })),
    { titulo: "Vistos hace poco", items: Perfil.rec.map(item).filter(i => i && !(i.d && yaSale.has(i.c))).slice(0, 20).sort((a, b) => a.d - b.d).map(i => vista(i)), ver: "#/s/Vistos" },
  ].filter(f => f?.items.length);
  const destacados = Destacado.elegir({ partidos, seguir, ahora: todosAhora, nuevo: paraDestacar() }), nueva = Actualizar.nueva();
  const firma = JSON.stringify([Deportes.activo() ? Deportes.favoritos().map(e => [e.dep + e.id, Deportes.siguienteDe(e)?.id]) : [], nueva?.version, destacados.map(d => [d.clave, d.titulo, d.vivo, d.foto]),
    partidos.map(p => [p.equipos, p.ini <= Date.now() / 1000, p.m ? p.m.id : 0, !!p.m?.fav]),
    filas.map(f => [f.titulo, f.items.map(x => [x.c, x.f, Math.round((x.p || 0) * 50), x.e, x.foto, x.l, x.m ? x.m.id : 0])])]);
  if (suave && firma === estado.firmaInicio && $(".fila")) return;   // nada nuevo: no tocar
  estado.firmaInicio = firma;
  const c = marco("Inicio", false, { cartel: destacados.length > 0 }), [primera, ...resto] = filas;
  c.innerHTML = `${Destacado.html(destacados)}<div class="debajo">${nueva ? `<button class="aviso-version" data-version>${icono("bajar")}<span><b>Versión ${esc(nueva.version)} disponible</b><small>Toca para actualizar sin salir de la app</small></span></button>` : ""}
    ${primera ? filaHTML(primera, 0) : ""}${filaPartidos(partidos, "Partidos de hoy", "partidos", "#/s/Deportes")}${filaEquipos()}${resto.map((f, i) => filaHTML(f, i + 1)).join("")}
    ${filas.length ? "" : vacioHTML("tv", "Aún no hay nada que ver", "Añade los canales que emiten en abierto, que son gratis, o la lista de tu proveedor.", "Añadir contenido", "#/fuentes")}</div>`;
  activarFilas(c, filas);
  activarPartidos(c, partidos);
  Destacado.activar(c, destacados, filas.flatMap(f => f.items));
  c.querySelector("[data-version]")?.addEventListener("click", () => dialogoActualizar());
  flechasEnFilas(c);
  if (conTeclado()) restaurarFoco();
  setTimeout(() => Bienvenida.siToca(), 600);                       // la primera vez: cómo funciona la app
}

/** Para la cartelera: de lo nuevo, lo que tiene buena nota y sinopsis (cada día, otras). tuyas: y, entre medias, de lo que se te recomienda. */
function paraDestacar(cuantas = 2, tuyas = false) {
  const bien = i => i.sin && i.l && i.r >= 6.3, l = filasCine().filter(f => f.nuevas).flatMap(f => f.items).filter(bien), dia = Math.floor(Date.now() / 864e5);
  const nuevas = Array.from({ length: cuantas }, (_, k) => l[(dia * 3 + k * 5) % l.length]), mias = tuyas ? (Recomendar.filas()[0]?.items || []).filter(bien).slice(0, 3) : [];
  return [...new Set([mias[0], nuevas[0], mias[1], ...nuevas.slice(1), mias[2]].filter(Boolean))].slice(0, cuantas).map(i => vista(i));
}

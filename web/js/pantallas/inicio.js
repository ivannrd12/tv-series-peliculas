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

function tarjetaPartido(p, i) {
  const ahora = Date.now() / 1000, enJuego = p.ini <= ahora, m = p.m;
  const img = (src, cls = "") => src ? `<img class="${cls}" loading="lazy" src="${esc(src)}" alt="" onerror="this.remove()">` : "";
  return `<button class="partido ${enJuego ? "en-juego" : ""} ${m && m.fav ? "favorito" : ""}" data-p="${i}" data-clave="partido:${i}">
    <span class="cuando">${enJuego ? "● En directo" : hora(p.ini)}${m && m.fav ? `<i class="dorado">★</i>` : ""}${m ? img(logoLiga(m.liga), "comp") : ""}</span>
    ${m ? `<span class="cara">${img(logoEquipo(m.local))}<b>${esc(m.local.n)}</b></span><span class="cara">${img(logoEquipo(m.visit))}<b>${esc(m.visit.n)}</b></span>`
      : `<b>${esc(p.equipos)}</b>`}
    <small>${esc([...new Set([p.competicion, p.fase].filter(Boolean))].join(" · "))}</small>
    <small class="canal">${esc(p.canales[0].n)}${p.canales.length > 1 ? ` y ${p.canales.length - 1} más` : ""}</small>
  </button>`;
}

/** Partidos de hoy: con datos de deportes, sus escudos; los de tus equipos, primero. */
function partidosConDatos() {
  return partidosDeHoy().map(p => {
    const f = Deportes.emparejar(p);
    return f ? { ...p, m: { ...f, fav: Deportes.esFavorito(f.local.id, f.deporte) || Deportes.esFavorito(f.visit.id, f.deporte) } } : p;
  }).sort((a, b) => (b.m?.fav ? 1 : 0) - (a.m?.fav ? 1 : 0) || a.ini - b.ini);
}
/** Partido: con datos de fútbol, su ficha; si no, si ya ha empezado se abre (con sus canales para cambiar con ▲ ▼) y si no, se dice la hora. */
function abrirPartido(p) {
  if (p.m) return ir("#/partido/" + p.m.id);
  if (p.ini > Date.now() / 1000 + 5 * 60)
    return dialogoPrograma(p.canales[0], p.ini, p.equipos, () => reproducir(p.canales[0].c, 0, p.canales.map(x => x.c)));
  reproducir(p.canales[0].c, 0, p.canales.map(x => x.c));
}
const filaPartidos = (partidos, titulo = "Partidos de hoy") => partidos.length ? `<div class="fila-titulo">${icono("deportes")} ${titulo}</div>
    <div class="carril"><div class="fila partidos" id="partidos">${partidos.map(tarjetaPartido).join("")}</div></div>` : "";
function filaEquipos() {
  const equipos = Deportes.activo() ? Deportes.favoritos() : [];
  return equipos.length ? `<div class="mis-equipos">${equipos.map(e => { const k = Deportes.claveEquipo(e.id, e.dep).slice(2);
    return `<button class="chip-equipo" data-equipo="${esc(k)}" data-clave="equipo:${esc(k)}"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()">${esc(e.n)}</button>`; }).join("")}</div>` : "";
}
function activarPartidos(c, partidos) {
  c.querySelectorAll(".chip-equipo").forEach(b => b.onclick = () => ir("#/equipo/" + b.dataset.equipo));
  c.querySelectorAll(".partido").forEach(b => { b.partido = partidos[+b.dataset.p]; b.onclick = () => abrirPartido(b.partido); });
}

/** Lo que dejaste a medias, listo para pintar. */
function aMedias() {
  return Perfil.seguirViendo().map(([clave, [pos, dur]]) => {
    if (Catalogo.porClave.has(clave)) return vista(Catalogo.porClave.get(clave));
    const x = Catalogo.episodios.get(clave);
    return x ? vista(x.serie, { c: clave, ep: x.ep.t, p: pos / dur, falta: dur - pos }) : null;
  }).filter(Boolean);
}

/** «Ahora»: tus canales favoritos, los que más ves y, si faltan, los primeros de la lista. Solo los que tienen programación. */
function canalesAhora(n = 12) {
  const P = Catalogo.porClave, res = new Map();
  const meter = i => { if (i?.d && i.u && res.size < n && !res.has(i.c) && !Caidos.es(i.c) && Catalogo.ahora(i.c)[0]) res.set(i.c, i); };
  Perfil.fav.forEach(c => meter(P.get(c))); Perfil.rec.forEach(c => meter(P.get(c)));
  if (res.size < n) for (const i of Catalogo.items) { if (res.size >= n) break; if (i.t === "TV") meter(i); }
  return [...res.values()];
}

/** Una fila de tarjetas con su título; ver: a dónde lleva «Ver todo». */
const filaHTML = ({ titulo, items, ver }, i) => `<div class="fila-titulo">${esc(titulo)}${ver ? `<button class="ver-todo" data-ver="${esc(ver)}">Ver todo ${icono("flecha_der")}</button>` : ""}</div>
    <div class="carril"><div class="fila" data-fila="${i}">${items.map(tarjeta).join("")}</div></div>`;
function activarFilas(c, filas) {
  filas.forEach((f, i) => activarTarjetas(c.querySelector(`[data-fila="${i}"]`), f.items));
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => ir(b.dataset.ver));
}

async function mostrarInicio(suave = false) {
  estado.seccion = "Inicio";
  const P = Catalogo.porClave, item = c => P.get(c), hay = t => Catalogo.items.some(i => i.t === t);
  const primeros = (tipo, orden) => Catalogo.ordenar(Catalogo.filtrar(tipo), orden).slice(0, 24).map(i => vista(i));
  const novedades = Novedades.delPerfil().map(([c, { n }]) => P.has(c)
    ? vista(P.get(c), { nov: n === 1 ? "1 capítulo nuevo" : `${n} capítulos nuevos` }) : null).filter(Boolean);
  const seguir = aMedias(), ahora = canalesAhora().map(i => vista(i));
  const filas = [
    ahora.length ? { titulo: "Ahora en la tele", items: EN_ESCRITORIO && innerWidth >= 1080 && ahora.length >= 3 ? ahora.slice(6) : ahora, ver: "#/s/Guía" } : { titulo: "Canales", items: hay("TV") ? primeros("TV", "lista") : [], ver: "#/s/TV" },
    { titulo: "Seguir viendo", items: seguir },
    { titulo: "Capítulos nuevos", items: novedades },
    { titulo: "Descargas", ver: "#/s/Guardado", items: Object.values(bajadas()).map(b => {
      if (P.has(b.clave)) return vista(P.get(b.clave));
      const x = Catalogo.episodios.get(b.clave);
      return x ? vista(x.serie, { c: b.clave, ep: x.ep.t }) : null;
    }).filter(Boolean) },
    { titulo: "Favoritos", items: Perfil.fav.map(item).filter(Boolean).slice(0, 30).map(i => vista(i)), ver: "#/s/Favoritos" },
    { titulo: "Vistos hace poco", items: Perfil.rec.map(item).filter(Boolean).slice(0, 20).map(i => vista(i)), ver: "#/s/Vistos" },
    { titulo: "Películas recientes", items: hay("Películas") ? primeros("Películas", "recientes") : [], ver: "#/s/Películas" },
    { titulo: "Series", items: hay("Series") ? primeros("Series", "recientes") : [], ver: "#/s/Series" },
    { titulo: "Cine gratis", items: Catalogo.items.filter(i => i.t === "Películas").length < 30 ? CineGratis.seleccion().slice(0, 20).map(i => ({ ...vista(i), fila: i.fila })) : [], ver: "#/gratis" },
  ].filter(f => f.items.length);
  const partidos = partidosConDatos(), destacados = Destacado.elegir({ partidos, seguir, ahora }), nueva = Actualizar.nueva();
  const firma = JSON.stringify([Deportes.activo() ? Deportes.favoritos().map(e => e.dep + e.id) : [], nueva?.version, destacados.map(d => [d.clave, d.titulo, d.sobre]),
    partidos.map(p => [p.equipos, p.ini <= Date.now() / 1000, p.m ? p.m.id : 0, !!p.m?.fav]),
    filas.map(f => [f.titulo, f.items.map(x => [x.c, x.f, Math.round((x.p || 0) * 50), x.e, x.m ? x.m.id : 0])])]);
  if (suave && firma === estado.firmaInicio && $(".fila")) return;   // nada nuevo: no tocar
  estado.firmaInicio = firma;
  const c = marco("Inicio");
  c.innerHTML = `${nueva ? `<button class="aviso-version" data-version>${icono("bajar")}<span><b>Versión ${esc(nueva.version)} disponible</b><small>Toca para actualizar sin salir de la app</small></span>${icono("flecha_der")}</button>` : ""}
    <div class="portada">${Destacado.html(destacados)}${Destacado.ahoraHTML(ahora)}</div>${filaPartidos(partidos)}${filaEquipos()}${filas.map(filaHTML).join("")}`;
  activarFilas(c, filas);
  activarPartidos(c, partidos);
  Destacado.activar(c, destacados, filas.flatMap(f => f.items), ahora);
  c.querySelector("[data-version]")?.addEventListener("click", () => dialogoActualizar());
  flechasEnFilas(c);
  if (conTeclado()) restaurarFoco();
  setTimeout(() => Bienvenida.siToca(), 600);                       // la primera vez: cómo funciona la app
}

/* =============================================================================
   pantallas/inicio.js — Inicio: partidos de hoy y filas (capítulos nuevos, seguir
   viendo, descargas, vistos, favoritos y lo último de cada sección).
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
  else if (["TV", "Deportes", "Favoritos"].includes(estado.seccion)) repintarSinMover();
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

async function mostrarInicio(suave = false) {
  estado.seccion = "Inicio";
  const P = Catalogo.porClave, item = c => P.get(c);
  const seguir = Perfil.seguirViendo().map(([clave, [pos, dur]]) => {
    if (P.has(clave)) return vista(P.get(clave));
    const x = Catalogo.episodios.get(clave);
    return x ? vista(x.serie, { c: clave, ep: x.ep.t, p: pos / dur }) : null;
  }).filter(Boolean);
  const primeros = (tipo, orden) => Catalogo.ordenar(Catalogo.filtrar(tipo), orden).slice(0, 30).map(i => vista(i));
  const novedades = Novedades.delPerfil().map(([c, { n }]) => P.has(c)
    ? vista(P.get(c), { nov: n === 1 ? "1 capítulo nuevo" : `${n} capítulos nuevos` }) : null).filter(Boolean);
  const filas = [
    ["Capítulos nuevos", novedades],
    ["Seguir viendo", seguir],
    ["Descargas", Object.values(bajadas()).map(b => {
      if (P.has(b.clave)) return vista(P.get(b.clave));
      const x = Catalogo.episodios.get(b.clave);
      return x ? vista(x.serie, { c: b.clave, ep: x.ep.t }) : null;
    }).filter(Boolean)],
    ["Vistos hace poco", Perfil.rec.map(item).filter(Boolean).slice(0, 20).map(i => vista(i))],
    ["Favoritos", Perfil.fav.map(item).filter(Boolean).map(i => vista(i))],
    ["TV en directo", primeros("TV", "lista")], ["Deportes", primeros("Deportes", "lista")],
    ["Películas recientes", primeros("Películas", "recientes")], ["Series", primeros("Series", "recientes")],
  ].filter(f => f[1].length).map(([titulo, items]) => ({ titulo, items }));
  // Con datos de deportes: escudos y los de tus equipos favoritos primero
  const partidos = partidosDeHoy().map(p => {
    const f = Deportes.emparejar(p);
    return f ? { ...p, m: { ...f, fav: Deportes.esFavorito(f.local.id, f.deporte) || Deportes.esFavorito(f.visit.id, f.deporte) } } : p;
  }).sort((a, b) => (b.m?.fav ? 1 : 0) - (a.m?.fav ? 1 : 0) || a.ini - b.ini);
  const firma = JSON.stringify(Deportes.activo() ? Deportes.favoritos().map(e => e.dep + e.id) : []) + JSON.stringify(partidos.map(p => [p.equipos, p.ini <= Date.now() / 1000, p.m ? p.m.id : 0, !!p.m?.fav]))
    + JSON.stringify(filas.map(f => [f.titulo, f.items.map(x => [x.c, x.f, Math.round((x.p || 0) * 50), x.e, x.m ? x.m.id : 0])]));
  if (suave && firma === estado.firmaInicio && $(".fila")) return;   // nada nuevo: no tocar
  estado.firmaInicio = firma;
  const c = marco("Inicio");
  const filaPartidos = partidos.length ? `<div class="fila-titulo">${icono("deportes")} Partidos de hoy</div>
    <div class="carril"><div class="fila partidos" id="partidos">${partidos.map(tarjetaPartido).join("")}</div></div>` : "";
  const equipos = Deportes.activo() ? Deportes.favoritos() : [];
  const filaEquipos = equipos.length ? `<div class="mis-equipos">${equipos.map(e => { const k = Deportes.claveEquipo(e.id, e.dep).slice(2);
    return `<button class="chip-equipo" data-equipo="${esc(k)}" data-clave="equipo:${esc(k)}"><img src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()">${esc(e.n)}</button>`; }).join("")}</div>` : "";
  c.innerHTML = filaPartidos + filaEquipos + filas.map((f, i) => `<div class="fila-titulo">${esc(f.titulo)}</div>
    <div class="carril"><div class="fila" data-fila="${i}">${f.items.map(tarjeta).join("")}</div></div>`).join("");
  filas.forEach((f, i) => activarTarjetas(c.querySelector(`[data-fila="${i}"]`), f.items));
  c.querySelectorAll(".chip-equipo").forEach(b => b.onclick = () => ir("#/equipo/" + b.dataset.equipo));
  // Partido: si ya ha empezado se abre (con sus canales para cambiar con ▲ ▼); si no, se dice la hora
  c.querySelectorAll(".partido").forEach(b => { b.partido = partidos[+b.dataset.p]; b.onclick = () => {
    const p = b.partido;
    if (p.m) return ir("#/partido/" + p.m.id);                       // con datos de fútbol: su ficha
    if (p.ini > Date.now() / 1000 + 5 * 60)
      return dialogoPrograma(p.canales[0], p.ini, p.equipos, () => reproducir(p.canales[0].c, 0, p.canales.map(x => x.c)));
    reproducir(p.canales[0].c, 0, p.canales.map(x => x.c));
  }; });
  flechasEnFilas(c);
  if (conTeclado()) restaurarFoco();
  setTimeout(() => Bienvenida.siToca(), 600);                       // la primera vez: cómo funciona la app
}

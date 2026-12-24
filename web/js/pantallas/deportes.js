/* =============================================================================
   pantallas/deportes.js — Deportes: el partido grande de arriba, los que se están jugando,
   los de hoy y los de mañana, tus equipos y los canales de deportes.
   La ficha de un partido: pantallas/partido.js · la de un equipo: pantallas/equipo.js
   ============================================================================= */

/** Los de mañana que ya salen en la guía de algún canal tuyo (y los de tus equipos, salgan o no). */
function partidosDeManana(yaPuestos) {
  if (!Deportes.activo()) return [];
  const d = new Date(); d.setHours(24, 0, 0, 0);
  const desde = d / 1000 + 6 * 3600, hasta = desde + 24 * 3600, ya = new Set(yaPuestos.map(p => p.m?.id));
  return Deportes.partidos.filter(f => f.ini >= desde && f.ini < hasta && !ya.has(f.id)).map(f => {
    const fav = Deportes.esFavorito(f.local.id, f.deporte) || Deportes.esFavorito(f.visit.id, f.deporte);
    return { ini: f.ini, m: { ...f, fav }, equipos: `${f.local.n} - ${f.visit.n}`, competicion: f.comp || "", fase: "", canales: Deportes.canalesDe(f.id) };
  }).filter(p => p.canales.length || p.m.fav).sort((a, b) => b.m.fav - a.m.fav || a.ini - b.ini).slice(0, 24);
}

async function mostrarDeportes() {
  estado.seccion = "Deportes"; estado.tipo = "Deportes";
  const hoy = partidosConDatos(), ya = Date.now() / 1000, manana = partidosDeManana(hoy);
  const vivos = hoy.filter(p => p.ini <= ya), luego = hoy.filter(p => p.ini > ya), todos = [...vivos, ...luego, ...manana];
  // Arriba: el de tu equipo; si no, lo que se está jugando, y si no, lo siguiente
  const conDatos = todos.filter(p => p.m), destacados = [...conDatos.filter(p => p.m.fav), ...conDatos.filter(p => !p.m.fav)].slice(0, 4).map(p => Destacado.dePartido(p));
  const c = marco("Deportes", false, { cartel: destacados.length > 0 });
  const bloque = (l, titulo, id, desde) => filaPartidos(l, titulo, id, "", desde);
  c.innerHTML = `${Destacado.html(destacados)}<div class="debajo">
    ${vivos.length > 3 ? bloque(vivos, "Jugándose ahora", "partidos-ahora", 0) + bloque(luego, "Más tarde", "partidos", vivos.length) : bloque([...vivos, ...luego], "Partidos de hoy", "partidos", 0)}
    ${filaEquipos()}${bloque(manana, "Mañana", "partidos-manana", vivos.length + luego.length)}
    ${Deportes.activo() && !Deportes.favoritos().length ? `<button class="invita" data-equipos>${icono("estrella")}<span><b>Elige tus equipos</b><small>Sus partidos saldrán los primeros, con su ficha y sus avisos</small></span></button>` : ""}
    <div class="fila-titulo">Canales de deportes</div>${rejillaHTML("Deportes")}</div>`;
  activarPartidos(c, todos);
  c.querySelector("[data-equipos]")?.addEventListener("click", () => elegirEquiposFavoritos());
  Destacado.activar(c, destacados);
  flechasEnFilas(c);
  await activarRejilla(c, "Deportes");
  if (conTeclado()) restaurarFoco();
}

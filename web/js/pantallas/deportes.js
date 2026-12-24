/* =============================================================================
   pantallas/deportes.js — Deportes, de arriba abajo: el partido grande, lo que se está
   jugando, tus equipos, lo de hoy por deportes, las demás pruebas en directo (motor, esquí…),
   los próximos días (en pequeño y por días) y los canales.
   La ficha de un partido: pantallas/partido.js · la de un equipo: pantallas/equipo.js · tus equipos: pantallas/equipos.js
   ============================================================================= */

/** De qué deporte es un partido de hoy ("Fútbol", "Baloncesto"…). */
function deporteDePartido(p) {
  const m = p.m, k = m ? (m.propio ? m.juego : { soccer: "futbol", basketball: "baloncesto", wnba: "baloncesto", ncaa: "baloncesto", football: "futbol americano", ncaaf: "futbol americano", hockey: "hockey" }[m.deporte]) : deporteGuia(p.competicion, p.que);
  return NOMBRE_DEPORTE[k] || "Otros";
}
/** Los de hoy en filas: si son muchos y de varios deportes, una por deporte (los que tienen solo uno o dos, juntos). */
function filasDeHoy(partidos) {
  const grupos = new Map();
  for (const p of partidos) { const d = deporteDePartido(p); grupos.set(d, [...(grupos.get(d) || []), p]); }
  const grandes = [...grupos].filter(([d, l]) => l.length > 2 && d !== "Otros").sort((a, b) => (b[0] === "Fútbol") - (a[0] === "Fútbol") || b[1].length - a[1].length);
  if (partidos.length < 8 || grupos.size < 2 || !grandes.length) return [["Partidos de hoy", partidos]];
  const resto = partidos.filter(p => !grandes.some(([d]) => d === deporteDePartido(p)));
  return [...grandes.map(([d, l]) => [`${d} hoy`, l]), ["Más partidos", resto]].filter(([, l]) => l.length);
}

/** Las pruebas en directo que no son partidos, como tarjetas de programa. */
const masDeporte = () => otrosDirectos().slice(0, 24).map(x => ({ c: `prog:${x.canal.c}|${x.ini}`, prog: [x.ini, x.fin, x.t], de: x.canal, n: x.t, sub: x.sub,
  foto: Guia.foto(Catalogo.extra[x.canal.c]?.[x.ini]?.[0]), l: Catalogo.logo(x.canal) }));

// ------------------------------------------------------------- próximos días
/** Un partido de otro día, en pequeño: los dos equipos, la hora y el canal (o la competición, si aún no se sabe). */
const tarjetaProximo = (x, conDia = false) => { const m = x.m, eq = e => `<span class="px-eq">${Img.html(logoEquipo(e), "", `loading="lazy"`)}<b>${esc(e.n)}</b></span>`;
  return `<button class="prox ${x.fav ? "suyo" : ""}" data-px="${m.id}" data-clave="prox:${m.id}" aria-label="${esc(`${m.local.n} – ${m.visit.n}, ${hora(x.ini)}`)}"><span class="px-equipos">${eq(m.local)}${eq(m.visit)}</span>
    <span class="px-cuando"><b>${hora(x.ini)}</b><small class="${x.canales.length ? "en-canal" : ""}">${conDia && diaCorto(x.ini) !== "Hoy" ? diaCorto(x.ini) + ", " : ""}${esc(x.canales[0]?.n || m.comp)}</small></span></button>`; };
const Proximos = {
  dia: "", hechos: new Map(),                     // día → lista (mientras la app está abierta; los datos se guardan 12 h)
  html() {
    if (!Deportes.activo()) return "";
    const dias = Deportes.dias(), nombre = (d, i) => { const x = new Date(d + "T12:00:00"); return i ? x.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(/[.,]/g, "").replace(/^./, l => l.toUpperCase()) : "Mañana"; };
    if (!dias.includes(this.dia)) this.dia = "";
    return `<section class="proximos"><div class="fila-titulo">Próximos partidos</div>
      <nav class="chips px-dias" aria-label="Día">${dias.map((d, i) => `<button class="chip ${d === this.dia ? "activo" : ""}" data-dia="${d}" data-clave="dia:${d}">${nombre(d, i)}</button>`).join("")}</nav>
      <div class="px-caja">${this.dia && this.hechos.has(this.dia) ? this.lista(this.hechos.get(this.dia)) : `<div class="px-lista">${`<i class="prox hueco"></i>`.repeat(4)}</div>`}</div></section>`;
  },
  lista: l => l.length ? `<div class="carril"><div class="fila px-lista ${l.length > 5 ? "dos" : ""}">${l.map(x => tarjetaProximo(x)).join("")}</div></div>` : `<p class="fp-nota">Ese día no juega nadie de lo que sigues.</p>`,
  activar(c) {
    const s = c.querySelector(".proximos"); if (!s) return;
    s.querySelectorAll("[data-dia]").forEach(b => b.onclick = () => this.poner(s, b.dataset.dia));
    this.alPintar(s);
    if (!this.dia || !this.hechos.has(this.dia)) this.primero(s);
  },
  alPintar(s) { s.querySelectorAll("[data-px]").forEach(b => { b.onclick = () => ir("#/partido/" + b.dataset.px); }); flechasEnFilas(s); },
  async traer(dia) { const l = await Deportes.delDia(dia); this.hechos.set(dia, l); return l; },
  /** Al entrar: el primer día en que juega alguien (en Navidad, mañana no hay nada). */
  async primero(s) {
    for (const d of this.dia ? [this.dia] : Deportes.dias()) {
      const l = await this.traer(d).catch(() => null);
      if (!s.isConnected || (this.dia && this.dia !== d)) return;
      if (l?.length || this.dia) return this.poner(s, d);
      if (!l) break;
      s.querySelector(`[data-dia="${d}"]`)?.classList.add("vacio");
    }
    if (s.isConnected && !this.dia) s.querySelector(".px-caja").innerHTML = `<p class="fp-nota">No hay partidos en los próximos días, o no se han podido cargar.</p>`;
  },
  async poner(s, dia) {
    this.dia = dia;
    s.querySelectorAll("[data-dia]").forEach(b => b.classList.toggle("activo", b.dataset.dia === dia));
    const b = s.querySelector(`[data-dia="${dia}"]`), tira = b.parentElement;             // (solo la tira de días: scrollIntoView movería la página entera)
    if (b.offsetLeft + b.offsetWidth > tira.scrollLeft + tira.clientWidth || b.offsetLeft < tira.scrollLeft) tira.scrollLeft = b.offsetLeft - 40;
    const caja = s.querySelector(".px-caja"), pintar = l => { caja.innerHTML = l ? this.lista(l) : `<p class="fp-nota">No se han podido cargar. Comprueba tu conexión.</p>`; this.alPintar(s); };
    if (this.hechos.has(dia)) return pintar(this.hechos.get(dia));
    caja.classList.add("cargando-dia");
    const l = await this.traer(dia).catch(() => null);
    caja.classList.remove("cargando-dia");
    if (s.isConnected && this.dia === dia) pintar(l);
  },
};
Eventos.escuchar("perfil", () => { Proximos.hechos.clear(); Proximos.dia = ""; });
Eventos.escuchar("guia", () => Proximos.hechos.clear());

async function mostrarDeportes() {
  estado.seccion = "Deportes"; estado.tipo = "Deportes";
  const hoy = partidosConDatos(), ya = Date.now() / 1000, mas = masDeporte();
  const vivos = hoy.filter(p => p.ini <= ya), luego = hoy.filter(p => p.ini > ya);
  const filas = vivos.length > 3 ? [["Jugándose ahora", vivos], ...filasDeHoy(luego)] : filasDeHoy([...vivos, ...luego]), todos = filas.flatMap(([, l]) => l);
  // Arriba: el de tu equipo; luego los de lo que sigues (primero lo que se está jugando) y, si faltan, los demás
  const peso = p => p.m.fav ? 0 : Deportes.sigue(p.m.liga) ? 1 : 2, destacados = [...vivos, ...luego].filter(p => p.m).sort((a, b) => peso(a) - peso(b)).slice(0, 5).map(p => Destacado.dePartido(p));
  const c = marco("Deportes", false, { cartel: destacados.length > 0 });
  let n = 0;
  const [primera, ...otras] = filas.map(([titulo, l], i) => { const h = filaPartidos(l, titulo, "partidos" + (i || ""), "", n); n += l.length; return h; });
  c.innerHTML = `${Destacado.html(destacados)}<div class="debajo">
    ${primera || ""}${filaEquipos() || (Deportes.activo() ? `<button class="invita" data-anadir-equipo>${icono("estrella")}<span><b>Elige tus equipos</b><small>Sus partidos saldrán los primeros, con su ficha y sus avisos</small></span></button>` : "")}
    ${otras.join("")}${mas.length ? filaHTML({ titulo: "Más deporte en directo", items: mas }, 0) : ""}${Proximos.html()}
    <div class="fila-titulo">Canales de deportes</div>${rejillaHTML("Deportes")}</div>`;
  if (mas.length) activarFilas(c, [{ items: mas }]);
  activarPartidos(c, todos);
  Proximos.activar(c);
  Destacado.activar(c, destacados);
  flechasEnFilas(c);
  await activarRejilla(c, "Deportes");
  if (conTeclado()) restaurarFoco();
}

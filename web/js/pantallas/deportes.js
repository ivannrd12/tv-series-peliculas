/* =============================================================================
   pantallas/deportes.js — Deportes, de arriba abajo: la portada, UNA fila con lo de hoy (partidos y pruebas
   de los deportes que se siguen), un renglón que se despliega con lo de los demás deportes, tus equipos y los canales.
   De serie se siguen los deportes que ve casi todo el mundo; en «Elegir deportes» se cambian, y masculino o femenino.
   Todo lo demás está en la «Agenda», una ventana que se abre desde el título de esa fila (y al
   final de ella): los partidos de hoy y de los siete días siguientes, los echen tus canales o
   no, y las demás pruebas en directo (motor, esquí, ciclismo, tenis…).
   La ficha de un partido: pantallas/partido.js · la de un equipo: pantallas/equipo.js · tus equipos: pantallas/equipos.js
   ============================================================================= */

// ------------------------------------------------------------- la agenda
/** A la derecha de una tarjeta pequeña: la hora (o «En directo», o «Aplazado») y, debajo, el canal u otra cosa. */
const cuandoYDonde = (x, donde, vivo = false) => `<span class="px-cuando">${x.m?.raro ? `<b class="px-raro">${esc(x.m.raro)}</b>` : `<span class="px-mk" ${x.m?.id && !x.m.propio ? `data-marcador="${x.m.id}" data-forma="linea"` : ""}>${vivo ? `<i class="directo">En directo</i>` : x.m?.sinHora ? `<b class="px-raro">Sin hora</b>` : `<b>${hora(x.ini)}</b>`}</span>`}${donde ? `<small class="${x.canales.length ? "en-canal" : ""}">${esc(donde)}</small>` : ""}</span>`;
/** Un partido en pequeño: los dos equipos, la hora y el canal (o, si no se sabe, la competición). conDia: si no es hoy, con el día · vivo: se está jugando · sinComp: ya lo dice el título de encima. */
const tarjetaProximo = (x, conDia = false, { vivo = false, sinComp = false } = {}) => { const m = x.m, eq = e => `<span class="px-eq">${Img.html(logoEquipo(e), "", `loading="lazy"`)}<b>${esc(e.n)}</b></span>`;
  const donde = (conDia && diaCorto(x.ini) !== "Hoy" ? diaCorto(x.ini) + ", " : "") + (x.canales[0]?.n || (!m.raro && !m.sinHora && x.ini <= Date.now() / 1000 ? "Jugándose" : sinComp ? "" : m.comp));
  return `<button class="prox ${x.fav ? "suyo" : ""}" data-px="${m.id}" data-clave="prox:${m.id}" aria-label="${esc(`${m.local.n} – ${m.visit.n}, ${m.raro || (vivo ? "en directo" : m.sinHora ? "sin hora" : hora(x.ini))}`)}"><span class="px-equipos">${eq(m.local)}${eq(m.visit)}</span>${cuandoYDonde(x, donde, vivo)}</button>`; };
/** Una prueba que no es un partido (una carrera, el esquí): qué es, la hora y el canal. */
const tarjetaPrueba = (x, i, vivo) => `<button class="prox prueba" data-prueba="${i}"><span class="px-equipos"><b class="px-que">${esc(x.t)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span>${cuandoYDonde(x, x.canales[0]?.n, vivo)}</button>`;

const Agenda = {
  dia: "", hechos: new Map(), abiertos: new Set(),   // hechos: día → { t, d } (mientras la app está abierta; los datos se guardan más) · abiertos: lo que se ha desplegado
  /** Junto al título de la fila de partidos y, al final de ella, en grande. */
  boton: (alFinal = false) => `<button class="${alFinal ? "ver-mas" : "ver-todo a-agenda"}" data-agenda data-clave="agenda${alFinal ? "-fin" : ""}">${icono("calendario")}${alFinal ? "<b>Agenda</b>" : "Agenda"}</button>`,
  hueco: `<div class="px-rejilla">${`<i class="prox hueco"></i>`.repeat(6)}</div>`,

  /** volverA: el partido que se acaba de mirar (con Atrás se vuelve aquí, al mismo día y a su lado). */
  abrir(volverA = "") {
    const dias = [hoyTexto(), ...Deportes.dias()], nombre = (d, i) => { const x = new Date(d + "T12:00:00"); return i > 1 ? x.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(/[.,]/g, "").replace(/^./, l => l.toUpperCase()) : i ? "Mañana" : "Hoy"; };
    const elegido = dias.includes(this.dia); if (!elegido) this.dia = dias[0];
    abrirDialogo(`<h3>Agenda</h3>
      <nav class="chips px-dias" aria-label="Día">${dias.map((d, i) => `<button class="chip ${d === this.dia ? "activo" : ""}" data-dia="${d}">${nombre(d, i)}</button>`).join("")}</nav>
      <div class="px-caja">${this.hueco}</div>`, s => {
      s.querySelectorAll("[data-dia]").forEach(b => b.onclick = () => this.poner(s, b.dataset.dia));
      s.addEventListener("click", e => this.pulsar(s, e.target.closest("button")));
      const listo = elegido ? this.poner(s, this.dia) : this.primero(s, dias);
      if (volverA) listo.then(() => { const b = s.querySelector(`[data-px="${volverA}"]`); if (!b) return; b.scrollIntoView({ block: "center" }); if (conTeclado()) seleccionar(b); });
    }, `[data-dia="${this.dia}"]`, "grande proximos");
  },
  /** La primera vez: hoy o, si ya no queda nada, el primer día en que haya algo. */
  async primero(s, dias) {
    for (const d of dias) {
      const x = await this.poner(s, d);
      if (!s.isConnected || this.dia !== d || !x || x.fallo) return;
      if (x.partidos.length + x.otros.length) { if (d !== dias[0] && conTeclado() && document.activeElement?.closest(".px-dias")) seleccionar(s.querySelector(`[data-dia="${d}"]`)); return; }
    }
    this.poner(s, dias[0]);
  },
  async traer(dia) {
    const y = this.hechos.get(dia);
    if (y && Date.now() - y.t < 5 * 60e3) return y.d;
    const d = await Deportes.delDia(dia);
    if (!d.faltan.length) this.hechos.set(dia, { t: Date.now(), d });          // (si ha faltado algo, la próxima vez se vuelve a pedir)
    return d;
  },
  async poner(s, dia) {
    this.dia = dia;
    s.querySelectorAll("[data-dia]").forEach(b => b.classList.toggle("activo", b.dataset.dia === dia));
    const b = s.querySelector(`[data-dia="${dia}"]`), tira = b.parentElement, caja = s.querySelector(".px-caja");
    aLaVista(b);
    caja.classList.add("cargando-dia");
    const d = await this.traer(dia).catch(e => { console.error(e); return { partidos: [], otros: [], faltan: [], fallo: true }; });
    if (!s.isConnected || this.dia !== dia) return null;
    caja.classList.remove("cargando-dia");
    b.classList.toggle("sin-nada", !d.fallo && !(d.partidos.length + d.otros.length));
    this.datos = d; caja.innerHTML = this.html(d, dia); caja.scrollTop = 0; Marcadores.alDia();
    return d;
  },

  /**
   * Los grupos de un día, en orden: lo que se está emitiendo, tus equipos, las competiciones que sigues, las que echan tus canales, las demás pruebas por
   * deporte y, plegado, los deportes que no sigues (fuera) y lo que no sale en tus canales (se ve que existe y cuánto hay).
   * [{ id, t, logo, lista, mas, fuera }]: lista, a la vista; mas, lo que sale al desplegarlo.
   */
  grupos({ partidos, otros }, esHoy) {
    const ya = Date.now() / 1000, vivo = x => esHoy && x.canales.length > 0 && x.ini <= ya, res = [], por = new Map(), orden = Object.keys(COMPETICIONES);
    const mio = x => Deportes.interesa(x), ajenos = [...partidos.filter(x => x.canales.length), ...otros].filter(x => !mio(x));       // (de otros deportes, solo lo que se puede ver)
    partidos = partidos.filter(x => mio(x) || !x.canales.length); otros = otros.filter(mio);
    const ahora = Deportes.ordenar([...partidos, ...otros].filter(vivo)), resto = partidos.filter(x => !vivo(x));
    if (ahora.length) res.push({ id: "ahora", t: "Ahora en directo", lista: ahora, mas: [], vivo: true });
    if (resto.some(x => x.fav)) res.push({ id: "tuyos", t: "Tus equipos", lista: resto.filter(x => x.fav), mas: [] });
    for (const x of resto.filter(y => !y.fav)) {
      const suya = COMPETICIONES[x.liga], otra = x.liga === "all" && !x.canales.length, k = otra ? "all" : suya ? x.liga : "n:" + normalizar(x.m.comp);
      if (!por.has(k)) por.set(k, { id: k, t: otra ? "Otras ligas" : suya ? suya[0] : x.m.comp, logo: logoLiga(x.liga), otra, sigo: x.sigo, lista: [], mas: [], n: otra ? 999 : suya ? orden.indexOf(x.liga) : 500 });
      por.get(k)[(x.sigo && mio(x)) || x.canales.length ? "lista" : "mas"].push(x);
    }
    const comps = [...por.values()].sort((a, b) => !!b.sigo - !!a.sigo || !!b.lista.length - !!a.lista.length || a.n - b.n), pruebas = new Map();
    for (const x of otros.filter(y => !vivo(y))) pruebas.set(x.que, [...(pruebas.get(x.que) || []), x]);
    for (const g of comps) if (g.otra) g.mas.sort((a, b) => a.m.comp.localeCompare(b.m.comp, "es") || a.ini - b.ini);
    return [...res, ...comps.filter(g => g.lista.length), ...[...pruebas].map(([t, lista]) => ({ id: "p:" + t, t, lista, mas: [] })),
      ...[...OtrosHoy.grupos(ajenos)].map(([t, mas]) => ({ id: "d:" + t, t, lista: [], mas: mas.sort((a, b) => a.ini - b.ini), fuera: true })), ...comps.filter(g => !g.lista.length)];
  },
  html(d, dia) {
    const esHoy = dia === hoyTexto(), grupos = this.grupos(d, esHoy), hay = d.partidos.length + d.otros.length;
    const unaTarjeta = (x, g) => x.m ? tarjetaProximo(x, false, { vivo: !!g.vivo, sinComp: !g.fuera && !["ahora", "tuyos", "all"].includes(g.id) }) : tarjetaPrueba(x, d.otros.indexOf(x), !!g.vivo || (g.fuera && esHoy && x.ini <= Date.now() / 1000)), rejilla = (l, g) => `<div class="px-rejilla">${l.map(x => unaTarjeta(x, g)).join("")}</div>`;
    this.pintarMas = id => { const g = grupos.find(x => x.id === id); return rejilla(g.mas, g); };
    const desdeCuando = (horas, n) => !horas.length ? "" : n > 1 ? `, desde las ${hora(Math.min(...horas))}` : `, a las ${hora(horas[0])}`, cuantos = l => `${l.length} ${l.length === 1 ? "partido" : "partidos"}`, logo = g => g.logo ? `<img src="${esc(g.logo)}" alt="" loading="lazy" onerror="this.remove()">` : "";
    const plegado = (g, texto) => { const si = this.abiertos.has(g.id); return `<button class="ag-mas ${g.lista.length ? "de-mas" : ""}" data-mas="${esc(g.id)}" aria-expanded="${si}">${g.lista.length ? "" : logo(g)}<span><b>${esc(texto)}</b>${g.lista.length ? "" : `<small>${g.fuera ? cuenta(g.mas.length, "directo", "directos") : cuantos(g.mas)}${desdeCuando(g.mas.filter(x => !x.m?.sinHora && !x.m?.raro).map(x => x.ini), g.mas.length)}</small>`}</span>${icono("flecha_abajo")}</button><div class="ag-dentro" ${si ? "" : "hidden"}>${si ? rejilla(g.mas, g) : ""}</div>`; };
    const falta = d.fallo ? (hay ? "Solo se ve lo que da la guía de la tele: no se han podido cargar los demás partidos." : "No se han podido cargar los partidos. Comprueba tu conexión.")
      : d.faltan.length ? `No se ha podido cargar todo: ${d.faltan.length > 3 ? "faltan partidos de varias competiciones" : `falta ${d.faltan.join(", ")}`}.` : "";
    const nada = !hay && !falta ? (esHoy ? "Hoy ya no queda nada" : "Ese día no hay nada") + `: se ha mirado en ${Object.keys(COMPETICIONES).length} competiciones, en el resto del fútbol y en la guía de tus canales.` : "";
    const abiertos = grupos.filter(g => g.lista.length), plegados = grupos.filter(g => !g.lista.length && !g.fuera), otrosDep = grupos.filter(g => g.fuera);
    return `${falta ? `<div class="ag-falta"><p>${esc(falta)}</p><button class="boton" data-otra-vez>${icono("recargar")} Reintentar</button></div>` : ""}${nada ? `<p class="fp-nota">${nada}</p>` : ""}
      ${abiertos.length ? `<div class="ag-grupos">${abiertos.map(g => `<section class="ag-g de-${g.mas.length ? 3 : Math.min(g.lista.length, 3)}"><h4 class="ag-t">${logo(g)}${esc(g.t)}</h4>${rejilla(g.lista, g)}${g.mas.length ? plegado(g, `${cuantos(g.mas)} más, sin canal en tu lista`) : ""}</section>`).join("")}</div>` : ""}
      ${otrosDep.length ? `<div class="ag-grupos plegados"><h4 class="ag-t">Otros deportes</h4>${otrosDep.map(g => `<section class="ag-g ${this.abiertos.has(g.id) ? "de-3" : "de-1"}">${plegado(g, g.t)}</section>`).join("")}</div>` : ""}
      ${plegados.length ? `<div class="ag-grupos plegados">${abiertos.length ? `<h4 class="ag-t">No salen en tus canales</h4>` : ""}${plegados.map(g => `<section class="ag-g ${this.abiertos.has(g.id) ? "de-3" : "de-1"}">${plegado(g, g.t)}</section>`).join("")}</div>` : ""}
      ${hay && !esHoy && ![...d.partidos, ...d.otros].some(x => x.canales.length) ? `<p class="fp-nota">El canal de cada uno sale cuando lo trae la guía, unos días antes.</p>` : ""}`;
  },
  async pulsar(s, b) {
    if (!b) return;
    if (b.dataset.px) { await cerrarDialogo(); history.replaceState({ ...history.state, agenda: b.dataset.px }, ""); ir("#/partido/" + b.dataset.px); }
    else if (b.dataset.prueba) {
      const x = this.datos.otros[+b.dataset.prueba], canales = x.canales.map(c => c.c), ver = () => reproducir(canales[0], 0, canales);
      if (x.ini > Date.now() / 1000 + 5 * 60) return dialogoPrograma(x.canales[0], x.ini, [x.t, x.sub].filter(Boolean).join(", "), ver);
      await cerrarDialogo(); ver();
    } else if (b.dataset.mas) {
      const id = b.dataset.mas, dentro = b.nextElementSibling, abrir = dentro.hidden;
      if (abrir && !dentro.firstElementChild) { dentro.innerHTML = this.pintarMas(id); Marcadores.alDia(); }
      dentro.hidden = !abrir; b.setAttribute("aria-expanded", abrir); this.abiertos[abrir ? "add" : "delete"](id);
      const g = b.closest(".plegados .ag-g"); if (g) { g.classList.toggle("de-3", abrir); g.classList.toggle("de-1", !abrir); }
      if (abrir) b.scrollIntoView({ block: "nearest" });
    } else if ("otraVez" in b.dataset) { seleccionar(s.querySelector(".px-dias .activo")); this.poner(s, this.dia); }
  },
};
Eventos.escuchar("perfil", () => { Agenda.hechos.clear(); Agenda.abiertos.clear(); Agenda.dia = ""; });
for (const e of ["guia", "deportes"]) Eventos.escuchar(e, () => Agenda.hechos.clear());

/** Las pruebas de hoy que no son partidos (una carrera, una etapa, un torneo) de los deportes que se siguen, para la misma fila. */
const pruebasDeHoy = () => otrosDirectos().map(x => ({ ...x, prueba: true, equipos: x.t, competicion: x.sub }));
/** «Fútbol masculino», «Baloncesto», «Tenis y pádel femenino»: con el nombre de cuál si solo se sigue uno de los dos. */
const nombreDeporte = (k, fem = null) => (DEPORTES_A_ELEGIR.find(x => x[0] === k)?.[1] || "Otros") + (fem === null || !CON_FEMENINO.includes(k) ? "" : fem ? " femenino" : " masculino");
const deportesSeguidos = () => DEPORTES_A_ELEGIR.map(x => x[0]).filter(k => Deportes.sigueDeporte(k)).map(k => { const m = Deportes.sigueDeporte(k, false), f = Deportes.sigueDeporte(k, true); return nombreDeporte(k, m === f ? null : f); });
const juntaNombres = (l, n = 4) => { const x = l.length > n ? [...l.slice(0, n - 1), `${l.length - n + 1} más`] : l; return x.length < 2 ? x.join("") : x.slice(0, -1).join(", ") + " y " + x.at(-1); };
/** Un renglón que lleva a elegir los deportes, con los que ya se siguen. */
function renglonDeportes() {
  const l = deportesSeguidos().filter(t => t !== "Todos los demás").map(t => t.toLowerCase());
  return `<button class="elige-dep" data-elegir-deportes data-clave="elegir-deportes">${icono("filtro")}<span><b>Elegir deportes</b><small>${l.length ? `Sigues ${juntaNombres(l, 5)}` : "Ahora no sigues ninguno"}</small></span>${icono("flecha_der")}</button>`;
}
/** Lo de hoy de los deportes que no se siguen: un renglón que dice cuánto hay y se despliega. */
const OtrosHoy = {
  lista: [],
  /** Por deportes: Map(nombre → partidos y pruebas). */
  grupos(l) {
    const res = new Map();
    for (const p of l) { const k = Deportes.deporteDe(p), t = k === "otros" ? "Otros" : nombreDeporte(k, Deportes.sigueDeporte(k) ? Deportes.esFemenino(p) : null); res.set(t, [...(res.get(t) || []), p]); }
    return new Map([...res].sort((a, b) => (a[0] === "Otros") - (b[0] === "Otros") || b[1].length - a[1].length));
  },
  html(l) {
    this.lista = l;
    if (!l.length) return "";
    const g = this.grupos(l), si = Agenda.abiertos.has("otros-hoy");
    return `<div class="otros-hoy"><button class="ag-mas" data-otros-hoy data-clave="otros-hoy" aria-expanded="${si}"><span><b>Otros deportes, hoy</b><small>${cuenta(l.length, "directo", "directos")}: ${esc(juntaNombres([...g.keys()].map(t => t.toLowerCase())))}</small></span>${icono("flecha_abajo")}</button>
      <div class="ag-dentro" ${si ? "" : "hidden"}>${si ? this.dentro() : ""}</div></div>`;
  },
  dentro() {
    const ya = Date.now() / 1000;
    return `<div class="ag-grupos">${[...this.grupos(this.lista)].map(([t, l]) => `<section class="ag-g de-${Math.min(l.length, 3)}"><h4 class="ag-t">${esc(t)}</h4><div class="px-rejilla">${l.map(p =>
      p.m ? tarjetaProximo({ ...p, fav: p.m.fav }, true, { vivo: p.ini <= ya }) : tarjetaPrueba({ ...p, t: p.equipos.replace(SEPARA_EQUIPOS, " – "), sub: p.competicion }, this.lista.indexOf(p), p.ini <= ya)).join("")}</div></section>`).join("")}</div>`;
  },
  activar(c) {
    const b = c.querySelector("[data-otros-hoy]"); if (!b) return;
    const caja = b.nextElementSibling;
    b.onclick = () => {
      const abrir = caja.hidden;
      if (abrir) { caja.innerHTML = this.dentro(); Marcadores.alDia(); }
      caja.hidden = !abrir; b.setAttribute("aria-expanded", abrir); Agenda.abiertos[abrir ? "add" : "delete"]("otros-hoy");
    };
    caja.onclick = e => {
      const x = e.target.closest("button"); if (!x) return;
      if (x.dataset.px) return ir("#/partido/" + x.dataset.px);
      const p = this.lista[+x.dataset.prueba]; if (p) abrirPartido(p);
    };
  },
};

async function mostrarDeportes() {
  estado.seccion = "Deportes"; estado.tipo = "Deportes";
  // Una sola fila con lo de hoy de los deportes que se siguen, en el orden de Deportes.ordenar (lo que no cabe, en la agenda). Lo de los demás, recogido debajo
  const enteros = Deportes.ordenar([...partidosConDatos(true), ...pruebasDeHoy()]), fuera = enteros.filter(p => !Deportes.interesa(p)), todos = enteros.filter(p => Deportes.interesa(p)).slice(0, 24);
  // Arriba: el de tu equipo y, después, los demás en ese mismo orden
  const conFicha = todos.filter(p => p.m && !p.m.raro), destacados = [...conFicha.filter(p => p.m.fav), ...conFicha.filter(p => !p.m.fav)].slice(0, 5).map(p => Destacado.dePartido(p));
  const c = marco("Deportes", false, { cartel: destacados.length > 0 });
  c.innerHTML = `${Destacado.html(destacados)}<div class="debajo">
    ${filaPartidos(todos, todos.some(p => p.prueba) ? "Hoy" : "Partidos de hoy", "partidos", "", true) || `<div class="hoy-nada"><span>Hoy no hay más partidos en tus canales</span><button class="boton" data-agenda data-clave="agenda">${icono("calendario")}Agenda</button></div>`}
    ${OtrosHoy.html(fuera)}
    ${filaEquipos() || (Deportes.activo() ? `<button class="invita" data-anadir-equipo>${icono("estrella")}<span><b>Elige tus equipos</b><small>Sus partidos saldrán los primeros, con su ficha y sus avisos</small></span></button>` : "")}
    ${renglonDeportes()}
    <div class="fila-titulo">Canales de deportes</div>${rejillaHTML("Deportes")}</div>`;
  activarPartidos(c, todos); OtrosHoy.activar(c);
  c.querySelectorAll("[data-agenda]").forEach(b => { b.onclick = () => Agenda.abrir(); });
  c.querySelector("[data-elegir-deportes]").onclick = () => elegirDeportes();
  Destacado.activar(c, destacados);
  flechasEnFilas(c);
  await activarRejilla(c, "Deportes");
  if (conTeclado()) restaurarFoco();
}

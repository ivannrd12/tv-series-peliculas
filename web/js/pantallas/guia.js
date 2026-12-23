/* =============================================================================
   pantallas/guia.js — Guía de programación: Todos / TV / Deportes, por horas,
   la programación de un canal, buscar programas y avisarme de uno.
   (Los datos de la guía: datos/guia.js)
   ============================================================================= */

Eventos.escuchar("guia", () => { if (estado.seccion === "Guía" && !reproductorAbierto() && !$(".dialogo-capa")) repintarSinMover(); });

async function mostrarGuia() {
  estado.seccion = "Guía";
  const c = marco("Guía");
  const elegido = FILTROS["Guía"] || {};
  const tipo = ["TV", "Deportes"].includes(elegido.tipo) ? elegido.tipo : "Todos";   // por defecto, todo
  const cat = "";
  const guardar = t => { FILTROS["Guía"] = { tipo: t }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarGuia(); };

  const chips = `<div class="filtros"><div class="chips">${["Todos", "TV", "Deportes"].map(t =>
      `<button class="chip ${t === tipo ? "activo" : ""}" data-t="${t}">${t}</button>`).join("")}
      ${Grabaciones.disponible() ? `<button class="chip" data-grabaciones>${icono("grabar")}Grabaciones</button>` : ""}
      ${ES_MOVIL ? `<button class="chip" data-avisos>${icono("campana")}Avisos${Avisos.lista().length ? ` (${Avisos.lista().length})` : ""}</button>` : ""}</div>
    ${estado.q && ES_MOVIL ? `<div class="chips"><button class="chip" data-avisar-q>${icono("campana")}Avisarme siempre de «${esc(estado.q)}»</button></div>` : ""}</div>`;
  setTimeout(() => {
    c.querySelector("[data-avisos]")?.addEventListener("click", () => ir("#/avisos"));
    c.querySelector("[data-grabaciones]")?.addEventListener("click", () => ir("#/grabaciones"));
    c.querySelector("[data-avisar-q]")?.addEventListener("click", () => elegirTipoAviso(estado.q));
  });

  if (estado.q) return buscarEnGuia(c, chips, tipo);

  // Momento elegido: "Ahora" o una de las próximas horas en punto
  const ahora = Date.now() / 1000;
  const proximas = [];
  for (let t = Math.ceil(ahora / 3600) * 3600, i = 0; i < 14; i++, t += 3600) proximas.push(t);
  let momento = proximas.includes(elegido.hora) ? elegido.hora : 0;
  const horasChips = `<div class="chips chips-hora">${[[0, "Ahora"], ...proximas.map(t => [t, horaCorta(t)])].map(([v, t]) =>
    `<button class="chip ${v === momento ? "activo" : ""}" data-h="${v}">${t}</button>`).join("")}</div>`;
  const filtros = chips.replace(/<\/div>$/, horasChips + "</div>");

  const lista = canalesGuia(tipo, cat);
  const claves = lista.map(i => i.c);
  c.innerHTML = `${filtros}
    ${lista.length ? `<div class="guia2" id="guia-filas"></div><div class="cargando" id="mas"></div>`
      : `<div class="cargando">No hay programación para estos canales todavía.</div>`}`;
  c.querySelectorAll(".chip[data-t]").forEach(b => b.onclick = () => guardar(b.dataset.t));
  c.querySelectorAll(".chip[data-h]").forEach(b => b.onclick = () => {
    FILTROS["Guía"] = { tipo, cat, hora: +b.dataset.h }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarGuia();
  });
  if (!lista.length) return;

  // Cada canal: lo que dan en el momento elegido y los dos programas siguientes,
  // en tarjetas del mismo tamaño (los títulos se leen enteros aunque el programa dure 5 min)
  const t = momento || ahora;
  const tarjeta = (it, [a, b, titulo], i) => {
    const emitiendo = a <= ahora && b > ahora;
    const hecho = emitiendo ? Math.round((ahora - a) / (b - a) * 100) : 0;
    return `<button class="guia-tarjeta ${emitiendo ? "ahora" : ""} ${i ? "luego" : ""}" data-c="${esc(it.c)}" data-ini="${a}">
      <small>${i === 0 && emitiendo ? `<i class="punto-vivo" title="Ahora"></i>` : ""}${hora(a)} – ${hora(b)}${ES_MOVIL && Avisos.tienePrograma(it.c, a) ? " " + icono("campana", "campanita") : ""}</small>
      <b>${esc(titulo)}</b>
      ${emitiendo ? `<span class="progreso"><i style="width:${hecho}%"></i></span>` : ""}</button>`;
  };
  let hechas = 0;
  const filas = $("#guia-filas");
  const pintar = () => {
    const tanda = lista.slice(hechas, hechas + 30);
    hechas += tanda.length;
    filas.insertAdjacentHTML("beforeend", tanda.map(it => {
      const progs = programasDe(it.c);
      let i = progs.findIndex(([, b]) => b > t);
      const tres = i < 0 ? [] : progs.slice(i, i + 3);
      return `<div class="guia-fila">
        <button class="guia-canal" data-canal="${esc(it.c)}"><span>${esc(it.n)}</span><small>Ver programación ›</small></button>
        ${tres.length ? tres.map((p, k) => tarjeta(it, p, k)).join("") : `<span class="guia-vacio">Sin datos</span>`}
      </div>`;
    }).join(""));
    if (hechas >= lista.length) $("#mas")?.remove();
  };
  pintar();
  filas.onclick = e => {
    const canal = e.target.closest("[data-canal]");
    if (canal) return ir("#/guia/" + encodeURIComponent(canal.dataset.canal));
    abrirDesdeGuia(e, claves);
  };
  if (!$("#mas")) return;                                    // ya están todos los canales
  estado.vigia = new IntersectionObserver(e => { if (e[0].isIntersecting && hechas < lista.length) pintar(); },
    { root: modoTele() ? null : c, rootMargin: "600px" });
  estado.vigia.observe($("#mas"));
}

/** Programas de un canal ya con horas reales: [[inicio, fin, título], …] */
function programasDe(clave) {
  const { base, canales } = Catalogo.epg;
  return (canales[clave] || []).map(([a, b, t]) => [base + a * 60, base + b * 60, t]);
}

/** "21:00" o "Mañana 01:00" */
function horaCorta(t) {
  const d = new Date(t * 1000), hoy = new Date();
  return d.getDate() === hoy.getDate() ? hora(t) : "Mañana " + hora(t);
}

/** Programación completa de un canal, por días: se lee todo y se ve qué viene después. */
function mostrarGuiaCanal(clave) {
  const it = Catalogo.porClave.get(clave);
  estado.seccion = "Guía";
  const c = marco(it ? it.n : "Programación", true);
  const ahora = Date.now() / 1000;
  const progs = programasDe(clave).filter(([, b]) => b > ahora);
  const puedeGrabar = Grabaciones.disponible() && it?.u;
  let dia = "", html = "";
  for (const [a, b, titulo] of progs) {
    const d = new Date(a * 1000).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    if (d !== dia) { dia = d; html += `<h3 class="guia-dia">${esc(d[0].toUpperCase() + d.slice(1))}</h3>`; }
    const emitiendo = a <= ahora;
    html += `<button class="resultado ${emitiendo ? "ahora" : ""}" data-c="${esc(clave)}" data-ini="${a}">
      <span class="cuando">${emitiendo ? "Ahora" : hora(a)}</span>
      <span class="que"><b>${esc(titulo)}</b><small>${hora(a)} – ${hora(b)}${emitiendo ? " · toca para verlo" : ""}</small></span>
      ${puedeGrabar ? `<span class="grabar ${Grabaciones.programada(clave, a) ? "marcada" : ""}" data-grabar="${a}" data-fin="${b}" title="Grabar">${icono("grabar")}</span>` : ""}</button>`;
  }
  c.innerHTML = `<div class="guia-resultados completa">${html || `<div class="cargando">No hay programación de este canal.</div>`}</div>`;
  c.querySelector(".guia-resultados").onclick = e => {
    const g = e.target.closest("[data-grabar]");                 // el botón ● de grabar (móvil)
    if (g) { e.stopPropagation(); return grabarPrograma(it, +g.dataset.grabar, +g.dataset.fin, g.closest(".resultado").querySelector("b").textContent); }
    abrirDesdeGuia(e, [clave]);
  };
}

/** Tocar un programa: si se está emitiendo, abre el canal; si es futuro, dice cuándo empieza. */
function abrirDesdeGuia(e, claves) {
  const b = e.target.closest("button[data-c]");
  if (!b) return;
  const ini = +b.dataset.ini;
  if (ini && ini > Date.now() / 1000) {
    const it = Catalogo.porClave.get(b.dataset.c);
    const titulo = b.querySelector("b")?.textContent || "";
    return dialogoProgramaFuturo(it, ini, titulo, () => reproducir(b.dataset.c, 0, claves));
  }
  reproducir(b.dataset.c, 0, claves);
}

/**
 * Buscador de la guía: busca en los títulos de TODOS los programas (de ahora en adelante)
 * sin importar mayúsculas ni acentos. Ej.: "betis" -> todos los partidos del Betis y dónde los dan.
 */
function buscarEnGuia(c, chips, tipo) {
  const palabras = normalizar(estado.q).split(/\s+/).filter(Boolean);
  const { base, canales } = Catalogo.epg, ahora = Date.now() / 1000;
  const resultados = [];
  for (const t of ["TV", "Deportes"]) {
    for (const it of canalesGuia(t, "")) {
      for (const [a, b, titulo] of canales[it.c]) {
        const ini = base + a * 60, fin = base + b * 60;
        if (fin <= ahora) continue;
        const n = normalizar(titulo);
        if (palabras.every(p => n.includes(p))) resultados.push({ ini, fin, titulo, it, deTipo: tipo === "Todos" || t === tipo });
      }
    }
  }
  // Primero lo del tipo elegido (TV o Deportes), luego por hora
  resultados.sort((x, y) => (y.deTipo - x.deTipo) || (x.ini - y.ini));
  const lista = resultados.slice(0, 150);
  c.innerHTML = `${chips}<div class="guia-resultados">${lista.length ? lista.map(r =>
      `<button class="resultado ${r.ini <= ahora ? "ahora" : ""}" data-c="${esc(r.it.c)}" data-ini="${r.ini}">
        <span class="cuando">${cuando(r.ini, r.fin)}</span>
        <span class="que"><b>${esc(r.titulo)}</b><small>${esc(r.it.n)} · ${hora(r.ini)} – ${hora(r.fin)}</small></span>
      </button>`).join("")
    : `<div class="cargando">Nada en la programación con «${esc(estado.q)}».</div>`}</div>`;
  c.querySelectorAll(".chip[data-t]").forEach(b => b.onclick = () => {
    FILTROS["Guía"] = { tipo: b.dataset.t }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarGuia();
  });
  const claves = [...new Set(lista.map(r => r.it.c))];
  c.querySelector(".guia-resultados").onclick = e => abrirDesdeGuia(e, claves);
}

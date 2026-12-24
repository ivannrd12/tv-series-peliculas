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
  const guardar = cambio => { FILTROS["Guía"] = { tipo, hora: elegido.hora, ...cambio }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarGuia(); };

  // Una sola fila: qué canales (filtro), a qué hora (desplegable) y la campana de «Mis avisos»
  const cuantos = ES_MOVIL ? Avisos.lista().length : 0;
  const barra = horas => `<div class="filtros guia-barra"><div class="chips">${["Todos", "TV", "Deportes"].map(t =>
      `<button class="chip ${t === tipo ? "activo" : ""}" data-t="${t}">${t}</button>`).join("")}</div>${horas}
      ${ES_MOVIL ? `<button class="boton-icono campana-avisos" data-avisos title="Mis avisos">${icono("campana")}${cuantos ? `<i>${cuantos}</i>` : ""}</button>` : ""}</div>`;
  const alPulsar = () => {
    c.querySelectorAll(".chip[data-t]").forEach(b => b.onclick = () => guardar({ tipo: b.dataset.t }));
    c.querySelector("[data-avisos]")?.addEventListener("click", () => ir("#/avisos"));
    c.querySelector("[data-avisar-q]")?.addEventListener("click", () => elegirTipoAviso(estado.q));
  };

  if (estado.q) { buscarEnGuia(c, barra(""), tipo); return alPulsar(); }

  // Momento elegido: "Ahora" o una de las próximas horas en punto
  const ahora = Date.now() / 1000;
  const proximas = [];
  for (let t = Math.ceil(ahora / 3600) * 3600, i = 0; i < 14; i++, t += 3600) proximas.push(t);
  let momento = proximas.includes(elegido.hora) ? elegido.hora : 0;
  const pos = proximas.indexOf(momento);                                          // −1: ahora
  const horas = `<button class="boton-icono g-mover" data-mover="-1" title="Antes" ${pos < 0 ? "disabled" : ""}>${icono("flecha_izq")}</button><select id="guia-hora" title="A qué hora">${[[0, "Ahora"], ...proximas.map(t => [t, horaCorta(t)])].map(([v, t]) =>
    `<option value="${v}" ${v === momento ? "selected" : ""}>${t}</option>`).join("")}</select><button class="boton-icono g-mover" data-mover="1" title="Más tarde" ${pos === proximas.length - 1 ? "disabled" : ""}>${icono("flecha_der")}</button>`;

  const lista = canalesGuia(tipo, cat);
  const claves = lista.map(i => i.c);
  c.innerHTML = `${barra(horas)}
    ${lista.length ? `<div class="guia2" id="guia-filas"></div><div class="cargando" id="mas"></div>`
      : `<div class="cargando">No hay programación para estos canales todavía.</div>`}`;
  alPulsar();
  c.querySelectorAll("[data-mover]").forEach(b => b.onclick = () => {
    const d = +b.dataset.mover, n = pos + d; guardar({ hora: n < 0 ? 0 : proximas[n] });
    if (conTeclado()) seleccionar($(`[data-mover="${d}"]:not([disabled])`) || $("#guia-hora"));
  });
  $("#guia-hora").onchange = e => { guardar({ hora: +e.target.value }); if (conTeclado()) $("#guia-hora")?.focus(); };
  if (!lista.length) return;

  // Móvil: una línea por canal (lo de ahora, por dónde va y lo siguiente). Tele y ordenador: parrilla por horas.
  const t = momento || ahora, compacta = innerWidth < 821 || innerHeight < 521;
  const horasVistas = innerWidth >= 1500 ? 4 : modoTele() ? 2.5 : 3, t0 = Math.floor(t / 1800) * 1800, t1 = t0 + horasVistas * 3600, ancho = t1 - t0;
  const campana = (it, a) => ES_MOVIL && Avisos.tienePrograma(it.c, a) ? " " + icono("campana", "campanita") : "";
  const hecho = (a, b) => Math.round((ahora - a) / (b - a) * 100), alAire = (a, b) => a <= ahora && b > ahora;
  const logo = it => `<span class="g-logo">${it.l ? `<img src="${esc(Catalogo.imagen(it.l))}" alt="" loading="lazy" decoding="async" onerror="this.nextElementSibling.hidden=false;this.remove()"><i hidden>${esc(iniciales(it.n))}</i>` : `<i>${esc(iniciales(it.n))}</i>`}</span>`;
  const linea = (it, progs) => {
    const i = progs.findIndex(([, b]) => b > t), p = progs[i], s = progs[i + 1];
    return `<button class="guia-canal" data-canal="${esc(it.c)}" title="${esc(it.n)}: toda su programación">${logo(it)}</button>
      ${!p ? `<span class="guia-vacio">${esc(it.n)} · sin datos</span>` : `<button class="guia-tarjeta ${alAire(p[0], p[1]) ? "ahora" : ""}" data-c="${esc(it.c)}" data-ini="${p[0]}">
        <small class="g-canal">${esc(it.n)}<span>${alAire(p[0], p[1]) ? `quedan ${minutos((p[1] - ahora) / 60)}` : hora(p[0])}${campana(it, p[0])}</span></small><b>${esc(p[2])}</b>
        ${alAire(p[0], p[1]) ? `<span class="progreso"><i style="width:${hecho(p[0], p[1])}%"></i></span>` : ""}${s ? `<small>${hora(s[0])} ${esc(s[2])}</small>` : ""}</button>`}`;
  };
  const parrilla = (it, progs) => {
    let x = t0, html = "";
    for (const [a, b, titulo] of progs) {
      if (b <= t0 || a >= t1) continue;
      const ini = Math.max(a, t0), fin = Math.min(b, t1), w = (fin - ini) / ancho * 100;
      if (ini > x + 60) html += `<span class="g-hueco" style="width:${((ini - x) / ancho * 100).toFixed(2)}%"></span>`;
      if (w < .8) { continue; }
      html += `<button class="guia-tarjeta ${alAire(a, b) ? "ahora" : ""} ${w < 7 ? "corta" : ""}" style="width:${w.toFixed(2)}%" data-c="${esc(it.c)}" data-ini="${a}" title="${esc(titulo)} · ${hora(a)} – ${hora(b)}">
        <b>${esc(titulo)}</b><small>${hora(a)}${campana(it, a)}</small></button>`;
      x = fin;
    }
    return `<button class="guia-canal" data-canal="${esc(it.c)}" title="Toda su programación">${logo(it)}<span class="g-nombre">${esc(it.n)}</span></button><div class="g-pista">${html || `<span class="guia-vacio">Sin datos</span>`}</div>`;
  };
  let hechas = 0;
  const filas = $("#guia-filas");
  filas.classList.add(compacta ? "compacta" : "parrilla");
  if (!compacta) {
    const marcas = Array.from({ length: horasVistas * 2 }, (_, i) => t0 + i * 1800);
    filas.insertAdjacentHTML("beforebegin", `<div class="g-horas"><span class="g-esquina">${momento ? horaCorta(momento) : "Ahora"}</span><div class="g-pista">${marcas.map(m => `<span style="width:${100 / marcas.length}%">${hora(m)}</span>`).join("")}</div></div>`);
    if (ahora > t0 && ahora < t1) filas.style.setProperty("--ahora", (ahora - t0) / ancho);
    filas.classList.toggle("con-ahora", ahora > t0 && ahora < t1);
  }
  const pintar = () => {
    const tanda = lista.slice(hechas, hechas + (hechas ? 30 : 14));             // primero lo que se ve; el resto, en cuanto se asome
    hechas += tanda.length;
    filas.insertAdjacentHTML("beforeend", tanda.map(it => `<div class="guia-fila">${(compacta ? linea : parrilla)(it, programasDe(it.c))}</div>`).join(""));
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
      <span class="que"><b>${esc(titulo)}</b><small>${hora(a)} – ${hora(b)}${emitiendo ? " · toca para ver" + (puedeGrabar ? " o grabar" : "lo") : ""}</small></span>
      ${puedeGrabar && Grabaciones.programada(clave, a) ? `<span class="se-graba">${icono("grabar")}Se graba</span>` : ""}</button>`;
  }
  c.innerHTML = `<div class="guia-resultados completa">${html || `<div class="cargando">No hay programación de este canal.</div>`}</div>`;
  c.querySelector(".guia-resultados").onclick = e => {
    // Lo que se está emitiendo: si se puede grabar, preguntar (ver o grabar); grabar siempre va dentro del menú
    const b = e.target.closest("button[data-c]");
    if (b && puedeGrabar && +b.dataset.ini <= Date.now() / 1000)
      return dialogoPrograma(it, +b.dataset.ini, b.querySelector("b").textContent, () => reproducir(clave, 0, [clave]));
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
    return dialogoPrograma(it, ini, titulo, () => reproducir(b.dataset.c, 0, claves));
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
  c.innerHTML = `${chips}${ES_MOVIL ? `<button class="boton avisar-siempre" data-avisar-q>${icono("campana")}Avisarme siempre de «${esc(estado.q)}»</button>` : ""}
    <div class="guia-resultados">${lista.length ? lista.map(r =>
      `<button class="resultado ${r.ini <= ahora ? "ahora" : ""}" data-c="${esc(r.it.c)}" data-ini="${r.ini}">
        <span class="cuando">${cuando(r.ini, r.fin)}</span>
        <span class="que"><b>${esc(r.titulo)}</b><small>${esc(r.it.n)} · ${hora(r.ini)} – ${hora(r.fin)}</small></span>
      </button>`).join("")
    : `<div class="cargando">Nada en la programación con «${esc(estado.q)}».</div>`}</div>`;
  const claves = [...new Set(lista.map(r => r.it.c))];
  c.querySelector(".guia-resultados").onclick = e => abrirDesdeGuia(e, claves);
}

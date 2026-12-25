/* =============================================================================
   pantallas/guia.js — Guía de programación: Todos / TV / Deportes. En el móvil, una línea
   por canal; en la tele y el ordenador, la parrilla por horas con lo seleccionado arriba,
   en grande. Y la programación de un canal, por días. Buscar programas: pantallas/buscar.js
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
  };

  // Momento elegido: "Ahora" o una de las próximas horas en punto
  const ahora = Date.now() / 1000;
  const proximas = [];
  for (let t = Math.ceil(ahora / 3600) * 3600, i = 0; i < 14; i++, t += 3600) proximas.push(t);
  let momento = proximas.includes(elegido.hora) ? elegido.hora : 0;
  const pos = proximas.indexOf(momento);                                          // −1: ahora
  const horas = `<button class="boton-icono g-mover" data-mover="-1" title="Antes" ${pos < 0 ? "disabled" : ""}>${icono("flecha_izq")}</button><select id="guia-hora" title="A qué hora" aria-label="A qué hora">${[[0, "Ahora"], ...proximas.map(t => [t, horaCorta(t)])].map(([v, t]) =>
    `<option value="${v}" ${v === momento ? "selected" : ""}>${t}</option>`).join("")}</select><button class="boton-icono g-mover" data-mover="1" title="Más tarde" ${pos === proximas.length - 1 ? "disabled" : ""}>${icono("flecha_der")}</button>`;

  const lista = canalesGuia(tipo, cat);
  const claves = lista.map(i => i.c);
  c.innerHTML = `${barra(horas)}
    ${lista.length ? `<div class="g-previa" id="g-previa"></div><div class="guia2" id="guia-filas"></div><div class="cargando" id="mas"></div>`
      : vacioHTML("guia", "No hay programación", "Tus canales no traen guía, o aún se está descargando.")}`;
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
  const hecho = (a, b) => ((ahora - a) / (b - a)).toFixed(3), alAire = (a, b) => a <= ahora && b > ahora;
  const color = it => { const l = Catalogo.logo(it); return `${Img.CORS.test(l) && !Color.sabe(l) ? "data-tinte" : ""} style="--c:${colorCanal({ l, n: it.n })}"`; };
  const logo = it => { const l = Catalogo.logo(it); return `<span class="g-logo">${Img.logo(l)}<i>${esc(it.n)}</i></span>`; };
  const fotoDe = (it, a) => Guia.foto(Catalogo.extra[it.c]?.[a]?.[0]);
  const linea = (it, progs) => {
    const i = progs.findIndex(([, b]) => b > t), p = progs[i], s = progs[i + 1];
    return `<button class="guia-canal" data-canal="${esc(it.c)}" title="${esc(it.n)}: toda su programación">${logo(it)}</button>
      ${!p ? `<span class="guia-vacio">${esc(it.n)}, sin programación</span>` : `<button class="guia-tarjeta ${alAire(p[0], p[1]) ? "ahora" : ""}" data-c="${esc(it.c)}" data-ini="${p[0]}">
        <span class="g-que"><b>${esc(tituloPrograma(p[2]))}</b><small class="g-canal">${esc(it.n)}, ${alAire(p[0], p[1]) ? `quedan ${minutos((p[1] - ahora) / 60)}` : `a las ${hora(p[0])}`}${campana(it, p[0])}</small>
        ${alAire(p[0], p[1]) ? `<span class="progreso"><i style="transform:scaleX(${hecho(p[0], p[1])})"></i></span>` : ""}${s ? `<small class="g-luego">${hora(s[0])} ${esc(tituloPrograma(s[2]))}</small>` : ""}</span>${Img.html(fotoDe(it, p[0]), "g-foto", `loading="lazy"`)}</button>`}`;
  };
  const parrilla = (it, progs) => {
    let x = t0, html = "";
    for (const [a, b, entero] of progs) {
      if (b <= t0 || a >= t1) continue;
      const titulo = tituloPrograma(entero);
      const ini = Math.max(a, t0), fin = Math.min(b, t1), w = (fin - ini) / ancho * 100;
      if (ini > x + 60) html += `<span class="g-hueco" style="width:${((ini - x) / ancho * 100).toFixed(2)}%"></span>`;
      if (w < .8) { continue; }
      html += `<button class="guia-tarjeta ${alAire(a, b) ? "ahora" : ""} ${w < 7 ? "corta" : ""}" style="width:${w.toFixed(2)}%" data-c="${esc(it.c)}" data-ini="${a}" aria-label="${esc(titulo)}, de ${hora(a)} a ${hora(b)}">
        <b>${esc(titulo)}</b><small>${hora(a)}${campana(it, a)}</small></button>`;
      x = fin;
    }
    return `<button class="guia-canal" data-canal="${esc(it.c)}" title="${esc(it.n)}: toda su programación">${logo(it)}</button><div class="g-pista">${html || `<span class="guia-vacio">Sin datos</span>`}</div>`;
  };
  let hechas = 0;
  const filas = $("#guia-filas");
  filas.classList.add(compacta ? "compacta" : "parrilla");
  if (compacta) $("#g-previa").remove(); else activarPrevia(c, filas, lista[0], t);
  if (!compacta) {
    const marcas = Array.from({ length: horasVistas * 2 }, (_, i) => t0 + i * 1800);
    filas.insertAdjacentHTML("beforebegin", `<div class="g-horas"><span class="g-esquina">${momento ? horaCorta(momento) : "Ahora"}</span><div class="g-pista">${marcas.map(m => `<span style="width:${100 / marcas.length}%">${hora(m)}</span>`).join("")}</div></div>`);
    if (ahora > t0 && ahora < t1) filas.style.setProperty("--ahora", (ahora - t0) / ancho);
    filas.classList.toggle("con-ahora", ahora > t0 && ahora < t1);
  }
  const pintar = () => {
    const tanda = lista.slice(hechas, hechas + (hechas ? 30 : 14));             // primero lo que se ve; el resto, en cuanto se asome
    hechas += tanda.length;
    filas.insertAdjacentHTML("beforeend", tanda.map(it => `<div class="guia-fila" ${color(it)}>${(compacta ? linea : parrilla)(it, programasDe(it.c))}</div>`).join(""));
    if (hechas >= lista.length) $("#mas")?.remove();
  };
  pintar();
  filas.onclick = e => {
    const canal = e.target.closest("[data-canal]");
    if (canal) return ir("#/guia/" + encodeURIComponent(canal.dataset.canal));
    abrirDesdeGuia(e, claves);
  };
  estado.vigia?.disconnect();
  estado.pintarMas = () => hechas < lista.length && filas.isConnected && (pintar(), true);      // (teclado.js y al volver al mismo sitio)
  const mas = $("#mas");
  if (!mas) return;                                    // ya están todos los canales
  estado.vigia = new IntersectionObserver((e, v) => { if (e.at(-1).isIntersecting && estado.pintarMas()) { v.unobserve(mas); v.observe(mas); } },      // volver a mirarlo: si sigue a la vista, más
    { root: modoTele() ? null : c, rootMargin: "600px" });
  estado.vigia.observe(mas);
}

/** Tele y ordenador: arriba, qué es lo seleccionado (o lo que hay bajo el ratón), con su foto y de qué va. */
function activarPrevia(c, filas, primero, t) {
  const caja = $("#g-previa");
  let reloj, puesto = "";
  const pintar = (it, ini) => {
    const k = it.c + "|" + ini, p = programasDe(it.c).find(([a]) => a === ini), ya = Date.now() / 1000;
    if (k === puesto || !p || !document.contains(caja)) return;
    puesto = k;
    const [foto, texto, que] = Catalogo.extra[it.c]?.[ini] || [], l = Catalogo.logo(it), vivo = p[0] <= ya && p[1] > ya;
    caja.style.setProperty("--c", colorCanal({ l, n: it.n }));
    caja.innerHTML = `<div class="gp-texto">${Img.logo(l, "gp-logo")}<h2>${esc(tituloPrograma(p[2]))}</h2>
        <p class="gp-hora">${vivo ? `<span class="directo">En directo</span>` : ""}${esc(it.n)}, ${vivo ? "" : cuando(p[0], p[1]).toLowerCase() + " "}hasta las ${hora(p[1])}${que ? `<span>${esc(que)}</span>` : ""}</p>
        <p class="gp-de">${esc(texto || "")}</p></div>${Img.html(Guia.foto(foto), "gp-foto")}`;
  };
  const de = (b, ms) => { clearTimeout(reloj); reloj = setTimeout(() => { const it = Catalogo.porClave.get(b.dataset.c); if (it && document.contains(b)) pintar(it, +b.dataset.ini); }, ms); };
  filas.addEventListener("focusin", e => { const b = e.target.closest(".guia-tarjeta"); if (b) de(b, 180); });
  if (!modoTele()) filas.addEventListener("mouseover", e => { const b = e.target.closest(".guia-tarjeta"); if (b) de(b, 90); });
  const p = programasDe(primero.c).find(([, b]) => b > t);
  if (p) pintar(primero, p[0]); else caja.innerHTML = "";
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
  const puedeGrabar = Grabaciones.disponible() && it?.u, logo = it ? Catalogo.logo(it) : "";
  let dia = "", html = "";
  for (const [a, b, titulo] of progs) {
    const d = new Date(a * 1000).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }), [foto, texto, que] = Catalogo.extra[clave]?.[a] || [];
    if (d !== dia) { dia = d; html += `<h2 class="guia-dia">${esc(d[0].toUpperCase() + d.slice(1))}</h2>`; }
    const emitiendo = a <= ahora;
    html += `<button class="resultado ${emitiendo ? "ahora" : ""}" data-c="${esc(clave)}" data-ini="${a}">
      <span class="cuando">${emitiendo ? "Ahora" : hora(a)}</span><span class="r-foto">${foto ? Img.html(Guia.foto(foto), "", `loading="lazy"`) : Img.logo(logo, "es-logo")}</span>
      <span class="que"><b>${esc(tituloPrograma(titulo))}</b><small>Hasta las ${hora(b)}${que ? `, ${esc(que.split(", ")[0])}` : ""}</small>${texto ? `<small class="r-texto">${esc(texto)}</small>` : ""}</span>
      ${puedeGrabar && Grabaciones.programada(clave, a) ? `<span class="se-graba">${icono("grabar")}Se graba</span>` : ""}</button>`;
  }
  // Arriba, el canal con lo que está echando: su foto, por dónde va y el botón de verlo
  const v = it ? vista(it) : {}, color = it ? `style="--c:${colorCanal({ l: logo, n: it.n })}"` : "";
  c.innerHTML = `${it ? `<div class="canal-cab" ${color}>${Img.html(v.foto, "cc-foto")}
      <div class="cc-txt">${logo ? Img.logo(logo) : `<b class="cc-nombre">${esc(it.n)}</b>`}${v.e ? `<h2>${esc(v.e)}</h2><p>Ahora, quedan ${minutos(v.qa)}</p><div class="d-barra aire"><i style="transform:scaleX(${v.pa.toFixed(3)})"></i></div>` : ""}
        <div class="botones"><button class="boton principal" id="canal-ver">${icono("play")}Ver ahora</button><button class="boton" id="canal-fav"></button></div></div></div>` : ""}
    <div class="guia-resultados completa" ${color}>${html || vacioHTML("guia", "Sin programación", "La guía no trae datos de este canal. Verlo sí puedes.")}</div>`;
  if (it) {
    const f = $("#canal-fav"), pintar = () => { const si = Perfil.esFav(clave); f.innerHTML = `${icono(si ? "estrella_llena" : "estrella")}${si ? "En favoritos" : "Favorito"}`; };
    pintar(); f.onclick = () => { Perfil.alternarFav(clave); pintar(); };
    $("#canal-ver").onclick = () => reproducir(clave, 0, [clave]);
  }
  c.querySelector(".guia-resultados").onclick = e => {
    // Lo que se está emitiendo: si se puede grabar, preguntar (ver o grabar); grabar siempre va dentro del menú
    const b = e.target.closest("button[data-c]");
    if (b && puedeGrabar && +b.dataset.ini <= Date.now() / 1000)
      return dialogoPrograma(it, +b.dataset.ini, b.querySelector("b").textContent, () => reproducir(clave, 0, [clave]));
    abrirDesdeGuia(e, [clave]);
  };
  if (conTeclado()) restaurarFoco();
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
 * Busca en los títulos de TODOS los programas (de ahora en adelante) sin importar mayúsculas
 * ni acentos. Ej.: "betis" -> todos los partidos del Betis y dónde los dan. → [{ini, fin, titulo, it}]
 */
function programasCon(texto) {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean), { base, canales } = Catalogo.epg, ahora = Date.now() / 1000, res = [];
  if (!palabras.length || palabras.join("").length < 3) return res;
  for (const it of canalesGuia("Todos", "")) for (const [a, b, titulo] of canales[it.c]) {
    const ini = base + a * 60, fin = base + b * 60;
    if (fin <= ahora) continue;
    const n = normalizar(titulo);
    if (palabras.every(p => n.includes(p))) res.push({ ini, fin, titulo, it });
  }
  return res.sort((x, y) => x.ini - y.ini);
}
/** Una lista de programas: su foto, cuándo es, qué es y en qué canal. */
const listaProgramas = l => { const ahora = Date.now() / 1000; return `<div class="guia-resultados">${l.map(r => { const foto = Guia.foto(Catalogo.extra[r.it.c]?.[r.ini]?.[0]);
  return `<button class="resultado ${r.ini <= ahora ? "ahora" : ""}" data-c="${esc(r.it.c)}" data-ini="${r.ini}" style="--c:${colorCanal({ l: Catalogo.logo(r.it), n: r.it.n })}">
    <span class="r-foto">${Img.html(foto || Catalogo.logo(r.it), foto ? "" : "es-logo" + (Color.enBlanco(Catalogo.logo(r.it)) ? " en-blanco" : ""), `loading="lazy"`)}</span>
    <span class="que"><b>${esc(tituloPrograma(r.titulo))}</b><small>${esc(r.it.n)}, de ${hora(r.ini)} a ${hora(r.fin)}</small></span><span class="cuando">${cuando(r.ini, r.fin)}</span></button>`; }).join("")}</div>`; };

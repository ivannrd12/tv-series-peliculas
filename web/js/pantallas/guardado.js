/* =============================================================================
   pantallas/guardado.js — Sección «Guardado»: lo que hay en este aparato para ver
   cuando quieras, sin internet: pelis y capítulos descargados y grabaciones del directo.

   Cada cosa es una fila con su imagen: tocarla la reproduce por donde se dejó. Lo demás
   (pausar, volver a bajar, borrar…) está en su menú: el botón de los tres puntos, dejar el dedo
   puesto o el clic derecho (menu.js llama a opcionesGuardada). Los capítulos van juntos, por serie.
   Mientras algo se baja o se graba solo cambian su texto y su barra: si se repintara entera, un toque
   podría caer justo en medio y perderse.
   Los datos: datos/grabaciones.js y pantallas/descargas.js (bajadas()).
   ============================================================================= */

const ES_CAPITULO = /^[ST]\d+ ?E\d+/;
/** ¿Se puede ver ya esta grabación? */
const grabacionLista = g => ["lista", "cortada", "sin espacio"].includes(g.estado) && g.bytes > 0;
/** Cuántos vídeos hay listos para ver sin internet. */
const cuantosGuardados = () => Object.values(bajadas()).filter(d => d.estado === "lista").length + Grabaciones.lista().filter(grabacionLista).length;
const quedaDe = p => `Quedan ${minutos((p.dur - p.pos) / 60)}`;

/** Una descarga lista para pintar. */
function filaDeBajada(d) {
  const e = Catalogo.episodios.get(d.clave), it = Catalogo.porClave.get(d.clave) || e?.serie, p = Perfil.progreso(d.clave), x = (it && Detalle.sabido(it)) || {};
  const cap = !!e || ES_CAPITULO.test(d.sub || ""), m = e ? Detalle.temporadaSabida(it, e.ep.temp)[e.ep.n] || {} : {}, tam = d.mb ? mb(d.mb * 1048576) : "";
  const dura = p ? quedaDe(p) : d.dur ? minutos(d.dur / 60) : cap ? (m.min ? minutos(m.min) : "") : x.duracion || "";
  return { clave: d.clave, t: d.t || 0, activa: d.estado !== "lista", mal: d.estado === "error", mb: d.mb || 0, firma: d.estado + (d.motivo || ""), serie: cap ? d.titulo : "", orden: e ? e.ep.temp * 1000 + e.ep.n : 0,
    titulo: cap ? capituloCorto(e ? conNombre(it, e.ep) : d.sub) : d.titulo, icono: { lista: "play", bajando: "", error: "recargar" }[d.estado] ?? (d.motivo === "mano" ? "pausa" : "reloj"),
    linea: d.estado === "lista" ? [dura, tam].filter(Boolean).join(" · ") : d.estado === "bajando" && tam ? `Descargando, ${Math.round((d.progreso || 0) * 100)} % de ${tam}` : estadoBajada(d),
    barra: d.estado === "error" || d.estado === "lista" ? 0 : d.progreso || 0, va: p && d.estado === "lista" ? p.pos / p.dur : 0,
    // debajo, la que se guardó con el vídeo (sin internet es la única que carga); encima, la apaisada si se sabe
    fotos: [[d.foto || (it ? Catalogo.imagen(it.l) : d.imagen), "de-cartel"], [m.foto ? Img.tmdb(m.foto, "w300") : it ? fondoDe(it) : "", ""]] };
}
/** Una grabación lista para pintar: el color y el logo de su canal. */
function filaDeGrabacion(g) {
  const k = Catalogo.porClave.get(g.clave), p = Perfil.progreso(g.id), ver = grabacionLista(g), ini = g.ini / 1000;
  const dia = new Date(g.ini).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
  return { clave: g.id, t: g.ini, mal: g.estado === "fallo", firma: g.estado, titulo: g.titulo, canal: g.canal, logo: k ? Catalogo.logo(k) : "", mb: g.bytes / 1048576, va: p && ver ? p.pos / p.dur : 0,
    icono: ver ? "play" : { programada: "reloj", grabando: "grabar" }[g.estado] || "cerrar", viva: g.estado === "grabando",
    linea: (ver ? [p ? quedaDe(p) : dia, mb(g.bytes), g.estado === "cortada" ? "se cortó" : ""] : g.estado === "grabando" ? [`Grabando hasta las ${hora(g.fin / 1000)}`]
      : g.estado === "programada" ? [`Se grabará ${cuando(ini, ini + 1).toLowerCase()}`] : [g.motivo || ESTADOS_GRABACION[g.estado] || g.estado]).filter(Boolean).join(" · ") };
}

function filaGuardadaHTML(f, conSerie = false) {
  const titulo = conSerie ? f.serie : f.titulo, linea = conSerie ? `${f.titulo.split(",")[0]} · ${f.linea}` : f.linea;
  const foto = f.canal !== undefined ? `<span class="gd-foto de-canal" style="--c:${colorCanal({ l: f.logo, n: f.canal })}"><span class="logo-c">${Img.logo(f.logo)}<b>${esc(f.canal)}</b></span>`
    : `<span class="gd-foto" style="--c:${Color.deNombre(titulo)}">${f.fotos.map(([l, clase]) => Img.html(l, clase, `loading="lazy"`)).join("")}`;
  return `<div class="gd ${f.mal ? "mal" : ""} ${f.viva ? "viva" : ""}" data-firma="${esc(f.clave + f.firma)}">
    <button class="guardada" data-clave="${esc(f.clave)}">${foto}${f.icono ? `<span class="seguir">${icono(f.icono)}</span>` : `<span class="seguir gd-pct">${Math.round(f.barra * 100)}%</span>`}
        ${f.va ? `<span class="progreso"><i style="transform:scaleX(${f.va.toFixed(3)})"></i></span>` : ""}</span>
      <span class="gd-txt"><b>${esc(titulo)}</b><small class="gd-linea">${esc(linea)}</small>${f.barra ? `<span class="gd-barra"><i style="transform:scaleX(${f.barra.toFixed(3)})"></i></span>` : ""}</span></button>
    <button class="boton-icono gd-mas" data-mas="${esc(f.clave)}" aria-label="Opciones de ${esc(titulo)}">${icono("mas_puntos")}</button></div>`;
}

/** Las descargas: lo que se está bajando arriba, después lo último que llegó. Dos capítulos o más de una serie, juntos. */
function bajadasHTML(filas) {
  const grupos = new Map();
  for (const f of filas) { const k = f.serie ? "s:" + f.serie : f.clave; grupos.set(k, [...(grupos.get(k) || []), f]); }
  const l = [...grupos.values()].map(g => ({ g, activa: g.some(f => f.activa && !f.mal), t: Math.max(...g.map(f => f.t)) })).sort((a, b) => b.activa - a.activa || (a.activa ? a.t - b.t : b.t - a.t));
  let html = "", sueltas = "";
  const soltar = () => { if (sueltas) html += `<div class="gd-lista">${sueltas}</div>`; sueltas = ""; };
  for (const { g } of l) {
    if (g.length === 1) { sueltas += filaGuardadaHTML(g[0], !!g[0].serie); continue; }
    soltar();
    g.sort((a, b) => a.orden - b.orden || a.titulo.localeCompare(b.titulo, "es", { numeric: true }));
    html += `<section class="gd-serie"><h3><b>${esc(g[0].serie)}</b><small>${g.length} capítulos · ${mb(g.reduce((n, f) => n + f.mb, 0) * 1048576)}</small>
      <button class="boton-icono gd-mas" data-serie="${esc(g[0].serie)}" aria-label="Opciones de ${esc(g[0].serie)}">${icono("mas_puntos")}</button></h3><div class="gd-lista">${g.map(f => filaGuardadaHTML(f)).join("")}</div></section>`;
  }
  soltar();
  return html;
}

/** Todo lo de la pantalla, en HTML, y si hay algo en marcha. */
function guardadoHTML() {
  const q = normalizar(estado.q), casa = (...t) => !q || normalizar(t.join(" ")).includes(q), grabaciones = Grabaciones.lista(), descargas = Object.values(bajadas());
  const libre = Nativo.espacioLibre ? Nativo.espacioLibre() : 0, sitio = libre > 0 && isFinite(libre) ? `Quedan ${mb(libre)} libres en ${ESTE_APARATO}.` : "";
  const viva = grabaciones.some(x => x.estado === "grabando") || descargas.some(x => ["bajando", "pausada"].includes(x.estado));
  if (!q && !grabaciones.length && !descargas.length)
    return { viva, html: vacioHTML(puedeBajar() ? "bajar" : "grabar", "Aquí verás lo que guardes", [puedeBajar() && "Descarga una peli o un capítulo desde su ficha.", Grabaciones.disponible() && "Graba un programa desde la Guía.", sitio].filter(Boolean).join("<br>"),
      ...(puedeBajar() ? ["Ver películas", "#/s/Películas"] : ["Abrir la Guía", "#/s/Guía"])) };
  const dos = grabaciones.length && descargas.length, elegido = dos ? (FILTROS.Guardado || {}).que || "" : "";
  // Las grabaciones: la que está en marcha, las que vienen (la primera, antes) y las hechas (la última, antes)
  const puesto = g => g.estado === "grabando" ? 0 : g.estado === "programada" ? 1 : 2;
  const g = grabaciones.filter(x => casa(x.titulo, x.canal)).sort((a, b) => puesto(a) - puesto(b) || (puesto(a) === 1 ? a.ini - b.ini : b.ini - a.ini)), d = descargas.filter(x => casa(x.titulo, x.sub));
  const ocupa = [...descargas.map(x => (x.mb || 0) * 1048576 * (x.estado === "lista" ? 1 : x.progreso || 0)), ...grabaciones.map(x => x.bytes || 0)].reduce((a, b) => a + b, 0);
  const bloque = (cual, titulo, html) => html && elegido !== cual ? (dos && !elegido ? `<div class="fila-titulo">${titulo}</div>` : "") + html : "";
  const cuerpo = bloque("grabaciones", "Descargas", d.length ? bajadasHTML(d.map(filaDeBajada)) : "") + bloque("descargas", "Grabaciones", g.length ? `<div class="gd-lista">${g.map(x => filaGuardadaHTML(filaDeGrabacion(x))).join("")}</div>` : "");
  return { viva, html: `${dos ? `<div class="filtros"><div class="chips">${[["", "Todo", 0], ["descargas", "Descargas", descargas.length], ["grabaciones", "Grabaciones", grabaciones.length]]
      .map(([v, t, n]) => `<button class="chip ${v === elegido ? "activo" : ""}" data-que="${v}">${t}${n ? `<small>${n}</small>` : ""}</button>`).join("")}</div></div>` : ""}
    <div class="guardado">${cuerpo || `<p class="nota-menu">Nada con ese nombre.</p>`}<p class="nota-menu espacio">${ocupa > 1e6 ? `Ocupa ${mb(ocupa)}. ` : ""}${sitio}</p></div>` };
}

function mostrarGuardado() {
  estado.seccion = "Guardado";
  const c = marco("Guardado"), { html, viva } = guardadoHTML();
  c.innerHTML = html;
  c.onclick = ev => {
    const b = ev.target.closest("[data-que], [data-mas], [data-serie], .guardada");
    if (!b) return;
    if (b.dataset.que !== undefined) { FILTROS.Guardado = { que: b.dataset.que }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); return mostrarGuardado(); }
    if (b.matches(".guardada")) return tocarGuardada(b);
    const r = b.getBoundingClientRect(), junto = EN_ESCRITORIO && !conTeclado() ? [r.left, r.bottom + 4] : [];
    abrirMenu(b.dataset.serie !== undefined ? b : b.parentElement.querySelector(".guardada"), ...junto);
  };
  seguirGuardado(viva);
}
/** Mientras algo se baja o se graba, ponerlo al día cada 2 segundos. */
function seguirGuardado(viva) { clearTimeout(seguirGuardado.reloj); if (viva) seguirGuardado.reloj = setTimeout(refrescarGuardado, 2000); }
function refrescarGuardado() {
  const c = $("#contenido");
  if (estado.seccion !== "Guardado" || !c?.querySelector(".guardado")) return;
  if (document.hidden || $(".dialogo-capa") || reproductorAbierto() || dedo.b) return seguirGuardado(true);        // (con un dedo encima no se toca nada)
  const { html, viva } = guardadoHTML(), t = document.createElement("template"), filas = x => [...x.querySelectorAll(".gd")];
  t.innerHTML = html;
  const antes = filas(c), ahora = filas(t.content);
  if (antes.map(f => f.dataset.firma).join("\n") !== ahora.map(f => f.dataset.firma).join("\n")) return repintarSinMover(async () => mostrarGuardado());
  antes.forEach((f, i) => { for (const s of [".gd-linea", ".gd-pct"]) { const a = f.querySelector(s), b = ahora[i].querySelector(s); if (a && b && a.textContent !== b.textContent) a.textContent = b.textContent; }
    const a = f.querySelector(".gd-barra i"), b = ahora[i].querySelector(".gd-barra"); if (a && b) a.style.transform = b.firstChild.style.transform; else if (b) f.querySelector(".gd-txt").append(b); });
  seguirGuardado(viva);
}
Eventos.escuchar("bajadas", () => setTimeout(refrescarGuardado, 60));

/** Tocar una fila: verla. Si aún no se puede, lo que toque: volver a bajarla o su menú. */
function tocarGuardada(b) {
  const clave = b.dataset.clave, d = bajadas()[clave], g = d ? null : Grabaciones.lista().find(x => x.id === clave);
  if (d?.estado === "lista" || (g && grabacionLista(g))) return verGuardado(clave);
  if (d?.estado === "error") return volverABajar(d);
  abrirMenu(b);
}

/** Ver algo de este aparato por donde se dejó (inicio 0: desde el principio). Sin internet y sin tocar la cuenta. */
function verGuardado(clave, inicio = -1) {
  const d = bajadas()[clave], g = d ? null : Grabaciones.lista().find(x => x.id === clave), ruta = d ? enElAparato(clave) : g?.archivo;
  if (!ruta) return nota(`Ese vídeo ya no está en ${ESTE_APARATO}`);
  if (abriendose()) return;
  if (d && (Catalogo.porClave.has(clave) || Catalogo.episodios.has(clave))) return reproducirNativo(clave, inicio);
  // Una grabación, o algo que tu proveedor ya ha quitado de la lista
  rep.datos = { clave, directo: false, urls: [ruta], siguiente: null };
  abrirEnLaApp({ clave, titulo: (d || g).titulo, sub: d ? capituloCorto(d.sub || "") : g.canal, directo: false, gratis: true, libre: true, urls: [ruta],
    inicio: inicio < 0 ? Perfil.progreso(clave)?.pos || 0 : inicio, canales: [], teles: [], ajustes: Ajustes.valores });
}

function volverABajar(d) {
  const e = Catalogo.episodios.get(d.clave)?.ep, it = Catalogo.porClave.get(d.clave), u = e ? e.u : it?.u;
  if (u) accionBajada({ clave: d.clave, titulo: d.titulo, sub: d.sub, url: u, ext: extension(u) || "mp4", imagen: d.imagen }, { ...d, estado: "error" });
  else if (Nativo.pausarDescarga) Nativo.pausarDescarga(d.clave, false);
  else return nota("Ya no está en tus listas");
  nota("Descargando otra vez"); Eventos.lanzar("bajadas");
}

/** El menú de una fila (o de una serie entera). Lo abre menu.js. */
function opcionesGuardada(b) {
  const clave = b.dataset.clave, todas = bajadas(), alDia = () => Eventos.lanzar("bajadas");
  if (b.dataset.serie !== undefined) {
    const suyas = Object.values(todas).filter(d => d.titulo === b.dataset.serie && (Catalogo.episodios.has(d.clave) || ES_CAPITULO.test(d.sub || ""))), s = suyas.map(d => Catalogo.episodios.get(d.clave)?.serie).find(Boolean);
    return { titulo: b.dataset.serie, sub: `${suyas.length} capítulos`, opciones: [s && ["lista", "Todos los episodios", () => ir("#/ficha/" + encodeURIComponent(s.c))],
      ["papelera", "Borrar los que hay bajados", () => confirmar("Borrar los capítulos", `Se borrarán de ${ESTE_APARATO} los ${suyas.length} capítulos de «${esc(b.dataset.serie)}».`, "Borrar", () => { suyas.forEach(d => Nativo.borrarDescarga(d.clave)); alDia(); })]].filter(Boolean) };
  }
  const p = Perfil.progreso(clave), ver = [["play", p ? `Seguir en ${tiempo(p.pos)}` : "Ver ahora", () => verGuardado(clave)], p && ["reiniciar", "Ver desde el principio", () => verGuardado(clave, 0)]];
  const g = Grabaciones.lista().find(x => x.id === clave), d = todas[clave];
  if (g) {
    const futura = g.estado === "programada";
    return { titulo: g.titulo, sub: filaDeGrabacion(g).linea, opciones: [...(grabacionLista(g) ? ver : []), g.estado === "grabando" && ["pausa", "Parar y guardar lo grabado", () => { Grabaciones.parar(); nota("Grabación parada"); setTimeout(alDia, 800); }],
      [futura ? "cerrar" : "papelera", futura ? "No grabarlo" : "Borrar la grabación", () => confirmar(futura ? "Cancelar la grabación" : "Borrar la grabación", futura ? `No se grabará «${esc(g.titulo)}».` : `Se borrará «${esc(g.titulo)}» de ${ESTE_APARATO}.`,
        futura ? "Cancelarla" : "Borrar", () => { Grabaciones.borrar(g.id); if (p) { Perfil.P[clave] = [0, 0, Date.now()]; Perfil.guardar(); } alDia(); })]].filter(Boolean) };
  }
  if (!d) return null;
  const it = Catalogo.porClave.get(clave) || Catalogo.episodios.get(clave)?.serie, espera = d.estado === "pausada" && d.motivo !== "mano", f = filaDeBajada(d);
  return { titulo: d.titulo, sub: [f.serie && f.titulo, f.linea].filter(Boolean).join(" · "), opciones: [...(d.estado === "lista" ? ver : []),
    d.estado === "error" && ["recargar", "Volver a descargar", () => volverABajar(d)],
    Nativo.pausarDescarga && (d.estado === "bajando" || espera) && ["pausa", "Pausar", () => { Nativo.pausarDescarga(clave, true); alDia(); }],
    Nativo.pausarDescarga && d.motivo === "mano" && ["bajar", "Seguir descargando", () => { Nativo.pausarDescarga(clave, false); alDia(); }],
    it && [f.serie ? "lista" : "peliculas", f.serie ? "Todos los episodios" : "Ver la ficha", () => ir("#/ficha/" + encodeURIComponent(it.c))],
    ["papelera", d.estado === "lista" ? "Borrar la descarga" : d.estado === "error" ? "Quitarla de aquí" : "Cancelar la descarga", () => d.estado === "error" ? (Nativo.borrarDescarga(clave), alDia()) : quitarBajada(d)]].filter(Boolean) };
}

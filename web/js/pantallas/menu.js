/* =============================================================================
   pantallas/menu.js — El menú de cada canal, película, serie, partido o equipo:
   favorito, programación, grabar, verlo en otro aparato, quitarlo de «Seguir viendo»…

   Se abre igual en todas partes (Inicio, secciones, favoritos, guía y episodios):
     · ordenador   clic derecho (o la tecla de menú del teclado), junto al ratón
     · móvil       dejar el dedo puesto
     · tele        mantener pulsado OK
   Para añadir una opción: una línea en opcionesDe().
   ============================================================================= */

const CON_MENU = ".tarjeta, .guia-canal, .partido, .chip-equipo, .te-ficha, .episodio, .eq-partido, .fp-equipo, .guardada";
const PULSACION_LARGA = 550;                                      // ms

/** Qué se puede hacer con lo que hay en un botón: { titulo, sub, opciones: [[icono, texto, hacer]] } o null. */
function opcionesDe(b) {
  const enc = encodeURIComponent;
  if (b.matches(".guardada, [data-serie]")) return opcionesGuardada(b);             // lo de «Guardado» (guardado.js)
  if (b.matches(".fp-equipo, .chip-equipo, .te-ficha")) {
    let k = b.dataset.equipo;
    if (b.matches(".fp-equipo")) { const f = Deportes.partido(location.hash.split("/").at(-1)); if (!f) return null; k = Deportes.claveEquipo(+k, f.deporte).slice(2); }
    const [dep, id] = k.includes(":") ? k.split(":") : ["soccer", k], e = { id: +id, dep, n: (b.querySelector("b") || b).textContent.replace("★", "").trim(), l: b.querySelector("img")?.src || "" };
    return { titulo: e.n, opciones: [["deportes", "Ficha del equipo", () => ir("#/equipo/" + k)], ...opcionesEquipo(e)] };
  }
  if (b.matches(".partido, .eq-partido")) {
    const f = b.matches(".eq-partido") ? Deportes.partido(b.dataset.p) : b.partido?.m, canales = b.partido?.canales || (f ? Deportes.canalesDe(f.id) : []);
    if (!f && !canales.length) return null;
    const ini = f?.ini || b.partido.ini, empezado = ini <= Date.now() / 1000;
    return { titulo: f ? `${f.local.n} – ${f.visit.n}` : b.partido.equipos, sub: empezado ? "En directo" : cuando(ini, ini + 1), opciones: [
      ...canales.slice(0, 4).map(k => ["play", `${empezado ? "Ver en" : "Abrir"} ${k.n}`, () => reproducir(k.c, 0, canales.map(x => x.c))]),
      f && ["deportes", "Ficha del partido", () => ir("#/partido/" + f.id)],
      f && !empezado && ES_MOVIL && ["campana", Avisos.tienePartido(f.id) ? "Quitar el aviso" : "Avisarme de este partido", () => nota(Avisos.alternarPartido(f) ? "Te avisaré antes de que empiece" : "Aviso quitado")],
      canales.length && Grabaciones.disponible() && ["grabar", "Grabar…", () => { const p = programasDe(canales[0].c).find(([a, z]) => Math.abs(a - ini) < 5400 && z > Date.now() / 1000); if (p) grabarPrograma(canales[0], p[0], p[1], p[2]); else nota("No está en la guía de ese canal"); }],
    ].filter(Boolean) };
  }
  const clave = b.dataset.clave || b.dataset.canal || b.dataset.c, ep = Catalogo.episodios.get(clave), it = ep ? ep.serie : Catalogo.porClave.get(clave);
  if (!it) return null;
  const prog = Perfil.progreso(clave), fav = Perfil.esFav(it.c), otros = ES_MOVIL ? Teles.lista.slice(0, 4) : [];
  const favorito = [fav ? "estrella_llena" : "estrella", (fav ? "Quitar de favoritos" : "Añadir a favoritos") + (ep ? " la serie" : ""), () => { nota(Perfil.alternarFav(it.c) ? `«${it.n}» está en Favoritos` : `«${it.n}» ya no está en Favoritos`); trasCambiar(); }];
  const enOtro = !ep && it.t === "Series" ? [] : otros.map(t => [t.pc ? "ordenador" : "tv", `Transmitir a ${t.nombre}`, () => enviarATele(clave, prog?.pos || 0, t)]);
  const olvidar = (que, hacer) => ["cerrar", que, () => { hacer(); Perfil.guardar(); trasCambiar(); }];
  const caido = Caidos.es(clave) && ["reiniciar", "Volver a mostrarlo (ya funciona)", () => { Caidos.bien(clave); trasCambiar(); }];
  const reciente = Perfil.rec.includes(it.c) && olvidar("Quitar de los vistos hace poco", () => { Perfil.R[it.c] = [0, Date.now()]; });
  if (it.d) {
    const [ahora] = Catalogo.ahora(it.c), m = Deportes.enCanal(it.c), p = ahora && programasDe(it.c).find(([a, z]) => a <= Date.now() / 1000 && z > Date.now() / 1000);
    return { titulo: it.n, sub: ahora ? `Ahora: ${tituloPrograma(ahora[2])}` : "", opciones: [
      ["play", "Ver ahora", () => reproducir(it.c, 0, estado.items.some(x => x.c === it.c) ? estado.items.filter(x => x.d).map(x => x.c) : [it.c])], favorito,
      Catalogo.epg.canales?.[it.c] && ["lista", "Ver su programación", () => ir("#/guia/" + enc(it.c))],
      m && ["deportes", "Ficha del partido", () => ir("#/partido/" + m.id)],
      p && it.u && Grabaciones.disponible() && ["grabar", "Grabar lo que están echando", () => grabarPrograma(it, p[0], p[1], p[2])],
      ...enOtro, reciente, caido].filter(Boolean) };
  }
  if (it.t === "Series" && !ep) return { titulo: it.n, opciones: [["play", "Ver los episodios", () => ir("#/ficha/" + enc(it.c))], favorito, reciente, caido].filter(Boolean) };
  const e = ep?.ep, d = puedeBajar() ? bajadas()[clave] : null, url = e ? e.u : it.u;
  return { titulo: it.n, sub: e ? capituloCorto(conNombre(it, e)) : "", opciones: [
    ["play", prog ? `Seguir en ${tiempo(prog.pos)}` : "Ver ahora", () => reproducir(clave, prog?.pos || 0)],
    prog && ["reiniciar", "Ver desde el principio", () => reproducir(clave, 0)], favorito,
    !location.hash.startsWith("#/ficha/") && [e ? "lista" : "peliculas", e ? "Todos los episodios" : "Ver la ficha", () => ir("#/ficha/" + enc(it.c))],
    puedeBajar() && ["bajar", verboBajada(d),
      () => { accionBajada({ clave, titulo: it.n, sub: e ? e.t : it.a || "", url, ext: extension(url) || "mp4", imagen: Catalogo.imagen(it.l, "w500") }, d); if (!d) nota("Descargando. Está en Guardado"); }],
    ...enOtro,
    prog && olvidar("Quitar de «Seguir viendo»", () => { Perfil.P[clave] = [0, 0, Date.now()]; }), reciente, caido].filter(Boolean) };
}

/** Lo de un equipo: favorito y avisos (también en su ficha). */
function opcionesEquipo(e) {
  const fav = Deportes.esFavorito(e.id, e.dep), avisa = fav && Avisos.algoDeEquipos() && !Avisos.callado(e);
  return [[fav ? "estrella_llena" : "estrella", fav ? "Quitar de favoritos" : "Añadir a favoritos", () => { nota(Deportes.alternarFavorito(e) ? `${e.n} está en tus equipos` : `${e.n} ya no está en tus equipos`); }],
    ES_MOVIL && ["campana", avisa ? "Dejar de avisarme" : "Avisarme de sus partidos", () => { if (avisa) Avisos.callar(e, true); else Avisos.seguirEquipo(e); nota(avisa ? `Ya no te avisaré de ${e.n}` : `Te avisaré de ${e.n}. Qué, en Ajustes → Avisos`); }]].filter(Boolean);
}

/** Abre el menú de un botón. (x, y): junto al ratón; sin ellos, en el centro. */
function abrirMenu(b, x, y) {
  const m = opcionesDe(b);
  if (!m || !m.opciones.length) return false;
  const junto = x !== undefined;
  abrirDialogo(`<h3>${esc(m.titulo)}</h3>${m.sub ? `<p>${esc(m.sub)}</p>` : ""}
    <div class="dlg-opciones">${m.opciones.map(([ic, t], i) => `<button class="dlg-opcion" data-i="${i}">${icono(ic)}<span class="crece">${esc(t)}</span></button>`).join("")}</div>`,
    dlg => {
      dlg.querySelectorAll("[data-i]").forEach(o => o.onclick = async () => { await cerrarDialogo(); m.opciones[+o.dataset.i][2](); });
      if (!junto) return;
      dlg.parentElement.classList.add("junto");
      const hueco = 8;                                              // (offsetWidth: lo que mide de verdad; al abrirse aún está creciendo)
      dlg.style.left = Math.max(hueco, Math.min(x, innerWidth - dlg.offsetWidth - hueco)) + "px";
      dlg.style.top = Math.max(hueco, Math.min(y, innerHeight - dlg.offsetHeight - hueco)) + "px";
    }, ".dlg-opcion", "menu-ctx");
  return true;
}

// Si cambia el tamaño de la ventana, lo de debajo se mueve: el menú se cierra, como los del sistema (el de un filtro va con su botón: filtros.js)
addEventListener("resize", () => { if ($(".dialogo-capa.junto > .menu-ctx:not(.selector)")) cerrarDialogo(); });

/** Tras cambiar algo desde el menú (favorito, vistos…): lo que se ve, al día y en el mismo sitio. */
function trasCambiar() {
  if ($("#rejilla")) return refrescarLista();
  return repintarSinMover();
}

// ---------------------------------------------------------------------------
// Cómo se abre
// ---------------------------------------------------------------------------
document.addEventListener("contextmenu", ev => {
  if (reproductorAbierto()) return;
  if ($(".dialogo-capa.junto") && !ev.target.closest(".dialogo")) { ev.preventDefault(); return void cerrarDialogo(); }      // otro clic derecho fuera: lo cierra
  const b = ev.target.closest?.(CON_MENU);
  if (!b || $(".dialogo-capa")) { if (!ev.target.closest?.("input, textarea, pre") && EN_APP) ev.preventDefault(); return; }
  ev.preventDefault();
  if (dedo.b) return;                                               // con el dedo lo abre el reloj de abajo
  if (ev.button === 2 && EN_ESCRITORIO) abrirMenu(b, ev.clientX, ev.clientY); else if (EN_ESCRITORIO) abrirMenu(b);
});

/** El siguiente clic o el OK que se suelta después de abrir el menú no cuentan (si no, pulsarían la primera opción). */
const dedo = { b: null, t: 0, x: 0, y: 0, tragar: 0 };
document.addEventListener("touchstart", ev => {
  clearTimeout(dedo.t); dedo.tragar = 0;                            // (en Android, al soltar tras una pulsación larga no llega ningún clic: sin esto se perdía el toque siguiente)
  const b = !reproductorAbierto() && !$(".dialogo-capa") && ev.touches.length === 1 && ev.target.closest?.(CON_MENU);
  dedo.b = b || null;
  if (!b) return;
  dedo.x = ev.touches[0].clientX; dedo.y = ev.touches[0].clientY;
  dedo.t = setTimeout(() => { if (dedo.b && abrirMenu(b)) { dedo.tragar = Date.now() + 60_000; try { navigator.vibrate?.(18); } catch (e) { /* sin vibración */ } } }, PULSACION_LARGA);
}, { passive: true });
document.addEventListener("touchmove", ev => {
  if (dedo.b && Math.hypot(ev.touches[0].clientX - dedo.x, ev.touches[0].clientY - dedo.y) > 10) { clearTimeout(dedo.t); dedo.b = null; }
}, { passive: true });
for (const fin of ["touchend", "touchcancel"]) document.addEventListener(fin, () => {
  clearTimeout(dedo.t); setTimeout(() => { dedo.b = null; }, 50);
  if (dedo.tragar) dedo.tragar = Date.now() + 350;                  // el clic que manda el navegador al levantar el dedo
}, { passive: true });
document.addEventListener("click", ev => {
  if (dedo.tragar < Date.now()) return;
  dedo.tragar = 0; ev.preventDefault(); ev.stopPropagation();
}, true);

/** Tele (o flechas del teclado): OK corto = pulsar; OK mantenido = menú. */
const ok = { b: null, t: 0, tragar: false };
document.addEventListener("keydown", ev => {
  if (ev.key !== "Enter") { if (ok.b) { clearTimeout(ok.t); ok.b = null; } return; }
  if (ok.tragar || ok.b) { ev.preventDefault(); ev.stopPropagation(); return; }          // sigue pulsado
  const b = document.activeElement;
  if (!conTeclado() || reproductorAbierto() || $(".dialogo-capa") || !b?.matches?.(CON_MENU)) return;
  ev.preventDefault(); ev.stopPropagation();
  if (ev.repeat) return;                                            // OK venía ya pulsado de antes (al cerrar una ventanita con él)
  ok.b = b;
  ok.t = setTimeout(() => { ok.b = null; ok.tragar = true; if (!abrirMenu(b)) { ok.tragar = false; b.click(); } }, PULSACION_LARGA);
}, true);
document.addEventListener("keypress", ev => { if (ev.key === "Enter" && (ok.b || ok.tragar)) { ev.preventDefault(); ev.stopPropagation(); } }, true);
document.addEventListener("keyup", ev => {
  if (ev.key !== "Enter") return;
  if (ok.tragar) { ok.tragar = false; ev.preventDefault(); return; }
  const b = ok.b; ok.b = null; clearTimeout(ok.t);
  if (b && document.contains(b)) b.click();
}, true);

/** Botón de menú del mando (o «Opciones» del móvil como mando): el menú de lo seleccionado; sin nada, Ajustes. */
window.alPulsarMenu = () => {
  if (reproductorAbierto() || $(".dialogo-capa") || !estado.perfil) return;
  const b = document.activeElement;
  if (b?.matches?.(CON_MENU) && abrirMenu(b)) return;
  ir("#/ajustes");
};

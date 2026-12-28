/* =============================================================================
   pantallas/avisos.js — Los avisos, en dos pantallas que no se mezclan (móvil y ordenador):
     · #/avisos             de tus equipos: qué partidos vienen, de qué se avisa (empieza, goles, final…) y de cuáles.
                            Se llega desde Deportes («Tus equipos») y desde la ficha de un equipo o de un partido
     · #/avisos/programas   de programas: una palabra («Pasapalabra») o un programa de la guía. Se llega desde la Guía
   Y además: «avisarme de este programa», el menú de un programa y la tarjeta que sale
   con la app abierta. La lógica está en datos/avisos.js.
   ============================================================================= */
/** Hoy, 21:00 · Mañana, 18:30 · sábado 3, 16:15 */
const diaDeAviso = ini => { const d = new Date(ini * 1000), k = d.toDateString();
  return (k === new Date().toDateString() ? "Hoy" : k === new Date(Date.now() + 864e5).toDateString() ? "Mañana" : d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric" })) + ", " + hora(ini); };
const escudoDeAviso = e => `<img src="${esc(logoEquipo(e))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
const PantallaAvisos = {
  /** Lo que va a sonar de esa clase. */
  proximo: (p, i) => `<button class="aviso-item" data-prox="${i}">
      <span class="av-img">${p.partido ? escudoDeAviso(p.partido.local) + escudoDeAviso(p.partido.visit) : icono("tv")}</span>
      <span class="txt"><b>${esc(p.titulo)}</b><small>${diaDeAviso(p.ini)}${p.partido?.comp ? ", " + esc(p.partido.comp) : ""}${p.canales.length ? ", en " + esc(p.canales.map(x => x.n).slice(0, 2).join(", ")) : ""}</small></span></button>`,
  lista: (l, nada) => l.length ? `<div class="av-lista">${l.slice(0, 12).map(PantallaAvisos.proximo).join("")}</div>` : `<p class="nota-menu">${nada}</p>`,
  antes: (k, para) => `<button class="aj-fila" data-antes="${k}"><span class="txt"><b>Con cuánta antelación</b><small>${para}</small></span><span class="valor">${OPCIONES_AJUSTES[k].find(x => x[0] === (Ajustes.valores[k] ?? 10))?.[1] || ""}</span><span class="flecha-der">›</span></button>`,
  /** Repintar sin perder el sitio ni lo seleccionado con el teclado. */
  otra: sel => repintarSinMover(async () => mostrarAvisos()).then(() => { if (conTeclado()) seleccionar($(sel)); }),
  activar(c, proximos) {
    c.querySelectorAll("[data-antes]").forEach(b => b.onclick = () => elegirAjuste(b.dataset.antes, "Con cuánta antelación"));
    c.querySelectorAll("[data-prox]").forEach(b => b.onclick = () => {
      const p = proximos[+b.dataset.prox], it = p.canales[0];
      if (p.partido && Deportes.partido(p.partido.id)) return ir("#/partido/" + p.partido.id);
      if (p.partido) return nota(`${p.titulo}: ${diaDeAviso(p.ini)}. Su ficha sale desde el día antes.`);
      if (p.ini > Date.now() / 1000) return dialogoPrograma(it, p.ini, p.titulo, () => reproducir(it.c, 0));
      reproducir(it.c, 0);
    });
  },
};
/** La que toque según la dirección. */
function mostrarAvisos() { return location.hash === "#/avisos/programas" || !Deportes.activo() ? mostrarAvisosDeProgramas() : mostrarAvisosDeEquipos(); }

function mostrarAvisosDeEquipos() {
  estado.seccion = "";
  const c = marco("Avisos de tus equipos", true), V = Ajustes.valores, equipos = Deportes.favoritos(), proximos = Avisos.proximos().filter(p => p.partido), conGoles = !!Nativo.avisosGol;
  const inter = (k, t, s, si) => `<button class="aj-fila" data-que="${k}" role="switch" aria-checked="${!!si}"><span class="txt"><b>${t}</b><small>${s}</small></span><span class="interruptor ${si ? "si" : ""}"></span></button>`;
  c.innerHTML = `<div class="avisos">
    <section class="av-prox"><div class="fila-titulo">Próximos partidos</div>
      ${PantallaAvisos.lista(proximos, Avisos.algoDeEquipos() && equipos.length ? "Tus equipos no juegan en los próximos días." : equipos.length ? "Elige de qué quieres que te avise. Suena aunque la app esté cerrada." : "Elige tus equipos y te avisaré de sus partidos, aunque la app esté cerrada.")}</section>
    <section><div class="fila-titulo">De qué te avisa</div>
      <div class="aj-lista">${Avisos.QUE.filter(([k]) => conGoles || k === "avisoPartido").map(([k, t, s]) => inter(k, t, s, V[k])).join("")}${PantallaAvisos.antes("avisoAntes", "Para el comienzo de los partidos")}</div>
      ${EN_IPHONE ? `<p class="nota-menu">Mientras juega uno de tus equipos, los goles llegan al momento con Telón abierto o el iPhone bloqueado. Si cierras la app del todo, iOS decide cuándo mirarlos y pueden llegar tarde.</p>` : ""}</section>
    <section><div class="fila-titulo">De qué equipos</div>
      <div class="av-equipos">${equipos.map((e, i) => { const si = !Avisos.callado(e);
        return `<button class="av-equipo ${si ? "si" : ""}" data-eq="${i}" aria-pressed="${si}" title="${si ? "Dejar de avisar" : "Avisar"} de ${esc(e.n)}">${escudoDeAviso(e)}<span>${esc(e.n)}${suDeporte(e, equipos)}</span>${icono(si ? "campana" : "campana_no")}</button>`; }).join("")}
        <button class="av-equipo" data-anadir>${icono("mas")}<span>${equipos.length ? "Otro equipo" : "Elegir equipos"}</span></button></div>
      <p class="nota-menu">${conGoles ? "Nunca avisa de los goles de un partido que estás viendo, aquí o en otro aparato de casa. " : ""}¿Solo un partido? Pulsa la campana en su ficha.</p></section>
  </div>`;
  PantallaAvisos.activar(c, proximos);
  c.querySelectorAll("[data-que]").forEach(b => b.onclick = () => {
    const k = b.dataset.que, otra = () => location.hash === "#/avisos" && PantallaAvisos.otra(`[data-que="${k}"]`); Ajustes.poner(k, !V[k]); Avisos.cambiado();
    if (V[k] && !Avisos.equipos().length) nota("Elige también algún equipo");
    if (k === "avisoPartido") Avisos.traerEquipos().then(otra); else otra();
  });
  c.querySelectorAll("[data-eq]").forEach(b => b.onclick = () => { const e = equipos[+b.dataset.eq]; Avisos.callar(e, !Avisos.callado(e)); PantallaAvisos.otra(`[data-eq="${b.dataset.eq}"]`); });
  c.querySelector("[data-anadir]").onclick = () => elegirEquiposFavoritos();
}

function mostrarAvisosDeProgramas() {
  estado.seccion = "";
  const c = marco("Avisos de programas", true), programas = Avisos.programas(), proximos = Avisos.proximos().filter(p => !p.partido);
  const tipo = a => a.q ? (TIPOS_AVISO.find(x => x[0] === a.d) || DEPORTES.find(x => x[0] === a.d) || [, ""])[1] : `${esc(Catalogo.porClave.get(a.canal)?.n || "")}, ${cuando(a.ini, a.ini + 1)}`;
  c.innerHTML = `<div class="avisos">
    <section class="av-prox"><div class="fila-titulo">Lo próximo</div>
      ${PantallaAvisos.lista(proximos, programas.length ? "Nada en los próximos días." : "Escribe el nombre de un programa y te avisaré cada vez que lo echen, aunque la app esté cerrada.")}</section>
    <section><div class="fila-titulo">Avisarme cuando echen</div>
      <div class="aviso-form">
        <input id="av-texto" placeholder="Nombre del programa (Pasapalabra, Fórmula 1…)" autocomplete="off" enterkeyhint="done">
        <div class="av-crear"><div class="chips" id="av-tipo">${TIPOS_AVISO.map(([v, t], i) => `<button class="chip ${i === 0 ? "activo" : ""}" data-d="${v}">${t}</button>`).join("")}</div>
          <button class="boton primario" id="av-crear">Crear aviso</button></div>
      </div>
      <div class="aj-lista">${PantallaAvisos.antes("avisoAntesProgramas", "Para los programas")}</div></section>
    <section><div class="fila-titulo">Los que tienes</div>
      ${programas.length ? `<div class="av-lista">${programas.map(a => `<div class="aviso-item"><span class="txt"><b>${esc(a.texto || a.titulo)}</b><small>${tipo(a)}</small></span>
        <button class="quitar" data-quitar="${esc(a.id)}" title="Quitar" aria-label="Quitar el aviso de ${esc(a.texto || a.titulo)}">${icono("cerrar")}</button></div>`).join("")}</div>`
        : `<p class="nota-menu">Ninguno todavía. También puedes tocar en la Guía un programa que aún no ha empezado.</p>`}</section>
  </div>`;
  PantallaAvisos.activar(c, proximos);
  let elegido = TIPOS_AVISO[0][0];
  c.querySelectorAll("#av-tipo .chip").forEach(b => b.onclick = () => {
    elegido = b.dataset.d; c.querySelectorAll("#av-tipo .chip").forEach(x => x.classList.toggle("activo", x === b));
  });
  const crear = () => {
    const t = $("#av-texto").value.trim();
    if (!t) return $("#av-texto").focus();
    Avisos.anadirRegla(t, elegido); nota("Aviso creado"); PantallaAvisos.otra("#av-crear");
  };
  $("#av-crear").onclick = crear;
  $("#av-texto").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); crear(); } };
  c.querySelectorAll("[data-quitar]").forEach(b => b.onclick = () => { Avisos.quitar(b.dataset.quitar); PantallaAvisos.otra("#av-texto"); });
}
// Han llegado los partidos de los equipos (o la guía): si se está mirando la pantalla, ponerla al día
for (const e of ["deportes", "guia"]) Eventos.escuchar(e, () => {
  const aqui = () => location.hash.startsWith("#/avisos") && !$(".dialogo-capa") && !$("#av-texto")?.value;
  if (!aqui() || reproductorAbierto() || document.activeElement?.id === "av-texto") return;
  Avisos.traerEquipos().then(() => { if (aqui()) repintarSinMover(async () => mostrarAvisos()); });
});

/** «Avisarme siempre de…» (lo buscado en la guía): los partidos de ese equipo, si lo es, o el programa que se llame así. */
async function elegirTipoAviso(texto) {
  const q = normalizar(texto).trim();
  const equipos = !Deportes.activo() || q.length < 3 ? [] : (await Deportes.equipos().catch(() => [])).filter(e => normalizar(e.n).split(/\s+/).some(p => p.startsWith(q)) || normalizar(e.n).startsWith(q)).slice(0, 4);
  abrirDialogo(`<h3>Avisarme de «${esc(texto)}»</h3>
    <div class="dlg-opciones">${equipos.map((e, i) => `<button class="dlg-opcion" data-eq="${i}"><img class="dlg-escudo" src="${esc(logoEquipo(e))}" alt="" onerror="this.remove()"><span class="crece">Los partidos: ${esc(e.n)}<small>${esc(e.liga)}</small></span></button>`).join("")}
      ${TIPOS_AVISO.map(([v, t]) => `<button class="dlg-opcion" data-d="${v}">${icono("tv")}<span class="crece">Programas con ese nombre<small>${esc(t)}</small></span></button>`).join("")}</div>`,
    dlg => {
      const listo = () => { cerrarDialogo(); nota(`Te avisaré de «${texto}»`); if (estado.seccion === "Guía") mostrarGuia(); };
      dlg.querySelectorAll("[data-eq]").forEach(b => b.onclick = () => { Avisos.seguirEquipo(equipos[+b.dataset.eq]); if (!Ajustes.valores.avisoPartido) { Ajustes.poner("avisoPartido", true); Avisos.cambiado(); } listo(); });
      dlg.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { Avisos.anadirRegla(texto, b.dataset.d); listo(); });
    });
}

/** Partido con datos de fútbol que echa un canal a esa hora (para ofrecer su ficha), o null. */
function partidoDe(canal, ini) {
  if (!canal || !Deportes.activo()) return null;
  const p = partidosDeHoy().find(x => x.canales.some(k => k.c === canal.c) && Math.abs(x.ini - ini) < 3 * 3600);
  return p ? Deportes.emparejar(p) : null;
}

/** Menú de un programa de la guía: ver el canal, avisarme (si aún no ha empezado), grabar o la ficha del partido. */
function dialogoPrograma(canal, ini, titulo, verYa) {
  const marcado = canal && Avisos.tienePrograma(canal.c, ini);
  const fin = canal && (programasDe(canal.c).find(([a]) => a === ini) || [])[1];
  const puedeGrabar = Grabaciones.disponible() && canal?.u && fin, grabando = puedeGrabar && Grabaciones.programada(canal.c, ini);
  const emitiendo = ini <= Date.now() / 1000;
  const ver = `<button class="dlg-opcion" data-a="ver">${icono("play")} ${emitiendo ? "Ver ahora" : "Ver el canal ahora"}</button>`;
  const [foto, texto] = Catalogo.extra[canal?.c]?.[ini] || [];
  abrirDialogo(`<div class="dlg-programa" style="--c:${colorCanal({ l: canal ? Catalogo.logo(canal) : "", n: canal?.n || "" })}">${Img.html(Guia.foto(foto))}<div><h3>${esc(titulo)}</h3><p>${esc(canal?.n || "")}, ${emitiendo && fin ? `ahora, hasta las ${hora(fin)}` : cuando(ini, ini + 1)}</p></div></div>
    ${texto ? `<p>${esc(texto)}</p>` : ""}
    <div class="dlg-opciones">
      ${emitiendo ? ver : ""}
      ${ES_MOVIL && !emitiendo ? `<button class="dlg-opcion" data-a="avisar">${icono("campana")} ${marcado ? "Quitar el aviso" : "Avisarme cuando empiece"}</button>` : ""}
      ${puedeGrabar ? `<button class="dlg-opcion" data-a="grabar" ${grabando ? "disabled" : ""}>${icono("grabar")} ${grabando ? (emitiendo ? "Grabándose" : "Se va a grabar") : emitiendo ? "Grabar lo que queda" : "Grabar"}</button>` : ""}
      ${emitiendo ? "" : ver}
      ${partidoDe(canal, ini) ? `<button class="dlg-opcion" data-a="partido">${icono("deportes")} Ficha del partido</button>` : ""}
    </div>`,
    dlg => {
      const av = dlg.querySelector('[data-a="avisar"]');
      if (av) av.onclick = () => {
        if (marcado) Avisos.quitar("p:" + canal.c + "|" + ini); else Avisos.anadirPrograma(canal.c, ini, titulo);
        cerrarDialogo(); nota(marcado ? "Aviso quitado" : `Te avisaré a las ${hora(ini - Avisos.antes(false))}`);
      };
      dlg.querySelector('[data-a="ver"]').onclick = async () => { await cerrarDialogo(); verYa(); };
      const fp = dlg.querySelector('[data-a="partido"]');
      if (fp) fp.onclick = async () => { await cerrarDialogo(); ir("#/partido/" + partidoDe(canal, ini).id); };
      const g = dlg.querySelector('[data-a="grabar"]');
      if (g) g.onclick = async () => { await cerrarDialogo(); grabarPrograma(canal, ini, fin, titulo); };
    });
}

/** Con la app abierta, cuando toca un aviso: tarjetita abajo con "Ver ahora". */
window.mostrarAvisoDentro = a => {
  if (reproductorAbierto()) return;
  $(".aviso-dentro")?.remove();
  const d = document.createElement("div");
  d.className = "aviso-dentro";
  d.innerHTML = `${a.logos ? `<span class="av-img">${a.logos.map(l => `<img src="${esc(l)}" alt="" onerror="this.remove()">`).join("")}</span>` : ""}<b>${esc(a.titulo)}</b><small>${esc(a.texto)}</small>
    <div class="botones"><button class="boton" data-cerrar>Cerrar</button>${a.clave || a.partido ? `<button class="boton primario" data-ver>${a.clave ? icono("play") + "Ver ahora" : "Ver la ficha"}</button>` : ""}</div>`;
  document.body.appendChild(d);
  const quitar = () => { d.remove(); if (conTeclado()) restaurarFoco(); };
  d.querySelector("[data-cerrar]").onclick = quitar;
  const v = d.querySelector("[data-ver]");
  if (v) v.onclick = () => { d.remove(); if (a.clave) reproducir(a.clave, 0); else ir("#/partido/" + a.partido); };
  if (conTeclado()) seleccionar(v || d.querySelector("[data-cerrar]"));
  setTimeout(() => { if (document.contains(d)) quitar(); }, 60_000);
};

/** Se ha pulsado la notificación de un partido: su canal, si solo lo echa uno y ya va a empezar; si no, su ficha. */
window.alPulsarAviso = async a => {
  if (!estado.perfil || reproductorAbierto()) return;
  if (!Deportes.partido(a.partido)) await Deportes.actualizar().catch(() => {});
  const canales = Deportes.canalesDe(a.partido);
  if (canales.length === 1) return reproducir(canales[0].c, 0);
  ir("#/partido/" + a.partido);
};

window.alSonarAviso = () => Avisos.revisar();

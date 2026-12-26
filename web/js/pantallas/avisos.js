/* =============================================================================
   pantallas/avisos.js — «Avisos» (#/avisos, móvil y ordenador), en tres partes:
     · Lo próximo    todo lo que va a sonar, partidos (con sus escudos) y programas
     · Tus equipos   qué se avisa de ellos (empieza, goles, final…) y de cuáles
     · Programas     una palabra o un programa de la guía
   Y además: «avisarme de este programa», el menú de un programa y la tarjeta que sale
   con la app abierta. La lógica está en datos/avisos.js.
   ============================================================================= */
function mostrarAvisos() {
  estado.seccion = "";
  const c = marco("Avisos", true), V = Ajustes.valores;
  const programas = Avisos.programas(), proximos = Avisos.proximos();
  const equipos = Deportes.activo() ? Deportes.favoritos() : [];
  const tipo = a => a.q ? (TIPOS_AVISO.find(x => x[0] === a.d) || DEPORTES.find(x => x[0] === a.d) || [, ""])[1] : `${esc(Catalogo.porClave.get(a.canal)?.n || "")}, ${cuando(a.ini, a.ini + 1)}`;
  const inter = (k, t, s, si) => `<button class="aj-fila" data-que="${k}" role="switch" aria-checked="${!!si}"><span class="txt"><b>${t}</b><small>${s}</small></span><span class="interruptor ${si ? "si" : ""}"></span></button>`;
  const escudo = e => `<img src="${esc(logoEquipo(e))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
  const dia = ini => { const d = new Date(ini * 1000), k = d.toDateString();
    return (k === new Date().toDateString() ? "Hoy" : k === new Date(Date.now() + 864e5).toDateString() ? "Mañana" : d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric" })) + ", " + hora(ini); };
  const proximo = (p, i) => `<button class="aviso-item" data-prox="${i}">
      <span class="av-img">${p.partido ? escudo(p.partido.local) + escudo(p.partido.visit) : icono("tv")}</span>
      <span class="txt"><b>${esc(p.titulo)}</b><small>${dia(p.ini)}${p.partido?.comp ? ", " + esc(p.partido.comp) : ""}${p.canales.length ? ", en " + esc(p.canales.map(x => x.n).slice(0, 2).join(", ")) : ""}</small></span></button>`;
  const conGoles = !!Nativo.avisosGol;
  c.innerHTML = `<div class="avisos">
    <section class="av-prox"><div class="fila-titulo">${icono("campana")} Lo próximo</div>
      ${proximos.length ? `<div class="av-lista">${proximos.slice(0, 12).map(proximo).join("")}</div>`
        : `<p class="nota-menu">${programas.length || (Avisos.algoDeEquipos() && equipos.length) ? "Nada en los próximos días." : "Elige abajo de qué quieres que te avise. Suena aunque la app esté cerrada."}</p>`}</section>
    ${Deportes.activo() ? `<section><div class="fila-titulo">${icono("deportes")} Tus equipos</div>
      <div class="av-equipos">${equipos.map((e, i) => { const si = !Avisos.callado(e);
        return `<button class="av-equipo ${si ? "si" : ""}" data-eq="${i}" aria-pressed="${si}" title="${si ? "Dejar de avisar" : "Avisar"} de ${esc(e.n)}">${escudo(e)}<span>${esc(e.n)}${suDeporte(e, equipos)}</span>${icono(si ? "campana" : "campana_no")}</button>`; }).join("")}
        <button class="av-equipo" data-anadir>${icono("mas")}<span>${equipos.length ? "Otro equipo" : "Elegir equipos"}</span></button></div>
      <div class="aj-lista">${Avisos.QUE.filter(([k]) => conGoles || k === "avisoPartido").map(([k, t, s]) => inter(k, t, s, V[k])).join("")}
        <button class="aj-fila" data-antes><span class="txt"><b>Con cuánta antelación</b><small>Para partidos y programas</small></span><span class="valor">${OPCIONES_AJUSTES.avisoAntes.find(x => x[0] === (V.avisoAntes ?? 10))?.[1] || ""}</span><span class="flecha-der">›</span></button></div>
      <p class="nota-menu">${conGoles ? "Nunca avisa de los goles de un partido que estás viendo, aquí o en otro aparato de casa. " : ""}¿Solo un partido? Pulsa la campana en su ficha.</p></section>` : ""}
    <section><div class="fila-titulo">${icono("tv")} Programas</div>
      <div class="aviso-form">
        <input id="av-texto" placeholder="Nombre del programa (Pasapalabra, Fórmula 1…)" autocomplete="off" enterkeyhint="done">
        <div class="av-crear"><div class="chips" id="av-tipo">${TIPOS_AVISO.map(([v, t], i) => `<button class="chip ${i === 0 ? "activo" : ""}" data-d="${v}">${t}</button>`).join("")}</div>
          <button class="boton primario" id="av-crear">Crear aviso</button></div>
      </div>
      ${programas.length ? `<div class="av-lista">${programas.map(a => `<div class="aviso-item"><span class="txt"><b>${esc(a.texto || a.titulo)}</b><small>${tipo(a)}</small></span>
        <button class="quitar" data-quitar="${esc(a.id)}" title="Quitar">${icono("cerrar")}</button></div>`).join("")}</div>`
        : `<p class="nota-menu">También puedes tocar en la Guía un programa que aún no ha empezado.</p>`}</section>
  </div>`;
  // Repintar sin perder el sitio ni lo seleccionado con el teclado
  const otra = sel => repintarSinMover(async () => mostrarAvisos()).then(() => { if (conTeclado()) seleccionar($(sel)); });
  c.querySelectorAll("[data-que]").forEach(b => b.onclick = () => {
    const k = b.dataset.que; Ajustes.poner(k, !V[k]); Avisos.cambiado();
    if (V[k] && !Avisos.equipos().length) nota("Elige también algún equipo");
    if (k === "avisoPartido") Avisos.traerEquipos().then(() => location.hash === "#/avisos" && otra(`[data-que="${k}"]`)); else otra(`[data-que="${k}"]`);
  });
  c.querySelectorAll("[data-eq]").forEach(b => b.onclick = () => { const e = equipos[+b.dataset.eq]; Avisos.callar(e, !Avisos.callado(e)); otra(`[data-eq="${b.dataset.eq}"]`); });
  const anadir = c.querySelector("[data-anadir]"); if (anadir) anadir.onclick = () => elegirEquiposFavoritos();
  const antes = c.querySelector("[data-antes]"); if (antes) antes.onclick = () => elegirAjuste("avisoAntes", "Con cuánta antelación");
  let elegido = TIPOS_AVISO[0][0];
  c.querySelectorAll("#av-tipo .chip").forEach(b => b.onclick = () => {
    elegido = b.dataset.d; c.querySelectorAll("#av-tipo .chip").forEach(x => x.classList.toggle("activo", x === b));
  });
  const crear = () => {
    const t = $("#av-texto").value.trim();
    if (!t) return $("#av-texto").focus();
    Avisos.anadirRegla(t, elegido); nota("Aviso creado"); otra("#av-crear");
  };
  $("#av-crear").onclick = crear;
  $("#av-texto").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); crear(); } };
  c.querySelectorAll("[data-quitar]").forEach(b => b.onclick = () => { Avisos.quitar(b.dataset.quitar); otra("#av-texto"); });
  c.querySelectorAll("[data-prox]").forEach(b => b.onclick = () => {
    const p = proximos[+b.dataset.prox], it = p.canales[0];
    if (p.partido && Deportes.partido(p.partido.id)) return ir("#/partido/" + p.partido.id);
    if (p.partido) return nota(`${p.titulo}: ${dia(p.ini)}. Su ficha sale desde el día antes.`);
    if (p.ini > Date.now() / 1000) return dialogoPrograma(it, p.ini, p.titulo, () => reproducir(it.c, 0));
    reproducir(it.c, 0);
  });
}
// Han llegado los partidos de los equipos (o la guía): si se está mirando la pantalla, ponerla al día
for (const e of ["deportes", "guia"]) Eventos.escuchar(e, () => {
  if (location.hash !== "#/avisos" || $(".dialogo-capa") || reproductorAbierto() || document.activeElement?.id === "av-texto" || $("#av-texto")?.value) return;
  Avisos.traerEquipos().then(() => { if (location.hash === "#/avisos" && !$(".dialogo-capa") && !$("#av-texto")?.value) repintarSinMover(async () => mostrarAvisos()); });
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
        cerrarDialogo(); nota(marcado ? "Aviso quitado" : `Te avisaré a las ${hora(ini - (Ajustes.valores.avisoAntes ?? 10) * 60)}`);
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

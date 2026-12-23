/* =============================================================================
   pantallas/avisos.js — «Mis avisos» (solo móvil): crear y quitar avisos, lo que
   viene en las próximas horas, «avisarme de este programa» y la tarjetita que
   sale con la app abierta. La lógica está en datos/avisos.js.
   ============================================================================= */
function mostrarAvisos() {
  estado.seccion = "";
  const c = marco("Avisos", true);
  const lista = Avisos.lista(), proximos = Avisos.proximos();
  const nombreDeporte = d => (DEPORTES.find(x => x[0] === d) || [, ""])[1];
  const cuandoEs = p => cuando(p.ini, p.fin);
  c.innerHTML = `<div class="avisos">
    <div class="aviso-form">
      <b>Nuevo aviso</b>
      <input id="av-texto" placeholder="Equipo o programa (Barcelona, Pasapalabra…)" autocomplete="off" enterkeyhint="next">
      <div class="chips" id="av-tipo">${DEPORTES.map(([v, t], i) => `<button class="chip ${i === 0 ? "activo" : ""}" data-d="${v}">${t}</button>`).join("")}</div>
      <button class="boton primario" id="av-crear">${icono("campana")}Crear aviso</button>
    </div>
    <div class="fila-titulo">Tus avisos</div>
    ${lista.length ? lista.map(a => `<div class="aviso-item"><span class="txt"><b>${esc(a.texto || a.titulo)}</b>
        <small>${a.q ? nombreDeporte(a.d) : `${esc(Catalogo.porClave.get(a.canal)?.n || "")} · ${cuando(a.ini, a.ini + 1)}`}</small></span>
        <button class="quitar" data-quitar="${esc(a.id)}" title="Quitar">${icono("cerrar")}</button></div>`).join("")
      : `<p class="nota-menu">Todavía no tienes avisos. Escribe tu equipo arriba, o en la Guía toca un programa que aún no ha empezado.</p>`}
    ${lista.length ? `<div class="fila-titulo">Próximamente (36 h)</div>` : ""}
    ${proximos.length ? proximos.map(p => `<button class="aviso-item" data-ver="${esc(p.canales[0].c)}" data-ini="${p.ini}">
        <span class="txt"><b>${esc(p.titulo)}</b><small>${cuandoEs(p)} · ${esc(p.canales.map(x => x.n).slice(0, 3).join(", "))}</small></span></button>`).join("")
      : `<p class="nota-menu">${lista.length ? "Nada en la guía de las próximas horas con tus avisos." : ""}</p>`}
  </div>`;
  let tipo = DEPORTES[0][0];
  c.querySelectorAll("#av-tipo .chip").forEach(b => b.onclick = () => {
    tipo = b.dataset.d; c.querySelectorAll("#av-tipo .chip").forEach(x => x.classList.toggle("activo", x === b));
  });
  const crear = () => {
    const t = $("#av-texto").value.trim();
    if (!t) return $("#av-texto").focus();
    Avisos.anadirRegla(t, tipo); nota("Aviso creado"); mostrarAvisos();
  };
  $("#av-crear").onclick = crear;
  $("#av-texto").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); crear(); } };
  c.querySelectorAll("[data-quitar]").forEach(b => b.onclick = () => { Avisos.quitar(b.dataset.quitar); mostrarAvisos(); });
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => {
    const it = Catalogo.porClave.get(b.dataset.ver), ini = +b.dataset.ini;
    if (ini > Date.now() / 1000) return dialogoPrograma(it, ini, b.querySelector("b").textContent, () => reproducir(it.c, 0));
    reproducir(it.c, 0);
  });
}

/** "Avisarme siempre de…": elegir de qué tipo (fútbol, baloncesto…) antes de crearlo. */
function elegirTipoAviso(texto) {
  abrirDialogo(`<h3>Avisarme de «${esc(texto)}»</h3><p>¿De qué?</p>
    <div class="dlg-opciones">${DEPORTES.map(([v, t]) => `<button class="dlg-opcion" data-d="${v}">${esc(t)}</button>`).join("")}</div>`,
    dlg => dlg.querySelectorAll("[data-d]").forEach(b => b.onclick = () => {
      Avisos.anadirRegla(texto, b.dataset.d); cerrarDialogo(); nota(`Te avisaré de «${texto}»`);
      if (estado.seccion === "Guía") mostrarGuia();
    }));
}

/** Partido con datos de fútbol que echa un canal a esa hora (para ofrecer su ficha), o null. */
function partidoDe(canal, ini) {
  if (!canal || !Deportes.partidos.length) return null;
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
  abrirDialogo(`<h3>${esc(titulo)}</h3><p>${esc(canal?.n || "")} · ${emitiendo && fin ? `ahora, hasta las ${hora(fin)}` : cuando(ini, ini + 1)}</p>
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
  d.innerHTML = `<b>${esc(a.titulo)}</b><small>${esc(a.texto)}</small>
    <div class="botones"><button class="boton" data-cerrar>Cerrar</button><button class="boton primario" data-ver>${icono("play")}Ver ahora</button></div>`;
  document.body.appendChild(d);
  const quitar = () => { d.remove(); restaurarFoco(); };
  d.querySelector("[data-cerrar]").onclick = quitar;
  d.querySelector("[data-ver]").onclick = () => { d.remove(); reproducir(a.clave, 0); };
  if (conTeclado()) seleccionar(d.querySelector("[data-ver]"));
  setTimeout(() => { if (document.contains(d)) quitar(); }, 60_000);
};

window.alSonarAviso = () => Avisos.revisar();

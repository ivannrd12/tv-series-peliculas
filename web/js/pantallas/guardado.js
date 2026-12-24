/* =============================================================================
   pantallas/guardado.js — Sección «Guardado»: lo que hay en este aparato para ver
   cuando quieras, sin internet: grabaciones del directo y pelis o capítulos descargados.
   Los datos: datos/grabaciones.js y pantallas/descargas.js (bajadas()).
   ============================================================================= */

function mostrarGuardado() {
  estado.seccion = "Guardado";
  const c = marco("Guardado");
  const q = normalizar(estado.q), casa = (...t) => !q || normalizar(t.join(" ")).includes(q);
  const grabaciones = Grabaciones.lista().sort((a, b) => b.ini - a.ini), descargas = Object.values(bajadas()).reverse();
  const conFiltro = Grabaciones.disponible() && puedeBajar();
  const elegido = conFiltro ? (FILTROS.Guardado || {}).que || "" : "";
  const g = elegido === "descargas" ? [] : grabaciones.filter(x => casa(x.titulo, x.canal));
  const d = elegido === "grabaciones" ? [] : descargas.filter(x => casa(x.titulo, x.sub));

  const filaGrabacion = x => {
    const fecha = new Date(x.ini).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const ver = ["lista", "cortada", "sin espacio"].includes(x.estado) && x.bytes > 0;
    return `<div class="aviso-item grabacion ${x.estado === "grabando" ? "en-curso" : ""}">
      <span class="miniatura">${icono(x.estado === "programada" ? "campana" : "grabar")}</span>
      <span class="txt"><b>${esc(x.titulo)}</b>
        <small>${[x.canal, fecha, ESTADOS_GRABACION[x.estado] || x.estado, x.bytes ? mb(x.bytes) : "", x.motivo].filter(Boolean).map(esc).join(", ")}</small></span>
      ${ver ? `<button class="boton-icono" data-ver="${esc(x.id)}" title="Ver">${icono("play")}</button>` : ""}
      ${x.estado === "grabando" ? `<button class="boton-icono" data-parar title="Parar">${icono("pausa")}</button>` : ""}
      <button class="quitar" data-borrar="${esc(x.id)}" title="${x.estado === "programada" ? "Cancelar" : "Borrar"}">${icono("cerrar")}</button></div>`;
  };
  const filaDescarga = x => {
    const it = Catalogo.porClave.get(x.clave) || Catalogo.episodios.get(x.clave)?.serie, img = it ? Catalogo.imagen(it.l) : x.imagen, p = Perfil.progreso(x.clave);
    return `<div class="aviso-item descarga ${x.estado === "bajando" ? "en-curso" : ""}">
      <span class="miniatura">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.remove()">` : ""}${icono(Catalogo.episodios.has(x.clave) ? "series" : "peliculas")}</span>
      <span class="txt"><b>${esc(x.titulo)}</b><small>${[x.sub, textoBajada(x).replace(/^✓ /, "")].filter(Boolean).map(esc).join(", ")}${p ? `, visto ${Math.round(p.pos / p.dur * 100)} %` : ""}</small>
        ${["bajando", "pausada"].includes(x.estado) ? `<span class="progreso"><i style="width:${Math.round((x.progreso || 0) * 100)}%"></i></span>` : ""}</span>
      ${x.estado === "lista" ? `<button class="boton-icono" data-ver-d="${esc(x.clave)}" title="Ver">${icono("play")}</button>` : ""}
      ${x.estado === "error" && it ? `<button class="boton-icono" data-ficha="${esc(it.c)}" title="Abrir su ficha">${icono("recargar")}</button>` : ""}
      <button class="quitar" data-borrar-d="${esc(x.clave)}" title="${x.estado === "lista" ? "Borrar" : "Cancelar"}">${icono("cerrar")}</button></div>`;
  };
  const libre = Nativo.espacioLibre ? Nativo.espacioLibre() : 0;
  const bloque = (titulo, filas, vacio) => `<div class="fila-titulo">${titulo}</div>${filas.length ? filas.join("") : `<p class="nota-menu">${vacio}</p>`}`;
  const nada = q ? "Nada con ese nombre." : "";
  if (!q && !grabaciones.length && !descargas.length) {
    c.innerHTML = vacioHTML(puedeBajar() ? "bajar" : "grabar", "Aquí verás lo que guardes", [Grabaciones.disponible() && "Graba un programa desde la Guía.", puedeBajar() && "Descarga una peli o un capítulo desde su ficha.",
      libre > 0 && isFinite(libre) && `Quedan ${mb(libre)} libres en ${ESTE_APARATO}.`].filter(Boolean).join("<br>"), ...(Grabaciones.disponible() ? ["Abrir la Guía", "#/s/Guía"] : ["Ver películas", "#/s/Películas"]));
    return;
  }
  c.innerHTML = `${conFiltro ? `<div class="filtros"><div class="chips">${[["", "Todo", 0], ["grabaciones", "Grabaciones", grabaciones.length], ["descargas", "Descargas", descargas.length]]
      .map(([v, t, n]) => `<button class="chip ${v === elegido ? "activo" : ""}" data-que="${v}">${t}${n ? `<small>${n}</small>` : ""}</button>`).join("")}</div></div>` : ""}
    <div class="avisos guardado">
      ${Grabaciones.disponible() && elegido !== "descargas" ? bloque("Grabaciones", g.map(filaGrabacion),
        nada || "Todavía no has grabado nada. En la <b>Guía</b>, toca un programa y elige «Grabar».") : ""}
      ${puedeBajar() && elegido !== "grabaciones" ? bloque("Descargas", d.map(filaDescarga),
        nada || "Todavía no has descargado nada. En la ficha de una peli o de un capítulo, pulsa «Descargar».") : ""}
      ${libre > 0 && isFinite(libre) ? `<p class="nota-menu espacio">Quedan ${mb(libre)} libres en ${ESTE_APARATO}.</p>` : ""}
    </div>`;

  const otraVez = ms => setTimeout(() => { if (estado.seccion === "Guardado" && $(".guardado") && !$(".dialogo-capa") && !reproductorAbierto()) repintarSinMover(async () => mostrarGuardado()); }, ms);
  const archivo = (clave, titulo, sub, ruta) => {               // un archivo de este aparato, sin pasar por la lista
    rep.datos = { clave, directo: true };                       // (sin "por dónde ibas")
    Nativo.reproducir(JSON.stringify({ clave, titulo, sub, directo: false, urls: [ruta], inicio: 0, canales: [], teles: [], ajustes: Ajustes.valores }));
  };
  c.querySelectorAll("[data-que]").forEach(b => b.onclick = () => {
    FILTROS.Guardado = { que: b.dataset.que }; sessionStorage.setItem("filtros", JSON.stringify(FILTROS)); mostrarGuardado();
  });
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => { const x = grabaciones.find(y => y.id === b.dataset.ver); archivo(x.id, x.titulo, x.canal, x.archivo); });
  c.querySelector("[data-parar]")?.addEventListener("click", () => { Grabaciones.parar(); nota("Grabación parada"); otraVez(800); });
  c.querySelectorAll("[data-borrar]").forEach(b => b.onclick = () => {
    const x = grabaciones.find(y => y.id === b.dataset.borrar), futura = x.estado === "programada";
    confirmar(futura ? "Cancelar la grabación" : "Borrar la grabación", futura ? `No se grabará «${esc(x.titulo)}».` : `Se borrará «${esc(x.titulo)}» de ${ESTE_APARATO}.`,
      futura ? "Cancelarla" : "Borrar", () => { Grabaciones.borrar(x.id); otraVez(300); });
  });
  c.querySelectorAll("[data-ver-d]").forEach(b => b.onclick = () => {
    const x = descargas.find(y => y.clave === b.dataset.verD);
    if (Catalogo.porClave.has(x.clave) || Catalogo.episodios.has(x.clave)) return reproducirNativo(x.clave, -1);      // sigue en la lista: por donde ibas
    archivo(x.clave, x.titulo, x.sub || "", Nativo.descargada(x.clave));
  });
  c.querySelectorAll("[data-ficha]").forEach(b => b.onclick = () => ir("#/ficha/" + encodeURIComponent(b.dataset.ficha)));
  c.querySelectorAll("[data-borrar-d]").forEach(b => b.onclick = () => {
    const x = descargas.find(y => y.clave === b.dataset.borrarD), lista = x.estado === "lista";
    confirmar(lista ? "Borrar la descarga" : "Cancelar la descarga", lista ? `Se borrará «${esc(x.titulo)}» de ${ESTE_APARATO}.` : `Se dejará de descargar «${esc(x.titulo)}».`,
      lista ? "Borrar" : "Cancelarla", () => { Nativo.borrarDescarga(x.clave); otraVez(300); });
  });
  // Mientras algo se graba o se descarga, ir actualizándolo
  clearTimeout(mostrarGuardado.reloj);
  if (grabaciones.some(x => x.estado === "grabando") || descargas.some(x => ["bajando", "pausada", "cola"].includes(x.estado))) mostrarGuardado.reloj = otraVez(3000);
}

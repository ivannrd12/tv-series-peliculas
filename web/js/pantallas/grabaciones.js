/* =============================================================================
   pantallas/grabaciones.js — «Mis grabaciones» (móvil) y el diálogo para grabar
   un programa de la guía. La lógica: datos/grabaciones.js.
   ============================================================================= */

const ESTADOS_GRABACION = {
  programada: "Programada", grabando: "● Grabando", lista: "Lista", cortada: "Cortada",
  "sin espacio": "Sin espacio", fallo: "No se pudo grabar",
};
const mb = b => b > 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " GB" : Math.round(b / 1e6) + " MB";

/** Preguntar y programar la grabación de un programa (canal: elemento del catálogo; ini/fin en s). */
async function grabarPrograma(canal, ini, fin, titulo) {
  const { necesita, libre } = Grabaciones.espacio(ini, fin);
  const yaEmpezado = ini <= Date.now() / 1000;
  abrirDialogo(`<h3>Grabar «${esc(titulo)}»</h3>
    <p>${esc(canal.n)} · ${yaEmpezado ? `desde ahora hasta las ${hora(fin)}` : `${cuando(ini, ini + 1)} – ${hora(fin)}`}.
      Se corta sola al terminar (3 minutos de margen).</p>
    <p>Ocupará unos <b>${mb(necesita)}</b>${isFinite(libre) ? ` · libres: ${mb(libre)}` : ""}.
      Mientras se graba no se podrá ver otro canal con tu cuenta.</p>
    ${isFinite(libre) && libre < necesita + 300e6 ? `<p class="error">No hay espacio suficiente en ${ESTE_APARATO}.</p>` : ""}
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>${icono("grabar")}Grabar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = async () => {
        const error = Grabaciones.programar(canal, ini, fin, titulo);
        await cerrarDialogo();
        nota(error || (yaEmpezado ? "Grabando…" : `Se grabará ${cuando(ini, ini + 1).toLowerCase()}`));
        if (location.hash === "#/grabaciones" || location.hash.startsWith("#/guia/")) repintarSinMover();   // que se vea marcada
      };
    }, "[data-si]");
}

function mostrarGrabaciones() {
  estado.seccion = "";
  const c = marco("Grabaciones", true);
  const lista = Grabaciones.lista().sort((a, b) => b.ini - a.ini);
  const fila = g => {
    const fecha = new Date(g.ini).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const ver = ["lista", "cortada", "sin espacio"].includes(g.estado) && g.bytes > 0;
    return `<div class="aviso-item grabacion ${g.estado === "grabando" ? "en-curso" : ""}">
      <span class="txt"><b>${esc(g.titulo)}</b>
        <small>${esc(g.canal)} · ${fecha} · ${ESTADOS_GRABACION[g.estado] || g.estado}${g.bytes ? " · " + mb(g.bytes) : ""}${g.motivo ? " · " + esc(g.motivo) : ""}</small></span>
      ${ver ? `<button class="boton-icono" data-ver="${esc(g.id)}" title="Ver">${icono("play")}</button>` : ""}
      ${g.estado === "grabando" ? `<button class="boton-icono" data-parar title="Parar">${icono("pausa")}</button>` : ""}
      <button class="quitar" data-borrar="${esc(g.id)}" title="${g.estado === "programada" ? "Cancelar" : "Borrar"}">${icono("cerrar")}</button></div>`;
  };
  c.innerHTML = `<div class="avisos">
    ${lista.length ? lista.map(fila).join("")
      : `<p class="nota-menu">No hay grabaciones. En la <b>Guía</b>, toca un programa que aún no ha empezado
         (o el botón ● de la programación de un canal) y elige «Grabar».</p>`}
  </div>`;
  c.querySelectorAll("[data-ver]").forEach(b => b.onclick = () => {
    const g = lista.find(x => x.id === b.dataset.ver);
    rep.datos = { clave: g.id, directo: true };                  // un archivo del móvil: sin "por dónde ibas"
    Nativo.reproducir(JSON.stringify({ clave: g.id, titulo: g.titulo, sub: g.canal, directo: false, urls: [g.archivo],
      inicio: 0, canales: [], teles: [], ajustes: Ajustes.valores }));
  });
  c.querySelector("[data-parar]")?.addEventListener("click", () => { Grabaciones.parar(); nota("Grabación parada"); setTimeout(mostrarGrabaciones, 800); });
  c.querySelectorAll("[data-borrar]").forEach(b => b.onclick = () => {
    const g = lista.find(x => x.id === b.dataset.borrar);
    confirmar(g.estado === "programada" ? "Cancelar la grabación" : "Borrar la grabación",
      g.estado === "programada" ? `No se grabará «${esc(g.titulo)}».` : `Se borrará «${esc(g.titulo)}» de ${ESTE_APARATO}.`,
      g.estado === "programada" ? "Cancelarla" : "Borrar", () => {
        Grabaciones.borrar(g.id);
        setTimeout(() => { if (location.hash === "#/grabaciones") mostrarGrabaciones(); }, 300);
      });
  });
  // Mientras haya una en curso, ir actualizando lo que ocupa
  if (lista.some(g => g.estado === "grabando")) setTimeout(() => { if (location.hash === "#/grabaciones" && !$(".dialogo-capa")) mostrarGrabaciones(); }, 5000);
}

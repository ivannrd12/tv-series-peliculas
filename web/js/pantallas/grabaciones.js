/* =============================================================================
   pantallas/grabaciones.js — El diálogo para grabar un programa de la guía.
   La lógica: datos/grabaciones.js. La lista de lo grabado: pantallas/guardado.js.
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
    <p>${esc(canal.n)}, ${yaEmpezado ? `desde ahora hasta las ${hora(fin)}` : `${cuando(ini, ini + 1)} – ${hora(fin)}`}.
      Se corta sola al terminar (3 minutos de margen).</p>
    <p>Ocupará unos <b>${mb(necesita)}</b>${isFinite(libre) ? ` y te quedan ${mb(libre)}` : ""}.
      Mientras se graba no se podrá ver otro canal con tu cuenta.</p>
    ${isFinite(libre) && libre < necesita + 300e6 ? `<p class="error">No hay espacio suficiente en ${ESTE_APARATO}.</p>` : ""}
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>${icono("grabar")}Grabar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = async () => {
        const error = Grabaciones.programar(canal, ini, fin, titulo);
        await cerrarDialogo();
        nota(error || (yaEmpezado ? "Grabando…" : `Se grabará ${cuando(ini, ini + 1).toLowerCase()}`));
        if (estado.seccion === "Guardado" || /^#\/(guia|partido)\//.test(location.hash)) repintarSinMover();   // que se vea marcada
      };
    }, "[data-si]");
}

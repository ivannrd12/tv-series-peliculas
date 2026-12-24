/* =============================================================================
   pantallas/actualizar.js — Ventanita «Hay una versión nueva» y su progreso.
   Los datos: datos/actualizar.js. Sale sola una vez por versión; después, en Ajustes y en Inicio.
   ============================================================================= */

/** Al abrir la app (y cada 12 h): si hay versión nueva, decirlo una vez. */
async function avisarVersion() {
  const v = await Actualizar.mirar().catch(() => null);
  if (!v || localStorage.getItem("version-avisada") === v.version || $(".dialogo-capa") || reproductorAbierto() || !enPortada()) return;
  localStorage.setItem("version-avisada", v.version);
  dialogoActualizar(v);
}

function dialogoActualizar(v = Actualizar.nueva()) {
  if (!v) return nota("Ya tienes la última versión");
  const graba = Grabaciones.enCurso();
  abrirDialogo(`<div class="bv-icono">${icono("bajar")}</div><h3>Versión ${esc(v.version)} disponible</h3>
    <p>Tienes la ${esc(Nativo.version())}. Se descarga (${Math.round(v.tam / 1048576)} MB) y se instala encima: no pierdes nada.</p>
    ${v.notas.length ? `<ul class="bv-puntos notas-version">${v.notas.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
    ${graba ? `<p class="error">Se está grabando «${esc(graba.titulo)}»: al actualizar se cortaría.</p>` : ""}
    <div class="dlg-botones"><button class="boton" data-no>Ahora no</button><button class="boton primario" data-si>Actualizar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = () => progresoActualizar(v);
    }, "[data-si]", "actualizar");
}

function progresoActualizar(v) {
  abrirDialogo(`<h3>Actualizando a la ${esc(v.version)}</h3>
    <p id="act-texto">Descargando…</p><div class="act-barra"><i id="act-barra"></i></div>
    <div class="dlg-botones"><button class="boton" data-no>Seguir usando la app</button></div>`,
    dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); }, "[data-no]", "actualizar");
  Nativo.actualizar(JSON.stringify({ url: v.url, sha256: v.sha256, tam: v.tam }));
}

Eventos.escuchar("actualizando", ({ estado: e, valor }) => {
  const t = $("#act-texto"), b = $("#act-barra");
  if (e === "error" && !t) return nota("No se ha actualizado: " + valor);
  if (!t) return;
  if (e === "bajando") { t.textContent = `Descargando… ${valor} %`; b.style.transform = `scaleX(${valor / 100})`; return; }
  b.style.transform = "scaleX(1)";
  const v = Actualizar.nueva(), botones = $(".dialogo .dlg-botones");
  if (e === "instalando") t.textContent = EN_ESCRITORIO ? "Descarga comprobada. Instalando: la app se cerrará y se abrirá sola." : "Descarga comprobada. Si Android pregunta, pulsa «Actualizar». La app se cierra un momento: si no vuelve sola, ábrela otra vez.";
  if (e === "permiso") {
    t.innerHTML = "Android pide permiso para que la app se actualice a sí misma. En la pantalla que se ha abierto, activa <b>«TV, series y películas»</b> y vuelve aquí.";
    botones.innerHTML = `<button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>Ya está, seguir</button>`;
    botones.querySelector("[data-si]").onclick = () => progresoActualizar(v);
  }
  if (e === "error") {
    t.textContent = valor; t.classList.add("error");
    botones.innerHTML = `<button class="boton" data-web>Descargar a mano</button><button class="boton primario" data-si>Reintentar</button>`;
    botones.querySelector("[data-web]").onclick = () => abrirFuera(Actualizar.PAGINA);
    botones.querySelector("[data-si]").onclick = () => progresoActualizar(v);
  }
  if (e !== "instalando") { botones.querySelector("[data-no]")?.addEventListener("click", () => cerrarDialogo()); seleccionar(botones.querySelector("[data-si]")); }
});
Eventos.escuchar("version", () => { if (enPortada() && Actualizar.nueva()) repintarSinMover(() => mostrarInicio(true)); });

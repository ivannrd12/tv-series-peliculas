/* =============================================================================
   pantallas/dialogos.js — Ventanitas: encima de todo; con el mando solo se mueve
   dentro; "Atrás" o tocar fuera las cierran sin cambiar de pantalla.
     abrirDialogo(html, preparar, enfocar)   ·   cerrarDialogo()
     pedirTexto(título, etiqueta, valor, alAceptar)
   ============================================================================= */
let focoAntesDialogo = null;

function abrirDialogo(html, preparar, enfocar, clase = "") {
  const yaHabia = !!$(".dialogo-capa");                 // se reemplaza: su entrada del historial vale
  if (yaHabia) $(".dialogo-capa").remove();
  else focoAntesDialogo = document.activeElement;
  const capa = document.createElement("div");
  capa.className = "dialogo-capa";
  capa.innerHTML = `<div class="dialogo ${clase}" role="dialog">${html}</div>`;
  capa.onclick = e => { if (e.target === capa) cerrarDialogo(); };
  document.body.appendChild(capa);
  preparar?.(capa.querySelector(".dialogo"));
  if (!yaHabia) { history.pushState({ ...history.state, dialogo: 1 }, ""); Toques.esperar(); }
  seleccionar((enfocar && capa.querySelector(enfocar)) || capa.querySelector("button"));
}

/** repintar: volver a pintar Ajustes (algo cambió). sinHistoria: no tocar el historial.
 *  Devuelve una promesa que se cumple cuando el historial ya ha vuelto atrás: hay que
 *  esperarla antes de abrir otra ventanita o ir a otra pantalla (si no, se pisan). */
function cerrarDialogo(repintar = false, sinHistoria = false) {
  const capa = $(".dialogo-capa");
  if (!capa) return Promise.resolve();
  capa.remove();
  capa.alCerrar?.();
  let hecho = Promise.resolve();
  if (!sinHistoria && history.state?.dialogo) {
    cerrandoDialogo = true;
    hecho = new Promise(ok => { alCerrarDialogo = ok; setTimeout(ok, 1000); });   // por si el navegador no avisa
    history.back();
  }
  if (repintar && location.hash === "#/ajustes") mostrarAjustes();
  const k = focoAntesDialogo?.dataset?.elegir || focoAntesDialogo?.dataset?.accion;
  const vuelta = k && $(`[data-elegir="${k}"],[data-accion="${k}"]`);
  seleccionar(vuelta || (document.contains(focoAntesDialogo) ? focoAntesDialogo : null));
  if (conTeclado() && document.activeElement === document.body) restaurarFoco();        // (lo de antes se ha repintado mientras tanto)
  return hecho;
}

let cerrandoDialogo = false, alCerrarDialogo = null;

/** Ventanita para escribir un texto (nombre de perfil, dirección de la lista…). */
function pedirTexto(titulo, etiqueta, valor, alAceptar, tipo = "text") {
  abrirDialogo(`<h3>${esc(titulo)}</h3>
    <input class="dlg-texto" type="${tipo}" placeholder="${esc(etiqueta)}" value="${esc(valor)}" autocomplete="off">
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>Aceptar</button></div>`,
    dlg => {
      const input = dlg.querySelector("input");
      const aceptar = async () => { const v = input.value.trim(); if (!v) return input.focus(); await cerrarDialogo(); await alAceptar(v); };
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = aceptar;
      input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); aceptar(); } });
    }, "input");
}

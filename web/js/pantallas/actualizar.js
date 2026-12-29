/* =============================================================================
   pantallas/actualizar.js — Ventanita «Hay una versión nueva» y su progreso.
   Los datos: datos/actualizar.js. Sale sola una vez por versión; después, en Ajustes y en Inicio.

   Con pulsar «Actualizar» una vez basta: el permiso, los reintentos y volver a la app los lleva la app
   nativa, que va diciendo por dónde va (PASOS). Si Android la cierra a mitad, al abrirla se sigue por ahí.
   ============================================================================= */

/** Al abrir la app (y cada 12 h): seguir la que estuviera a medias; si hay versión nueva, decirlo una vez. */
async function avisarVersion() {
  if (retomarActualizacion()) return;
  const ya = Actualizar.reciente();
  if (ya) nota(`Telón se ha actualizado a la ${ya}`, 4000);
  const v = await Actualizar.mirar().catch(() => null);
  if (!v || localStorage.getItem("version-avisada") === v.version || $(".dialogo-capa") || reproductorAbierto() || !enPortada()) return;
  localStorage.setItem("version-avisada", v.version);
  dialogoActualizar(v);
}

function dialogoActualizar(v = Actualizar.nueva()) {
  if (!v) return nota("Ya tienes la última versión");
  if (retomarActualizacion()) return;                                // ya se está actualizando: por dónde va
  const graba = Grabaciones.enCurso();
  abrirDialogo(`<div class="bv-icono">${icono("bajar")}</div><h3>Versión ${esc(v.version)} disponible</h3>
    <p>Tienes la ${esc(Nativo.version())}. ${v.interfaz ? "Se descarga en unos segundos y Telón vuelve a empezar, sin cables" : EN_IPHONE ? "En el iPhone se instala desde el ordenador, por cable: descarga allí el archivo y elígelo en iloader con «Import IPA». Si usas AltStore, la instala él. Se pone encima" : `Se descarga (${Math.round(v.tam / 1048576)} MB) y se instala encima`}: no pierdes nada.</p>
    ${v.notas.length ? `<ul class="bv-puntos notas-version">${v.notas.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
    ${graba && !v.interfaz ? `<p class="error">Se está grabando «${esc(graba.titulo)}»: al actualizar se cortaría.</p>` : ""}
    <div class="dlg-botones"><button class="boton" data-no>Ahora no</button>${EN_IPHONE && !v.interfaz ? `<button class="boton" data-altstore>Con AltStore</button><button class="boton primario" data-si>Enviar el enlace</button>` : `<button class="boton primario" data-si>Actualizar</button>`}</div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      // (en el iPhone una app no puede instalar otra: se manda la dirección al ordenador, o a AltStore)
      dlg.querySelector("[data-si]").onclick = async () => { if (!EN_IPHONE || v.interfaz) return progresoActualizar(v); await cerrarDialogo(); Nativo.compartirTexto(v.url); };
      dlg.querySelector("[data-altstore]")?.addEventListener("click", () => { cerrarDialogo(); abrirFuera("altstore://install?url=" + encodeURIComponent(v.url)); });
    }, "[data-si]", "actualizar");
}

/** La ventanita del progreso. empezar: pedirlo (si no, solo se mira cómo va). */
function progresoActualizar(v, empezar = true) {
  abrirDialogo(`<h3>Actualizando a la ${esc(v.version)}</h3>
    <p id="act-texto" role="status">Preparando…</p><div class="act-barra"><i id="act-barra"></i></div><div class="dlg-botones"></div>`,
    dlg => { dlg.dataset.version = v.version; }, "button", "actualizar");
  botonesActualizar(["seguir"]);
  if (empezar) Nativo.actualizar(JSON.stringify({ url: v.url, sha256: v.sha256, tam: v.tam, version: v.version }));
}

/** ¿Hay una a medias? (Android pudo cerrar la app para dar el permiso o al instalar.) Se enseña por dónde va.
 *  alVolver: solo se ha vuelto a la app; si está bajando tranquilamente y se quitó la ventanita, no se vuelve a sacar. */
function retomarActualizacion(alVolver = false) {
  const e = Actualizar.enMarcha();
  if (!e || reproductorAbierto() || (alVolver && ["bajando", "lista"].includes(e.estado))) return false;
  if (!$("#act-texto")) progresoActualizar({ version: e.version || Actualizar.nueva()?.version || "" }, false);
  alPasoActualizar(e);
  return true;
}

/** Los botones de cada momento. El primero de la derecha es el principal. */
const BOTONES_ACTUALIZAR = {
  seguir: ["Seguir usando la app", () => cerrarDialogo()],
  dejar: ["Dejarlo para luego", () => { Nativo.cancelarActualizar?.(); cerrarDialogo(); }],
  cerrar: ["Ahora no", () => cerrarDialogo()],
  permiso: ["Abrir esa pantalla", () => Nativo.seguirActualizando ? Nativo.seguirActualizando() : BOTONES_ACTUALIZAR.otra[1]()],
  aviso: ["Abrir el aviso", () => Nativo.seguirActualizando()],
  otra: ["Reintentar", () => { const v = Actualizar.nueva(); if (v) progresoActualizar(v); else cerrarDialogo(); }],
  actualizar: ["Actualizar", () => BOTONES_ACTUALIZAR.otra[1]()],
  web: ["Descargar a mano", () => abrirFuera(Actualizar.PAGINA)],
};
function botonesActualizar(cuales) {
  const caja = $(".dialogo .dlg-botones"), firma = cuales.join();
  if (!caja || caja.dataset.son === firma) return;
  caja.dataset.son = firma;
  const fuera = ["seguir", "dejar", "cerrar", "web"];
  caja.innerHTML = cuales.map(k => `<button class="boton ${fuera.includes(k) ? "" : "primario"}" data-b="${k}">${BOTONES_ACTUALIZAR[k][0]}</button>`).join("");
  caja.querySelectorAll("button").forEach(b => b.onclick = () => BOTONES_ACTUALIZAR[b.dataset.b][1]());
  seleccionar(caja.querySelector(".primario") || caja.querySelector("button"));
}

/** Cada paso: qué se dice (HTML) y con qué botones. «valor», lo que mande la app nativa. */
const PASOS = {
  permiso: () => ["Android pide permiso para que Telón se actualice a sí misma (solo esta vez). Activa <b>«Telón»</b> en la pantalla que se ha abierto y vuelve: sigue sola.", ["dejar", "permiso"]],
  sinpermiso: () => ["Falta el permiso de Android. Activa <b>«Telón»</b> en esa pantalla y vuelve: sigue sola.", ["dejar", "permiso"]],
  bajando: n => [`Descargando… ${esc(n)} %`, ["seguir"]],
  lista: () => ["Descargada. Se instalará cuando dejes de ver el vídeo.", ["seguir"]],
  instalando: () => [EN_IPHONE ? "Descarga comprobada. Telón vuelve a empezar con la versión nueva…" : EN_ESCRITORIO ? (Nativo.tipoInstalacion() === "deb" ? "Descarga comprobada. Escribe la contraseña del ordenador en la ventana que ha salido: la app se cerrará y se abrirá sola." : "Descarga comprobada. Instalando: la app se cerrará y se abrirá sola.")
    : "Instalando… Si Google pregunta, pulsa «Analizar» o «Instalar». La app se cierra un momento: si no vuelve sola, ábrela tú.", ["seguir"]],
  preguntando: otra => otra ? ["Falta contestar al aviso de Android. Si ya has pulsado «Actualizar», espera un momento.", ["dejar", "aviso"]] : ["Pulsa «Actualizar» en el aviso de Android.", ["seguir"]],
  google: s => [`Google está analizando la versión nueva: al ser recién publicada, aún no la conoce y puede tardar un par de minutos. No hay que hacer nada: se vuelve a intentar sola en <b data-cuenta="${parseInt(s) || 0}">${parseInt(s) || 0}</b> s.`, ["dejar"]],
  repite: s => [`Se vuelve a intentar sola en <b data-cuenta="${parseInt(s) || 0}">${parseInt(s) || 0}</b> s.`, ["dejar"]],
  cancelada: () => ["No se ha instalado. Puedes hacerlo cuando quieras.", ["cerrar", "actualizar"]],
  error: texto => [esc(texto), ["web", "otra"]],
};
/** Sin la ventanita abierta: solo lo que hay que saber. */
const NOTAS_PASO = { instalando: "Instalando la versión nueva: la app se cerrará un momento", sinpermiso: "La app no se ha actualizado: falta el permiso", lista: "Versión nueva descargada: se instalará al cerrar el vídeo" };

let relojPaso = 0;
function alPasoActualizar({ estado: e, valor }) {
  if (!PASOS[e]) return;
  const t = $("#act-texto"), b = $("#act-barra");
  if (!t) return e === "error" ? nota("No se ha actualizado: " + valor, 5000) : NOTAS_PASO[e] && nota(NOTAS_PASO[e], 4000);
  const [html, botones] = PASOS[e](valor);
  t.innerHTML = html; t.classList.toggle("error", e === "error");
  $(".dialogo.actualizar h3").textContent = { error: "No se ha podido actualizar", cancelada: "Sin actualizar" }[e] || `Actualizando a la ${$(".dialogo.actualizar").dataset.version}`;
  b.style.transform = `scaleX(${e === "bajando" ? (parseInt(valor) || 0) / 100 : /permiso|cancelada|error/.test(e) ? 0 : 1})`;
  b.parentElement.classList.toggle("vivo", /instalando|google|repite/.test(e));
  botonesActualizar(botones);
  clearInterval(relojPaso);
  relojPaso = setInterval(() => { const n = $("#act-texto [data-cuenta]"); if (!n || +n.textContent <= 0) return clearInterval(relojPaso); n.textContent = +n.textContent - 1; }, 1000);
}
Eventos.escuchar("actualizando", alPasoActualizar);
Eventos.escuchar("version", () => { if (enPortada() && Actualizar.nueva()) repintarSinMover(() => mostrarInicio(true)); });

/* =============================================================================
   pantallas/cuenta.js — Estado de la cuenta IPTV en pantalla.

   · Arriba a la derecha, siempre en el mismo sitio, en todas las pantallas:
     "Conexión libre" / "En uso: Tele salón · DAZN 1" / "En uso: fuera de casa". Si no se sabe seguro, nada.
     En el móvil, en corto («Libre», «En uso»), y dentro de una ficha o buscando, solo el punto. Al tocarlo, los detalles.
   · Ajustes → Tu cuenta: conexiones y caducidad.
   · Antes de ver algo: si la conexión está ocupada, se avisa (permitirConexion).
   · Aviso unos días antes de que caduque la suscripción.
   Los datos: datos/conexion.js y datos/proveedor.js. Si el proveedor no los da, no sale nada.
   ============================================================================= */

/** "En uso: Tele salón · DAZN 1", "Conexión libre"… */
function textoConexion(c) {
  if (!c) return "";
  if (c.libre && Conexion.viendoAqui && Conexion.queAqui) return "Viendo aquí: " + Conexion.queAqui;          // (el vídeo en pequeño)
  if (c.libre) return c.maximo > 1 ? `Libre (${c.enUso} de ${c.maximo} en uso)` : "Conexión libre";
  return `En uso${c.maximo > 1 ? ` (${c.enUso} de ${c.maximo})` : ""}${c.quien ? ": " + c.quien : ""}`;
}
function textoCaducidad(c) {
  if (!c?.caduca) return c ? "Sin fecha de caducidad" : "";
  const dias = Math.ceil((c.caduca - Date.now()) / 864e5);
  const fecha = c.caduca.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
  return dias < 0 ? `Caducó el ${fecha}` : `${fecha} (${dias === 0 ? "hoy" : dias === 1 ? "mañana" : `en ${dias} días`})`;
}

/** El estado, arriba a la derecha en todas las pantallas. Se repinta al medir (evento "conexion"). */
function pintarEstadoCuenta(c = Conexion.yaSabido()) {
  const caja = $("#estado-cuenta");
  if (!caja) return;
  if (!c || c.dudoso || Proveedor.disponible === false) { caja.innerHTML = ""; return; }
  caja.className = "estado-cuenta " + (c.libre ? "libre" : "ocupada");
  caja.innerHTML = `<span class="punto"></span><span class="texto">${esc(textoConexion(c))}</span>`;
  caja.dataset.corto = !c.libre ? "En uso" : Conexion.viendoAqui && Conexion.queAqui ? "Viendo" : "Libre";              // (en el móvil, que no quite sitio al título)
  if (caja.tagName === "BUTTON") caja.setAttribute("aria-label", textoConexion(c));
}
/** Los detalles de la conexión (al tocar el estado). */
function verConexion() {
  const c = Conexion.yaSabido(), caduca = textoCaducidad(Proveedor._estado);
  Conexion.refrescarLuego();
  abrirDialogo(`<h3>${!c || c.dudoso ? "Tu conexión" : c.libre ? "Conexión libre" : "Conexión en uso"}</h3>
    <p>${!c ? "Comprobando…" : c.dudoso ? "Tu proveedor cuenta una conexión abierta que no es de ningún aparato de casa. Puede ser algo recién cerrado, que tarda un rato en soltar." : c.libre ? Conexion.viendoAqui && Conexion.queAqui ? `Estás viendo <b>${esc(Conexion.queAqui)}</b> en este aparato. Si abres otra cosa, se cierra y se pone la nueva.` : "Puedes ver lo que quieras: nadie está usando tu lista ahora mismo." :  c.quien === "fuera de casa" ? "En casa nadie ve nada, pero tu proveedor cuenta una conexión abierta: alguien la está usando <b>fuera de casa</b>." : c.quien ? `Ahora mismo: <b>${esc(c.quien)}</b>.` : "Se está usando en otro sitio."}
      ${c?.maximo > 1 ? `<br>${c.enUso} de ${c.maximo} conexiones en uso.` : ""}${caduca ? `<br>Tu suscripción: ${esc(caduca)}.` : ""}</p>
    <div class="dlg-botones"><button class="boton primario" data-cerrar>Vale</button></div>`,
    dlg => { dlg.querySelector("[data-cerrar]").onclick = () => cerrarDialogo(); }, "[data-cerrar]");
}
Eventos.escuchar("conexion", c => pintarEstadoCuenta(c));

/** Antes de reproducir: si la conexión está ocupada, preguntar. Devuelve true si se puede seguir. */
async function permitirConexion(clave = "") {
  if (reproductorAbierto()) return true;                       // ya se está viendo algo aquí (cambio de canal)
  const g = Grabaciones.enCurso();
  if (g && EN_IPHONE && g.clave === clave) return true;        // el mismo que se graba: se ve con la misma conexión
  if (g) return preguntarConexion(`${ESTE_APARATO[0].toUpperCase() + ESTE_APARATO.slice(1)} está grabando <b>«${esc(g.titulo)}»</b>. Si ves otra cosa, la grabación se parará.`);
  if (Conexion.viendoAqui) return true;                         // lo que la ocupa es el vídeo de aquí, minimizado: se cierra al abrir el otro
  const c = Conexion.yaSabido();                                // lo último medido: sin esperar a nadie
  Conexion.refrescarLuego();                                    // (y se vuelve a medir para la próxima)
  if (!c || c.libre) return true;                              // libre, o no se sabe: no molestar
  return preguntarConexion(`${c.quien === "fuera de casa" ? "Alguien está usando tu cuenta <b>fuera de casa</b>."
    : c.quien ? `Ahora mismo: <b>${esc(c.quien)}</b>.` : "Tu cuenta ya se está usando en otro sitio."} Si sigues, el proveedor cortará lo otro.`);
}

/** Ventanita «La conexión está en uso» con Cancelar / Ver igualmente. Se cumple con true si se sigue. */
function preguntarConexion(textoHtml) {
  return new Promise(ok => {
    let decidido = false;
    const decidir = async si => { if (decidido) return; decidido = true; await cerrarDialogo(); ok(si); };
    abrirDialogo(`<h3>La conexión está en uso</h3>
      <p>${textoHtml}</p>
      <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>Ver igualmente</button></div>`,
      dlg => {
        dlg.querySelector("[data-no]").onclick = () => decidir(false);
        dlg.querySelector("[data-si]").onclick = () => decidir(true);
        // Si se cierra tocando fuera o con Atrás, es "no"
        const vigilar = setInterval(() => { if (!document.contains(dlg)) { clearInterval(vigilar); if (!decidido) { decidido = true; ok(false); } } }, 300);
      }, "[data-no]");
  });
}

// Aviso de caducidad: unos días antes, una vez al día
Eventos.escuchar("cuenta", () => {
  const c = Proveedor._estado;
  if (!c?.caduca) return;
  const dias = Math.ceil((c.caduca - Date.now()) / 864e5), hoy = new Date().toDateString();
  if (dias <= 7 && localStorage.getItem("aviso-caducidad") !== hoy) {
    localStorage.setItem("aviso-caducidad", hoy);
    nota(dias < 0 ? "Tu suscripción IPTV ha caducado" : `Tu suscripción IPTV caduca ${dias === 0 ? "hoy" : dias === 1 ? "mañana" : `en ${dias} días`}`);
  }
});

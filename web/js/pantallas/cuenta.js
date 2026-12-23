/* =============================================================================
   pantallas/cuenta.js — Estado de la cuenta IPTV en pantalla.

   · Bajo la cabecera, en todas las pantallas (móvil y tele):
     "Conexión libre" / "En uso: Tele salón · DAZN 1" / "En uso: fuera de casa".
   · Ajustes → Tu cuenta: conexiones y caducidad.
   · Antes de ver algo: si la conexión está ocupada, se avisa (permitirConexion).
   · Aviso unos días antes de que caduque la suscripción.
   Los datos: datos/conexion.js y datos/proveedor.js. Si el proveedor no los da, no sale nada.
   ============================================================================= */

/** "En uso: Tele salón · DAZN 1", "Conexión libre"… */
function textoConexion(c) {
  if (!c) return "";
  if (c.libre) return c.maximo > 1 ? `Libre (${c.enUso} de ${c.maximo} en uso)` : "Conexión libre";
  return `En uso${c.maximo > 1 ? ` (${c.enUso} de ${c.maximo})` : ""}${c.quien ? ": " + c.quien : ""}`;
}
function textoCaducidad(c) {
  if (!c?.caduca) return c ? "Sin fecha de caducidad" : "";
  const dias = Math.ceil((c.caduca - Date.now()) / 864e5);
  const fecha = c.caduca.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
  return dias < 0 ? `Caducó el ${fecha}` : `${fecha} (${dias === 0 ? "hoy" : dias === 1 ? "mañana" : `en ${dias} días`})`;
}

/** Línea de estado bajo la cabecera, en todas las pantallas (móvil). Se repinta al medir (evento "conexion"). */
function pintarEstadoCuenta(c = Conexion.yaSabido()) {
  const caja = $("#estado-cuenta");
  if (!caja) return;
  if (!c || Proveedor.disponible === false) { caja.innerHTML = ""; return; }
  caja.className = "estado-cuenta " + (c.libre ? "libre" : "ocupada");
  caja.innerHTML = `<span class="punto"></span>${esc(textoConexion(c))}`;
}
Eventos.escuchar("conexion", c => pintarEstadoCuenta(c));

/** Antes de reproducir: si la conexión está ocupada, preguntar. Devuelve true si se puede seguir. */
async function permitirConexion() {
  if (reproductorAbierto()) return true;                       // ya se está viendo algo aquí (cambio de canal)
  const g = Grabaciones.enCurso();
  if (g) return preguntarConexion(`${ESTE_APARATO[0].toUpperCase() + ESTE_APARATO.slice(1)} está grabando <b>«${esc(g.titulo)}»</b>. Si ves otra cosa, la grabación se parará.`);
  const c = Conexion.yaSabido();                                // lo último medido: sin esperar a nadie
  Conexion.refrescar();                                         // (y se vuelve a medir para la próxima)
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

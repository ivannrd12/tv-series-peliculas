/* =============================================================================
   pantallas/teles.js — «¿Dónde lo quieres ver?» (móvil): este aparato o una tele.

   Botón de la tele en la cabecera. Si se elige una tele, al pulsar un canal o una
   película se le manda a la tele en vez de verlo en el móvil (enviarATele).
   Las teles en sí están en datos/teles.js.
   ============================================================================= */

Eventos.escuchar("teles", () => { pintarDestino(); if ($(".menu-destino")) pintarMenuDestino(); });

/** Respuesta al "Añadir por IP". */
window.alAnadirTele = (t, ip) => {
  if (!t) { nota(`No encuentro ninguna tele en ${ip}. ¿Está encendida y en la misma Wi‑Fi?`); }
  else { Teles.guardarDlna(t); Teles.elegir(t.ip); nota(`Añadida: ${t.nombre}`); }
  Eventos.lanzar("teles");
};

window.alEnviarDlna = (ok, nombre) => nota(ok ? `Viéndose en ${nombre}` : `${nombre} no puede abrir este vídeo o está apagada`);

/** El botón de la cabecera muestra dónde se va a ver (resaltado si es una tele). */
function pintarDestino() {
  const b = $("#destino");
  if (!b) return;
  const t = Teles.elegida();
  b.classList.toggle("activo", !!t);
  $("#destino-nombre").textContent = t ? t.nombre : "";
  b.title = t ? `Se verá en: ${t.nombre}` : "Ver en este dispositivo";
}

async function menuDestino() {
  Teles.buscar();
  const capa = document.createElement("div");
  capa.className = "menu-destino";
  document.body.appendChild(capa);
  pintarMenuDestino();
  capa.onclick = e => {
    const q = e.target.closest("[data-quitar]");
    if (q) { Teles.quitar(q.dataset.quitar); pintarMenuDestino(); return; }
    if (e.target.closest("#ip-tele")) return;
    if (e.target.closest("[data-mando]")) { capa.remove(); ir("#/mando"); return; }
    if (e.target.closest("#anadir-tele")) {
      const ip = $("#ip-tele").value.trim();
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) { nota("Escribe la IP así: 192.168.1.50"); return; }
      Nativo.teleDlnaPorIp(ip);
      $("#anadir-tele").textContent = "Buscando…";
      return;
    }
    const b = e.target.closest("button[data-ip]");
    if (b) Teles.elegir(b.dataset.ip);
    if (b || e.target === capa) capa.remove();
  };
}

function pintarMenuDestino() {
  const capa = $(".menu-destino");
  const escrita = $("#ip-tele")?.value || "";          // no borrar la IP si se repinta mientras se escribe
  const opcion = (ip, texto) => `<button data-ip="${esc(ip)}" class="${Teles.destino === ip ? "activo" : ""}">${texto}</button>`;
  const fila = t => t.dlna
    ? `<div class="fila-tele">${opcion(t.ip, icono("tv") + " " + esc(t.nombre))}<button class="quitar" data-quitar="${esc(t.ip)}" title="Quitar de la lista">✕</button></div>`
    : opcion(t.ip, icono("tv") + " " + esc(t.nombre));
  const porIp = EN_APP && !ES_TELE && Nativo.teleDlnaPorIp
    ? `<div class="anadir-ip"><input id="ip-tele" inputmode="decimal" value="${esc(escrita)}" placeholder="IP de otra tele (192.168.1.50)"><button id="anadir-tele">Añadir</button></div>` : "";
  capa.innerHTML = `<div class="caja"><h3>¿Dónde lo quieres ver?</h3>
    ${opcion("", icono("movil") + " En este dispositivo")}
    ${Teles.lista.map(fila).join("")}
    ${Teles.app.length ? `<button data-mando>${icono("mando")} Usar el móvil como mando</button>` : ""}
    ${Teles.buscando ? `<p class="nota-menu">Buscando teles en la Wi‑Fi…</p>` : ""}
    ${Teles.lista.length || Teles.buscando ? "" : `<p class="nota-menu">No hay ninguna tele todavía. Abre la app en la tele (en la misma Wi‑Fi) y aparecerá aquí.</p>`}
    ${porIp}
  </div>`;
}

/** Manda a la tele elegida lo que se quiere ver (la tele abre la app y lo reproduce). */
async function enviarATele(clave, inicio = 0) {
  const t = Teles.elegida();
  if (inicio === -1) inicio = Perfil.progreso(clave)?.pos || 0;
  if (t.dlna) {                                   // Samsung (DLNA): se le pasa el enlace del vídeo
    const d = datosReproduccion(clave);
    if (!d) return;
    nota(`Enviando a ${t.nombre}…`);
    Nativo.enviarDlna(JSON.stringify({ dlna: t.dlna, nombre: t.nombre, titulo: d.sub && !d.directo ? `${d.titulo} · ${d.sub}` : d.titulo,
      urls: urlsDe(d.url, d.directo), inicio, directo: d.directo,
      relevos: Teles.cajas.map(x => `http://${x.ip}:${x.puerto || 8738}`) }));   // la caja Xiaomi pide el vídeo por la Samsung
    return;
  }
  try {
    await pedir(`http://${t.ip}:${t.puerto}/ver`, { clave, inicio }, 5000);
    nota(`Enviado a ${t.nombre}`);
  } catch (e) {
    nota(`${t.nombre} no responde. ¿Está encendida la caja?`);
  }
}

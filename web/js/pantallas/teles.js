/* =============================================================================
   pantallas/teles.js — «Transmitir» (móvil y ordenador): verlo en este aparato o en una tele.

   Botón de la cabecera. Si se elige una tele, al pulsar un canal o una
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
  b.title = t ? `Transmitir a: ${t.nombre}` : "Transmitir";
}

/** Windows: si al instalar la app se le dijo que no (o Windows lo decidió), los móviles no pueden llegar a este ordenador: ni mando, ni
 *  mandarle vídeos, ni saber qué se ve aquí. Se mira al abrir la app y se ofrece una vez; luego queda en Ajustes. */
const Cortafuegos = {
  estado: "",
  mirar() { if (EN_ESCRITORIO && Nativo.cortafuegos) Nativo.cortafuegos(false); },
  permitir() { nota("Windows te pedirá permiso"); Nativo.cortafuegos(true); },
  ofrecer(pedido) {
    if (!pedido && (localStorage.getItem("aviso-cortafuegos") || $(".dialogo-capa") || reproductorAbierto())) return;
    localStorage.setItem("aviso-cortafuegos", "1");
    abrirDialogo(`<h3>Que tu móvil encuentre este ordenador</h3>
      <p>Windows no deja que los móviles de casa lleguen a Telón. Si lo permites, podrás usar el móvil de mando y mandar aquí lo que quieras ver.</p>
      <p><b>¿Es la red de tu casa la que usas ahora?</b> Hazlo solo si lo es: Windows la guardará como red privada y dejará pasar únicamente a esta app y desde esa red.</p>
      <div class="dlg-botones"><button class="boton" data-no>Ahora no</button><button class="boton primario" data-si>Sí, es la de casa</button></div>`,
      dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); dlg.querySelector("[data-si]").onclick = async () => { await cerrarDialogo(); this.permitir(); }; }, "[data-si]");
  },
};
window.alCortafuegos = (r, pedido) => {
  Cortafuegos.estado = r;
  if (pedido) nota(r === "bien" ? "Listo: los móviles de casa ya pueden llegar a este ordenador" : "Windows sigue sin dejarles llegar");
  else if (r === "cerrado") Cortafuegos.ofrecer();
  if (location.hash === "#/ajustes" && !$(".dialogo-capa")) mostrarAjustes();
};

/** iPhone: iOS no deja a la app llegar a la red de casa (mando.js también lo dice). */
const SIN_RED_LOCAL = "El iPhone no me deja mirar tu Wi‑Fi. Actívalo en Ajustes del iPhone → Telón → Red local. Si ya sale activado, apágalo y enciéndelo, y si sigue igual, reinicia el iPhone: a veces iOS lo pierde al instalar otra vez una app.";

function menuDestino() {
  Teles.buscar();
  abrirDialogo("", () => {}, "", "menu-destino");
  pintarMenuDestino();
  seleccionar($(".menu-destino .activa"));
}

function pintarMenuDestino() {
  const dlg = $(".menu-destino");
  if (!dlg) return;
  const escrita = $("#ip-tele")?.value || "", escribiendo = document.activeElement?.id === "ip-tele";   // que no se pierda al repintar
  const foco = document.activeElement?.dataset?.ip;
  const opcion = (ip, ic, texto, extra = "") => `<button data-ip="${esc(ip)}" class="dlg-opcion ${Teles.destino === ip ? "activa" : ""}">
    ${icono(ic)}<span class="crece">${esc(texto)}${extra ? `<small>${extra}</small>` : ""}</span><span class="marca">${Teles.destino === ip ? "✓" : ""}</span></button>`;
  const fila = t => t.dlna
    ? `<div class="fila-tele">${opcion(t.ip, "tv", t.nombre, "Sin la app (DLNA)")}<button class="quitar boton-icono" data-quitar="${esc(t.ip)}" title="Quitar de la lista">${icono("cerrar")}</button></div>`
    : opcion(t.ip, t.pc ? "ordenador" : "tv", t.nombre, Teles.conectada(t) ? "" : "Sin conectar");
  const porIp = EN_APP && !ES_TELE && (Nativo.teleDlnaPorIp || EN_IPHONE)
    ? `<div class="fila-campo"><input id="ip-tele" inputmode="decimal" value="${esc(escrita)}" placeholder="${EN_IPHONE ? "Dirección" : "IP"} de otra tele (192.168.1.50)" autocomplete="off"><button class="boton" id="anadir-tele">Añadir</button></div>` : "";
  dlg.innerHTML = `<h3>Transmitir</h3><p>¿Dónde lo quieres ver?</p>
    <div class="dlg-opciones">${opcion("", EN_ESCRITORIO ? "ordenador" : "movil", `En ${ESTE_APARATO}`)}${Teles.lista.map(fila).join("")}
    ${HAY_MANDO && Teles.app.length ? `<button class="dlg-opcion" data-mando>${icono("mando")}<span class="crece">Usar el móvil como mando</span></button>` : ""}</div>
    ${Teles.buscando ? `<p class="nota-menu"><span class="girando mini"></span> Buscando teles en la Wi‑Fi…</p>` : ""}
    ${Teles.lista.length || Teles.buscando ? "" : `<p class="nota-menu">${Teles.sinPermiso ? SIN_RED_LOCAL : `No hay ninguna tele todavía. Abre la app en la tele${EN_ESCRITORIO ? "" : " o en el ordenador"} (en la misma Wi‑Fi) y aparecerá aquí.`}</p>`}
    ${Teles.sinPermiso && !Teles.lista.length && Nativo.abrirAjustesDelMovil ? `<button class="boton" data-permiso>Abrir Ajustes</button>` : ""}
    ${porIp}
    <div class="dlg-botones"><button class="boton" data-no>Cerrar</button></div>`;
  dlg.querySelectorAll("[data-ip]").forEach(b => b.onclick = async () => {
    const t = Teles.lista.find(x => x.ip === b.dataset.ip);
    if (t && !t.dlna && !Teles.conectada(t) && Nativo.enlazar) { if (await Conectar.con(t)) Teles.elegir(t.ip); return; }
    Teles.elegir(b.dataset.ip); cerrarDialogo();
  });
  dlg.querySelectorAll("[data-quitar]").forEach(b => b.onclick = () => Teles.quitar(b.dataset.quitar));     // (avisa con "teles" y se repinta)
  dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
  dlg.querySelector("[data-permiso]")?.addEventListener("click", () => Nativo.abrirAjustesDelMovil());
  const mando = dlg.querySelector("[data-mando]");
  if (mando) mando.onclick = async () => { await cerrarDialogo(); ir("#/mando"); };
  const anadir = $("#anadir-tele");
  if (anadir) {
    anadir.onclick = () => {
      const ip = $("#ip-tele").value.trim();
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return nota("Escribe la IP así: 192.168.1.50");
      anadir.textContent = "Buscando…";
      if (!Nativo.teleDlnaPorIp) return Teles.conDireccion(ip).then(t => { Teles.elegir(t.ip); nota(`Añadida: ${t.nombre}`); }, () => { nota("No contesta. Comprueba la dirección y que Telón esté abierto allí"); anadir.textContent = "Añadir"; });
      Nativo.teleDlnaPorIp(ip);
    };
    $("#ip-tele").onkeydown = e => { if (e.key === "Enter") anadir.click(); };
  }
  if (escribiendo) $("#ip-tele")?.focus();
  else if (foco != null) seleccionar(dlg.querySelector(`[data-ip="${CSS.escape(foco)}"]`));
}

/** Manda a la tele elegida lo que se quiere ver (la tele abre la app y lo reproduce). */
async function enviarATele(clave, inicio = 0, t = Teles.elegida()) {
  if (inicio === -1) inicio = Perfil.progreso(clave)?.pos || 0;
  if (t.dlna) {                                   // Samsung (DLNA): se le pasa el enlace del vídeo
    const d = datosReproduccion(clave);
    if (!d) return;
    nota(`Enviando a ${t.nombre}…`);
    Nativo.enviarDlna(JSON.stringify({ dlna: t.dlna, nombre: t.nombre, titulo: d.sub && !d.directo ? `${d.titulo} · ${d.sub}` : d.titulo,
      urls: urlsDe(d.url, d.directo), inicio, directo: d.directo,
      relevos: Teles.cajas.map(x => `http://${x.ip}:${x.puerto || 8738}`), firma: Teles.firma() }));   // la caja Xiaomi pide el vídeo por la Samsung
    return;
  }
  try {
    await Teles.conPermiso(t, () => Teles.pedir(Teles.base(t), "/ver", { clave, inicio }));
    nota(`Enviado a ${t.nombre}`);
  } catch (e) {
    if (e.message !== "HTTP 401") nota(`${t.nombre} no responde. ¿Está ${t.pc ? "encendido y con la app abierta" : "encendida"}?`);
  }
}

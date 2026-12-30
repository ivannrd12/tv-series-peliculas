/* =============================================================================
   pantallas/lista.js — «Tu lista»: elegirla (dirección o archivo), recibirla en
   la tele desde un móvil y mandarla del móvil a una tele. (Leerla: datos/lista.js)
   ============================================================================= */

/** Pantalla para elegir la lista. primera: al instalar la app (sin catálogo todavía). */
function pantallaLista(primera = false) {
  const f = Lista.fuente;
  const html = `<div class="lista-config ${primera ? "primera" : ""}">
    ${primera ? `<div class="l-inicio"><div class="logo grande">${MARCA}<span>Telón</span></div>
      <h1>¿Cómo quieres empezar?</h1>
      ${EN_APP ? `<button class="lista-opcion sin-lista" id="sin-lista"><span class="sl-icono">${icono("tv")}</span><span class="crece"><b>Empezar sin lista</b>
        <small>Los canales que las cadenas emiten en abierto. Gratis y sin cuenta; luego puedes añadir lo tuyo.</small></span>${icono("flecha_der")}</button>` : ""}</div>
      <div class="l-lista">${EN_APP ? `<p class="separa"><span>o añade tu lista</span></p>` : ""}
      <p class="explica">La lista M3U te la da tu proveedor de televisión. Solo se guarda en este aparato.</p>` : `<p class="explica">${f ? `La que tienes ahora: <b>${esc((f.tipo === "url" ? Cuenta.ocultar(f.url) : f.nombre) || "tu lista")}</b>${f.entradas ? `, con ${f.entradas.toLocaleString("es-ES")} títulos` : ""}.` : "Todavía no hay ninguna lista."}</p>`}
    ${ES_TELE || EN_ESCRITORIO ? `<section class="lista-opcion desde-movil">
      <h2>Desde el móvil${ES_TELE ? " (lo más cómodo)" : ""}</h2>
      <div class="qr-fila"><div class="qr" id="qr-lista"></div>
        <div><p><b>Escanea este código con la cámara del móvil</b> (en la misma Wi‑Fi): se abre una página
          donde pegar la dirección o elegir el archivo. No hace falta instalar nada.</p>
          <p id="qr-direccion" class="direccion"></p>
          <p>O, con la app en el móvil: <b>Ajustes → Mandar mi lista a otro aparato</b> y elige
            <b>«${esc(EN_APP && Nativo.nombre ? Nativo.nombre() : "esta tele")}»</b>.</p>
          ${EN_ESCRITORIO ? `<p class="explica">¿No se abre en el móvil? Si el ordenador pregunta por el cortafuegos, permite el acceso en redes privadas.</p>` : ""}</div></div>
    </section>` : ""}
    <section class="lista-opcion">
      <h2>Con una dirección (URL)</h2>
      <p>Suele ser algo como <code>http://servidor:8080/get.php?username=…&amp;password=…&amp;type=m3u_plus</code></p>
      <div class="fila-campo"><input id="url-lista" type="url" inputmode="url" autocomplete="off" placeholder="http://…" aria-label="Dirección de la lista"
        value="${f?.tipo === "url" && !/\{[UP]\}/.test(f.url) ? esc(f.url) : ""}"><button class="boton primario" id="cargar-url">Cargar</button></div>
    </section>
    <section class="lista-opcion">
      <h2>Con un archivo</h2>
      <p>Un archivo <code>.m3u</code> o <code>.m3u8</code> guardado en este aparato.</p>
      <button class="boton" id="elegir-archivo">Elegir archivo</button>
      <input type="file" id="archivo-lista" accept=".m3u,.m3u8,audio/x-mpegurl,audio/mpegurl,application/vnd.apple.mpegurl,text/plain,*/*" hidden>
    </section>

    ${primera ? "</div>" : ""}<div id="estado-lista" class="estado-lista" role="status"></div>
  </div>`;
  if (primera) app.innerHTML = `<div class="pantalla-sola">${html}</div>`;
  else { estado.seccion = ""; marco("Tu lista", true).innerHTML = html; }

  const avisar = (t, clase = "") => { const e = $("#estado-lista"); e.className = "estado-lista " + clase; e.innerHTML = t; if (t) e.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
  const avance = n => avisar(`<div class="girando"></div> Leyendo la lista… ${n.toLocaleString("es-ES")} títulos`);
  const hecho = async paquete => {
    const n = c => paquete.items.filter(i => i[1] === c).length;
    if (paquete) nota(`Lista cargada: ${n("T") + n("D")} canales, ${n("P")} películas y ${n("S")} series`);
    if (!(await perfilesDisponibles()).length || !estado.perfil) { estado.perfil = ""; return enrutar(); }
    if (primera) await Perfil.abrir(estado.perfil);
    ir("#/inicio", { reemplazar: primera });
  };
  const fallo = e => avisar(`⚠ ${esc(e.message || e)}`, "error");

  if ($("#sin-lista")) $("#sin-lista").onclick = async () => {
    avisar(`<div class="girando"></div> Buscando los canales en abierto…`);
    $("#sin-lista").disabled = true;
    try { const n = await Gratis.actualizar(); nota(`${n} canales en abierto. Comprobando cuáles funcionan aquí…`); await hecho(null); }
    catch (e) { fallo(e); $("#sin-lista").disabled = false; }
  };
  $("#cargar-url").onclick = async () => {
    const url = $("#url-lista").value.trim();
    if (!url) return $("#url-lista").focus();
    avisar(`<div class="girando"></div> Descargando la lista…`);
    try { await hecho(await Lista.desdeUrl(url, avance)); } catch (e) { fallo(e); }
  };
  $("#url-lista").addEventListener("keydown", e => { if (e.key === "Enter") $("#cargar-url").click(); });
  $("#elegir-archivo").onclick = () => $("#archivo-lista").click();
  $("#archivo-lista").onchange = async e => {
    const a = e.target.files[0];
    if (!a) return;
    avisar(`<div class="girando"></div> Leyendo ${esc(a.name)}…`);
    try {
      const paquete = await Lista.desdeArchivo(a, avance);
      await BD.guardar("lista-archivo", a);        // copia, por si luego se manda a una tele
      await hecho(paquete);
    } catch (err) { fallo(err); }
  };
  if (ES_TELE || EN_ESCRITORIO) pintarQrLista();
  if (conTeclado()) seleccionar($("#sin-lista") || (primera && ES_TELE ? $("#url-lista") : $("#cargar-url")));
}

/** Tele y ordenador: QR con la dirección de su página para mandar la lista (la sirve ReceptorService / nativo/receptor.js). */
async function pintarQrLista(intento = 0) {
  const caja = $("#qr-lista"), dir = EN_APP && Nativo.miDireccion ? Nativo.miDireccion() : "";
  if (!caja) return;
  if (!dir) {
    if (intento < 5) return setTimeout(() => pintarQrLista(intento + 1), 1000);          // recién abierta: la red puede tardar un momento
    $(".qr-fila").innerHTML = `<p>${ES_TELE ? "La tele" : "El ordenador"} no está en ninguna red de casa (Wi‑Fi o cable).</p>`; return;
  }
  const clave = Nativo.codigoLista?.() || "";                       // (de un solo uso: con ella se cifra la lista en el móvil, y va detrás de # para que no viaje por la red)
  $("#qr-direccion").innerHTML = esc(dir) + (clave ? `<br>Clave: ${clave.slice(0, 5)}-${clave.slice(5)}` : "");
  try {
    caja.innerHTML = await qrDe(dir + (clave ? "#" + clave : ""));
  } catch (e) { caja.remove(); }
}
/** Un QR con ese texto (SVG). correccion: M, o L si el texto es largo. */
async function qrDe(texto, correccion = "M") {
  if (!window.qrcode) await new Promise((ok, mal) => { const s = document.createElement("script");
    s.src = "js/terceros/qrcode.js"; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
  qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
  const qr = qrcode(0, correccion);                              // tamaño automático
  qr.addData(texto); qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
}

/** ¿Se cambia la lista que hay por la que han mandado? Con el código QR ni se pregunta: quien lo ha escaneado está delante. */
function aceptarLista(fuente) {
  if (!fuente.deQuien || !Lista.fuente) return Promise.resolve(true);
  return new Promise(ok => {
    let si = false;
    abrirTelon();
    abrirDialogo(`<h3>¿Cambiar la lista?</h3><p>«${esc(fuente.deQuien)}» ha mandado otra lista. Si la cambias, ${ES_TELE ? "esta tele" : "este ordenador"} dejará de usar la que tiene ahora.</p>
      <div class="dlg-botones"><button class="boton" data-no>Dejar la que hay</button><button class="boton primario" data-si>Cambiarla</button></div>`,
      dlg => {
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
        dlg.querySelector("[data-si]").onclick = () => { si = true; cerrarDialogo(); };
      }, "[data-no]");
    $(".dialogo-capa").alCerrar = () => { if (!si && fuente.tipo === "archivo") Nativo.borrarListaLeida?.(); ok(si); };
  });
}

/** Tele y ordenador: un móvil ha mandado su lista. */
async function recibirLista({ deQuien, ...fuente }) {
  app.innerHTML = `<div class="cargando"><div class="girando"></div><span id="recibiendo">Cargando la lista que has mandado desde el móvil…</span></div>`;
  const avance = n => { const e = $("#recibiendo"); if (e) e.textContent = `Leyendo la lista… ${n.toLocaleString("es-ES")} títulos`; };
  try {
    const paquete = fuente.tipo === "url" ? await Lista.desdeUrl(fuente.url, avance) : await Lista.desdeGuardada(fuente, avance);
    nota(`Lista cargada: ${paquete.items.length.toLocaleString("es-ES")} elementos`);
  } catch (e) {
    app.innerHTML = `<div class="cargando">⚠ No se pudo cargar la lista: ${esc(e.message)}<br><br>
      <button class="boton" onclick="location.reload()">Volver</button></div>`;
    return;
  }
  if (!(await perfilesDisponibles()).length) { estado.perfil = ""; return enrutar(); }
  if (estado.perfil) await Perfil.abrir(estado.perfil);
  history.replaceState(null, "", "#/inicio");
  enrutar();
}

/** Móvil: mandar la lista de este móvil a una tele o un ordenador con la app. */
function mandarListaATele() {
  const teles = Teles.app;
  Teles.buscar();
  abrirDialogo(`<h3>Mandar mi lista a otro aparato</h3>
    <p>La tele o el ordenador tiene que tener la app abierta y estar en la misma Wi‑Fi.</p>
    <div class="dlg-opciones">${teles.length ? teles.map(t => `<button class="dlg-opcion" data-k="${teles.indexOf(t)}">${icono(t.pc ? "ordenador" : "tv")} ${esc(t.nombre)}</button>`).join("")
      : `<p class="nota-menu">Buscando… Si no aparece, abre la app en el otro aparato y vuelve a intentarlo.</p>`}</div>
    <div class="dlg-botones"><button class="boton" data-no>Cerrar</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelectorAll("[data-k]").forEach(b => b.onclick = async () => {
        const t = teles[b.dataset.k], decir = x => { const y = document.contains(b) ? b : null; if (y) y.textContent = x; else nota(x); };
        decir("Mandando…");
        try {
          const f = Lista.fuente, base = Teles.base(t);
          const archivo = f?.tipo === "url" ? null : await BD.leer("lista-archivo");
          if (f?.tipo !== "url" && !archivo) throw new Error("No encuentro el archivo de la lista: vuelve a elegirlo en «Tu lista»");
          const mandar = async () => {
            if (!archivo) return Teles.pedir(base, "/lista", { url: Cuenta.completar(f.url) });
            const T = 1_000_000, de = Math.max(1, Math.ceil(archivo.size / T)), nombre = encodeURIComponent(f?.nombre || "lista.m3u"), lee = new TextDecoder();        // en trozos: así va cifrada sin tenerla entera en la memoria
            for (let i = 0; i < de; i++) { if (de > 3) decir(`Mandando… ${Math.round(i * 100 / de)} %`); await Teles.pedir(base, `/lista?i=${i}&de=${de}&nombre=${nombre}`, lee.decode(await archivo.slice(i * T, (i + 1) * T).arrayBuffer(), { stream: i < de - 1 }) || " ", 30_000); }
          };
          await Teles.conPermiso(t, mandar);
          if ($(".dialogo-capa")) cerrarDialogo(); nota(`Lista mandada a «${t.nombre}». Si ya tenía otra, allí pregunta si la cambia.`, 6000);
        } catch (e) { decir(e.message === "HTTP 401" ? "Hay que conectarlos antes" : /^HTTP 4/.test(e.message) ? "No la ha aceptado" : e.message === "no responde" ? "No responde" : e.message); }
      });
    }, ".dlg-opcion");
  // Cuando terminen de buscarse, repintar si sigue abierta
  setTimeout(() => { if ($(".dialogo-capa") && Teles.app.length !== teles.length) mandarListaATele(); }, 4500);
}

/* =============================================================================
   pantallas/mando.js — El móvil como mando de la tele y del ordenador (con la app,
   misma Wi‑Fi). Solo en el móvil. Cada botón manda una orden corta (POST /mando) y el
   otro aparato la "pulsa": la tele como si fuera su mando (Mando.java) y el ordenador
   como si fueran sus teclas (escritorio/nativo/receptor.js). También se puede escribir.
   ============================================================================= */
Eventos.escuchar("teles", () => { if (location.hash === "#/mando" && !$(".mando") && Teles.app.length) mostrarMando(); });

function mostrarMando() {
  estado.seccion = "";
  const c = marco("Mando", true);
  const teles = Teles.app;
  if (!teles.length) {
    // Mientras se mira esta pantalla se sigue buscando: en cuanto aparezca, sale el mando
    const pintar = () => {
      if (location.hash !== "#/mando" || $(".mando")) return false;
      const nada = Teles.sinPermiso ? ["El iPhone no me deja mirar tu Wi‑Fi", SIN_RED_LOCAL.replace(/^[^.]+\. /, "")] : ["Buscando tu tele o tu ordenador…", "Abre Telón en la tele o en el ordenador, en esta misma Wi‑Fi. Si no aparece, escribe la dirección que sale allí en Ajustes → «Dirección en tu red»."];
      if ($(".vacio h2")?.textContent !== nada[0]) {
        c.innerHTML = `${vacioHTML("tv", ...nada)}<div class="dlg-botones centro">${Teles.sinPermiso && Nativo.abrirAjustesDelMovil ? `<button class="boton primario" id="m-permiso">Abrir Ajustes</button>` : ""}<button class="boton" id="m-direccion">Escribir la dirección</button></div>`;
        $("#m-permiso")?.addEventListener("click", () => Nativo.abrirAjustesDelMovil());
        $("#m-direccion").onclick = () => pedirTexto("Dirección de la tele o el ordenador", "192.168.1.20", "", async t => {
          nota("Conectando…");
          try { nota(`Conectado con ${(await Teles.conDireccion(t)).nombre}`); mostrarMando(); } catch (e) { nota(/^Escr/.test(e.message) ? e.message : "No contesta. Comprueba la dirección, que Telón esté abierto allí y que el cortafuegos de Windows le deje pasar.", 6000); }
        }, "url");
      }
      return true;
    };
    pintar(); Teles.buscar();
    const otra = setInterval(() => { if (pintar()) Teles.buscar(); else clearInterval(otra); }, 6000);
    return;
  }
  let tele = teles.find(t => t.ip === localStorage.getItem("mando-tele")) || Teles.app.find(t => t.ip === Teles.elegida()?.ip) || teles[0];
  const pc = !!tele.pc, alli = pc ? "el ordenador" : "la tele";
  const DICE = { arriba: "Arriba", abajo: "Abajo", izq: "Izquierda", der: "Derecha" };
  const b = (o, contenido, clase = "") => `<button class="m-boton ${clase}" data-o="${o}" ${DICE[o] ? `aria-label="${DICE[o]}"` : ""}>${contenido}</button>`;
  c.innerHTML = `<div class="mando">
    ${teles.length > 1 ? `<div class="chips">${teles.map(t => `<button class="chip ${t.ip === tele.ip ? "activo" : ""}" data-tele="${esc(t.ip)}">${icono(t.pc ? "ordenador" : "tv")} ${esc(t.nombre)}</button>`).join("")}</div>`
      : `<div class="m-tele">${icono(pc ? "ordenador" : "tv")} ${esc(tele.nombre)}</div>`}
    <div class="m-cruceta">
      ${b("arriba", icono("flecha_arriba"), "m-arriba")}${b("izq", icono("flecha_izq"), "m-izq")}
      ${b("ok", "OK", "m-ok")}${b("der", icono("flecha_der"), "m-der")}${b("abajo", icono("flecha_abajo"), "m-abajo")}
    </div>
    <div class="m-fila">${b("atras", icono("volver") + "<small>Atrás</small>")}${b("menu-ok", icono("ajustes") + "<small>Opciones</small>")}${b("play", icono("pausa") + "<small>Pausa</small>")}</div>
    <div class="m-fila">${b("atras10", icono("atras10") + "<small>−10 s</small>")}${b("anterior", icono("anterior") + "<small>Anterior</small>")}${b("adelante10", icono("adelante10") + "<small>+10 s</small>")}</div>
    <div class="m-fila">${b("canal-", icono("flecha_abajo") + "<small>Canal −</small>")}${b("silencio", icono("silencio") + "<small>Silencio</small>")}${b("canal+", icono("flecha_arriba") + "<small>Canal +</small>")}</div>
    <div class="m-fila">${b("vol-", icono("volumen") + "<small>Vol −</small>")}<button class="m-boton" id="m-numeros">${icono("teclado")}<small>Números</small></button>${b("vol+", icono("volumen") + "<small>Vol +</small>")}</div>
    <div class="m-numeros oculto">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => b("num:" + n, n)).join("")}</div>
    <div class="m-escribir"><input id="m-texto" placeholder="Escribir en ${alli} (buscar)…" enterkeyhint="send"><button class="boton" id="m-enviar">Enviar</button></div>
    <p class="nota-menu" id="m-estado"></p>
  </div>`;
  // Las órdenes van en fila, de una en una: si no, dos teclas muy seguidas podían llegar cambiadas de orden
  const decir = t => { const e = $("#m-estado"); if (e) e.textContent = t; };
  let fila = [], mandando = false;
  const mandar = async cuerpo => {
    fila.push(cuerpo);
    if (mandando) return;
    mandando = true;
    while (fila.length) {
      try { const x = fila.shift(), r = await Teles.conPermiso(tele, () => Teles.pedir(Teles.base(tele), "/mando", x, 4000)); decir(r?.nota || ""); }
      catch (e) {
        if (e.message === "HTTP 401") { fila = []; decir(`Falta conectar este móvil con «${tele.nombre}»: pulsa cualquier botón para hacerlo`); continue; }
        if (e.message === "HTTP 426") { fila = []; decir(`«${tele.nombre}» tiene una versión anterior de Telón: actualízala allí`); continue; }
        if (/^HTTP/.test(e.message)) { decir(`${tele.nombre} no ha entendido la orden`); continue; }
        fila = []; decir(`${tele.nombre} no responde. ${pc ? "Mira que Telón esté abierto allí, en esta misma Wi‑Fi, y que el cortafuegos de Windows le deje pasar." : "¿Está encendida y con la app?"}`);      // lo pulsado mientras tanto ya no vale
      }
    }
    mandando = false;
  };
  c.querySelectorAll("[data-o]").forEach(x => x.onclick = () => { try { navigator.vibrate?.(12); } catch (e) {} mandar({ o: x.dataset.o }); });
  c.querySelectorAll("[data-tele]").forEach(x => x.onclick = () => { localStorage.setItem("mando-tele", x.dataset.tele); mostrarMando(); });
  $("#m-numeros").onclick = () => $(".m-numeros").classList.toggle("oculto");
  const enviar = () => { const t = $("#m-texto").value.trim(); if (t) { mandar({ texto: t }); $("#m-texto").value = ""; nota(`Enviado a ${alli}`); } };
  $("#m-enviar").onclick = enviar;
  $("#m-texto").onkeydown = e => { if (e.key === "Enter") enviar(); };
}

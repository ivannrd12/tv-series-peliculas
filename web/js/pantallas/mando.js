/* =============================================================================
   pantallas/mando.js — El móvil como mando de la tele (con la app, misma Wi‑Fi).
   Cada botón manda una orden corta a la caja (ReceptorService /mando), que la
   "pulsa" como si fuera su mando (Mando.java). También se puede escribir.
   ============================================================================= */
Eventos.escuchar("teles", () => { if (location.hash === "#/mando" && !$(".mando") && Teles.app.length) mostrarMando(); });

function mostrarMando() {
  estado.seccion = "";
  const c = marco("Mando", true);
  const teles = Teles.app;
  if (!teles.length) {
    c.innerHTML = `<div class="cargando">No hay ninguna tele con la app en esta Wi‑Fi.<br>Abre la app en la tele y vuelve a entrar aquí.</div>`;
    Teles.buscar(); return;
  }
  let tele = teles.find(t => t.ip === localStorage.getItem("mando-tele")) || teles[0];
  const b = (o, contenido, clase = "") => `<button class="m-boton ${clase}" data-o="${o}">${contenido}</button>`;
  c.innerHTML = `<div class="mando">
    ${teles.length > 1 ? `<div class="chips">${teles.map(t => `<button class="chip ${t.ip === tele.ip ? "activo" : ""}" data-tele="${esc(t.ip)}">${esc(t.nombre)}</button>`).join("")}</div>`
      : `<div class="m-tele">${icono("tv")} ${esc(tele.nombre)}</div>`}
    <div class="m-cruceta">
      ${b("arriba", icono("flecha_arriba"), "m-arriba")}${b("izq", icono("flecha_izq"), "m-izq")}
      ${b("ok", "OK", "m-ok")}${b("der", icono("flecha_der"), "m-der")}${b("abajo", icono("flecha_abajo"), "m-abajo")}
    </div>
    <div class="m-fila">${b("atras", icono("volver") + "<small>Atrás</small>")}${b("menu-ok", icono("ajustes") + "<small>Ajustes</small>")}${b("play", icono("pausa") + "<small>Pausa</small>")}</div>
    <div class="m-fila">${b("atras10", icono("atras10") + "<small>−10 s</small>")}${b("anterior", icono("anterior") + "<small>Anterior</small>")}${b("adelante10", icono("adelante10") + "<small>+10 s</small>")}</div>
    <div class="m-fila">${b("canal-", icono("flecha_abajo") + "<small>Canal −</small>")}${b("silencio", icono("silencio") + "<small>Silencio</small>")}${b("canal+", icono("flecha_arriba") + "<small>Canal +</small>")}</div>
    <div class="m-fila">${b("vol-", icono("volumen") + "<small>Vol −</small>")}<button class="m-boton" id="m-numeros">${icono("teclado")}<small>Números</small></button>${b("vol+", icono("volumen") + "<small>Vol +</small>")}</div>
    <div class="m-numeros oculto">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => b("num:" + n, n)).join("")}</div>
    <div class="m-escribir"><input id="m-texto" placeholder="Escribir en la tele (buscar)…" enterkeyhint="send"><button class="boton" id="m-enviar">Enviar</button></div>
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
      try { await pedir(`http://${tele.ip}:${tele.puerto || 8738}/mando`, fila.shift(), 4000); decir(""); }
      catch (e) {
        if (/^HTTP/.test(e.message)) { decir("La tele no ha entendido la orden"); continue; }
        fila = []; decir(`${tele.nombre} no responde. ¿Está encendida y con la app?`);      // lo pulsado mientras tanto ya no vale
      }
    }
    mandando = false;
  };
  c.querySelectorAll("[data-o]").forEach(x => x.onclick = () => { try { navigator.vibrate?.(12); } catch (e) {} mandar({ o: x.dataset.o }); });
  c.querySelectorAll("[data-tele]").forEach(x => x.onclick = () => { localStorage.setItem("mando-tele", x.dataset.tele); mostrarMando(); });
  $("#m-numeros").onclick = () => $(".m-numeros").classList.toggle("oculto");
  const enviar = () => { const t = $("#m-texto").value.trim(); if (t) { mandar({ texto: t }); $("#m-texto").value = ""; nota("Enviado a la tele"); } };
  $("#m-enviar").onclick = enviar;
  $("#m-texto").onkeydown = e => { if (e.key === "Enter") enviar(); };
}

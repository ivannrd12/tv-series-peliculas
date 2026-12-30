/* =============================================================================
   pantallas/informar.js — «Avisar de un fallo o una mejora» (Ajustes, y en «Por qué no se ve» y el diagnóstico).
   Lo que se manda y cómo llega: datos/informes.js.
   ============================================================================= */
const Informar = {
  /** previo: lo que ya se sabe al abrirla desde otro sitio: { tipo, zona, texto, detalle }. */
  abrir(previo = {}) {
    const x = this.x = { tipo: "fallo", zona: "", texto: "", tecnico: true, detalle: "", ...previo };
    const chips = (nombre, l, cual) => `<div class="chips if-chips" role="radiogroup" aria-label="${nombre}">${l.map(([v, t]) => `<button class="chip ${cual === v ? "activo" : ""}" role="radio" aria-checked="${cual === v}" data-v="${v}">${t}</button>`).join("")}</div>`;
    // En la tele, una línea: el teclado en pantalla sale con OK, como en los demás campos, y también se puede escribir desde el móvil con el mando
    const campo = ES_TELE ? `<input class="dlg-texto" id="if-texto" maxlength="1500" autocomplete="off" aria-label="Cuéntalo" placeholder="Qué hacías y qué ha pasado">`
      : `<textarea class="dlg-texto" id="if-texto" maxlength="1500" rows="4" aria-label="Cuéntalo" placeholder="Qué hacías, qué ha pasado y qué esperabas"></textarea>`;
    abrirDialogo(`<h3>Avisar de un fallo o una mejora</h3>
      <div id="if-tipo">${chips("Qué es", Informes.TIPOS, x.tipo)}</div>
      <div id="if-zona"><p>¿En qué parte de la app?</p>${chips("En qué parte de la app", Informes.ZONAS, x.zona)}</div>
      ${campo}
      <button class="aj-fila if-tecnico" role="switch" aria-checked="${x.tecnico}" id="if-tecnico"><span class="txt"><b>Añadir datos técnicos</b><small>Lo último que ha hecho el reproductor, con los títulos. Ayuda mucho a encontrar el fallo</small></span><span class="interruptor ${x.tecnico ? "si" : ""}"></span></button>
      <p class="if-publico">Se publica en la página del proyecto en GitHub y lo puede leer cualquiera. Va sin tu nombre, y la app quita direcciones, usuarios y contraseñas.</p>
      <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton" data-que>Ver lo que se manda</button><button class="boton primario" data-si>Enviar</button></div>`,
      dlg => {
        const t = dlg.querySelector("#if-texto"); t.value = x.texto; t.oninput = () => { x.texto = t.value; };
        for (const k of ["tipo", "zona"]) dlg.querySelector(`#if-${k}`).onclick = e => {
          const b = e.target.closest("[data-v]"); if (!b) return;
          x[k] = b.dataset.v;
          dlg.querySelectorAll(`#if-${k} [data-v]`).forEach(o => { o.classList.toggle("activo", o === b); o.setAttribute("aria-checked", o === b); });
        };
        const s = dlg.querySelector("#if-tecnico");
        s.onclick = () => { x.tecnico = !x.tecnico; s.setAttribute("aria-checked", x.tecnico); s.querySelector(".interruptor").classList.toggle("si", x.tecnico); };
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
        dlg.querySelector("[data-que]").onclick = () => this.ensenar();
        dlg.querySelector("[data-si]").onclick = () => this.enviar();
      }, "#if-tipo .activo", "informar");
  },

  /** Tal cual va a salir, ya sin lo privado. */
  ensenar() {
    const r = Informes.preparar(this.x), nombre = (l, v) => l.find(o => o[0] === v)?.[1] || "";
    abrirDialogo(`<h3>Lo que se manda</h3><pre class="diag" tabindex="0">${esc([`${nombre(Informes.TIPOS, r.tipo)}${r.zona ? " · " + nombre(Informes.ZONAS, r.zona) : ""}`, `Telón ${r.version} · ${r.aparato}`, "", r.texto || "(todavía no has escrito nada)", r.datos ? "\n" + r.datos : ""].join("\n"))}</pre>
      <div class="dlg-botones"><button class="boton primario" data-no>Volver</button></div>`, dlg => { dlg.querySelector("[data-no]").onclick = () => this.abrir(this.x); }, "pre.diag", "grande");
  },

  async enviar() {
    const x = this.x, t = $("#if-texto");
    if (x.texto.trim().length < 8) { nota("Cuéntalo con unas palabras"); return seleccionar(t); }
    if (Informes.muchos()) return nota("Has mandado varios seguidos: prueba dentro de un rato", 5000);
    const b = $(".informar [data-si]"); b.disabled = true; b.textContent = "Enviando…";
    const como = await Informes.mandar(Informes.preparar({ ...x, zona: x.zona || "otra" }));
    if (!$(".informar")) return nota(como === "mandado" ? "Enviado. ¡Gracias!" : "Se enviará solo cuando haya conexión");
    abrirDialogo(`<div class="bv-icono">${icono("visto")}</div><h3>${como === "mandado" ? "Enviado. ¡Gracias!" : "Guardado"}</h3>
      <p>${como === "mandado" ? "En unas horas saldrá en la lista de avisos del proyecto, donde se ve qué se está arreglando." : "Ahora no hay conexión con el buzón. Se enviará solo la próxima vez que abras Telón."}</p>
      <div class="dlg-botones">${ES_TELE || como !== "mandado" ? "" : `<button class="boton" data-lista>Ver la lista</button>`}<button class="boton primario" data-no>Listo</button></div>`,
      dlg => {
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
        dlg.querySelector("[data-lista]")?.addEventListener("click", async () => { await cerrarDialogo(); abrirFuera(Informes.LISTA); });
      }, "[data-no]");
  },
};

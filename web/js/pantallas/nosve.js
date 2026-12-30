/* =============================================================================
   pantallas/nosve.js — Cuando una película o un capítulo no se puede ver.

   El reproductor (Android y ordenador) prueba solo los servidores de la cuenta y repite; si no hay manera, se cierra
   y dice por qué. Aquí se sigue:
     NoSeVe.tras(clave, fallo)     lo que ha pasado, y mientras se lee se le pregunta al proveedor si la tiene en otro
                                   sitio (Proveedor.otraCopia): si es así, se corrige la lista y se abre sola
     NoSeVe.comprobar(clave)       «Comprobar por qué no se ve» (datos/comprobar.js), también desde Ajustes
     NoSeVe.canales()              «Comprobar los canales de los partidos» (datos/funciona.js), solo desde Ajustes
   ============================================================================= */

const NoSeVe = {
  _abiertas: new Map(),              // clave → cuándo se abrió por la dirección corregida (si tampoco, no se insiste)

  tras(clave, fallo) {
    const ep = Catalogo.episodios.get(clave), it = ep ? ep.serie : Catalogo.porClave.get(clave);
    if (!it) return nota(fallo.texto || "No se puede reproducir");
    const suya = !it.fu && !fallo.archivo, otra = ep ? this.otroCapitulo(ep) : Catalogo.otroIdioma(it), nombre = it.n + (ep ? `, ${capituloCorto(ep.ep.t)}` : ""), yaProbada = Date.now() - (this._abiertas.get(clave) || 0) < 10 * 60_000;
    if (suya) localStorage.setItem("no_se_ve", JSON.stringify([clave, Date.now()]));
    const pregunta = suya && !["red", "certificado"].includes(fallo.causa) && !yaProbada && EN_APP;
    const idioma = otra && Catalogo.idioma(ep ? Catalogo.episodios.get(otra).serie : otra), claveOtra = ep ? otra : otra?.c;
    abrirDialogo(`<h3>${esc(nombre)}</h3><p class="nv-porque">${esc(fallo.texto || "No se puede reproducir.")}</p>
      ${pregunta ? `<p class="nv-estado" role="status"><i class="girando"></i><span>Mirando si tu proveedor la tiene en otro sitio…</span></p>` : ""}
      <div class="dlg-botones nv-botones">${otra ? `<button class="boton primario" data-otra>${icono("play")}Verla en ${esc(idioma.toLowerCase())}</button>` : ""}
        ${suya && Comprobar.puede() ? `<button class="boton" data-por>Comprobar por qué no se ve</button>` : ""}<button class="boton" data-no>Cerrar</button></div>`,
      dlg => {
        dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
        const o = dlg.querySelector("[data-otra]"), p = dlg.querySelector("[data-por]");
        if (o) o.onclick = async () => { await cerrarDialogo(); reproducir(claveOtra, -1); };
        if (p) p.onclick = () => this.comprobar(clave);
        if (pregunta) this.preguntar(clave, dlg);
      });
  },
  /** El mismo capítulo de la serie en el otro idioma. */
  otroCapitulo({ serie, ep }) { return Catalogo.otroIdioma(serie)?.eps?.find(e => e.temp === ep.temp && e.n === ep.n)?.c || null; },

  async preguntar(clave, dlg) {
    const r = await Proveedor.otraCopia(clave).catch(() => ({ sabe: "" })), linea = dlg.querySelector(".nv-estado");
    if (!document.contains(dlg)) return;
    if (r.sabe === "cambiada") {
      linea.innerHTML = `<i class="girando"></i><span>Tu proveedor la había cambiado de sitio. Abriéndola…</span>`;
      this._abiertas.set(clave, Date.now()); Caidos.bien(clave);
      await new Promise(ok => setTimeout(ok, 900));
      if (!document.contains(dlg)) return;
      await cerrarDialogo();
      return reproducirNativo(clave, -1);
    }
    const que = { igual: "Tu proveedor dice que la tiene, así que el fallo está en su servidor.", no_esta: "Tu proveedor ya no la tiene en su catálogo." }[r.sabe];
    if (que) linea.textContent = que; else linea.remove();
  },

  // --- Comprobar por qué no se ve -------------------------------------------------------------
  /** La última que falló (para Ajustes), si es de hace menos de una semana y sigue en la lista. */
  ultima() { try { const [c, t] = JSON.parse(localStorage.getItem("no_se_ve") || "[]"); return Date.now() - t < 7 * 864e5 && (Catalogo.porClave.has(c) || Catalogo.episodios.has(c)) ? c : ""; } catch (e) { return ""; } },

  async comprobar(clave = this.ultima(), igual = false) {
    if (reproductorAbierto()) return;
    const cerrar = `<button class="boton" data-no>Cerrar</button>`;
    let vivo = true;
    const marco = (html, botones) => { abrirDialogo(`<h3>Por qué no se ve</h3>${html}<div class="dlg-botones nv-botones">${botones}</div>`, dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); }, "[data-si], [data-no]", "nv-dialogo");
      const capa = $(".dialogo-capa"); capa.alCerrar = () => { vivo = false; Comprobar.parar(); }; return capa.querySelector(".dialogo"); };
    let dlg = marco(`<p class="nv-estado"><i class="girando"></i><span>Mirando si tu cuenta está libre…</span></p>`, cerrar);
    const ocupada = igual ? "" : await Comprobar.ocupada();
    if (!vivo || !document.contains(dlg)) return;
    if (ocupada) {
      dlg = marco(`<p>Ahora no se puede saber: ${esc(ocupada)}. Con la cuenta ocupada fallarían todas, y se cortaría lo otro.</p>`, `<button class="boton primario" data-si>Volver a mirar</button><button class="boton" data-igual>Probar igualmente</button>${cerrar}`);
      dlg.querySelector("[data-si]").onclick = () => this.comprobar(clave); dlg.querySelector("[data-igual]").onclick = () => this.comprobar(clave, true);
      return;
    }
    dlg = marco(`<p>Se le pide solo el principio de unas cuantas películas, de una en una. Tarda alrededor de un minuto.</p><div class="nv-barra"><i></i></div><p class="nv-estado" role="status"><i class="girando"></i><span></span></p><ul class="nv-filas"></ul>`, cerrar.replace("Cerrar", "Parar"));
    const linea = dlg.querySelector(".nv-estado span"), lista = dlg.querySelector(".nv-filas"), de = { esta: "La que falla", Latino: "Una latina", Castellano: "Una en castellano", "Al azar": "Una al azar" };
    const r = await Comprobar.empezar(clave, ({ hechas, total, p, fila, lista: enLista }) => {
      dlg.querySelector(".nv-barra i").style.transform = `scaleX(${hechas / total})`;
      if (p) linea.textContent = `${hechas + 1} de ${total}: ${p.it.n}`;
      if (enLista) linea.textContent = "Comparando tu lista con la de tu proveedor…";
      if (fila) lista.insertAdjacentHTML("beforeend", `<li class="${fila.x.como === "bien" ? "si" : "no"}"><b>${icono(fila.x.como === "bien" ? "visto" : "cerrar")}${de[fila.grupo]}</b><span>${Comprobar.COMO[fila.x.como]}</span></li>`);
    });
    if (!vivo || !document.contains(dlg)) return;
    this.resultado(r, clave, marco);
  },

  resultado(r, clave, marco) {
    const letras = Comprobar.letras(r.filas), texto = Comprobar.informe(r), arreglada = Object.values(r.lista).some(l => l.cambiadas), de = { esta: "La que falla", Latino: "Latina", Castellano: "Castellano", "Al azar": "Al azar" };
    const dlg = marco(`<p class="nv-conclusion">${esc(r.conclusion)}</p><ul class="nv-filas con-detalle" tabindex="0">${r.filas.map(f => `<li class="${f.x.como === "bien" ? "si" : "no"}"><b>${icono(f.x.como === "bien" ? "visto" : "cerrar")}${de[f.grupo]}: ${esc(f.it.n)}</b><span>${Comprobar.COMO[f.x.como]}</span><small>${esc(Comprobar.detalle(f.x, letras))}</small></li>`).join("")}</ul>`,
      `${arreglada && clave ? `<button class="boton primario" data-ver>${icono("play")}Verla ahora</button>` : ""}${ES_TELE ? `<button class="boton" data-qr>Pasar el informe al móvil</button>` : `<button class="boton ${arreglada ? "" : "primario"}" data-copiar>Copiar el informe</button>${Nativo.compartirTexto ? `<button class="boton" data-compartir>Compartir</button>` : ""}`}${Informes.puede() ? `<button class="boton" data-avisar>Avisar de este fallo</button>` : ""}<button class="boton" data-no>Cerrar</button>`);
    const en = (s, f) => { const b = dlg.querySelector(s); if (b) b.onclick = f; };
    seleccionar(dlg.querySelector(".dlg-botones button"));
    en("[data-ver]", async () => { await cerrarDialogo(); reproducir(clave, -1); });
    en("[data-copiar]", async () => nota(await copiarTexto(texto) ? "Informe copiado: pégalo donde quieras" : "No se ha podido copiar"));
    en("[data-compartir]", () => Nativo.compartirTexto(texto));
    en("[data-qr]", () => this.enQr(texto));
    en("[data-avisar]", () => Informar.abrir({ zona: "cine", detalle: texto }));
  },
  // --- Los canales de los partidos (Ajustes) ------------------------------------------------------
  /** De uno en uno, solo cuando se pide: se abre la cuenta un momento por cada uno (datos/funciona.js). */
  async canales(igual = false) {
    if (reproductorAbierto()) return;
    let vivo = true;
    const marco = (html, botones) => { abrirDialogo(`<h3>Canales de los partidos</h3>${html}<div class="dlg-botones nv-botones">${botones}</div>`, dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); }, "[data-si], [data-no]", "nv-dialogo");
      const capa = $(".dialogo-capa"); capa.alCerrar = () => { vivo = false; }; return capa.querySelector(".dialogo"); };
    let dlg = marco(`<p class="nv-estado"><i class="girando"></i><span>Mirando si tu cuenta está libre…</span></p>`, `<button class="boton" data-no>Cerrar</button>`);
    const ocupada = igual ? "" : await Comprobar.ocupada();
    if (!vivo || !document.contains(dlg)) return;
    if (ocupada) {
      dlg = marco(`<p>Ahora no se puede: ${esc(ocupada)}. Se cortaría lo que se está viendo.</p>`, `<button class="boton" data-si>Probar igualmente</button><button class="boton primario" data-no>Cerrar</button>`);
      dlg.querySelector("[data-si]").onclick = () => this.canales(true);
      return;
    }
    dlg = marco(`<p>Se abre un momento cada canal que da un partido en las próximas horas. Mientras dura, los demás aparatos verán tu cuenta en uso.</p><div class="nv-barra"><i></i></div><p class="nv-estado" role="status"><i class="girando"></i><span></span></p><ul class="nv-filas" tabindex="0"></ul>`, `<button class="boton" data-no>Parar</button>`);
    const linea = dlg.querySelector(".nv-estado span"), lista = dlg.querySelector(".nv-filas");
    const filas = await Funciona.comprobar(({ hechos, total, i, fila }) => {
      dlg.querySelector(".nv-barra i").style.transform = `scaleX(${hechos / total})`;
      if (i) linea.textContent = `${hechos + 1} de ${total}: ${i.n}`;
      if (fila) lista.insertAdjacentHTML("afterbegin", `<li class="${fila.va ? "si" : "no"}"><b>${icono(fila.va ? "visto" : "cerrar")}${esc(fila.i.n)}</b><span>${fila.va ? "Funciona" : Comprobar.COMO[fila.como].replace("verla", "verlo")}${fila.http >= 300 ? ` (${fila.http})` : ""}</span></li>`);
    }, () => vivo && document.contains(dlg));
    if (!vivo || !document.contains(dlg)) return;
    const mal = filas.filter(f => !f.va).length;
    dlg.querySelector(".nv-estado").innerHTML = !filas.length ? "Ahora no hay partidos en tus canales de pago ni en los de tu lista." : !mal ? "Van todos." : `No van ${mal} de ${filas.length}. ${mal === filas.length ? "Puede ser cosa de tu proveedor: prueba más tarde." : "No saldrán en los partidos durante un rato."}`;
    dlg.querySelector("[data-no]").textContent = "Cerrar";
  },

  /** Tele: no hay con quién compartir; un QR con el texto dentro, que lee la cámara de cualquier móvil. */
  async enQr(texto) {
    abrirDialogo(`<h3>Pasar el informe al móvil</h3><p>Apunta con la cámara del móvil: sale el texto, para copiarlo o mandarlo.</p><div class="nv-qr"></div><div class="dlg-botones"><button class="boton primario" data-no>Cerrar</button></div>`, dlg => { dlg.querySelector("[data-no]").onclick = () => cerrarDialogo(); }, "[data-no]");
    const caja = $(".nv-qr");
    try { caja.innerHTML = await qrDe(texto, "L"); } catch (e) { caja.innerHTML = `<pre class="diag" tabindex="0">${esc(texto)}</pre>`; }
  },
};

/** Al portapapeles (también donde el navegador no deja usar el nuevo). */
async function copiarTexto(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* por el camino de siempre */ }
  const c = Object.assign(document.createElement("textarea"), { value: t }); c.style.cssText = "position:fixed;opacity:0"; document.body.append(c); c.select();
  let bien = false; try { bien = document.execCommand("copy"); } catch (e) { /* no se puede */ }
  c.remove(); return bien;
}

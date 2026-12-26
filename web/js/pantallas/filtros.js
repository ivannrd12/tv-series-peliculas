/* =============================================================================
   pantallas/filtros.js — Los filtros de toda la app (Directo, Guía, Deportes, Películas,
   Series y Buscar): una sola línea de botones, «Todos los canales ▾», «Género ▾»…

   Al pulsar uno se abre un selector: una hoja desde abajo en el móvil, una ventanita junto
   al botón en el ordenador y un panel grande en la tele. Lo elegido se ve en el propio
   botón, en blanco, y se quita con su ✕ (o eligiendo «Todos»).

   Un filtro es: {
     id         para reconocerlo (data-f)
     titulo     cómo se llama, arriba en el selector ("Género")
     rotulo     lo que pone el botón sin nada elegido ("Todos los canales"); corto: lo mismo, en el móvil
     icono      delante del rótulo; con «discreto», en el móvil solo se ve el icono
     valor      lo elegido, y texto, cómo se lee; nada: el valor que es no elegir nada ("" si no se dice)
     opciones() [[valor, texto, cuántos, icono], …]; null: una raya
     elegir(v)  qué hacer al elegir
     pasos      [antes, después]: flechas a los lados para ir de uno en uno (la hora de la guía)
   }
   Con «accion» en vez de opciones es un botón normal (el de buscar en la guía).
   ============================================================================= */
const Filtros = {
  /** La hoja del móvil: donde no cabe una ventanita al lado. */
  hoja: () => innerWidth <= 820 || innerHeight <= 520,
  /** ¿Cabe la línea junto a las pestañas del apartado? En el móvil, solo si son dos (Canales y Guía); si no, debajo. */
  junto: () => innerWidth >= 700 || $("#sub").querySelectorAll("button").length < 3,

  boton(f) {
    const puesto = !f.accion && f.valor !== (f.nada ?? ""), ic = f.icono ? icono(f.icono) : "";
    const rotulo = puesto ? `<b>${esc(f.texto)}</b>` : `<b class="${f.corto ? "f-largo" : ""}">${esc(f.rotulo)}</b>${f.corto ? `<b class="f-corto">${esc(f.corto)}</b>` : ""}`;
    const paso = (v, k, t) => `<button class="boton-icono f-paso" data-paso="${k}" title="${t}" aria-label="${t}" ${v === undefined ? "disabled" : ""}>${icono(k < 0 ? "flecha_izq" : "flecha_der")}</button>`;
    const b = `<span class="filtro ${puesto ? "puesto" : ""} ${f.discreto ? "discreto" : ""} ${f.accion ? "accion" : ""}">
      <button class="f-boton" data-f="${f.id}" ${f.accion ? "" : `aria-haspopup="dialog" title="${esc(f.titulo)}" aria-label="${esc(f.titulo)}: ${esc(puesto ? f.texto : f.rotulo)}"`}>${ic}${rotulo}${f.accion ? "" : icono("flecha_abajo", "f-baja")}</button>
      ${puesto ? `<button class="f-quitar" data-quitar="${f.id}" title="Quitar" aria-label="Quitar ${esc(f.texto)}">${icono("cerrar")}</button>` : ""}</span>`;
    return f.pasos ? `<span class="f-pasos">${paso(f.pasos[0], -1, "Antes")}${b}${paso(f.pasos[1], 1, "Más tarde")}</span>` : b;
  },

  /** Pinta la línea en su sitio. Si lo seleccionado era uno de sus botones, sigue siéndolo. */
  poner(caja, lista) {
    if (!caja) return;
    const ya = document.activeElement, era = caja.contains(ya) ? ya.dataset.f || ya.dataset.quitar || "paso" + ya.dataset.paso : "";
    caja.innerHTML = lista.map(f => this.boton(f)).join("");
    for (const f of lista) {
      const b = caja.querySelector(`[data-f="${f.id}"]`);
      b.onclick = f.accion || (() => this.abrir(f, b));
      caja.querySelector(`[data-quitar="${f.id}"]`)?.addEventListener("click", () => f.elegir(f.nada ?? ""));
      if (f.pasos) b.closest(".f-pasos").querySelectorAll("[data-paso]").forEach(p => { p.onclick = () => f.elegir(f.pasos[p.dataset.paso < 0 ? 0 : 1]); });
    }
    if (era) seleccionar(caja.querySelector(era.startsWith("paso") ? `[data-paso="${era.slice(4)}"]:not([disabled])` : `[data-f="${era}"]`) || caja.querySelector("[data-f]"));
  },

  abrir(f, boton) {
    const ops = f.opciones(), reales = ops.filter(Boolean), largo = reales.length > 15, hoja = this.hoja(), junto = !hoja && !modoTele();
    const fila = o => !o ? `<i class="f-raya"></i>` : `<button class="dlg-opcion ${o[0] === f.valor ? "activa" : ""}" data-v="${reales.indexOf(o)}" ${o[0] === f.valor ? `aria-current="true"` : ""}>${o[0] === f.valor ? icono("visto") : o[3] ? icono(o[3]) : "<i></i>"}<span class="crece">${esc(o[1])}</span>${o[2] ? `<small>${o[2].toLocaleString("es-ES")}</small>` : ""}</button>`;
    boton.focus({ preventScroll: true });                          // a él se vuelve al cerrar (en un iPhone, tocar un botón no lo selecciona)
    abrirDialogo(`<h3>${esc(f.titulo)}</h3>${largo && !modoTele() ? `<label class="buscador f-buscar">${icono("buscar")}<input type="search" placeholder="Buscar en la lista" aria-label="Buscar en la lista" autocomplete="off"></label>` : ""}
      <div class="dlg-opciones">${ops.map(fila).join("")}</div>`, dlg => {
      dlg.querySelectorAll("[data-v]").forEach(b => { b.onclick = async () => { await cerrarDialogo(); const v = reales[+b.dataset.v][0]; if (v !== f.valor) f.elegir(v); }; });
      dlg.addEventListener("keydown", e => { if (e.key === "Enter" && e.repeat) e.preventDefault(); });      // el OK con el que se ha abierto, aún sin soltar
      if (largo && !modoTele()) this.conBusqueda(dlg);
      if (junto) {
        this.colocar(dlg, boton);
        const mover = () => { if (!boton.isConnected || this.hoja()) cerrarDialogo(); else this.colocar(dlg, boton); };       // al cambiar el tamaño de la ventana, sigue a su botón
        addEventListener("resize", mover); dlg.parentElement.alCerrar = () => removeEventListener("resize", mover);
      }
      dlg.querySelector(".activa")?.scrollIntoView({ block: "center" });
    }, ".dlg-opcion.activa", `selector ${junto ? "menu-ctx" : ""} ${reales.length > 24 ? "cols3" : reales.length > 9 ? "cols2" : ""}`);
  },

  /** Listas largas (una lista IPTV con sesenta grupos): un campo para ir quitando lo que no es. Con teclado basta con ponerse a escribir. */
  conBusqueda(dlg) {
    const q = dlg.querySelector("input"), botones = [...dlg.querySelectorAll("[data-v]")], textos = botones.map(b => normalizar(b.textContent));
    q.oninput = () => {
      const t = normalizar(q.value.trim());
      botones.forEach((b, i) => { b.hidden = !!t && !textos[i].includes(t); });
      dlg.querySelectorAll(".f-raya").forEach(r => { r.hidden = !!t; });
    };
    q.onfocus = () => { q.readOnly = false; };
    dlg.addEventListener("keydown", e => {
      if (e.target === q) { if (e.key === "Enter") { e.preventDefault(); botones.find(b => !b.hidden)?.click(); } }
      else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) q.focus();       // (la letra ya se escribe en él)
    });
  },

  /** Ordenador: debajo del botón (o encima, si abajo no hay sitio), sin salirse de la ventana. */
  colocar(dlg, boton) {
    dlg.style.top = dlg.style.bottom = "";
    dlg.parentElement.classList.add("junto");
    const r = (boton.closest(".filtro") || boton).getBoundingClientRect(), abajo = innerHeight - r.bottom - 18, arriba = r.top - 18, encima = abajo < 320 && arriba > abajo;
    dlg.style.maxHeight = Math.min(560, encima ? arriba : abajo) + "px";
    const tope = [...(boton.closest(".filtros")?.children || [])].at(-1)?.getBoundingClientRect().right || innerWidth - 10;       // (por la derecha, hasta donde llegan los botones)
    dlg.style.left = Math.max(10, Math.min(r.left, tope - dlg.offsetWidth)) + "px";
    if (encima) dlg.style.bottom = innerHeight - r.top + 8 + "px"; else dlg.style.top = r.bottom + 8 + "px";
  },
};

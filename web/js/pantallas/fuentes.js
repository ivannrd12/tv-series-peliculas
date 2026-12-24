/* =============================================================================
   pantallas/fuentes.js — Ajustes → «Listas y contenido»: de dónde sale lo que se ve.
   Tu lista principal, otras listas, los canales gratis, tus vídeos y tu Jellyfin.
   Cada una se puede apagar un rato o quitar. Los datos: datos/fuentes.js.
   ============================================================================= */

const ICONO_FUENTE = { url: "lista", archivo: "lista", gratis: "tv", cine: "peliculas", carpeta: "carpeta", jellyfin: "ordenador" };

function resumenFuentes() {
  const n = Fuentes.lista.filter(f => f.tipo !== "cine" && f.activa !== false).map(f => f.nombre);
  return esc([Catalogo.principal ? "Tu lista" : "", ...n].filter(Boolean).join(", ")) || "Añade listas, canales gratis, tus vídeos…";
}

function mostrarFuentes() {
  estado.seccion = "";
  const c = marco("Listas y contenido", true), P = Catalogo.principal, n = x => (x || 0).toLocaleString("es-ES");
  const cuando2 = t => t ? new Date(t).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const fila = f => `<div class="aj-fila fuente ${f.activa === false ? "apagada" : ""}">${icono(ICONO_FUENTE[f.tipo] || "lista")}<span class="txt"><b>${esc(f.nombre)}</b>
      <small>${[f.tipo === "gratis" ? Gratis.resumen() : `${n(f.entradas)} ${f.entradas === 1 ? "título" : "títulos"}`, f.fecha ? "al día " + cuando2(f.fecha) : ""].filter(Boolean).join(" · ")}</small></span>
      ${f.tipo === "gratis" ? `<button class="boton-icono" data-elegir-gratis title="Elegir países y zona">${icono("editar")}</button>` : ""}
      ${f.tipo === "cine" ? "" : `<button class="boton-icono" data-actualizar="${esc(f.id)}" title="Actualizar">${icono("recargar")}</button>`}
      <button class="interruptor-boton" data-alternar="${esc(f.id)}" title="${f.activa === false ? "Encender" : "Apagar"}"><span class="interruptor ${f.activa === false ? "" : "si"}"></span></button>
      <button class="boton-icono" data-quitar="${esc(f.id)}" title="Quitar">${icono("cerrar")}</button></div>`;
  const mas = (id, ic, titulo, texto) => `<button class="aj-fila" data-anadir="${id}">${icono(ic)}<span class="txt"><b>${titulo}</b><small>${texto}</small></span><span class="flecha-der">›</span></button>`;
  c.innerHTML = `<div class="ajustes fuentes">
    <section class="aj-grupo"><h2>Lo que tienes</h2><div class="aj-lista">
      <button class="aj-fila" data-principal>${icono("lista")}<span class="txt"><b>${P ? "Tu lista principal" : "Sin lista principal"}</b>
        <small>${P ? `${n(Lista.fuente?.entradas || P.items.length)} entradas · la que usa tu cuenta (conexión, caducidad…)` : "Pon aquí la de tu proveedor, si tienes una"}</small></span><span class="valor">${P ? "Cambiar" : "Añadir"}</span><span class="flecha-der">›</span></button>
      ${Fuentes.lista.map(fila).join("")}</div></section>
    <section class="aj-grupo"><h2>Añadir</h2><div class="aj-lista">
      ${EN_APP && !Fuentes.de("gratis") ? mas("gratis", "tv", "Canales gratis", "Los que las cadenas emiten en abierto, por países") : ""}
      ${EN_APP ? mas("url", "lista", "Otra lista, con su dirección", "M3U o M3U8. Se junta con lo que ya tienes") : ""}
      ${mas("archivo", "carpeta", "Otra lista, desde un archivo", "Un .m3u guardado en este aparato")}
      ${MisVideos.disponible() ? mas("carpeta", "peliculas", "Tus vídeos", `Una carpeta de ${ESTE_APARATO}, con sus series y películas ordenadas`) : ""}
      ${mas("jellyfin", "ordenador", "Tu servidor Jellyfin", "Se entra con un código, sin escribir la contraseña aquí")}
    </div><p class="nota-menu">Usa solo listas que tengas derecho a ver. La app no trae ni busca canales de pago.</p></section>
    <input type="file" id="archivo-fuente" accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,*/*" hidden></div>`;
  const otra = () => { if (location.hash === "#/fuentes") repintarSinMover(async () => mostrarFuentes()); };
  c.querySelector("[data-principal]").onclick = () => ir("#/lista");
  c.querySelectorAll("[data-alternar]").forEach(b => b.onclick = async () => { await Fuentes.alternar(b.dataset.alternar); otra(); });
  c.querySelectorAll("[data-quitar]").forEach(b => b.onclick = () => { const f = Fuentes.de(b.dataset.quitar);
    confirmar(`Quitar «${f.nombre}»`, f.tipo === "carpeta" ? "Tus vídeos siguen en su carpeta: solo dejan de salir aquí." : "Dejará de salir en la app. Puedes volver a añadirla cuando quieras.", "Quitar", async () => { await Fuentes.quitar(f.id); await cerrarDialogo(); otra(); }); });
  c.querySelectorAll("[data-actualizar]").forEach(b => b.onclick = async () => {
    const f = Fuentes.de(b.dataset.actualizar);
    if (f.tipo === "archivo") return $("#archivo-fuente").click();
    nota(`Actualizando «${f.nombre}»…`);
    try {
      if (f.tipo === "gratis") await Gratis.actualizar(); else if (f.tipo === "jellyfin") await Jellyfin.actualizar(f); else if (f.tipo === "carpeta") await MisVideos.actualizar(f);
      else await Fuentes.poner({ id: f.id, tipo: "url", nombre: f.nombre, url: f.url }, await Lista.leerDeUrl(f.url));
      nota(`«${f.nombre}» al día`);
    } catch (e) { nota(e.message); }
    otra();
  });
  c.querySelector("[data-elegir-gratis]")?.addEventListener("click", () => elegirGratis(otra));
  const anadir = {
    gratis: () => elegirGratis(otra),
    url: () => anadirUrl(otra),
    archivo: () => $("#archivo-fuente").click(),
    jellyfin: () => anadirJellyfin(otra),
    carpeta: async () => { try { const k = await MisVideos.anadir(); if (k) nota(`${k} vídeos añadidos`); } catch (e) { nota(e.message); } otra(); },
  };
  c.querySelectorAll("[data-anadir]").forEach(b => b.onclick = () => anadir[b.dataset.anadir]());
  $("#archivo-fuente").onchange = async e => {
    const a = e.target.files[0]; if (!a) return;
    nota(`Leyendo ${a.name}…`);
    try { const p = await Lista.procesar(a.stream()); await Fuentes.poner({ id: Fuentes.idDe(a.name), tipo: "archivo", nombre: a.name.replace(/\.m3u8?$/i, "") }, p); nota(`${n(p.items.length)} títulos añadidos`); }
    catch (err) { nota(err.message); }
    otra();
  };
  if (conTeclado()) restaurarFoco();
}
Eventos.escuchar("catalogo", () => { if (location.hash === "#/fuentes" && !$(".dialogo-capa")) repintarSinMover(async () => mostrarFuentes()); });

/** Otra lista por dirección, con su nombre. */
function anadirUrl(alAcabar) {
  abrirDialogo(`<h3>Otra lista</h3><p>Se junta con lo que ya tienes. Si lleva usuario y contraseña, se guardan cifrados.</p>
    <input class="dlg-texto" id="fu-nombre" placeholder="Nombre (p. ej. Pueblo)" autocomplete="off" maxlength="40">
    <input class="dlg-texto" id="fu-url" type="url" inputmode="url" placeholder="https://…" autocomplete="off"><p class="dlg-estado" id="fu-estado"></p>
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>Añadir</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      const boton = dlg.querySelector("[data-si]"), di = t => { dlg.querySelector("#fu-estado").textContent = t; };
      boton.onclick = async () => {
        const url = dlg.querySelector("#fu-url").value.trim(), nombre = dlg.querySelector("#fu-nombre").value.trim();
        if (!/^https?:\/\/\S+$/i.test(url)) return di("La dirección tiene que empezar por http:// o https://");
        if (Lista.fuente?.url && Cuenta.completar(Lista.fuente.url) === url) return di("Esa ya es tu lista principal");
        boton.disabled = true; di("Descargando…");
        try {
          const p = await Lista.leerDeUrl(url, k => di(`Leyendo… ${k.toLocaleString("es-ES")}`));
          let sitio = "Otra lista"; try { sitio = new URL(url).hostname; } catch (e) { /* sin nombre */ }
          await Fuentes.poner({ id: Fuentes.idDe(url), tipo: "url", nombre: nombre || sitio, url }, p);
          await cerrarDialogo(); nota(`${p.items.length.toLocaleString("es-ES")} títulos añadidos`); alAcabar();
        } catch (e) { di(e.message); boton.disabled = false; }
      };
      dlg.querySelector("#fu-url").onkeydown = e => { if (e.key === "Enter") boton.click(); };
    }, "#fu-nombre");
}

/** Canales gratis: países y, en España, la autonomía. */
function elegirGratis(alAcabar) {
  const o = Gratis.opciones, elegidos = new Set(o.paises);
  abrirDialogo(`<h3>Canales gratis</h3><p>Los que las propias cadenas emiten en abierto. Los que no funcionen desde aquí se esconden solos.</p>
    <div class="chips elegir-paises">${Gratis.PAISES.map(([k, t]) => `<button class="chip ${elegidos.has(k) ? "activo" : ""}" data-pais="${k}">${t}</button>`).join("")}</div>
    <label class="campo-zona">Autonómicas y locales de <select id="gr-zona"><option value="">ninguna</option><option value="*" ${o.zona === "*" ? "selected" : ""}>toda España</option>${Gratis.ZONAS.map(z => `<option ${z === o.zona ? "selected" : ""}>${z}</option>`).join("")}</select></label>
    <p class="dlg-estado" id="gr-estado"></p><p class="nota-menu">Direcciones recopiladas por los proyectos TDTChannels y Free‑TV.</p>
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>${Fuentes.de("gratis") ? "Guardar" : "Añadir"}</button></div>`,
    dlg => {
      dlg.querySelectorAll("[data-pais]").forEach(b => b.onclick = () => { const k = b.dataset.pais; if (elegidos.has(k)) elegidos.delete(k); else elegidos.add(k); b.classList.toggle("activo", elegidos.has(k)); });
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      const boton = dlg.querySelector("[data-si]"), di = t => { dlg.querySelector("#gr-estado").textContent = t; };
      boton.onclick = async () => {
        if (!elegidos.size) return di("Elige al menos un país");
        const antes = Gratis.opciones;
        boton.disabled = true; di("Descargando…");
        Gratis.opciones = { paises: [...elegidos], zona: dlg.querySelector("#gr-zona").value };
        try { const n = await Gratis.actualizar(); await cerrarDialogo(); nota(`${n} canales. Comprobando cuáles funcionan…`); alAcabar(); }
        catch (e) { Gratis.opciones = antes; di(e.message); boton.disabled = false; }
      };
    }, "[data-pais].activo");
}

/** Jellyfin: dirección → código → aceptarlo en el servidor. */
function anadirJellyfin(alAcabar) {
  abrirDialogo(`<h3>Tu servidor Jellyfin</h3><p>Escribe su dirección en tu red, por ejemplo <b>192.168.1.50</b>.</p>
    <input class="dlg-texto" id="jf-url" inputmode="url" placeholder="192.168.1.50:8096" autocomplete="off"><div class="dlg-estado" id="jf-estado"></div>
    <div class="dlg-botones"><button class="boton" data-no>Cancelar</button><button class="boton primario" data-si>Conectar</button></div>`,
    dlg => {
      const di = t => { dlg.querySelector("#jf-estado").innerHTML = t; }, boton = dlg.querySelector("[data-si]"), abierto = () => document.contains(dlg);
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      boton.onclick = async () => {
        const base = Jellyfin.direccion(dlg.querySelector("#jf-url").value);
        if (!base) return di("Escribe la dirección del servidor");
        boton.disabled = true; di("Conectando…");
        try {
          const s = await Jellyfin.empezar(base);
          di(`En Jellyfin, entra en tu perfil → <b>Conexión rápida</b> y escribe:<span class="jf-codigo">${esc(s.codigo)}</span>`);
          for (let i = 0; i < 100 && abierto(); i++) {
            await new Promise(ok => setTimeout(ok, 3000));
            if (!abierto()) return;
            const f = await Jellyfin.terminar(base, s);
            if (f) { await cerrarDialogo(); nota(`«${f.nombre}»: ${f.entradas} títulos`); return alAcabar(); }
          }
          di("El código ha caducado. Vuelve a intentarlo.");
        } catch (e) { di(esc(e.message)); }
        boton.disabled = false;
      };
      dlg.querySelector("#jf-url").onkeydown = e => { if (e.key === "Enter") boton.click(); };
    }, "#jf-url");
}

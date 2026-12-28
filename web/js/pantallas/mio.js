/* =============================================================================
   pantallas/mio.js — «Lo mío»: se llega con el avatar. Quién está viendo, los accesos
   (avisos, mando, listas, ajustes…) y lo suyo: a medias, favoritos y vistos hace poco.
   Las listas completas son sus pestañas: Favoritos, Vistos y Guardado.
   ============================================================================= */
function mostrarMio() {
  estado.seccion = "Mío";
  const c = marco("Lo mío"), P = Catalogo.porClave, seguir = aMedias(), f = Perfil.ficha || {}, n = (k, uno, varios) => `${k} ${k === 1 ? uno : varios}`;
  const fav = Perfil.fav.map(k => P.get(k)).filter(Boolean), rec = Perfil.rec.map(k => P.get(k)).filter(Boolean).slice(0, 30);
  const programas = ES_MOVIL ? Avisos.programas().length : 0, avisan = ES_MOVIL ? Deportes.favoritos().filter(avisaDe).length : 0, guardado = HAY_GUARDADO ? cuantosGuardados() : 0;
  const acceso = (id, ic, titulo, texto) => `<button class="acceso" data-ir="${id}">${icono(ic)}<span><b>${titulo}</b><small>${texto}</small></span></button>`;
  const filas = [{ titulo: "Seguir viendo", items: seguir }, { titulo: "Tus canales", items: fav.filter(i => i.d).map(i => vista(i)), ver: "#/s/Favoritos" },
    { titulo: "Tus películas y series", items: fav.filter(i => !i.d).map(i => vista(i)), ver: "#/s/Favoritos" },
    { titulo: "Vistos hace poco", items: rec.sort((a, b) => a.d - b.d).map(i => vista(i)), ver: "#/s/Vistos" }].filter(x => x.items.length);
  c.innerHTML = `<div class="mio-arriba"><div class="mio-cab"><button id="mio-avatar" title="Cambiar el avatar">${avatarHTML(f)}</button>
      <div><h2>${esc(f.nombre || "")}</h2><p>${[fav.length ? n(fav.length, "favorito", "favoritos") : "", seguir.length ? `${seguir.length} a medias` : ""].filter(Boolean).join(" y ") || "Aquí irá quedando lo tuyo"}</p>
        <button class="boton" id="cambiar">${icono("gente")}Cambiar de perfil</button></div></div>
    <div class="accesos">
      ${ES_MOVIL && Deportes.activo() ? acceso("#/avisos", "deportes", "Avisos de equipos", avisan ? `De ${n(avisan, "equipo", "equipos")}` : Nativo.avisosGol ? "Partidos, goles y resultados" : "Cuándo juegan") : ""}
      ${ES_MOVIL ? acceso("#/avisos/programas", "campana", "Avisos de programas", programas ? n(programas, "programa", "programas") : "Cuando echen lo que te gusta") : ""}
      ${HAY_GUARDADO ? acceso("#/s/Guardado", "bajar", "Guardado", guardado ? n(guardado, "vídeo para ver sin internet", "vídeos para ver sin internet") : Grabaciones.disponible() ? "Grabaciones y descargas" : "Películas y capítulos descargados") : ""}
      ${HAY_MANDO ? acceso("#/mando", "mando", "Mando", "Maneja la tele o el ordenador") : ""}
      ${acceso("#/fuentes", "lista", "Listas y contenido", resumenFuentes())}
      ${acceso("#/ajustes", "ajustes", "Ajustes", "Reproducción, deportes y aspecto")}
      ${EN_APP && !EN_ESCRITORIO && !EN_IPHONE ? acceso("salir", "cerrar", "Salir de la app", "") : ""}</div></div>
    ${filas.map(filaHTML).join("")}`;
  c.querySelector(".accesos").style.setProperty("--n", c.querySelectorAll(".acceso").length);
  activarFilas(c, filas);
  c.querySelectorAll("[data-ir]").forEach(b => b.onclick = () => b.dataset.ir === "salir" ? Nativo.salir() : ir(b.dataset.ir));
  $("#cambiar").onclick = elegirOtroPerfil;
  $("#mio-avatar").onclick = () => Perfil.ficha && elegirAvatar(Perfil.ficha, () => { pintarAvatarCabecera(); mostrarMio(); });
  flechasEnFilas(c);
  if (conTeclado()) restaurarFoco();
}

/* =============================================================================
   pantallas/bienvenida.js — La primera vez que se abre la app: primero se elige lo tuyo (el idioma,
   los géneros, los deportes y los equipos; las piezas de gustos.js) y luego se explica en pocas palabras qué hay y cómo
   se usa. Cada paso cuenta solo lo que tiene este aparato.
   En el móvil los pasos están uno al lado de otro y se pasan con el dedo; con el mando, con los botones.
   Se puede saltar, y volver a ver en Ajustes → «Cómo funciona la app».
   ============================================================================= */
const Bienvenida = {
  /** [icono, título, texto, puntos] o, si se elige algo, [icono, título, texto, null, pieza]. */
  pasos() {
    const vod = Catalogo.items.some(i => i.t === "Películas" || i.t === "Series"), dos = ["Películas", "Series"].some(t => { const n = Catalogo.idiomas(t); return n.Castellano >= 10 && n.Latino >= 10; });
    const tele = ES_TELE, pc = EN_ESCRITORIO, movil = ES_MOVIL && !pc, graba = Grabaciones.disponible(), goles = ES_MOVIL && !!Nativo.avisosGol;
    const k = t => `<kbd>${t}</kbd>`;
    return [
      ["tv", "Esto es Telón", `Canales, deportes, películas y series, cada cosa en su sitio: tu lista, los canales gratis o las dos cosas.`, [
        "Cada persona de casa tiene su perfil. En tu avatar está <b>Lo mío</b>: favoritos, avisos y ajustes.",
        Lateral.puede() ? (tele ? `El <b>menú</b> está escondido a la izquierda: sale con ${k("◀")}.` : `El <b>menú</b> está escondido a la izquierda: sale al llevar allí el ratón o al pulsar la T.`) : "En <b>Inicio</b> sale lo que dejaste a medias, lo que echan ahora y los partidos de hoy.",
        "En <b>Buscar</b> encuentras cualquier cosa, aunque la escribas con alguna falta."]],
      vod ? ["peliculas", claveTmdb() ? "Con carátulas y todo" : "Ponle carátulas", "Tu lista trae poco más que los nombres. Lo demás viene de <b>TMDB</b>, una base de datos de cine gratuita: solo hay que pedirle una clave.", null, "tmdb"] : null,
      dos ? ["voz", "¿En qué idioma lo ves?", "Las películas y series saldrán en el tuyo, sin tener que filtrar. Lo que esté en los dos lo cambias en su ficha.", null, "idioma"] : null,
      vod ? ["av_corazon", "¿Qué te gusta ver?", "Elige los géneros que quieras y te recomendaré qué ver.", null, "generos"] : null,
      Deportes.activo() ? ["deportes", "¿Qué deportes sigues?", "Los que elijas saldrán los primeros. Los demás se quedan recogidos debajo, sin quitar sitio.", null, "deportes"] : null,
      Deportes.activo() ? ["estrella", "¿De qué equipos eres?", "Sus partidos saldrán los primeros" + (movil || pc ? ", y podrás pedir que te avise de ellos." : "."), null, "equipos"] : null,
      ["play", "Ver un canal", "Entra en Directo y elige un canal. Mientras lo ves:", [
        tele ? `${k("▲")} ${k("▼")} cambian de canal y los números van directos a uno.` : pc ? `${k("▲")} ${k("▼")} cambian de canal, ${k("Espacio")} para y ${k("F")} pone la pantalla completa.` : "Desliza hacia arriba o hacia abajo para cambiar de canal.",
        tele ? `${k("◀")} ${k("▶")} retroceden y avanzan, también en directo.` : pc ? `${k("◀")} ${k("▶")} retroceden y avanzan, también en directo. Con ${k("H")} ves todas las teclas.` : EN_IPHONE ? "Pellizca la imagen para que llene la pantalla. Toca dos veces a un lado para retroceder o avanzar 10 segundos, también en directo." : "Toca dos veces a un lado para retroceder o avanzar 10 segundos, también en directo.",
        tele ? `Mantén ${k("OK")} para elegir audio, subtítulos e imagen.` : pc ? `${k("A")} cambia el audio y ${k("S")} los subtítulos.` : "Con el botón de ajustes eliges audio, subtítulos e imagen."]],
      ["peliculas", "Películas y series", "Al tocar una se abre su ficha, con la sinopsis, el reparto y el tráiler.", [
        "Se guarda por dónde vas: sigue en cualquier momento desde Inicio.",
        "Lo que está en castellano y en latino sale una vez, en tu idioma: dentro de su ficha lo cambias.",
        `${tele ? `Mantén ${k("OK")}` : pc ? "Clic derecho" : "Deja el dedo puesto"} sobre una peli, una serie o un canal para guardarlo en <b>Lo mío</b> y mucho más.`]],
      ["lista", "La guía", "Está en <b>Directo → Guía</b>: qué echan ahora y después en cada canal.", [
        "Elige la hora para ver qué habrá más tarde.",
        "Toca el nombre de un canal para ver toda su programación.",
        movil || pc ? `Toca un programa que aún no ha empezado para que te <b>avise</b>${graba ? " o para <b>grabarlo</b>" : ""}.` : "Busca un programa o un equipo y verás a qué hora y dónde lo echan."]],
      movil || pc ? ["bajar", "Guardado", `En <b>Lo mío → Guardado</b>, lo que tienes en ${ESTE_APARATO} para verlo sin internet.`, [
        graba ? "Las <b>grabaciones</b> de programas de la guía." : "",
        "Las <b>películas y capítulos</b> que descargues desde su ficha.",
        graba ? "Mientras se graba no se puede ver otro canal con tu cuenta: la app te avisa antes." : "Siguen bajando aunque cierres la app. Mientras ves algo de tu lista, esperan."]] : null,
      ["deportes", "Deportes", "Partidos de hoy, clasificaciones y todo sobre tus equipos.", [
        "Primero, los deportes que sigues; los de los demás se despliegan debajo. En <b>Elegir deportes</b> los cambias cuando quieras, y eliges masculino, femenino o los dos.",
        "En cada partido ves cómo va, los goles, las estadísticas y las alineaciones, y en qué canal lo echan.",
        movil || pc ? "Con la <b>campana</b> de cada equipo te aviso antes de sus partidos" + (goles ? " y, si quieres, de los goles." : ".") : "",
        "¿Prefieres no ver resultados? En <b>Ajustes → Deportes</b> se ocultan todos."]],
      ["perfil", "En todos tus aparatos", "Si tienes la app en la tele, el móvil y el ordenador, van a la par.", [
        "En la misma Wi‑Fi, favoritos y capítulos vistos se <b>sincronizan solos</b>.",
        tele ? "Desde el móvil puedes mandar un vídeo a esta tele o usarlo de mando." : "Con el botón <b>Transmitir</b> (arriba) eliges dónde verlo: aquí o en la tele." + (movil ? " Y puedes usar el móvil de <b>mando</b>." : ""),
        "Arriba a la derecha ves si tu conexión está <b>libre</b> o quién la está usando."]],
      ["ajustes", "Ya está", "En <b>Ajustes</b> cambias tus gustos, los subtítulos y lo demás.", [
        "Este repaso lo tienes siempre en <b>Ajustes → Cómo funciona la app</b>.",
        claveTmdb() || !vod ? "" : "La clave de TMDB, para ver carátulas y sinopsis, también se pone allí.",
        "En <b>Ajustes → Listas y contenido</b> añades más listas, canales gratis, tus vídeos o tu Jellyfin.",
        "Los ajustes técnicos están en «Mostrar opciones de desarrollador»."]],
    ].filter(Boolean);
  },

  /** La primera vez que se llega a Inicio en este aparato. */
  siToca() {
    if (localStorage.getItem("bienvenida") || !enPortada() || $(".dialogo-capa") || reproductorAbierto()) return;
    this.abrir();
  },

  abrir(n = 0) {
    const pasos = this.pasos(), dedo = !conTeclado() && !ES_TELE;                                    // con el dedo (o el ratón), una tira que se arrastra; con el mando, de uno en uno
    abrirDialogo(`<div class="bv-pista">${pasos.map(([ic, titulo, texto, puntos, pieza], i) => `<section class="bv-hoja ${pieza ? "elige" : ""}" data-n="${i}"><div class="bv-icono">${icono(ic)}</div><h3>${titulo}</h3><p>${texto}</p>
        ${pieza ? `<div class="bv-pieza">${PIEZAS[pieza].html()}</div>` : `<ul class="bv-puntos">${puntos.filter(Boolean).map(t => `<li>${t}</li>`).join("")}</ul>`}</section>`).join("")}</div>
      <div class="bv-pie"><div class="bv-paso">${pasos.map(() => `<i></i>`).join("")}</div>
      <div class="dlg-botones"><button class="boton" data-antes></button><button class="boton primario" data-sigue></button></div></div>`,
      dlg => {
        const pista = dlg.querySelector(".bv-pista"), hojas = [...pista.children], sigue = dlg.querySelector("[data-sigue]"), antes = dlg.querySelector("[data-antes]");
        hojas.forEach((h, i) => { if (pasos[i][4]) PIEZAS[pasos[i][4]].activar(h.querySelector(".bv-pieza")); });
        const poner = (k, mover = true) => {
          n = Math.max(0, Math.min(pasos.length - 1, k));
          hojas.forEach((h, i) => { if (!dedo) h.hidden = i !== n; });
          dlg.querySelectorAll(".bv-paso i").forEach((x, i) => x.classList.toggle("activo", i === n)); dlg.querySelector(".bv-paso").setAttribute("aria-label", `Paso ${n + 1} de ${pasos.length}`);
          sigue.textContent = n === pasos.length - 1 ? "Empezar" : "Siguiente"; antes.textContent = n ? "Atrás" : "Saltar"; antes.toggleAttribute("data-saltar", !n);
          if (dedo && mover) pista.scrollTo({ left: hojas[n].offsetLeft - hojas[0].offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        };
        sigue.onclick = () => n === pasos.length - 1 ? cerrarDialogo() : poner(n + 1);
        antes.onclick = () => n ? poner(n - 1) : cerrarDialogo();
        let t; if (dedo) pista.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(() => { const k = Math.round(pista.scrollLeft / Math.max(1, pista.clientWidth)); if (k !== n) poner(k, false); }, 60); }, { passive: true });
        dlg.parentElement.alCerrar = () => {                       // también si se cierra tocando fuera o con Atrás
          localStorage.setItem("bienvenida", "1"); localStorage.setItem("tmdbAviso", "1");       // (la clave ya se ha explicado aquí)
          if (["Inicio", "Cine", "Deportes"].includes(estado.seccion)) setTimeout(() => { if (!$(".dialogo-capa")) repintarSinMover().then(() => conTeclado() && restaurarFoco()); }, 80);        // lo elegido, ya
        };
        poner(n, false);
        if (dedo && n) requestAnimationFrame(() => { pista.scrollLeft = hojas[n].offsetLeft - hojas[0].offsetLeft; });
      }, "[data-sigue]", "bienvenida");
  },
};

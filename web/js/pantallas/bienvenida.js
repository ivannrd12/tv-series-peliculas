/* =============================================================================
   pantallas/bienvenida.js — La primera vez que se abre la app: unas ventanitas que
   explican qué hay y cómo se usa. Se puede saltar, y volver a ver en
   Ajustes → «Cómo funciona la app». Cada paso cuenta solo lo que tiene este aparato.
   ============================================================================= */
const Bienvenida = {
  pasos() {
    const tele = ES_TELE, pc = EN_ESCRITORIO, movil = ES_MOVIL && !pc, graba = Grabaciones.disponible(), goles = ES_MOVIL && !!Nativo.avisosGol;
    const k = t => `<kbd>${t}</kbd>`;
    return [
      ["tv", "Esto es Telón", `Canales, deportes, películas y series, cada cosa en su sitio: tu lista, los canales gratis o las dos cosas.`, [
        "Cada persona de casa tiene su perfil. En tu avatar está <b>Lo mío</b>: favoritos, avisos y ajustes.",
        Lateral.puede() ? (tele ? `El <b>menú</b> está escondido a la izquierda: sale con ${k("◀")}.` : `El <b>menú</b> está escondido a la izquierda: sale al llevar allí el ratón o al pulsar la T.`) : "En <b>Inicio</b> sale lo que dejaste a medias, lo que echan ahora y los partidos de hoy.",
        "En <b>Buscar</b> encuentras cualquier cosa, aunque la escribas con alguna falta."]],
      ["play", "Ver un canal", "Entra en Directo y elige un canal. Mientras lo ves:", [
        tele ? `${k("▲")} ${k("▼")} cambian de canal y los números van directos a uno.` : pc ? `${k("▲")} ${k("▼")} cambian de canal, ${k("Espacio")} para y ${k("F")} pone la pantalla completa.` : "Desliza hacia arriba o hacia abajo para cambiar de canal.",
        tele ? `${k("◀")} ${k("▶")} retroceden y avanzan, también en directo.` : pc ? `${k("◀")} ${k("▶")} retroceden y avanzan, también en directo. Con ${k("H")} ves todas las teclas.` : EN_IPHONE ? "Pellizca la imagen para que llene la pantalla. En una peli, toca dos veces a un lado para retroceder o avanzar 10 segundos." : "Toca dos veces a un lado para retroceder o avanzar 10 segundos, también en directo.",
        tele ? `Mantén ${k("OK")} para elegir audio, subtítulos e imagen.` : pc ? `${k("A")} cambia el audio y ${k("S")} los subtítulos.` : "Con el botón de ajustes eliges audio, subtítulos e imagen."]],
      ["peliculas", "Películas y series", "Al tocar una se abre su ficha, con la sinopsis, el reparto y el tráiler.", [
        "Se guarda por dónde vas: sigue en cualquier momento desde Inicio.",
        "Filtra por idioma o género y ordena por fecha, nota o nombre.",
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
        "Añade <b>tus equipos</b> desde la propia sección. Las competiciones que sigues, en <b>Ajustes → Deportes</b>.",
        "Toca un partido para ver qué se juegan, cómo llegan y en qué canal lo echan.",
        movil || pc ? "Con la <b>campana</b> de cada equipo te aviso antes de sus partidos" + (goles ? " y, si quieres, de los goles." : ".") : "",
        "Nunca se enseña el resultado sin que lo pidas."]],
      ["perfil", "En todos tus aparatos", "Si tienes la app en la tele, el móvil y el ordenador, van a la par.", [
        "En la misma Wi‑Fi, favoritos y capítulos vistos se <b>sincronizan solos</b>.",
        tele ? "Desde el móvil puedes mandar un vídeo a esta tele o usarlo de mando." : "Con el botón de la tele (arriba) eliges <b>dónde verlo</b>: aquí o en la tele." + (movil ? " Y puedes usar el móvil de <b>mando</b>." : ""),
        "Arriba a la derecha ves si tu conexión está <b>libre</b> o quién la está usando."]],
      ["ajustes", "Ya está", "En <b>Ajustes</b> cambias el idioma, los subtítulos y lo demás.", [
        "Este repaso lo tienes siempre en <b>Ajustes → Cómo funciona la app</b>.",
        claveTmdb() ? "" : "Para ver carátulas y sinopsis, pon tu clave gratuita de TMDB en Ajustes.",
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
    const pasos = this.pasos(), [ic, titulo, texto, puntos] = pasos[n], ultimo = n === pasos.length - 1;
    abrirDialogo(`<div class="bv-icono">${icono(ic)}</div><h3>${titulo}</h3><p>${texto}</p>
      <ul class="bv-puntos">${puntos.filter(Boolean).map(t => `<li>${t}</li>`).join("")}</ul>
      <div class="bv-paso" aria-label="Paso ${n + 1} de ${pasos.length}">${pasos.map((_, i) => `<i class="${i === n ? "activo" : ""}"></i>`).join("")}</div>
      <div class="dlg-botones">${n ? `<button class="boton" data-antes>Atrás</button>` : `<button class="boton" data-saltar>Saltar</button>`}
        <button class="boton primario" data-sigue>${ultimo ? "Empezar" : "Siguiente"}</button></div>`,
      dlg => {
        const visto = () => localStorage.setItem("bienvenida", "1");
        dlg.parentElement.alCerrar = visto;                        // también si se cierra tocando fuera o con Atrás
        dlg.querySelector("[data-sigue]").onclick = () => ultimo ? cerrarDialogo() : this.abrir(n + 1);
        const antes = dlg.querySelector("[data-antes]"), saltar = dlg.querySelector("[data-saltar]");
        if (antes) antes.onclick = () => this.abrir(n - 1);
        if (saltar) saltar.onclick = () => cerrarDialogo();
      }, "[data-sigue]", "bienvenida");
  },
};

/* =============================================================================
   pantallas/destacado.js — La cartelera: lo grande de arriba en Inicio, Cine y series y Deportes.

   Qué sale en Inicio, por orden: el partido de tu equipo (hoy o mañana), lo que dejaste a
   medias, lo que echan ahora y algo nuevo de tu lista. Ocupa la pantalla de borde a borde:
     peli o serie   su imagen de TMDB a todo tamaño (en el móvil, el cartel sin letras) y su título dibujado
     partido        el campo partido en dos con los colores y los escudos
     canal          el color de la cadena, con la foto del programa
   Móvil y ordenador: pasa solo cada pocos segundos; antes, con el dedo, las flechas de los lados o los puntos.
   Con el mando o el teclado: ▶ en su último botón, la siguiente; ◀ en el primero, la anterior.
   Tele: se queda arriba y enseña lo que tengas seleccionado, pero solo cuando te paras un
   momento: así moverse por las filas va igual de rápido que siempre.
   ============================================================================= */

const Destacado = {
  lista: [], i: 0, reloj: 0, CADA: 9000,

  // --- De cada cosa, lo que se enseña -----------------------------------------------------
  dePartido(p) {
    const m = p.m, enJuego = p.ini <= Date.now() / 1000, donde = p.canales[0]?.n;
    return { clave: "partido:" + m.id, tipo: "partido", vivo: enJuego, m, titulo: `${m.local.n} – ${m.visit.n}`, hora: hora(p.ini),
      meta: [enJuego ? "" : `${cuando(p.ini, p.ini + 1).split(" ")[0]} a las ${hora(p.ini)}`, donde ? `en ${donde}` : ""].filter(Boolean).join(" "), texto: [...new Set([p.competicion, p.fase].filter(Boolean))].join(", "),
      botones: [enJuego && p.canales.length ? ["play", "Ver el partido", () => reproducir(p.canales[0].c, 0, p.canales.map(x => x.c))] : null, ["ficha", enJuego ? "Ficha" : "Ver la ficha", () => ir("#/partido/" + m.id)]].filter(Boolean) };
  },
  /** Una tarjeta (lo que devuelve vista()): canal, peli, serie o capítulo a medias. */
  deVista(v) {
    const ep = Catalogo.episodios.get(v.c), it = ep?.serie || Catalogo.porClave.get(v.c) || v, enc = encodeURIComponent;
    if (it.d) {
      const p = Catalogo.programa(it.c), [, s] = Catalogo.ahora(it.c), b = Catalogo.epg.base;
      return { clave: v.c, tipo: "canal", vivo: true, titulo: p ? p.t : it.n, meta: p ? `${it.n}, hasta las ${hora(p.fin)}` : it.cat || "", foto: p?.foto || "",
        texto: p?.texto || (s ? `Después, a las ${hora(b + s[0] * 60)}: ${tituloPrograma(s[2])}` : ""), logo: Catalogo.logo(it), nombre: it.n, color: colorCanal({ l: Catalogo.logo(it), n: it.n }), p: p?.va || 0,
        botones: [["play", "Ver ahora", () => reproducir(it.c, 0, canalesAhora().map(x => x.c))], Catalogo.epg.canales[it.c] && ["guia", "Programación", () => ir("#/guia/" + enc(it.c))]].filter(Boolean) };
    }
    const serie = it.t === "Series", ficha = () => ir("#/ficha/" + enc(it.c)), x = Detalle.sabido(it) || {}, nota = it.r ? "★ " + String(it.r).replace(".", ",") : "";
    const queda = v.falta > 60 ? `Quedan ${minutos(v.falta / 60)}` : "";
    return { clave: v.c, tipo: "titulo", it, titulo: it.n, nota: v.p ? "" : nota,
      meta: v.p ? [queda, ep ? `de ${capituloCorto(ep.ep.t)}` : ""].filter(Boolean).join(" ") : [v.nov, it.a, x.duracion || (serie ? it.temps?.length && `${it.temps.length} ${it.temps.length === 1 ? "temporada" : "temporadas"}` : ""), it.gen?.slice(0, 3).join(", ")].filter(Boolean).join("   "),
      texto: it.sin || "", img: x.fondo || "", limpia: x.limpia || "", dibujado: x.logo || "", poster: it.l, p: v.p,
      botones: [v.p || !serie ? ["play", v.p ? "Seguir" : "Ver", () => reproducir(v.c, -1)] : ["play", "Ver episodios", ficha], v.p || !serie ? ["ficha", "Ficha", ficha] : null].filter(Boolean) };
  },
  elegir({ partidos = [], seguir = [], ahora = [], nuevo = [] }) {
    const suyo = partidos.find(p => p.m?.fav && !p.m.raro);
    const manana = !suyo && Deportes.activo() ? this.deManana() : null;
    return [suyo && this.dePartido(suyo), manana && this.dePartido(manana), ...seguir.slice(0, 2).map(v => this.deVista(v)), ...ahora.slice(0, seguir.length ? 1 : 2).map(v => this.deVista(v)), ...nuevo.slice(0, 2).map(v => this.deVista(v))].filter(Boolean).slice(0, 5);
  },
  /** El siguiente partido de tus equipos, si es hoy o mañana. */
  deManana() {
    const limite = new Date(); limite.setHours(47, 59, 0, 0);
    const f = Deportes.partidos.filter(m => !m.raro && !m.sinHora && m.ini > Date.now() / 1000 && m.ini < limite / 1000 && (Deportes.esFavorito(m.local.id, m.deporte) || Deportes.esFavorito(m.visit.id, m.deporte))).sort((a, b) => a.ini - b.ini)[0];
    return f ? { ini: f.ini, m: { ...f, fav: true }, competicion: f.comp || "", canales: Deportes.canalesDe(f.id) } : null;
  },

  // --- Pintar -----------------------------------------------------------------------------
  /** Móvil en vertical: carteles; lo demás, apaisado. */
  vertical: () => innerHeight > innerWidth && !modoTele(),
  bloque: d => d.tipo === "canal" || d.tipo === "partido" ? "bloque" : "",      // de color liso: la sombra para leer encima es otra
  fondo(d) {
    if (d.tipo === "partido") return `<div class="d-fondo partido-d" style="${coloresDuelo(d.m)}">${Img.html(logoEquipo(d.m.local), "e1")}${Img.html(logoEquipo(d.m.visit), "e2")}<b class="d-hora" ${d.m.id && !d.m.propio && !d.m.raro ? `data-marcador="${d.m.id}" data-forma="grande"` : ""}>${d.vivo ? "VS" : d.hora}</b></div>`;
    if (d.tipo === "canal") return `<div class="d-fondo canal-d" style="--c:${d.color}">${Img.logo(d.logo, d.foto ? "logo-d" : "logo-d solo")}${Img.html(d.foto, "foto-d")}</div>`;
    const [ancha, otra] = this.grandes(d);
    if (ancha) return `<div class="d-fondo">${Img.html(ancha, "llena", otra ? `data-otra-src="${esc(otra)}"` : "")}</div>`;
    const [cartel, menor] = this.vertical() ? Img.alto(d.poster) : [Img.tmdb(d.poster, "w780")];
    return `<div class="d-fondo poster-d" style="--c:${Color.tono(Color.sabido(d.poster), .2) || Color.deNombre(d.titulo)}">${Img.html(cartel, "suelto", menor && menor !== cartel ? `data-otra-src="${esc(menor)}"` : "")}</div>`;
  },
  /** La imagen a sangre: solo si es de esa forma (de pie, el cartel sin letras; apaisada, el fondo). Una de lado estirada de pie se ve borrosa. */
  grandes(d) {
    return this.vertical() ? d.limpia ? Img.alto(d.limpia) : [] : d.img ? [Img.fondo(d.img), Img.tmdb(d.img, "w1280")] : [];
  },
  texto(d) {
    const dibujado = d.dibujado ? `<img class="d-dibujado" src="${esc(Img.tmdb(d.dibujado, "w500"))}" alt="${esc(d.titulo)}" onerror="this.nextElementSibling.classList.remove('leido');this.remove()">` : "";
    return `${d.vivo ? `<span class="directo">En directo</span>` : ""}${dibujado}<h2 class="${dibujado ? "leido" : ""} l${d.titulo.length < 18 ? 1 : d.titulo.length < 34 ? 2 : 3} ${d.titulo.length > 25 ? "largo" : ""}">${esc(d.titulo).replace(" – ", "&nbsp;– ")}</h2>
      ${d.meta || d.nota ? `<p class="d-meta">${d.nota ? `<b class="dorado">${d.nota}</b>` : ""}${esc(d.meta)}</p>` : ""}${d.p ? `<div class="d-barra"><i style="transform:scaleX(${d.p.toFixed(3)})"></i></div>` : ""}
      ${d.texto ? `<p class="d-texto">${esc(d.texto)}</p>` : ""}
      <div class="botones">${d.botones.map(([ic, t], i) => `<button class="boton ${i ? "" : "principal"}" data-boton="${i}">${icono(ic)}${esc(t)}</button>`).join("")}</div>`;
  },
  html(lista) {
    this.lista = lista; this.i = 0;
    if (!lista.length) return "";
    return `<section class="destacado" id="destacado"><div class="d-fondos ${this.bloque(lista[0])}">${this.fondo(lista[0])}</div><div class="d-datos de-${lista[0].tipo}">${this.texto(lista[0])}</div>
      ${lista.length > 1 ? `<div class="d-puntos">${lista.map((d, i) => `<button data-punto="${i}" class="${i ? "" : "activo"}" title="${esc(d.titulo)}"><i></i></button>`).join("")}</div>
        ${ES_MOVIL || ES_TELE ? "" : `<button class="d-flecha izq" data-pasa="-1" aria-label="Anterior">${icono("flecha_izq")}</button><button class="d-flecha der" data-pasa="1" aria-label="Siguiente">${icono("flecha_der")}</button>`}` : ""}</section>`;
  },

  /** Cambia lo que enseña, con un fundido (solo opacidad: no cuesta nada ni en la caja más lenta). */
  mostrar(d, punto = -1) {
    const s = $("#destacado");
    if (!s || !d || s.dataset.clave === d.clave) return;
    s.dataset.clave = d.clave; this.actual = d;
    this.poner(s, this.fondo(d)); s.querySelector(".d-fondos").className = "d-fondos " + this.bloque(d);
    const datos = s.querySelector(".d-datos");
    datos.innerHTML = this.texto(d); datos.className = "d-datos cambia de-" + d.tipo; this.botones(datos, d);
    setTimeout(() => datos.classList.remove("cambia"), 420);
    if (punto >= 0) { this.i = punto; s.querySelectorAll("[data-punto]").forEach((b, i) => b.classList.toggle("activo", i === punto)); }
    this.completar(d);
  },
  poner(s, html) {
    const caja = s.querySelector(".d-fondos");
    caja.insertAdjacentHTML("beforeend", html);
    const nuevo = caja.lastElementChild;
    nuevo.classList.add("entra"); Marcadores.pintar(nuevo);
    setTimeout(() => { while (caja.children.length > 1 && caja.firstElementChild !== nuevo && document.contains(nuevo)) caja.firstElementChild.remove(); }, 560);
  },
  /** La imagen ancha y el título dibujado de una peli o serie, si TMDB los tiene: llegan después y se funden. */
  completar(d) {
    if (d.tipo !== "titulo" || d.completo || !Detalle.puede(d.it) || Detalle.sabido(d.it)) return;
    d.completo = true;
    Detalle.de(d.it).then(async x => {
      if (!x) return;
      d.img = x.fondo; d.limpia = x.limpia; d.dibujado = x.logo;
      const [src] = await Promise.all([Img.traer(...this.grandes(d)), x.logo && Img.traer(Img.tmdb(x.logo, "w500"))]);        // (bajadas antes de quitar lo que hay)
      const s = $("#destacado");
      if (!s || s.dataset.clave !== d.clave) return;
      if (src) this.poner(s, `<div class="d-fondo">${Img.html(src, "llena")}</div>`);
      if (x.logo && !s.querySelector(".d-dibujado")) { const f = document.activeElement?.dataset?.boton, datos = s.querySelector(".d-datos"), dentro = datos.contains(document.activeElement);
        datos.innerHTML = this.texto(d); this.botones(datos, d); if (dentro && f) datos.querySelector(`[data-boton="${f}"]`)?.focus({ preventScroll: true }); }
    }).catch(() => {});
  },
  botones(datos, d) { datos.querySelectorAll("[data-boton]").forEach(b => b.onclick = () => d.botones[+b.dataset.boton][2]()); },
  pasar(n) { const l = this.lista, k = (this.i + n + l.length) % l.length; this.mostrar(l[k], k); this.empezarReloj(); },
  /** ▶ desde su último botón: la siguiente (de la última se vuelve a la primera) y el foco sigue en ella. ◀ no la pasa: siempre lleva al menú. */
  conFlechas() {
    const s = $("#destacado"), fuera = this.lista[this.i]?.clave !== s?.dataset.clave;      // (en la tele puede estar enseñando otra cosa: lo elegido abajo)
    if (!s || (this.lista.length < 2 && !fuera)) return;
    if (fuera) { this.i = 0; this.mostrar(this.lista[0], 0); } else this.pasar(1);
    s.querySelector("[data-boton]")?.focus({ preventScroll: true });
  },
  /** Pasa solo, si se está mirando: arriba del todo, sin nada encima y sin el ratón en él. */
  empezarReloj() {
    clearInterval(this.turno);
    if (modoTele() || this.lista.length < 2) return;
    this.turno = setInterval(() => {
      const s = $("#destacado");
      if (!s) return clearInterval(this.turno);
      if (document.hidden || $(".dialogo-capa") || reproductorAbierto() || conTeclado() || $("#contenido").scrollTop > 160 || s.matches(":hover")) return;
      this.pasar(1);
    }, this.CADA);
  },

  activar(c, lista, vistas = []) {
    const s = c.querySelector("#destacado");
    if (!s) return;
    s.dataset.clave = lista[0].clave; this.actual = lista[0];
    this.botones(s, lista[0]); this.completar(lista[0]);
    s.querySelectorAll("[data-punto]").forEach(b => b.onclick = () => { this.mostrar(lista[+b.dataset.punto], +b.dataset.punto); this.empezarReloj(); });
    this.empezarReloj();
    s.querySelectorAll("[data-pasa]").forEach(b => b.onclick = () => this.pasar(+b.dataset.pasa));
    // Móvil: deslizar a los lados (el texto sigue al dedo, para que se note que se puede)
    let x = null, y = 0, lado = false;
    const datos = s.querySelector(".d-datos"), mover = dx => { datos.style.transform = dx ? `translateX(${dx * .4}px)` : ""; datos.style.opacity = dx ? Math.max(.25, 1 - Math.abs(dx) / 260) : ""; };
    s.addEventListener("touchstart", e => { x = lista.length > 1 && e.touches.length === 1 ? e.touches[0].clientX : null; y = e.touches[0].clientY; lado = false; }, { passive: true });
    s.addEventListener("touchmove", e => {
      if (x === null) return;
      const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
      if (!lado && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { x = null; return; }        // está bajando por la página
      if (lado || Math.abs(dx) > 8) { lado = true; clearInterval(this.turno); mover(dx); }
    }, { passive: true });
    const soltar = e => {
      if (x === null) return;
      const dx = e.changedTouches[0].clientX - x; x = null; mover(0);
      if (lado && Math.abs(dx) > 45) this.pasar(dx < 0 ? 1 : -1); else this.empezarReloj();
    };
    s.addEventListener("touchend", soltar, { passive: true }); s.addEventListener("touchcancel", soltar, { passive: true });
    // Tele (o flechas): lo que se selecciona, al pararse un momento en ello
    if (!modoTele() || estado.seccion === "Deportes") return;           // (en Deportes las tarjetas ya lo dicen todo: la cartelera se va al bajar y cabe más)
    const porClave = new Map(vistas.map(v => [v.c, v]));
    c.addEventListener("focusin", e => {
      clearTimeout(this.reloj);
      const b = e.target.closest(".tarjeta, .partido");
      if (!b) return;
      this.reloj = setTimeout(() => {
        if (document.activeElement !== b || !document.contains(b)) return;
        const v = porClave.get(b.dataset.clave);
        if (b.partido?.m) this.mostrar(this.dePartido(b.partido)); else if (v) this.mostrar(this.deVista(v));
      }, 380);
    });
  },
};

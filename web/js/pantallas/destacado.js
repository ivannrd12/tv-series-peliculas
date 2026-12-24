/* =============================================================================
   pantallas/destacado.js — Lo grande de arriba en Inicio y en Cine y series.

   Qué sale, por orden: el partido de tu equipo (hoy o mañana), lo que dejaste a medias y lo
   que echan ahora. Se pasa de uno a otro con los puntos o deslizando.
     móvil       tarjeta con la imagen y el botón
     ordenador   a la izquierda, con la lista «Ahora» al lado
     tele        ocupa la parte de arriba y enseña lo que tengas seleccionado, pero solo cuando
                 te paras un momento: así moverse por las filas va igual de rápido que siempre
   La imagen de fondo de pelis y series viene de TMDB (Detalle); sin ella, su carátula.
   ============================================================================= */

const Destacado = {
  lista: [], i: 0, reloj: 0,

  // --- De cada cosa, lo que se enseña -----------------------------------------------------
  dePartido(p) {
    const m = p.m, enJuego = p.ini <= Date.now() / 1000;
    return { clave: "partido:" + m.id, tipo: "partido", sobre: `${enJuego ? "En directo" : cuando(p.ini, p.ini + 1)} · ${m.fav ? "Tu equipo" : p.competicion || ""}`, vivo: enJuego,
      titulo: `${m.local.n} – ${m.visit.n}`, meta: [p.competicion, p.canales[0]?.n].filter(Boolean).join(" · "), escudos: [logoEquipo(m.local), logoEquipo(m.visit)], colores: (a => [a, colorEquipo(m.visit.co, m.visit.co2, a)])(colorEquipo(m.local.co, m.local.co2)),
      botones: [enJuego && p.canales.length ? ["play", "Ver", () => reproducir(p.canales[0].c, 0, p.canales.map(x => x.c))] : null, ["deportes", "Ficha del partido", () => ir("#/partido/" + m.id)]].filter(Boolean) };
  },
  /** Una tarjeta (lo que devuelve vista()): canal, peli, serie o capítulo a medias. */
  deVista(v) {
    const it = Catalogo.episodios.get(v.c)?.serie || Catalogo.porClave.get(v.c) || v, enc = encodeURIComponent;
    if (it.d) {
      const [a, s] = Catalogo.ahora(it.c), b = Catalogo.epg.base;
      return { clave: v.c, tipo: "canal", sobre: a ? "Ahora en directo" : "En directo", vivo: true, titulo: a ? a[2] : it.n, meta: a ? `${it.n} · hasta las ${hora(b + a[1] * 60)}` : it.cat || "",
        texto: s ? `Después, a las ${hora(b + s[0] * 60)}: ${s[2]}` : "", logo: Catalogo.imagen(it.l), nombre: it.n, p: v.pa, botones: [["play", "Ver ahora", () => reproducir(it.c, 0, canalesAhora().map(x => x.c))], ["lista", "Programación", () => ir("#/guia/" + enc(it.c))]] };
    }
    const serie = it.t === "Series", ficha = () => v.fila && !Catalogo.porClave.has(v.c) ? CineGratis.abrir(v) : ir("#/ficha/" + enc(it.c));
    return { clave: v.c, tipo: "titulo", it, sobre: v.p ? "Seguir viendo" : v.nov || (it.fu === "cine" ? "Cine gratis" : serie ? "Serie" : "Película"), titulo: it.n,
      meta: [v.ep, v.falta > 60 ? `quedan ${minutos(v.falta / 60)}` : "", !v.p && it.a, !v.p && it.r ? "★ " + String(it.r).replace(".", ",") : "", !v.p && it.gen?.slice(0, 2).join(", ")].filter(Boolean).join(" · "),
      texto: it.sin || "", img: Detalle.sabido(it)?.fondo || "", poster: Catalogo.imagen(it.l, "w500"), p: v.p,
      botones: [v.p || (!serie && !v.fila) ? ["play", v.p ? "Seguir" : "Ver", () => reproducir(v.c, -1)] : ["play", serie ? "Ver episodios" : "Ver ficha", ficha], v.p || (!serie && !v.fila) ? ["ficha", "Ficha", ficha] : null].filter(Boolean) };
  },
  elegir({ partidos = [], seguir = [], ahora = [] }) {
    const suyo = partidos.find(p => p.m?.fav);
    const manana = !suyo && Deportes.activo() ? this.deManana() : null;
    return [suyo && this.dePartido(suyo), manana && this.dePartido(manana), ...seguir.slice(0, 2).map(v => this.deVista(v)), ...ahora.slice(0, 2).map(v => this.deVista(v))].filter(Boolean).slice(0, 5);
  },
  /** El próximo partido de tus equipos, si es mañana como muy tarde. */
  deManana() {
    const limite = new Date(); limite.setHours(47, 59, 0, 0);
    const f = Deportes.partidos.filter(m => m.ini > Date.now() / 1000 && m.ini < limite / 1000 && (Deportes.esFavorito(m.local.id, m.deporte) || Deportes.esFavorito(m.visit.id, m.deporte))).sort((a, b) => a.ini - b.ini)[0];
    return f ? { ini: f.ini, m: { ...f, fav: true }, competicion: f.liga?.n || "", canales: Deportes.canalesDe(f.id) } : null;
  },

  // --- Pintar -----------------------------------------------------------------------------
  fondo(d) {
    if (d.tipo === "partido") {
      return `<div class="d-fondo partido-d" style="--c1:${esc(d.colores[0])};--c2:${esc(d.colores[1])}">${d.escudos.map(s => `<img src="${esc(s)}" alt="" onerror="this.remove()">`).join("")}</div>`; }
    if (d.tipo === "canal") return `<div class="d-fondo canal-d" style="background:radial-gradient(90% 130% at 85% 20%,hsl(${colorDe(d.nombre)} 42% 26%),#12151c 70%)">${d.logo ? `<img src="${esc(d.logo)}" alt="" onerror="this.remove()">` : ""}</div>`;
    return d.img ? `<div class="d-fondo"><img class="llena" src="${esc(d.img)}" alt="" onerror="this.remove()"></div>`
      : `<div class="d-fondo poster-d" style="background:linear-gradient(120deg,#12151c 30%,hsl(${colorDe(d.titulo)} 35% 24%))">${d.poster ? `<img src="${esc(d.poster)}" alt="" onerror="this.remove()">` : ""}</div>`;
  },
  texto(d) {
    return `<span class="d-sobre ${d.vivo ? "vivo-d" : ""}">${d.vivo ? `<i class="punto-vivo"></i>` : ""}${esc(d.sobre)}</span><h2>${esc(d.titulo)}</h2>
      ${d.meta ? `<p class="d-meta">${esc(d.meta)}</p>` : ""}${d.texto ? `<p class="d-texto">${esc(d.texto)}</p>` : ""}
      ${d.p ? `<div class="d-barra"><i style="width:${Math.round(d.p * 100)}%"></i></div>` : ""}
      <div class="botones">${d.botones.map(([ic, t], i) => `<button class="boton ${i ? "" : "principal"}" data-boton="${i}">${icono(ic)}${esc(t)}</button>`).join("")}</div>`;
  },
  html(lista) {
    this.lista = lista; this.i = 0;
    if (!lista.length) return "";
    return `<section class="destacado" id="destacado"><div class="d-fondos">${this.fondo(lista[0])}</div><div class="d-datos">${this.texto(lista[0])}</div>
      ${lista.length > 1 ? `<div class="d-puntos">${lista.map((d, i) => `<button data-punto="${i}" class="${i ? "" : "activo"}" title="${esc(d.titulo)}"></button>`).join("")}</div>` : ""}</section>`;
  },
  /** Ordenador: la lista «Ahora» al lado del destacado (en el móvil y la tele es la primera fila). */
  ahoraHTML(ahora) {
    if (!EN_ESCRITORIO || ahora.length < 3 || !this.lista.length) return "";
    return `<aside class="ahora-lista"><h3>Ahora</h3>${ahora.slice(0, 6).map(v => `<button class="ahora-fila tarjeta-lista" data-ahora="${esc(v.c)}" data-clave="${esc(v.c)}">
      <span class="a-logo">${v.l ? `<img src="${esc(v.l)}" alt="" loading="lazy" onerror="this.replaceWith('${esc(iniciales(v.n)).replace(/'/g, "")}')">` : esc(iniciales(v.n))}</span>
      <span class="a-que"><b>${esc(v.e)}</b><small>${esc(v.n)} · ${minutos(v.qa)}</small><span class="progreso"><i style="width:${Math.round(v.pa * 100)}%"></i></span></span></button>`).join("")}</aside>`;
  },

  /** Cambia lo que enseña, con un fundido (solo opacidad: no cuesta nada ni en la caja más lenta). */
  mostrar(d, punto = -1) {
    const s = $("#destacado");
    if (!s || !d || s.dataset.clave === d.clave) return;
    s.dataset.clave = d.clave; this.actual = d;
    const caja = s.querySelector(".d-fondos"), viejo = caja.firstElementChild;
    caja.insertAdjacentHTML("beforeend", this.fondo(d));
    const nuevo = caja.lastElementChild;
    nuevo.classList.add("entra");
    setTimeout(() => { while (caja.children.length > 1 && caja.firstElementChild !== nuevo) caja.firstElementChild.remove(); }, viejo ? 320 : 0);
    const datos = s.querySelector(".d-datos");
    datos.innerHTML = this.texto(d); this.botones(datos, d);
    s.querySelectorAll("[data-punto]").forEach((b, i) => b.classList.toggle("activo", i === punto));
    if (punto >= 0) this.i = punto;
    this.imagen(d);
  },
  /** La imagen ancha de una peli o serie, si TMDB la tiene: llega después y se funde. */
  imagen(d) {
    if (d.tipo !== "titulo" || d.img || !claveTmdb() || !Meta.datos.get(d.it.c)) return;
    Detalle.de(d.it).then(x => {
      const s = $("#destacado");
      if (!x?.fondo || !s || s.dataset.clave !== d.clave) return;
      d.img = x.fondo;
      const caja = s.querySelector(".d-fondos"); caja.insertAdjacentHTML("beforeend", this.fondo(d));
      caja.lastElementChild.classList.add("entra");
    }).catch(() => {});
  },
  botones(datos, d) { datos.querySelectorAll("[data-boton]").forEach(b => b.onclick = () => d.botones[+b.dataset.boton][2]()); },

  activar(c, lista, vistas = [], ahora = []) {
    c.querySelectorAll("[data-ahora]").forEach(b => b.onclick = () => reproducir(b.dataset.ahora, 0, ahora.map(x => x.c)));
    const s = c.querySelector("#destacado");
    if (!s) return;
    s.dataset.clave = lista[0].clave; this.actual = lista[0];
    this.botones(s, lista[0]); this.imagen(lista[0]);
    s.querySelectorAll("[data-punto]").forEach(b => b.onclick = () => this.mostrar(lista[+b.dataset.punto], +b.dataset.punto));
    // Móvil: deslizar a los lados
    let x = null, y = 0;
    s.addEventListener("touchstart", e => { x = e.touches[0].clientX; y = e.touches[0].clientY; }, { passive: true });
    s.addEventListener("touchend", e => {
      if (x === null) return;
      const dx = e.changedTouches[0].clientX - x, dy = e.changedTouches[0].clientY - y; x = null;
      if (Math.abs(dx) < 45 || Math.abs(dy) > Math.abs(dx)) return;
      const n = (this.i + (dx < 0 ? 1 : -1) + lista.length) % lista.length;
      this.mostrar(lista[n], n);
    }, { passive: true });
    // Tele (o flechas): lo que se selecciona, al pararse medio segundo en ello
    if (!modoTele()) return;
    const porClave = new Map(vistas.map(v => [v.c, v]));
    c.addEventListener("focusin", e => {
      clearTimeout(this.reloj);
      const b = e.target.closest(".tarjeta, .partido");
      if (!b) return;
      this.reloj = setTimeout(() => {
        if (document.activeElement !== b || !document.contains(b)) return;
        const v = porClave.get(b.dataset.clave);
        if (b.partido?.m) this.mostrar(this.dePartido(b.partido)); else if (v) this.mostrar(this.deVista(v));
      }, 450);
    });
  },
};

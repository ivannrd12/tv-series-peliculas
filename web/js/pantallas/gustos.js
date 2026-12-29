/* =============================================================================
   pantallas/gustos.js — Elegir lo que le gusta a cada uno: el idioma, los géneros, los deportes y los equipos.
   Cada cosa es una pieza que se usa en dos sitios: en su ventanita (Ajustes, Cine y series, Deportes)
   y dentro de la bienvenida (bienvenida.js). Lo elegido se guarda al tocarlo.
     pieza = { html(), activar(caja) }
   ============================================================================= */
const PIEZAS = {
  idioma: {
    html: () => `<div class="gu-idiomas" role="radiogroup" aria-label="Idioma">${Gustos.OPCIONES.map(([v, t, s]) => `<button class="gu-idioma ${Gustos.idioma() === v ? "activo" : ""}" role="radio" aria-checked="${Gustos.idioma() === v}" data-idioma="${v}"><span><b>${t}</b><small>${s}</small></span>${icono("visto")}</button>`).join("")}</div>`,
    activar(c) { c.querySelectorAll("[data-idioma]").forEach(b => b.onclick = () => { Gustos.ponerIdioma(b.dataset.idioma); c.querySelectorAll("[data-idioma]").forEach(x => { const si = x === b; x.classList.toggle("activo", si); x.setAttribute("aria-checked", si); }); }); },
  },
  generos: {
    html: () => { const mios = Gustos.generos(), hay = new Set([...Catalogo.generos("Películas"), ...Catalogo.generos("Series")]), l = Gustos.A_ELEGIR.filter(g => !hay.size || hay.has(g) || mios.includes(g));
      return `<div class="gu-generos">${l.map(g => `<button class="gu-genero" aria-pressed="${mios.includes(g)}" data-genero="${esc(g)}" style="--c:${Color.deNombre(g)}">${icono("visto")}<b>${esc(g)}</b></button>`).join("")}</div>`; },
    activar(c) { c.querySelectorAll("[data-genero]").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", Gustos.alternarGenero(b.dataset.genero))); },
  },
  deportes: {
    /** Un deporte y, si se sigue y tiene los dos, cuál de ellos (o los dos). */
    fila([k, t]) {
      const si = Deportes.sigueDeporte(k), cual = f => `<button class="chip ${Deportes.sigueDeporte(k, f) ? "activo" : ""}" aria-pressed="${Deportes.sigueDeporte(k, f)}" data-de="${k}" data-fem="${f ? 1 : ""}">${f ? "Femenino" : "Masculino"}</button>`;
      return `<div class="gu-deporte"><button class="aj-fila" role="switch" aria-checked="${si}" data-deporte-si="${k}"><span class="txt"><b>${t}</b></span><span class="interruptor ${si ? "si" : ""}"></span></button>${si && CON_FEMENINO.includes(k) ? `<div class="chips gu-cual" role="group" aria-label="${t}: cuál">${cual(false)}${cual(true)}</div>` : ""}</div>`;
    },
    html() { return `<div class="aj-lista gu-deportes">${DEPORTES_A_ELEGIR.map(this.fila).join("")}</div>`; },
    activar(c) {
      c.querySelector(".gu-deportes").onclick = e => {
        const b = e.target.closest("button"); if (!b) return;
        const k = b.dataset.deporteSi || b.dataset.de, fem = b.dataset.de ? !!b.dataset.fem : null;
        if (fem === null) Deportes.alternarDeporte(k); else Deportes.alternarGenero(k, fem);
        const vieja = b.closest(".gu-deporte"); vieja.insertAdjacentHTML("afterend", this.fila(DEPORTES_A_ELEGIR.find(x => x[0] === k)));
        const nueva = vieja.nextElementSibling; vieja.remove();
        if (conTeclado()) seleccionar(fem === null ? nueva.firstElementChild : nueva.querySelector(`[data-fem="${fem ? 1 : ""}"]`) || nueva.firstElementChild);
      };
    },
  },
  /** Los de Primera, a la vista; con el buscador, cualquiera de los que se conocen (y los de baloncesto y demás). */
  equipos: {
    todos: null,
    deMemoria: slug => Clubes.tabla([slug]).map(e => ({ id: +e.num, n: e.n, l: e.l, dep: "soccer", liga: COMPETICIONES[slug]?.[0] || "" })),
    lista() {
      const res = new Map(), meter = e => { const k = Deportes.claveEquipo(e.id, e.dep); if (!res.has(k)) res.set(k, e); };
      Deportes.favoritos().forEach(e => meter({ ...e, liga: "" })); this.deMemoria("esp.1").forEach(meter); this.deMemoria("esp.2").forEach(meter); Clubes.lista().forEach(meter); (this.todos || []).forEach(meter);
      for (const s of Object.keys(EQUIPOS_LIGA)) if (/\./.test(s) && !/\.w\./.test(s)) this.deMemoria(s).forEach(meter);
      return [...res.values()];
    },
    html: () => `<label class="buscador gu-buscar">${icono("buscar")}<input type="search" placeholder="Buscar un equipo" aria-label="Buscar un equipo" autocomplete="off"></label><div class="gu-equipos"></div>`,
    activar(c) {
      const caja = c.querySelector(".gu-equipos"), q = c.querySelector("input"), l = () => this.lista();
      const pintar = () => {
        const t = normalizar(q.value.trim()), suyos = l().filter(e => t ? normalizar(e.n + " " + e.liga).includes(t) : Deportes.esFavorito(e.id, e.dep) || e.liga === COMPETICIONES["esp.1"][0]).slice(0, 40);
        caja.innerHTML = suyos.map(e => { const si = Deportes.esFavorito(e.id, e.dep); return `<button class="gu-equipo" aria-pressed="${si}" data-de="${esc(Deportes.claveEquipo(e.id, e.dep))}">${Img.html(logoEquipo(e), "", `loading="lazy"`)}<b>${esc(e.n)}</b>${t && e.liga ? `<small>${esc(e.liga)}</small>` : ""}${icono("estrella_llena")}</button>`; }).join("") || `<p class="fp-nota">Ninguno con ese nombre.</p>`;
        caja.querySelectorAll("[data-de]").forEach(b => b.onclick = () => { const e = suyos.find(x => Deportes.claveEquipo(x.id, x.dep) === b.dataset.de); b.setAttribute("aria-pressed", Deportes.alternarFavorito(e)); });
      };
      q.oninput = pintar; q.onfocus = () => { q.readOnly = false; };
      pintar();
      if (!this.todos) Deportes.equipos().then(x => { this.todos = x; if (document.contains(q) && q.value) pintar(); }).catch(() => {});
    },
  },
};
/** Una pieza en su ventanita. alCerrar: qué repintar después. */
function ventanaDeGustos(pieza, titulo, texto, clase = "") {
  abrirDialogo(`<h3>${titulo}</h3><p>${texto}</p><div class="gu-caja">${PIEZAS[pieza].html()}</div><div class="dlg-botones"><button class="boton primario" data-listo>Listo</button></div>`, dlg => {
    PIEZAS[pieza].activar(dlg.querySelector(".gu-caja"));
    dlg.querySelector("[data-listo]").onclick = () => cerrarDialogo();
    dlg.parentElement.alCerrar = () => setTimeout(() => { if (!$(".dialogo-capa")) repintarSinMover().then(() => conTeclado() && restaurarFoco()); }, 80);
  }, ".gu-caja button", "gustos " + clase);
}
const elegirGeneros = () => ventanaDeGustos("generos", "¿Qué te gusta ver?", "Elige los que quieras. Con ellos y con lo que vas viendo te recomiendo películas y series.");
const elegirIdioma = () => ventanaDeGustos("idioma", "Idioma de películas y series", "Verás solo lo que está en tu idioma. Si algo también está en el otro, lo cambias en su ficha.");
const elegirDeportes = () => ventanaDeGustos("deportes", "Deportes que sigues", "Los que elijas salen los primeros, en Inicio y en Deportes. Los demás se quedan recogidos debajo, por si un día los buscas.");

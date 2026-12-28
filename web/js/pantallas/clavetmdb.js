/* =============================================================================
   pantallas/clavetmdb.js — La clave de TMDB de cada persona.

   Las versiones públicas no llevan clave: cada uno se crea la suya (gratis) para
   las carátulas, sinopsis, notas y «Dónde ver». Sin ella la app funciona igual,
   pero sin esos datos.
   · PIEZAS.tmdb       para qué sirve, cómo se consigue y dónde ponerla: un paso de la bienvenida (bienvenida.js).
   · pedirClaveTmdb()  lo mismo en su ventanita (Ajustes).
   · avisoClaveTmdb()  la primera vez que hay pelis o series y no hay clave, lo
                       explica una sola vez (se puede dejar para luego).
   La clave se comparte con los aparatos de casa al sincronizar (datos/sync.js,
   ClaveTmdb.casa): ponerla en el móvil basta para que llegue a la tele.
   ============================================================================= */

const ClaveTmdb = {
  WEB: "https://www.themoviedb.org/settings/api",

  /** De dónde sale la clave que se usa ahora. */
  origen: () => localStorage.getItem("tmdb") ? "propia" : TMDB_INCLUIDA ? "incluida" : "",

  /** Guarda (o quita, con "") la clave de este aparato y la manda a los demás de casa. */
  guardar(clave, hora = Date.now()) {
    if (clave) localStorage.setItem("tmdb", clave); else localStorage.removeItem("tmdb");
    localStorage.setItem("tmdbHora", String(hora));
    Meta.empezar();
  },

  /** ¿Funciona esta clave? true, false (TMDB la rechaza) o null (no se ha podido preguntar). */
  async comprobar(clave) {
    try { await Tmdb.pedir("/configuration", {}, clave); return true; }
    catch (e) { return /TMDB 401|TMDB 404/.test(e.message) ? false : null; }
  },

  /** Todo lo que se gana al ponerla: [icono, qué, en qué se nota] */
  QUE_DA: [
    ["peliculas", "Carátulas y fondos de cine", "En alta calidad, en vez de solo el nombre."],
    ["ficha", "De qué va cada una", "Sinopsis en español, nota, duración, reparto y tráiler."],
    ["av_corazon", "Qué ver", "Géneros para filtrar, recomendaciones a tu gusto y «Las diez de hoy»."],
    ["buscar", "Buscar por actor o director", "Y ver todo lo suyo que tienes en tu lista."],
    ["tv", "En qué plataformas está", "Netflix, HBO Max, Prime Video… en España."],
  ],
  PASOS: [
    "Crea una cuenta en <b>themoviedb.org</b>. Es gratis y no pide tarjeta.",
    "Entra en <b>Ajustes → API</b> y pide una clave para <b>uso personal</b>. En el formulario puedes poner «Telón» de nombre y cualquier descripción.",
    "Copia la <b>Clave de la API</b> (32 letras y números) y pégala aquí.",
  ],

  /** Comprobar y guardar lo que se ha escrito. decir(texto): cómo va. Devuelve si se ha guardado. */
  async poner(texto, decir) {
    const v = texto.trim().replace(/\s+/g, "");
    if (!v) return false;
    decir("Comprobando la clave…");
    const ok = await this.comprobar(v);
    if (ok === false) { decir("⚠ TMDB dice que esa clave no es válida. Revisa que esté entera."); return false; }
    this.guardar(v); Sync.pronto();
    localStorage.setItem("tmdbAviso", "1");
    nota(ok ? "Clave guardada: ya salen las carátulas" : "Clave guardada (no se ha podido comprobar: ¿hay internet?)");
    return true;
  },

  /** Para sincronizar: { tmdb: [clave, hora] } (vacío si nunca se ha tocado en este aparato). */
  casa() {
    const hora = +localStorage.getItem("tmdbHora") || 0;
    return hora ? { tmdb: [localStorage.getItem("tmdb") || "", hora] } : {};
  },
  /** Lo que llega de otro aparato: se queda la más reciente. Devuelve true si cambia aquí. */
  recibir(parte = {}) {
    const v = parte.tmdb;
    if (!Array.isArray(v) || v[1] <= (+localStorage.getItem("tmdbHora") || 0)) return false;
    this.guardar(v[0], v[1]);
    return true;
  },
};

function pedirClaveTmdb() {
  const origen = ClaveTmdb.origen();
  abrirDialogo(`<h3>Carátulas y sinopsis (TMDB)</h3>
    <p>Las carátulas, sinopsis, géneros, notas y «Dónde ver» vienen de <b>TMDB</b>. Es gratis, pero cada persona necesita su propia clave:</p>
    <ol class="dlg-pasos">${ClaveTmdb.PASOS.map(p => `<li>${p}</li>`).join("")}</ol>
    ${ES_TELE ? `<p>En la tele es más cómodo ponerla en el móvil: llega sola al sincronizar. También puedes escribirla
      aquí con el móvil como mando.</p>` : ""}
    <input class="dlg-texto" type="text" placeholder="Pega aquí tu clave" value="${esc(localStorage.getItem("tmdb") || "")}"
      autocomplete="off" autocapitalize="off" spellcheck="false">
    <p class="dlg-estado"></p>
    <div class="dlg-botones">
      ${ES_TELE ? "" : `<button class="boton" data-web>Abrir TMDB</button>`}
      ${origen === "propia" ? `<button class="boton" data-quitar>Quitar</button>` : ""}
      <button class="boton" data-no>Cerrar</button><button class="boton primario" data-si>Guardar</button>
    </div>`,
    dlg => {
      const input = dlg.querySelector("input"), estadoTxt = dlg.querySelector(".dlg-estado");
      const guardar = async () => {
        if (!(await ClaveTmdb.poner(input.value, t => { estadoTxt.textContent = t; }))) return input.focus();
        await cerrarDialogo();
        if (location.hash.startsWith("#/ajustes")) mostrarAjustes();
      };
      dlg.querySelector("[data-si]").onclick = guardar;
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-web]")?.addEventListener("click", () => abrirFuera(ClaveTmdb.WEB));
      dlg.querySelector("[data-quitar]")?.addEventListener("click", async () => {
        ClaveTmdb.guardar("");
        Sync.pronto();
        await cerrarDialogo();
        nota("Clave quitada");
        if (location.hash.startsWith("#/ajustes")) mostrarAjustes();
      });
      input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); guardar(); } });
    }, "input");
}

/** En la bienvenida: cómo se ve una peli sin la clave y con ella, todo lo que da, y ponerla ahí mismo. */
PIEZAS.tmdb = {
  html: () => `<div class="tm-antes" aria-hidden="true"><figure><span class="tm-cartel letras"><b>La noche del faro</b></span><figcaption>Sin la clave</figcaption></figure>
      <i>${icono("flecha_der")}</i><figure><span class="tm-cartel"><svg viewBox="0 0 120 180"><defs><linearGradient id="tmc" x2="0" y2="1"><stop stop-color="#1b1446"/><stop offset=".62" stop-color="#e0567a"/><stop offset="1" stop-color="#ffb35c"/></linearGradient></defs>
        <rect width="120" height="180" fill="url(#tmc)"/><circle cx="84" cy="104" r="17" fill="#ffe3a3"/><path d="M36 62 0 40v30zM44 62l76-34v24z" fill="#fff3c4" opacity=".35"/><path d="M33 72h14l4 68H29z" fill="#f4efe6"/><path d="M32 86h16l1 14H31zM30 114h20l1 14H29z" fill="#c8323f"/><path d="M34 60h12v12H34z" fill="#ffe9a8"/><path d="M32 60l8-9 8 9z" fill="#2a1a3d"/>
        <path d="M0 142q30-12 60-3t60-5v46H0z" fill="#241338"/><text x="60" y="168" text-anchor="middle" font-size="16" font-weight="900" fill="#fff" style="font-stretch:62%" textLength="100" lengthAdjust="spacingAndGlyphs">LA NOCHE DEL FARO</text></svg><em>★ 8,1</em></span><figcaption>Con ella</figcaption></figure></div>
    <ul class="tm-da">${ClaveTmdb.QUE_DA.map(([i, t, x]) => `<li>${icono(i)}<span><b>${t}</b><small>${x}</small></span></li>`).join("")}</ul>
    ${claveTmdb() ? `<p class="tm-ya">${icono("visto")}Ya tienes puesta la clave: está todo activado.</p>` : `<h4>Cómo se consigue, en cinco minutos</h4><ol class="dlg-pasos">${ClaveTmdb.PASOS.map(p => `<li>${p}</li>`).join("")}</ol>
      ${ES_TELE ? `<p class="nota-menu">En la tele es más cómodo ponerla en la app del móvil: en la misma Wi‑Fi, llega sola aquí.</p>` : ""}
      <div class="tm-poner">${ES_TELE ? "" : `<button class="boton" data-web>Abrir TMDB</button>`}<input class="dlg-texto" type="text" placeholder="Pega aquí tu clave" aria-label="Tu clave de TMDB" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="boton" data-guardar>Guardar</button></div>
      <p class="dlg-estado" role="status"></p><p class="nota-menu">Vale para todos tus aparatos: con ponerla en uno basta. Si prefieres dejarlo para luego, está en Ajustes.</p>`}`,
  activar(c) {
    const input = c.querySelector("input"), decir = t => { c.querySelector(".dlg-estado").textContent = t; };
    if (!input) return;
    const guardar = async () => { if (await ClaveTmdb.poner(input.value, decir)) { c.innerHTML = this.html(); c.closest(".bv-hoja")?.scrollTo(0, 0); } else input.focus(); };
    c.querySelector("[data-guardar]").onclick = guardar;
    c.querySelector("[data-web]")?.addEventListener("click", () => abrirFuera(ClaveTmdb.WEB));
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); guardar(); } });
  },
};

/** Una sola vez: si hay pelis o series y no hay clave, explicarlo (sin insistir después). */
function avisoClaveTmdb() {
  if (claveTmdb() || localStorage.getItem("tmdbAviso") || !estado.perfil) return;
  if (!Catalogo.items.some(i => i.t === "Películas" || i.t === "Series")) return;
  if ($(".dialogo-capa") || reproductorAbierto()) return setTimeout(avisoClaveTmdb, 30_000);
  localStorage.setItem("tmdbAviso", "1");
  abrirDialogo(`<h3>¿Quieres carátulas y sinopsis?</h3>
    <p>Con una clave gratuita de TMDB verás carátulas, sinopsis, notas y reparto, podrás filtrar por género y tendrás recomendaciones a tu gusto.
      Se tarda unos 5 minutos. Sin ella todo lo demás funciona igual.</p>
    <p>Puedes ponerla cuando quieras en <b>Ajustes → Tu contenido y tu cuenta</b>.</p>
    <div class="dlg-botones"><button class="boton" data-no>Ahora no</button><button class="boton primario" data-si>Poner mi clave</button></div>`,
    dlg => {
      dlg.querySelector("[data-no]").onclick = () => cerrarDialogo();
      dlg.querySelector("[data-si]").onclick = () => pedirClaveTmdb();      // reemplaza esta ventanita
    }, "[data-si]");
}

// La primera vez la lista y el perfil se eligen después de arrancar: probar también entonces
for (const e of ["catalogo", "perfil"]) Eventos.escuchar(e, () => setTimeout(avisoClaveTmdb, 6000));

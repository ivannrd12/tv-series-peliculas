/* =============================================================================
   pantallas/clavetmdb.js — La clave de TMDB de cada persona.

   Las versiones públicas no llevan clave: cada uno se crea la suya (gratis) para
   las carátulas, sinopsis, notas y «Dónde ver». Sin ella la app funciona igual,
   pero sin esos datos.
   · pedirClaveTmdb()  ventanita con los pasos, comprobar la clave y guardarla.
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
    <p>Las carátulas, sinopsis, notas y «Dónde ver» vienen de <b>TMDB</b>. Es gratis, pero cada persona
      necesita su propia clave:</p>
    <ol class="dlg-pasos">
      <li>Crea una cuenta en <b>themoviedb.org</b>.</li>
      <li>Entra en <b>Ajustes → API</b>, pide una clave de tipo <b>Developer</b> (uso personal) y rellena el formulario.</li>
      <li>Copia la <b>Clave de la API</b> (32 letras y números) y pégala aquí.</li>
    </ol>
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
        const v = input.value.trim().replace(/\s+/g, "");
        if (!v) return input.focus();
        estadoTxt.textContent = "Comprobando la clave…";
        const ok = await ClaveTmdb.comprobar(v);
        if (ok === false) { estadoTxt.textContent = "⚠ TMDB dice que esa clave no es válida. Revisa que esté entera."; return input.focus(); }
        ClaveTmdb.guardar(v);
        Sync.pronto();
        await cerrarDialogo();
        nota(ok ? "Clave guardada: ya salen las carátulas" : "Clave guardada (no se ha podido comprobar: ¿hay internet?)");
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

/** Una sola vez: si hay pelis o series y no hay clave, explicarlo (sin insistir después). */
function avisoClaveTmdb() {
  if (claveTmdb() || localStorage.getItem("tmdbAviso") || !estado.perfil) return;
  if (!Catalogo.items.some(i => i.t === "Películas" || i.t === "Series")) return;
  if ($(".dialogo-capa") || reproductorAbierto()) return setTimeout(avisoClaveTmdb, 30_000);
  localStorage.setItem("tmdbAviso", "1");
  abrirDialogo(`<h3>¿Quieres carátulas y sinopsis?</h3>
    <p>Con una clave gratuita de TMDB verás carátulas, sinopsis, notas y en qué plataformas está cada peli o serie.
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

/* =============================================================================
   datos/gustos.js — Lo que le gusta a cada perfil: en qué idioma ve las películas y series, y qué géneros.
   Se elige en la bienvenida o en Ajustes → «Tus gustos», y va con el perfil a los demás aparatos
   (Perfil.D: "i:idioma" y "g:<género>").

   Idioma     las listas, las filas y las recomendaciones salen solo en el tuyo; lo que está en los dos se cambia
              dentro de su ficha. En los filtros se puede ver lo demás, y al buscar sale todo (con su etiqueta).
   Géneros    vengan como vengan («Action & Adventure», «Sci-Fi», «Policíaca»…), se dicen siempre igual y en español
   ============================================================================= */

/** Los géneros de la app y cómo reconocerlos: los de TMDB (en inglés en las series), los de la lista y los de Jellyfin. */
const GENEROS = [["Acción", /\baccion\b|\baction\b/], ["Aventura", /aventura|adventure/], ["Animación", /animacion|animation|animated|\banime\b|dibujos|cartoon/], ["Comedia", /comedia|comedy|humor|sitcom/], ["Crimen", /crimen|\bcrime|policia|gangster|mafia/],
  ["Documental", /documental|documentary|docuserie/], ["Drama", /\bdramas?\b|dramatic/], ["Familia", /familia|family/], ["Fantasía", /fantas/], ["Historia", /\bhistoria|histor(y|ic)|biogra/], ["Terror", /terror|horror|miedo/], ["Música", /\bmusic/], ["Misterio", /misterio|mystery/],
  ["Romance", /romanc|romant/], ["Ciencia ficción", /ciencia ?-?ficcion|sci ?-?fi|science ?-?fiction/], ["Suspense", /suspens|thriller|intriga/], ["Bélica", /belic|\bwar\b|guerra/], ["Western", /western|del oeste/], ["Infantil", /infantil|\bkids\b|\bninos\b|children/],
  ["Reality", /reality|concurso|game ?show/], ["Telenovela", /telenovela|\bsoap\b/], ["Noticias", /\bnews\b|noticias/], ["Entrevistas", /\btalk\b|entrevista/]];
/** ["Action & Adventure", "Sci-Fi & Fantasy", "Боевик"] → ["Acción", "Aventura", "Ciencia ficción", "Fantasía"] (lo que no se reconoce, fuera). */
const generosDe = l => { const res = new Set(); for (const g of l || []) { const t = normalizar(g); if (t) for (const [n, re] of GENEROS) if (re.test(t)) res.add(n); } return [...res]; };

const Gustos = {
  /** Los que se ofrecen para elegir. */
  A_ELEGIR: ["Acción", "Comedia", "Drama", "Suspense", "Terror", "Ciencia ficción", "Aventura", "Fantasía", "Crimen", "Misterio", "Romance", "Animación", "Familia", "Documental", "Historia", "Bélica", "Western", "Música", "Reality"],
  generos: () => Object.entries(Perfil.D || {}).filter(([k, v]) => k.startsWith("g:") && v[0]).map(([k]) => k.slice(2)),
  alternarGenero(g) { const on = !Perfil.D["g:" + g]?.[0]; Perfil.D["g:" + g] = [on ? 1 : 0, null, Date.now()]; this.guardar(); return on; },

  // --- Idioma
  OPCIONES: [["Castellano", "Castellano", "El español de España"], ["Latino", "Latino", "El español de Latinoamérica"], ["todos", "Los dos", "Todo junto, en el idioma que esté"]],
  /** El elegido; si no se ha dicho nada, el del aparato: castellano, o latino con el móvil en español de América. */
  idioma: () => Perfil.D?.["i:idioma"]?.[1]?.v || (/^es-(?!es\b)/i.test(navigator.language || "") ? "Latino" : "Castellano"),
  elegido: () => !!Perfil.D?.["i:idioma"]?.[0],
  ponerIdioma(v) { Perfil.D["i:idioma"] = [1, { v }, Date.now()]; this.guardar(); },
  guardar() { Perfil.guardar(); this._de = null; FilasCine.version = null; Diez.hoy && (Diez.hoy.dia = 0); Diez.luego(); },

  /** El que manda en las listas de ese tipo: "" si ahí no hay que elegir (solo hay uno, o casi). */
  _de: null,
  de(tipo) {
    const idi = this.idioma();
    if (idi === "todos" || (tipo !== "Películas" && tipo !== "Series")) return "";
    if (this._de?.items !== Catalogo.items) this._de = { items: Catalogo.items };
    const n = this._de[tipo] ||= Catalogo.idiomas(tipo);
    return n[idi] >= 10 && n.Castellano && n.Latino ? idi : "";
  },
  /** ¿Va con tu idioma? (lo que no dice en cuál está, sí) */
  vale(i) { const idi = this.de(i.t), suyo = idi && Catalogo.idioma(i); return !suyo || suyo === idi; },
  /** De una lista, lo tuyo: en tu idioma y cada cosa una vez. */
  mios: l => Catalogo.sinRepetir(l.filter(i => Gustos.vale(i))),
};

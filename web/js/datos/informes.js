/* =============================================================================
   datos/informes.js — Avisar de un fallo o una mejora desde la app (la ventanita: pantallas/informar.js).

   Cómo llega: la app deja el informe en un buzón público (ntfy.sh, gratis y sin cuentas) y, cada pocas horas, GitHub lo
   recoge y lo pone en los «Issues» del proyecto (.github/workflows/informes.yml → herramientas/informes.py). Así ni la
   app lleva ninguna clave de GitHub ni hace falta tener cuenta.

   Lo que se manda lo puede leer cualquiera: antes de salir se quitan direcciones, IP, usuarios, contraseñas, claves,
   correos y los nombres de los aparatos (Informes.limpiar; GitHub lo vuelve a hacer al recogerlo), y se enseña tal cual.
   Sin internet se guarda y sale solo más tarde.
   ============================================================================= */
const Informes = {
  BUZON: "https://ntfy.sh/telon-informes-iQ7z14gyyA0PeQ",
  LISTA: "https://github.com/ivannrd12/tv-series-peliculas/issues",
  MAXIMO: 3900,                      // el buzón admite 4096 bytes por mensaje
  POR_HORA: 6,
  TIPOS: [["fallo", "Algo no va bien"], ["mejora", "Una idea o mejora"]],
  ZONAS: [["canales", "Canales"], ["cine", "Películas y series"], ["deportes", "Deportes"], ["guia", "Guía"], ["aparatos", "Mando y otros aparatos"], ["otra", "Otra cosa"]],

  puede: () => EN_APP && !!Nativo.mandarWeb,

  // --- Lo que no se manda nunca -----------------------------------------------------------------
  /** Lo que se sabe que es privado: el usuario y la contraseña de cada lista, las claves y los nombres de los aparatos. */
  privado() {
    const pares = [];
    try { for (const id of ["", ...Fuentes.lista.map(f => f.id)]) for (const x of ["U", "P"]) { const h = id ? `{${x}:${id}}` : `{${x}}`, v = Nativo.completar?.(h); if (v && v !== h) pares.push([v, "«cuenta»"]); } } catch (e) { /* sin cuenta */ }
    pares.push([localStorage.getItem("tmdb"), "«clave»"], [Nativo.nombre?.(), "«aparato»"], ...Teles.lista.map(t => [t.nombre, "«aparato»"]), [Perfil.ficha?.nombre, "«perfil»"], ...Fuentes.lista.map(f => [f.nombre, "«lista»"]));
    return pares.filter(([v]) => typeof v === "string" && v.length > 3 && !/^(iphone|móvil|ordenador|tele|android)$/i.test(v)).sort((a, b) => b[0].length - a[0].length);
  },
  limpiar(texto, privado = this.privado()) {
    let t = String(texto || "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "");
    for (const [v, por] of privado) t = t.split(v).join(por);
    return Informes.REGLAS.reduce((s, [re, por]) => s.replace(re, por), t).trim();
  },
  /** Las mismas que en herramientas/informes.py (y las mismas pruebas para las dos: pruebas/datos/informes.json). */
  REGLAS: [
    [/\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s"'<>«»)]+/gi, "«dirección»"],
    [/[^\s@"'<>«»(),:;]+@[^\s@"'<>«»(),:;]+\.[a-z]{2,}/gi, "«correo»"],
    [/\b(user(?:name)?|pass(?:word)?|usuario|contraseña|clave|token|api_?key|pin|mac)(\s*[:=]\s*)(?!«)[^\s&,;]+/gi, "$1$2«quitado»"],
    [/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "«aparato»"],
    [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "«dirección»"],
    [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}\b/gi, "«dirección»"],
    [/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{2,5}(?:\/[^\s"'<>«»)]*)?|\/[^\s"'<>«»)]+)/gi, "«dirección»"],
    [/\b(?:[a-z0-9-]+\.)+(?:com|net|org|tv|info|live|xyz|top|cc|io|vip|club|online|site|store|link|ru|eu|uk|biz|cloud|host|space|fun|app|ws|ddns)\b/gi, "«dirección»"],
    [/([A-Z]:\\Users\\|\/home\/|\/Users\/)[^\\/\s]+/g, "$1«usuario»"],
    [/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g, "«clave»"],
    [/\b\d{9,}\b/g, "«número»"],
  ],

  // --- El informe ---------------------------------------------------------------------------------
  /** Fallos de la propia interfaz desde que se abrió (los últimos, sin repetir): dicen más que cualquier explicación. */
  errores: [],
  apuntarError(e) {
    const d = e?.reason || e?.error || e, texto = String(d?.message || d || "").slice(0, 160), sitio = String(d?.stack || "").match(/js\/([\w/-]+\.js)[^:\n]*:(\d+)/);
    if (!texto || /^Script error|ResizeObserver|AbortError/.test(texto)) return;
    const l = texto + (sitio ? ` (${sitio[1]}:${sitio[2]})` : "");
    if (!this.errores.includes(l)) this.errores.push(l);
    if (this.errores.length > 8) this.errores.shift();
  },
  aparato: () => [EN_IPHONE ? "iPhone" : EN_ESCRITORIO ? "Ordenador" : ES_TELE ? "Tele" : "Móvil Android", Nativo.sistema?.() || ""].filter(Boolean).join(" · "),
  /** Lo último que ha hecho el reproductor. */
  diario() { try { return (Nativo.diagnostico?.() || "").trim(); } catch (e) { return ""; } },
  /** Listo para mandar: limpio y dentro de lo que cabe (de lo del reproductor, lo último). Datos técnicos: los fallos de la interfaz y ese diario. detalle: un informe ya hecho («Por qué no se ve»). */
  preparar({ tipo, zona, texto, tecnico = true, detalle = "" }) {
    const priv = this.privado(), mide = o => new TextEncoder().encode(JSON.stringify(o)).length;
    const r = { v: 1, tipo, zona, texto: this.limpiar(texto, priv).slice(0, 1500), version: String(Nativo.version?.() || ""), aparato: this.limpiar(this.aparato(), priv) };
    if (!tecnico) return r;
    const lineas = t => t ? t.split("\n").map(l => this.limpiar(l, priv).slice(0, 220)) : [];
    const antes = lineas([detalle, this.errores.length ? "Fallos de la interfaz:\n" + this.errores.join("\n") : ""].filter(Boolean).join("\n\n")), diario = lineas(this.diario());
    let corto = false; const junto = () => [antes.join("\n"), (corto ? "…\n" : "") + diario.join("\n")].filter(x => x && x !== "…\n").join("\n\n");
    while (mide({ ...r, datos: junto() }) > this.MAXIMO && (diario.length || antes.length)) { corto = true; diario.length ? diario.shift() : antes.pop(); }
    if (junto()) r.datos = junto();
    return r;
  },

  // --- Mandarlo -----------------------------------------------------------------------------------
  pendientes() { try { return JSON.parse(localStorage.getItem("informes") || "[]"); } catch (e) { return []; } },
  _guardar(l) { try { localStorage.setItem("informes", JSON.stringify(l.slice(-10))); } catch (e) { /* sin sitio */ } },
  /** Cuántos se han mandado en la última hora: el buzón es de todos. */
  muchos() { return (Informes._mandados = (Informes._mandados || []).filter(t => Date.now() - t < 3600_000)).length >= Informes.POR_HORA; },
  _dejar: r => new Promise((ok, mal) => {
    const id = "i" + Math.random().toString(36).slice(2), t = setTimeout(() => { delete pedirSinNavegador.esperando[id]; mal(new Error("no responde")); }, 20_000);
    pedirSinNavegador.esperando[id] = (bien, x) => { clearTimeout(t); bien ? ok(x) : mal(new Error(x || "error")); };
    Nativo.mandarWeb(id, Informes.BUZON, JSON.stringify(r));
  }),
  /** «mandado» o «guardado» (sin internet, o el buzón no contesta: saldrá solo). */
  async mandar(r) {
    (this._mandados ||= []).push(Date.now());
    try { await this._dejar(r); return "mandado"; } catch (e) { this._guardar([...this.pendientes(), r]); return "guardado"; }
  },
  async mandarPendientes() {
    if (!this.puede() || this._mandando || !this.pendientes().length) return;
    this._mandando = true;
    try { for (let l; (l = this.pendientes()).length;) { await this._dejar(l[0]); this._guardar(this.pendientes().slice(1)); } } catch (e) { /* otra vez será */ } finally { this._mandando = false; }
  },
};
addEventListener("error", e => Informes.apuntarError(e));
addEventListener("unhandledrejection", e => Informes.apuntarError(e));
addEventListener("online", () => setTimeout(() => Informes.mandarPendientes(), 5000));

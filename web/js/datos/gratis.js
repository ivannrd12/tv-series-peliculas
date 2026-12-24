/* =============================================================================
   datos/gratis.js — Canales oficiales en abierto, para ver la app sin ninguna lista.

   Dos recopilaciones públicas de emisiones que las propias cadenas dan gratis:
     España      TDTChannels (github.com/LaQuay/TDTChannels): nacionales, informativos,
                 autonómicas y locales, con varias direcciones por canal
     otros       Free-TV/IPTV (github.com/Free-TV/IPTV): solo canales gratuitos de cada país

   · Los que la cadena solo emite en YouTube o en su web salen con la etiqueta de dónde se
     ven y se abren allí (su app o su página), nunca por otra vía.
   · Gratis.comprobar() mira en segundo plano, desde tu casa, cuáles contestan (muchos solo
     funcionan desde su país): los que no, se esconden igual que cualquier canal caído.
   · Con lista propia, no se repiten los canales que ya tienes en ella (datos/abierto.js usa
     esas emisiones cuando tu cuenta está ocupada).
   ============================================================================= */

const Gratis = {
  ID: "gratis",
  ESPANA: "https://www.tdtchannels.com/lists/tv.json",
  MUNDO: "https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8",
  /** [nombre en Free-TV, cómo se enseña] */
  PAISES: [["Spain", "España"], ["Argentina", "Argentina"], ["Chile", "Chile"], ["Costa Rica", "Costa Rica"], ["Mexico", "México"],
    ["Paraguay", "Paraguay"], ["Peru", "Perú"], ["Venezuela", "Venezuela"], ["Andorra", "Andorra"], ["Portugal", "Portugal"], ["France", "Francia"],
    ["Italy", "Italia"], ["Germany", "Alemania"], ["UK", "Reino Unido"], ["USA", "Estados Unidos"], ["Brazil", "Brasil"], ["Romania", "Rumanía"], ["Poland", "Polonia"], ["Ukraine", "Ucrania"]],
  ZONAS: ["Andalucía", "Aragón", "Canarias", "Cantabria", "Castilla-La Mancha", "Castilla y León", "Cataluña", "Ceuta", "C. de Madrid", "C. Foral de Navarra",
    "C. Valenciana", "Extremadura", "Galicia", "Illes Balears", "La Rioja", "Melilla", "País Vasco", "P. de Asturias", "R. de Murcia"],
  /** Las secciones de TDTChannels, con nuestro nombre. Lo que no esté aquí ni sea una zona, no se mete. */
  SECCIONES: { Generalistas: "TDT", Nacionales: "TDT", Informativos: "Noticias", Deportivos: "Deportes", Infantiles: "Infantil", Streaming: "Más canales", Musicales: "Música" },

  get opciones() { return { paises: ["Spain"], zona: "", ...JSON.parse(localStorage.getItem("gratis") || "{}") }; },
  set opciones(o) { localStorage.setItem("gratis", JSON.stringify(o)); },
  puesta() { const f = Fuentes.de(this.ID); return !!f && f.activa !== false; },

  /** Descargar los canales de los países elegidos y ponerlos en el catálogo. */
  async actualizar() {
    const { paises, zona } = this.opciones, filas = [];
    let error = null;
    if (paises.includes("Spain")) try { filas.push(...this.deEspana(JSON.parse(await pedirSinNavegador(this.ESPANA)), zona)); } catch (e) { error = e; }
    const otros = paises.filter(p => p !== "Spain" || !filas.length);                 // si TDTChannels no contesta, los de España de Free-TV
    if (otros.length) try { filas.push(...this.deMundo(await pedirSinNavegador(this.MUNDO), otros)); } catch (e) { error ||= e; }
    if (!filas.length) throw new Error(error ? "No se ha podido descargar la lista de canales. ¿Hay internet?" : "No hay canales para lo que has elegido");
    // El mismo canal dos veces: una sola entrada, con todas sus direcciones
    const unicos = new Map();
    for (const f of filas) {
      const k = f[1] + canonCanal(f[2]), ya = unicos.get(k);
      if (!ya) unicos.set(k, f);
      else { const mas = [f[7], ...(f[12].alt || [])].filter(u => u && u !== ya[7] && !ya[12].alt.includes(u)); if (!ya[7]) ya[7] = mas.shift() || ""; ya[12].alt.push(...mas); }
    }
    const items = [...unicos.values()];
    await Fuentes.poner({ id: this.ID, tipo: "gratis", nombre: "Canales gratis" }, { items, eps: {}, entradas: items.length });
    this.comprobar().catch(() => {});
    return items.length;
  },

  fila(nombre, logo, cat, grupo, urls, web, yt) {
    return [`live:${grupo}|${nombre}`, cat === "Deportes" ? "D" : "T", nombre, logo, "", cat === "Deportes" ? categoriaDe("D", nombre, grupo) : cat, grupo, urls[0] || "", 0, "", 0, "",
      { alt: urls.slice(1), web: urls.length ? "" : yt || web || "" }];
  },

  /** tv.json de TDTChannels → filas del catálogo. */
  deEspana(j, zona) {
    const res = [], vistos = new Set();
    for (const pais of j.countries || []) for (const a of pais.ambits || []) {
      const cat = this.SECCIONES[a.name] || (pais.name === "Spain" && (zona === "*" || a.name === zona) ? "Autonómicas" : "");
      if (!cat || pais.name !== "Spain" && !this.SECCIONES[a.name]) continue;
      for (const c of a.channels || []) {
        const op = c.options || [], urls = [...new Set(op.filter(o => /m3u8/i.test(o.format || o.url || "") && /^https?:/.test(o.url || "")).map(o => o.url))];
        const yt = (op.find(o => /youtu/i.test((o.format || "") + (o.url || ""))) || {}).url || "";
        const nombre = (c.name || "").trim();
        if (!nombre || !(urls.length || yt || /^https:/.test(c.web || "")) || vistos.has(a.name + nombre)) continue;
        vistos.add(a.name + nombre);
        res.push(this.fila(nombre, /^https:/.test(c.logo || "") ? c.logo : "", cat, cat === "Autonómicas" ? a.name : cat, urls, c.web, yt));
      }
    }
    return res;
  },

  /** playlist.m3u8 de Free-TV → filas de esos países. Lo de YouTube y Twitch se abre allí. */
  deMundo(texto, paises) {
    const res = []; let p = null;
    for (const l of String(texto).split(/\r?\n/)) {
      if (l.startsWith("#EXTINF")) {
        const at = n => (new RegExp(`${n}="([^"]*)"`).exec(l) || [])[1] || "";
        p = { n: l.slice(l.lastIndexOf(",") + 1).replace(/[ⒼⓈⓎⓉ]/g, "").trim(), logo: at("tvg-logo"), g: at("group-title") };
      } else if (p && /^https?:/.test(l.trim())) {
        const u = l.trim(), pais = this.PAISES.find(([k]) => k === p.g);
        if (pais && paises.includes(p.g) && p.n) {
          const fuera = /youtube\.com|youtu\.be|twitch\.tv|dailymotion/i.test(u);
          res.push(this.fila(p.n, p.logo, pais[1] === "España" ? "TDT" : pais[1], pais[1], fuera ? [] : [u], fuera ? u : "", ""));
        }
        p = null;
      }
    }
    return res;
  },

  // --- ¿Cuáles funcionan desde aquí? ------------------------------------------------------
  comprobando: false,
  /** Pide la portada (.m3u8, unos KB) de cada canal, de 4 en 4 y como mucho cada 2 días. */
  async comprobar(forzar = false) {
    if (!EN_APP || this.comprobando || !this.puesta()) return;
    const g = JSON.parse(localStorage.getItem("gratis-comprobado") || "{}"), f = Fuentes.de(this.ID);
    if (!forzar && g.lista === f.entradas && Date.now() - (g.t || 0) < 2 * 864e5) return;
    this.comprobando = true;
    try {
      const p = Fuentes.paquetes.get(this.ID), pendientes = p.items.filter(i => i[7]), bien = [], mal = [];
      let cambios = false;
      const uno = async i => {
        for (const u of [i[7], ...i[12].alt]) {
          const t = await pedirSinNavegador(u).catch(() => "");
          if (!/#EXTM3U/.test(t.slice(0, 200))) continue;
          if (u !== i[7]) { i[12].alt = [i[7], ...i[12].alt.filter(x => x !== u)]; i[7] = u; cambios = true; }     // la que va, la primera
          return bien.push(i[0]);
        }
        mal.push(i[0]);
      };
      const cola = [...pendientes];
      await Promise.all([1, 2, 3, 4].map(async () => { while (cola.length) await uno(cola.shift()); }));
      if (bien.length < pendientes.length * 0.15) return;                                // casi ninguno: es que no hay red, no que estén caídos
      for (const c of mal) Caidos.lista[c] = [Caidos.VECES, Date.now() / 1000];
      for (const c of bien) delete Caidos.lista[c];
      Caidos.guardar();
      if (cambios) { await BD.guardar("paquete:" + this.ID, p); Catalogo.recomponer(); }
      localStorage.setItem("gratis-comprobado", JSON.stringify({ t: Date.now(), lista: f.entradas, bien: bien.length, mal: mal.length }));
      Eventos.lanzar("catalogo", { nuevas: [] });
    } finally { this.comprobando = false; }
  },
  /** «212 canales funcionan aquí» */
  resumen() {
    const g = JSON.parse(localStorage.getItem("gratis-comprobado") || "{}"), f = Fuentes.de(this.ID);
    return this.comprobando ? "Comprobando cuáles funcionan…" : g.bien ? `${g.bien} funcionan aquí` : f ? `${f.entradas} canales` : "";
  },
};

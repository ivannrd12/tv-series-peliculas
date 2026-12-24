/* =============================================================================
   datos/fuentes.js — De dónde sale lo que se ve, además de tu lista principal.

   Tu lista de siempre sigue en datos/lista.js (BD «paquete»). Aquí van las demás, que
   se juntan con ella en el catálogo:
     gratis     canales oficiales en abierto (datos/gratis.js)
     url        otra lista M3U, desde una dirección       archivo   otra lista, desde un archivo
     carpeta    tus vídeos, de una carpeta de este aparato (datos/misvideos.js)
     jellyfin   tu servidor de casa (datos/jellyfin.js)

   Cada fuente tiene un id fijo (el mismo en todos los aparatos) que se mete en sus claves,
   «live:gratis~TDT|La 1»: así dos listas con un canal que se llama igual no se pisan y los
   favoritos valen en todos los aparatos.
   Nada de esto gasta la conexión de tu cuenta IPTV (Fuentes.aparte).
   ============================================================================= */

const Fuentes = {
  lista: (() => { try { return JSON.parse(localStorage.getItem("fuentes") || "[]"); } catch (e) { return []; } })(),
  paquetes: new Map(),                       // id → paquete (las activas)
  guardar() { localStorage.setItem("fuentes", JSON.stringify(this.lista)); },
  de(id) { return this.lista.find(f => f.id === id) || null; },
  activas() { return this.lista.filter(f => f.activa !== false); },

  /** Un id corto y siempre igual para la misma dirección o archivo. */
  idDe(texto) { let h = 5381; for (const c of texto) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return "l" + h.toString(36); },

  /** Al abrir la app: lo guardado de cada fuente activa. */
  async cargar() {
    if (this.de("cine")) { this.lista = this.lista.filter(f => f.id !== "cine"); this.guardar(); BD.guardar("paquete:cine", null).catch(() => {}); }      // el «cine gratis» de la 3.20, que ya no está
    for (const f of this.activas()) {
      const p = await BD.leer("paquete:" + f.id).catch(() => null);
      if (p) this.paquetes.set(f.id, p);
    }
  },

  /** Añadir una fuente o ponerle contenido nuevo. fuente: { id, tipo, nombre, url? }. */
  async poner(fuente, paquete, { callado = false } = {}) {
    if (!paquete.items.length) throw new Error("Ahí no hay ningún canal, película ni serie");
    const antes = this.de(fuente.id), f = { activa: true, ...antes, ...fuente, fecha: Date.now(), entradas: paquete.items.length };
    if (["url", "archivo"].includes(f.tipo)) Cuenta.proteger(paquete, f, f.id);
    this.prefijar(paquete, f.id);
    await BD.guardar("paquete:" + f.id, paquete);
    if (antes) this.lista[this.lista.indexOf(antes)] = f; else this.lista.push(f);
    this.guardar();
    if (f.activa !== false) this.paquetes.set(f.id, paquete);
    if (!callado) await this.aplicar();
    return f;
  },

  /** El id de la fuente, dentro de cada clave (una sola vez). */
  prefijar(p, id) {
    const con = c => { const i = c.indexOf(":") + 1; return c.startsWith(id + "~", i) ? c : c.slice(0, i) + id + "~" + c.slice(i); };
    for (const i of p.items) i[0] = con(i[0]);
    p.eps = Object.fromEntries(Object.entries(p.eps || {}).map(([c, e]) => [con(c), e]));
  },

  async quitar(id) {
    this.lista = this.lista.filter(f => f.id !== id); this.guardar();
    this.paquetes.delete(id);
    await BD.guardar("paquete:" + id, null);
    if (EN_APP && Nativo.guardarCuentaDe) Nativo.guardarCuentaDe(id, "", "");
    localStorage.removeItem("cuenta:" + id);
    await this.aplicar();
  },

  async alternar(id) {
    const f = this.de(id);
    if (!f) return;
    f.activa = f.activa === false; this.guardar();
    if (f.activa) { const p = await BD.leer("paquete:" + id).catch(() => null); if (p) this.paquetes.set(id, p); } else this.paquetes.delete(id);
    await this.aplicar();
  },

  /** Volver a juntarlo todo en el catálogo y avisar a las pantallas. */
  async aplicar() {
    Catalogo.recomponer();
    Meta.aplicarTodo();
    Eventos.lanzar("catalogo", { nuevas: [] });
    if (Catalogo.items.some(i => i.d)) Guia.actualizar(true).catch(() => {});
  },

  /** ¿Es de una fuente que no usa tu cuenta IPTV? (todo lo que no viene de la lista principal) */
  aparte(clave) {
    const x = Catalogo.episodios.get(clave), it = x ? x.serie : Catalogo.porClave.get(clave);
    return !!it?.fu;
  },

  /** En segundo plano: las que son una dirección, cada 12 h; las demás, cuando ellas digan. */
  async actualizar(forzar = false) {
    for (const f of this.activas()) {
      if (!forzar && Date.now() - (f.fecha || 0) < 12 * 3600e3) continue;
      try {
        if (f.tipo === "url") await this.poner({ id: f.id, tipo: "url", nombre: f.nombre, url: f.url }, await Lista.leerDeUrl(f.url));
        else if (f.tipo === "gratis" && EN_APP) await Gratis.actualizar();
        else if (f.tipo === "jellyfin") await Jellyfin.actualizar(f);
        else if (f.tipo === "carpeta") await MisVideos.actualizar(f);
      } catch (e) { console.warn(`Fuente ${f.nombre}:`, e.message); }         // sin red o caída: se queda lo de antes
    }
  },
};

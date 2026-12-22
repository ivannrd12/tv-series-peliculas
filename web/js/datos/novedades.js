/* =============================================================================
   datos/novedades.js — Capítulos nuevos.

   Al actualizarse la lista se apunta qué series tienen capítulos que antes no
   estaban (solo series que ya había). En Inicio salen las que sigue el perfil
   (favoritas o empezadas). Se quitan al abrir la serie o a las 3 semanas.
   ============================================================================= */
const Novedades = {
  datos: {},                                   // clave de serie -> { n: capítulos nuevos, t: cuándo }
  async cargar() {
    this.datos = (await BD.leer("novedades").catch(() => null)) || {};
    const viejo = Date.now() - 21 * 864e5;     // a las 3 semanas ya no son "nuevos"
    for (const [k, v] of Object.entries(this.datos)) if (v.t < viejo || !Catalogo.porClave.has(k)) delete this.datos[k];
  },
  /** antes: Map serie -> Set de episodios que había. Devuelve las series del perfil con capítulos nuevos. */
  async apuntar(antes) {
    await this.cargar();
    const nuevas = [];
    for (const i of Catalogo.items) {
      const viejos = i.eps && antes.get(i.c);
      if (!viejos) continue;
      const n = i.eps.filter(e => !viejos.has(e.c)).length;
      if (!n) continue;
      this.datos[i.c] = { n: (this.datos[i.c]?.n || 0) + n, t: Date.now() };
      nuevas.push(i);
    }
    await BD.guardar("novedades", this.datos);
    return nuevas.filter(i => this.laSigue(i.c));
  },
  /** ¿El perfil abierto sigue esta serie? (favorita, empezada o vista hace poco) */
  laSigue(serie) {
    if (Perfil.esFav(serie) || Perfil.ult[serie] || Perfil.rec.includes(serie)) return true;
    const pre = "ep:" + serie.slice(4) + "|";
    return Object.keys(Perfil.prog).some(c => c.startsWith(pre));
  },
  delPerfil() {
    return Object.entries(this.datos).filter(([c]) => this.laSigue(c)).sort((a, b) => b[1].t - a[1].t);
  },
  async visto(serie) {
    if (!this.datos[serie]) return;
    delete this.datos[serie];
    await BD.guardar("novedades", this.datos);
  },
};

/* =============================================================================
   datos/misvideos.js — Tus vídeos: una carpeta de este aparato, como películas y series.

   La app nativa deja elegir la carpeta y dice qué vídeos hay (con sus subcarpetas):
     Nativo.elegirCarpeta()            → window.alElegirCarpeta({ id, nombre } | null)
     Nativo.videosDeCarpeta(id)        → window.alVideosDeCarpeta(id, [{ n: nombre, r: subcarpeta, u: dirección }] | null)
   «Serie S01E02.mkv», «Serie 1x02.mkv» o «Serie/Temporada 1/02.mkv» van a Series; lo demás, a Películas.
   No se mueve ni se copia nada: se ven donde están.
   ============================================================================= */

const MisVideos = {
  disponible: () => ES_MOVIL && !!Nativo.elegirCarpeta,
  _espera: new Map(),

  /** Elegir carpeta y añadirla. Devuelve cuántos vídeos hay (o null si se cancela). */
  async anadir() {
    const c = await new Promise(ok => { window.alElegirCarpeta = ok; Nativo.elegirCarpeta(); });
    if (!c) return null;
    const f = { id: "v" + Fuentes.idDe(c.id).slice(1), tipo: "carpeta", nombre: c.nombre, carpeta: c.id };
    return this.actualizar(f);
  },

  async actualizar(f) {
    const l = await this.leer(f.carpeta);
    if (!l) throw new Error("No se puede abrir la carpeta. ¿Se ha movido o quitado?");
    if (!l.length) throw new Error("En esa carpeta no hay vídeos");
    await Fuentes.poner({ id: f.id, tipo: "carpeta", nombre: f.nombre, carpeta: f.carpeta }, this.paquete(l, f.nombre));
    return l.length;
  },
  leer(id) {
    return new Promise(ok => {
      const t = setTimeout(() => { this._espera.delete(id); ok(null); }, 60_000);
      this._espera.set(id, l => { clearTimeout(t); this._espera.delete(id); ok(l); });
      Nativo.videosDeCarpeta(id);
    });
  },

  paquete(videos, carpeta) {
    const items = [], eps = {}, series = new Map();
    for (const { n, r = "", u } of videos) {
      const limpio = n.replace(/\.\w{2,4}$/, "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim(), partes = r.split("/").filter(Boolean);
      let m = /^(.*?)[\s-]*\bS(\d{1,2})\s*E(\d{1,3})\b/i.exec(limpio) || /^(.*?)[\s-]*\b(\d{1,2})x(\d{2,3})\b/i.exec(limpio), serie, temp, num;
      if (m) { serie = m[1].trim() || partes.filter(p => !/^(temporada|season|t)\s*\d+$/i.test(p)).at(-1); temp = +m[2]; num = +m[3]; }
      else {
        const t = /^(?:temporada|season)\s*(\d+)$/i.exec(partes.at(-1) || ""), k = /^(?:cap[ií]tulo|episodio|e)?\s*(\d{1,3})\b/i.exec(limpio);
        if (t && k && partes.length > 1) { serie = partes.at(-2); temp = +t[1]; num = +k[1]; }
      }
      if (serie) {
        const c = "ser:" + serie;
        if (!series.has(c)) { series.set(c, 1); eps[c] = []; items.push([c, "S", serie, "", "", "Mis vídeos", carpeta, "", 0, "", 0, ""]); }
        eps[c].push([temp, num, u]);
      } else {
        const a = /^(.*?)[\s([]+((?:19|20)\d{2})\b/.exec(limpio);
        items.push([`mov:${r}|${n}`, "P", a?.[1] ? a[1].trim() : limpio, "", a?.[1] ? a[2] : "", "Mis vídeos", carpeta, u, 0, "", 0, ""]);
      }
    }
    for (const l of Object.values(eps)) l.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { items, eps, entradas: videos.length };
  },
};
window.alVideosDeCarpeta = (id, lista) => MisVideos._espera.get(id)?.(lista);

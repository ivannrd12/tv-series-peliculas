/* =============================================================================
   datos/servidores.js — Otras direcciones para una película o un capítulo.

   Muchos proveedores reparten: los canales en unos servidores y las películas y series
   en otro. Si ese otro falla (o la compañía de internet lo bloquea), los canales van y
   las películas no. Casi siempre los demás servidores de la misma cuenta también las
   sirven con la misma ruta (/movie/… o /series/…), así que se prueban detrás.

   Servidores.para(url)      [la dirección, y la misma en los otros servidores de esa cuenta]
   Servidores.apuntar(url)   esta es la que ha funcionado: durante un día va la primera
   ============================================================================= */

const Servidores = {
  RUTA: /^(https?:\/\/[^/]+)(\/(?:movie|series)\/(\{U(?::\w+)?\})\/.+)$/i, MAXIMO: 4, DURA: 86400,
  buenos: JSON.parse(localStorage.getItem("servidores_vod") || "{}"),        // cuenta → [servidor, hasta cuándo (s)]
  _de: new Map(),                                                          // cuenta → sus servidores, del más usado al menos

  /** Los servidores que salen en la lista con esa cuenta ({U}, o {U:id} si es de otra lista). */
  de(cuenta) {
    if (!this._de.has(cuenta)) {
      const n = new Map(), con = `/${cuenta}/`, sumar = u => { const m = u?.includes(con) && /^https?:\/\/[^/]+/i.exec(u); if (m) n.set(m[0], (n.get(m[0]) || 0) + 1); };
      for (const i of Catalogo.items) if (i.u) sumar(i.u);
      const l = [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
      if (cuenta === "{U}") for (const o of [Proveedor.base(), Proveedor.servidor]) if (o && !l.includes(o)) l.push(o);
      this._de.set(cuenta, l);
    }
    return this._de.get(cuenta);
  },
  para(url) {
    const [, origen, ruta, cuenta] = this.RUTA.exec(url) || [];
    if (!origen) return [url];
    const [bueno, hasta] = this.buenos[cuenta] || [], vale = hasta > Date.now() / 1000 && this.de(cuenta).includes(bueno);
    return [...new Set([...(vale ? [bueno] : []), origen, ...this.de(cuenta)])].slice(0, this.MAXIMO).map(o => o + ruta);
  },
  apuntar(url) {
    const [, origen, , cuenta] = this.RUTA.exec(url || "") || [];
    if (!origen) return;
    this.buenos[cuenta] = [origen, Math.round(Date.now() / 1000) + this.DURA];
    localStorage.setItem("servidores_vod", JSON.stringify(this.buenos));
  },
  olvidar() { this._de.clear(); },
};
Eventos.escuchar("catalogo", () => Servidores.olvidar());

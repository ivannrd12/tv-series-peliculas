/* =============================================================================
   datos/grabaciones.js — Grabar programas del directo (solo en el móvil).

   Lo graba Android (Grabaciones.java / GrabacionServicio.java), a la hora exacta de la
   guía: empieza 1 minuto antes y se corta 3 minutos después del final, sin excepción
   (y como mucho 4 horas). Si no hay espacio, no empieza; si se acaba, se para.
   La cuenta solo admite una conexión: no se pueden programar dos a la vez, y mientras
   graba, si en el móvil se pone otra cosa, la grabación se para (se avisa antes).
   ============================================================================= */

const Grabaciones = {
  disponible: () => ES_MOVIL && !!Nativo.programarGrabacion,

  /** [{id, titulo, canal, clave, ini, fin (ms), estado, archivo, bytes, motivo}] */
  lista() {
    if (!this.disponible()) return [];
    try { return JSON.parse(Nativo.grabaciones()); } catch (e) { return []; }
  },
  enCurso() { return this.lista().find(g => g.estado === "grabando") || null; },
  idDe: (clave, ini) => "g" + ini + "-" + Math.abs([...clave].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)),
  programada(clave, ini) { return this.lista().find(g => g.id === this.idDe(clave, ini) && ["programada", "grabando"].includes(g.estado)); },

  /**
   * Programar la grabación de un programa de la guía. ini/fin en segundos.
   * Devuelve "" si se ha programado, o el motivo por el que no.
   */
  programar(canal, ini, fin, titulo) {
    if (!this.disponible()) return "Solo se puede grabar en el móvil";
    const ahora = Date.now() / 1000;
    return Nativo.programarGrabacion(JSON.stringify({
      id: this.idDe(canal.c, ini), titulo, canal: canal.n, clave: canal.c,
      ini: Math.max(ini, ahora), fin,
      urls: [canal.u, ...Catalogo.candidatosHLS(canal.u).filter(u => u !== canal.u), ...(canal.alt || []), Abierto.urlDe(canal.c)].filter(Boolean),     // la original (.ts) primero: es la que mejor se graba. Al final, la emisión gratuita, si la hay
      cajas: canal.fu ? [] : Conexion.puntos(), aparato: Conexion.miNombre(), firma: Teles.firma(),       // (lo de otra fuente no ocupa tu cuenta: no hay nada que decir en casa)
    }));
  },

  /** Cuánto ocupará, aproximadamente (≈ 2 GB por hora), y cuánto hay libre. */
  espacio(ini, fin) {
    const necesita = Math.max(0, fin - Math.max(ini, Date.now() / 1000) + 240) * 550_000;
    return { necesita, libre: Nativo.espacioLibre ? Nativo.espacioLibre() : Infinity };
  },

  borrar(id) { Nativo.borrarGrabacion(id); },
  parar() { Nativo.pararGrabacion(); },
};

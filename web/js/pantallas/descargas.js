/* =============================================================================
   pantallas/descargas.js — Descargas (móvil y ordenador): películas y episodios para verlos
   sin conexión. Las hace la app (Android: Descargas.java; escritorio: nativo/descargas.js).

   Cada una: { clave, titulo, sub, estado, motivo, progreso (0-1), mb, dur (s, si se sabe), imagen, foto (la suya, guardada en el aparato), t }
     estado   lista · bajando · pausada (motivo: por qué espera) · error (motivo: qué ha pasado, ya escrito)
   ============================================================================= */
const puedeBajar = () => ES_MOVIL && typeof Nativo.descargar === "function";

const bajadas = () => {
  if (!puedeBajar()) return {};
  try {
    const l = JSON.parse(Nativo.descargas() || "[]");
    return Array.isArray(l) ? Object.fromEntries(l.map(d => [d.clave, d])) : {};
  } catch (e) { return {}; }
};
/** ¿Está entera en este aparato? Entonces se ve sin internet y sin gastar la cuenta. */
const enElAparato = clave => (puedeBajar() && Nativo.descargada(clave)) || "";

/** Por qué espera una descarga en pausa. */
const ESPERA = { cola: "En cola", mano: "En pausa", wifi: "Esperando la Wi‑Fi", ver: "Sigue al acabar lo que ves", grabar: "Sigue al acabar de grabar", corte: "Se ha cortado, sigue sola" };

/** Cómo va, en pocas palabras. Es texto: sin iconos ni HTML (textoBajada, la del botón de la ficha, sí los lleva). */
function estadoBajada(d) {
  const p = Math.round((d.progreso || 0) * 100);
  if (d.estado === "lista") return "Descargada";
  if (d.estado === "bajando") return `Descargando, ${p} %`;
  if (d.estado === "pausada") return (ESPERA[d.motivo] || "En espera") + (p ? `, ${p} %` : "");
  return d.motivo || "No se ha podido descargar";
}

/** El botón de la ficha según el estado de la descarga (HTML). */
function textoBajada(d) {
  if (!d) return `${icono("bajar")}Descargar`;
  if (d.estado === "lista") return `${icono("visto")}Descargada (${mb(d.mb * 1048576)})`;
  if (d.estado === "error") return `${icono("recargar")}Volver a descargar`;
  return (d.motivo === "mano" ? icono("bajar") : "") + esc(d.motivo === "mano" ? "Seguir descargando" : estadoBajada(d));
}
/** Lo que hace tocar ese botón (para los menús). */
const verboBajada = d => !d ? "Descargar" : d.estado === "lista" ? "Borrar la descarga" : d.estado === "error" ? "Volver a descargar" : d.motivo === "mano" ? "Seguir descargando" : "Cancelar la descarga";

/** Tocar el botón: descargar, seguir, cancelar o borrar. */
function accionBajada(datos, d) {
  const [url, ...otras] = urlsDe(datos.url, false);
  datos = { ...datos, url, otras };
  if (!d || d.estado === "error") return Nativo.descargar(JSON.stringify(datos));      // (con error: sigue por donde iba)
  if (d.motivo === "mano" && Nativo.pausarDescarga) return Nativo.pausarDescarga(datos.clave, false);
  quitarBajada({ ...d, titulo: datos.titulo, sub: datos.sub });
}

/** Preguntar y borrar (o dejar de bajar) una descarga. */
function quitarBajada(d, alAcabar) {
  const lista = d.estado === "lista", que = esc([d.titulo, capituloCorto(d.sub || "")].filter((x, i) => x && (!i || /^T\d/.test(x))).join(", "));
  confirmar(lista ? "Borrar la descarga" : "Cancelar la descarga", lista ? `Se borrará «${que}» de ${ESTE_APARATO}.` : `Se dejará de descargar «${que}».`,
    lista ? "Borrar" : "Cancelarla", () => { Nativo.borrarDescarga(d.clave); Eventos.lanzar("bajadas"); alAcabar?.(); });
}

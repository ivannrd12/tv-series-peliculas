/* =============================================================================
   pantallas/descargas.js — Descargas (móvil): películas y episodios para verlos
   sin conexión. Las hace la app (Android: Descargas.java; escritorio: nativo/descargas.js).
   ============================================================================= */
const puedeBajar = () => ES_MOVIL && typeof Nativo.descargar === "function";

const bajadas = () => {
  if (!puedeBajar()) return {};
  try {
    const l = JSON.parse(Nativo.descargas() || "[]");
    return Array.isArray(l) ? Object.fromEntries(l.map(d => [d.clave, d])) : {};
  } catch (e) { return {}; }
};

/** Texto del botón según el estado de la descarga. */
function textoBajada(d) {
  if (!d) return `${icono("bajar")}Descargar`;
  if (d.estado === "lista") return `${icono("visto")}Descargada (${d.mb} MB)`;
  if (d.estado === "bajando") return `Descargando ${Math.round((d.progreso || 0) * 100)} %`;
  if (d.estado === "pausada") return `En espera, ${Math.round((d.progreso || 0) * 100)} %`;
  return `${icono("recargar")}Error: reintentar`;
}

/** Tocar el botón: descargar, cancelar o borrar. */
function accionBajada(datos, d) {
  const [url, ...otras] = urlsDe(datos.url, false);
  datos = { ...datos, url, otras };
  if (!d) return Nativo.descargar(JSON.stringify(datos));
  if (d.estado === "error") { Nativo.borrarDescarga(datos.clave); return Nativo.descargar(JSON.stringify(datos)); }
  const lista = d.estado === "lista";
  confirmar(lista ? "Borrar la descarga" : "Cancelar la descarga", lista ? `Se borrará «${esc(datos.titulo)}» de ${ESTE_APARATO}.` : `Se dejará de descargar «${esc(datos.titulo)}».`,
    lista ? "Borrar" : "Cancelarla", () => { Nativo.borrarDescarga(datos.clave); Eventos.lanzar("bajadas"); });
}

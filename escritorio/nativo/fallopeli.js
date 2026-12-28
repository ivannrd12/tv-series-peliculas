/* =============================================================================
   nativo/fallopeli.js — Por qué no se abre una película o un capítulo, y qué hacer.

   Es lo mismo que FalloPeli.java en Android. Lo que ha contestado el servidor lo dice el conducto
   (conducto.js); lo que solo sabe mpv (que eso no es un vídeo) sale de su salida de errores.
   ============================================================================= */
/** Lo que contesta un servidor → causa. Los paneles IPTV usan números propios (509, 551…) cuando no quieren dar el vídeo: no es que estén averiados. */
function causaHttp(http) {
  if (http === 404 || http === 410) return "no_esta";
  if (http === 509 || (http > 511 && http < 520) || http > 530) return "rechazada";
  return http >= 500 ? "servidor" : http >= 400 ? "rechazada" : "otra";
}
/** Lo que mpv ha escrito al fallar → { causa, http }. */
function causaDe(texto) {
  const http = +(/HTTP error (\d{3})|Server returned (\d{3})/i.exec(texto)?.slice(1).find(Boolean) || 0);
  if (http >= 400) return { causa: causaHttp(http), http };
  if (/Server returned 5XX/i.test(texto)) return { causa: "servidor", http };
  if (/Server returned 4XX/i.test(texto)) return { causa: "rechazada", http };
  if (/Failed to resolve|Could not (resolve|connect)|Timeout was reached|Connection to \S+ failed|Connection (refused|timed out|reset)|Network is unreachable|No route to host|timed out|I\/O error|Input\/output error/i.test(texto)) return { causa: "red", http: 0 };
  if (/Failed to recognize file format|Invalid data found|unrecognized file format/i.test(texto)) return { causa: "no_es_video", http: 0 };
  return { causa: "otra", http: 0 };
}

class FalloPeli {
  constructor({ causa = "", http = 0 } = {}) { this.causa = causa; this.http = http; }
  /** ¿Es cosa del título, y no del servidor o de la red? (solo entonces se marca como caído) */
  get delTitulo() { return this.causa === "no_esta"; }
  /** tuya: de la lista del usuario (no de Jellyfin ni de sus vídeos); archivo: está guardado en el ordenador. */
  texto(tuya, archivo) {
    if (archivo) return "No se puede abrir el archivo de este ordenador. Puede que lo hayas movido o borrado.";
    const error = this.http ? ` (error ${this.http})` : "";
    switch (this.causa) {
      case "no_esta": return `${tuya ? "Tu proveedor ya no tiene este título" : "Este vídeo ya no está en su sitio"}${error}. Actualiza la lista en Ajustes o prueba con otro.`;
      case "rechazada": return `El servidor no deja verlo${error}.${tuya ? " Suele ser porque tu cuenta ya se está usando en otro aparato, o porque ha caducado." : ""}`;
      case "servidor": return `El servidor de las películas está fallando${error}. Es cosa ${tuya ? "de tu proveedor" : "suya"}: prueba dentro de un rato.`;
      case "red": return `El servidor de las películas no contesta.${tuya ? " Los canales suelen ir por otro distinto. Prueba dentro de un rato o con otra conexión a internet." : " Comprueba que está encendido y que hay conexión."}`;
      case "no_es_video": return `Lo que ha mandado el servidor no es un vídeo.${tuya ? " Puede ser un aviso de tu proveedor o un bloqueo de tu compañía de internet." : ""}`;
      default: return "No se puede reproducir. Prueba dentro de un rato o con otro título.";
    }
  }
}

module.exports = { FalloPeli, causaDe, causaHttp };

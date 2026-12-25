/* =============================================================================
   nativo/fallopeli.js — Por qué no se abre una película o un capítulo, y qué hacer.

   Es lo mismo que FalloPeli.java en Android: si falla una dirección se prueba la misma
   en los otros servidores de la cuenta (web/js/datos/servidores.js) y, si no puede
   ninguno, se dice lo que ha pasado. mpv lo cuenta por su salida de errores.
   ============================================================================= */
const ESPERAS = [3000, 6000, 10000];

/** Lo que mpv ha escrito al fallar → { causa, http }. */
function causaDe(texto) {
  const http = +(/HTTP error (\d{3})|Server returned (\d{3})/i.exec(texto)?.slice(1).find(Boolean) || 0);
  if (http === 404 || http === 410) return { causa: "no_esta", http };
  // Los paneles IPTV contestan con números propios (509, 551…) cuando no quieren dar el vídeo: no es que estén averiados
  if (http === 509 || (http > 511 && http < 520) || http > 530) return { causa: "rechazada", http };
  if (http >= 500 || /Server returned 5XX/i.test(texto)) return { causa: "servidor", http };
  if (http >= 400 || /Server returned 4XX/i.test(texto)) return { causa: "rechazada", http };
  if (/Failed to resolve|Could not (resolve|connect)|Timeout was reached|Connection to \S+ failed|Connection (refused|timed out|reset)|Network is unreachable|No route to host|timed out|I\/O error|Input\/output error/i.test(texto)) return { causa: "red", http: 0 };
  if (/Failed to recognize file format|Invalid data found|unrecognized file format/i.test(texto)) return { causa: "no_es_video", http: 0 };
  return { causa: "otra", http: 0 };
}

class FalloPeli {
  constructor() { this.vueltas = 0; this.causa = ""; this.http = 0; }
  /** Se queda con el fallo que mejor lo explica: el de la primera dirección, salvo que solo diga «aquí no está». */
  apuntar(texto) {
    const c = causaDe(texto);
    if (!this.causa || this.causa === "no_esta") Object.assign(this, c);
    return c;
  }
  /** Han fallado todas: cuánto esperar para otra vuelta; 0: ya no hay más que hacer. */
  otraVuelta() {
    const hasta = { rechazada: 3, servidor: 3, red: 1, otra: 1 }[this.causa] || 0;
    return this.vueltas < hasta ? ESPERAS[this.vueltas++] : 0;
  }
  olvidar(seVe = false) { this.causa = ""; this.http = 0; if (seVe) this.vueltas = 0; }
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

module.exports = { FalloPeli, causaDe };

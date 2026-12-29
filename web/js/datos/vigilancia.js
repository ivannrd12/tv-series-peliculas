/* =============================================================================
   datos/vigilancia.js — ¿Usa alguien mi cuenta IPTV fuera de casa? (solo móviles)

   Opcional y DESACTIVADO por defecto (Ajustes → Tu cuenta). Activado, Android mira
   la cuenta cada 15 minutos aunque la app esté cerrada (VigilaCuenta.java):
     · pregunta al proveedor cuántas conexiones hay abiertas;
     · pregunta a la caja de casa qué se ve en cada aparato;
     · si hay más conexiones que aparatos de casa viendo algo → alguien la usa
       fuera de casa: notificación (tras comprobarlo dos veces, para no avisar
       por un aparato que acaba de cerrar).
   Si la caja no responde (estás fuera o está apagada) no se puede saber dónde se
   usa: se apunta en el historial, pero no se avisa (sería avisar de tu propia familia).

   Todo se queda en el móvil. El historial guarda las últimas 60 veces que se usó.
   ============================================================================= */

const Vigilancia = {
  disponible: () => EN_APP && ES_MOVIL && !!Nativo.vigilarCuenta,

  /** Pasar a Android si está activado, a quién preguntar y cómo se llama este móvil. */
  configurar() {
    if (!this.disponible()) return;
    const base = Proveedor.base();
    Nativo.vigilarCuenta(JSON.stringify({
      activa: !!Ajustes.valores.vigilarCuenta && !!base,
      api: base ? `${base}/player_api.php?username={U}&password={P}` : "",
      cajas: Conexion.puntos(), nombre: Conexion.miNombre(), firma: Teles.firma(),
    }));
  },

  /** [{ desde, hasta (0 = sigue), donde, fuera }] de lo más nuevo a lo más viejo. */
  historial() {
    if (!this.disponible() || !Nativo.historialCuenta) return [];
    try { return JSON.parse(Nativo.historialCuenta() || "[]").reverse(); } catch (e) { return []; }
  },
};

// Las teles de casa se descubren al rato de abrir la app: pasárselas también a Android
Eventos.escuchar("teles", () => Vigilancia.configurar());
Eventos.escuchar("catalogo", () => Vigilancia.configurar());      // la dirección del proveedor sale de la lista

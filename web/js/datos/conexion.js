/* =============================================================================
   datos/conexion.js — ¿Está libre la conexión de la cuenta IPTV?

   La cuenta solo admite una conexión a la vez: si alguien ve algo y otro aparato
   abre otro canal, el proveedor corta a uno de los dos. Aquí se junta:
     · lo que dice el proveedor (Proveedor.estado: conexiones en uso / máximo).
       Funciona estés donde estés, porque se pregunta al proveedor por internet;
     · en casa, qué se ve en cada aparato: cada uno lo apunta en la caja
       (ReceptorService /viendo). Fuera de casa la caja no se alcanza y solo se
       sabe "en uso", no qué.
   ============================================================================= */

const Conexion = {
  SOLTAR: 300_000,                  // lo que puede tardar el proveedor en soltar una conexión (ms)
  ultimoMio: 0,                     // cuándo dejó de ver algo este aparato (el proveedor tarda en soltarlo)
  viendoAqui: false,                // este aparato está viendo algo ahora (esa conexión es la suya)
  medido: null, horaMedido: 0,      // lo último preguntado: { estado (del proveedor), casa } y cuándo

  // IMPORTANTE: antes de reproducir NO se pregunta nada (eso retrasaba 2–3 s cada canal):
  // se usa lo último medido, que se refresca solo en segundo plano (vigilar).

  /** Las cajas de casa a las que preguntar (la tele, a sí misma). */
  cajas: () => ES_TELE ? ["http://127.0.0.1:8738"] : Teles.cajas.map(t => `http://${t.ip}:${t.puerto || 8738}`),
  miNombre: () => (EN_APP && Nativo.nombre ? Nativo.nombre() : "Este aparato"),

  /** Apuntar en la caja qué se ve en este aparato ("" = nada). La tele lo hace sola desde Android. */
  avisarViendo(que) {
    this.viendoAqui = !!que;
    this.queAqui = que || "";
    if (!que) { this.ultimoMio = Date.now(); setTimeout(() => this.refrescar(), 8000); }
    if (ES_TELE || !EN_APP) return;
    for (const c of this.cajas()) pedir(c + "/viendo", { aparato: this.miNombre(), que }, 2000).catch(() => {});
  },

  /** Qué partido se ve en este móvil (0 = ninguno): para que los avisos de gol de casa no lo destripen. */
  apuntarPartido(id) {
    if (ES_TELE || !EN_APP) return;                     // la tele lo apunta desde Android
    for (const c of this.cajas()) pedir(c + "/viendo", { aparato: this.miNombre(), que: this.queAqui || "", partido: id }, 2000).catch(() => {});
  },
  queAqui: "",

  /** Qué se ve en los aparatos de casa: [{aparato, que}] (sin este), o null si no se alcanza ninguna caja.
   *  De paso apunta si otro aparato de casa acaba de dejar de ver algo (soltadoHace, en ms). */
  soltadoHace: null,
  async enCasa() {
    for (const c of this.cajas()) {
      try {
        const l = await pedir(c + "/viendo", null, 1500);
        const otros = l.filter(v => v.aparato !== this.miNombre());
        const hace = otros.filter(v => typeof v.hace === "number").map(v => v.hace);
        this.soltadoHace = hace.length ? Math.min(...hace) : null;
        return otros.filter(v => v.que);                                 // (que "" = ve un partido gratis o lo acaba de dejar: no ocupa)
      } catch (e) { /* esta caja no responde: la siguiente */ }
    }
    return null;
  },

  /**
   * Cómo está ahora: { libre, enUso, maximo, quien: "Tele salón · DAZN 1" | "fuera de casa" | "" , caduca }
   * o null si el proveedor no lo dice. frescos: segundos que vale lo ya sabido.
   */
  async ahora(frescos = 15) {
    if (this.medido && Date.now() - this.horaMedido < frescos * 1000) return this.calcular(this.medido);
    const [estado, casa] = await Promise.all([Proveedor.estado(frescos), this.enCasa()]);
    if (!estado) return null;
    this.medido = { estado, casa }; this.horaMedido = Date.now();
    return this.calcular(this.medido);
  },

  /** Lo último medido, al instante (o null si es viejo o no hay). Es lo que se usa antes de reproducir. */
  yaSabido(maxSegundos = 120) {
    return this.medido && Date.now() - this.horaMedido < maxSegundos * 1000 ? this.calcular(this.medido) : null;
  },

  /** Volver a medir y avisar (evento "conexion") para que la pantalla lo enseñe. */
  async refrescar() {
    if (Proveedor.disponible === false) return;
    const c = await this.ahora(0).catch(() => null);
    Eventos.lanzar("conexion", c);
  },

  /** Medir cada 30 s mientras la app se ve, y al volver a ella (móvil y tele; en la tele no se enseña,
   *  pero sirve para avisar antes de quitarle la conexión a otro). */
  vigilar() {
    if (!EN_APP) return;
    this.refrescar();
    setInterval(() => { if (!document.hidden) this.refrescar(); }, 30_000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.refrescar(); });
  },

  /**
   * De lo medido a lo que se enseña. Lo que ve ESTE aparato no cuenta como "ocupado", y lo que se acaba
   * de dejar de ver tampoco: el proveedor tarda en soltar una conexión cerrada (con HLS, a veces varios
   * minutos, porque no hay nada que "cerrar": la da por terminada cuando deja de recibir peticiones).
   *   · Viendo algo aquí y nadie más en casa: todo lo que cuenta el proveedor es lo mío (a veces cuenta
   *     una conexión de más al abrir un canal) → libre.
   *   · Recién cerrado aquí o en otro aparato de casa (la caja lo dice: "hace") y nadie ve nada → libre.
   */
  calcular({ estado, casa }) {
    const otros = casa ? casa.length : 0;                     // aparatos de casa viendo algo (sin este)
    const recienMio = Date.now() - this.ultimoMio < this.SOLTAR;
    const recienOtro = this.soltadoHace != null && this.soltadoHace + (Date.now() - this.horaMedido) < this.SOLTAR;
    let enUso = estado.enUso;
    if (this.viendoAqui) enUso = casa && !otros ? 0 : Math.max(0, enUso - 1);
    else if (casa && !otros && (recienMio || recienOtro)) enUso = 0;
    else if (recienMio) enUso = Math.max(0, enUso - 1);      // fuera de casa: lo mío, como mucho una
    let quien = "";
    if (otros) quien = casa.map(v => `${v.aparato} · ${v.que}`).join(", ");
    else if (enUso > 0 && casa) quien = "fuera de casa";      // en casa nadie ve nada, pero está en uso
    return { ...estado, enUso, libre: enUso < estado.maximo, quien };
  },
};

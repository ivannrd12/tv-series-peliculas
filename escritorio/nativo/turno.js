/* =============================================================================
   nativo/turno.js — Cuándo se puede pedir algo al servidor de la cuenta, y qué hacer cuando dice que no.

   Casi todas las cuentas IPTV admiten UNA conexión, y el proveedor bloquea a quien insiste demasiado. Todo lo que abre una
   conexión de vídeo (ver, grabar, descargar, comprobar) pasa por aquí. Las mismas reglas en Turno.java y Turno.swift:

     1. No se abre nada hasta que lo anterior está cerrado de verdad (cerrando / paso), y hasta que el proveedor lo ha soltado: cuánto
        tarda el tuyo se aprende solo (tarda). Así no hace falta preguntarle una y otra vez.
     2. Freno: como mucho 20 aperturas en 30 segundos, y si el servidor dice que no varias veces seguidas, cada vez se espera más.
     3. Qué hacer si no abre (siguiente), siempre con pocos intentos:
          no está (404)        otra dirección; si no hay, se dice
          dice que no (403…)   si se acaba de cerrar algo, puede que aún lo cuente: se espera y se repite mientras pueda ser eso (lo que
                               suele tardar en soltar, y algo más; si aún no se sabe, hasta 10 s). Si no, otra dirección que no sea
                               lo mismo con la misma cuenta; si no hay, se dice
          falla o no contesta  otra dirección; si no hay, una vuelta más al cabo de 3 s; si tampoco, se dice
     4. Si se corta lo que ya se veía: se vuelve a pedir esperando cada vez más (CORTES), y mientras se ve lo guardado.
   ============================================================================= */
const PRUEBA = !!process.env.TVSP_PRUEBA && !process.env.TVSP_PRUEBA_CUENTA;      // (en las pruebas, esperas cortas; en las de conexiones, las de verdad)
const RECIENTE = 15_000;                                          // lo que tarda un proveedor normal en soltar lo que se cierra
const MUCHAS = 20;
const NO = [400, 600, 1000, 1500, 2500, 4000];
const CORTES = [300, 700, 1500, 3000, 5000, 5000, 8000, 8000, 10_000, 15_000, 15_000, 20_000, 30_000, 30_000, 30_000];      // unos tres minutos
const espera = ms => new Promise(ok => setTimeout(ok, ms));

/** El turno de una cuenta. (La de tu lista es "mia"; una lista o un servidor aparte tienen el suyo.) */
class Turno {
  cerrandose = new Set(); aperturas = []; noes = 0; ultimoNo = 0; ultimoCierre = 0; tarda = 0; sabido = false; noesTrasCierre = 0; noDe = null; primerNo = 0; confirmado = 0; faltan = 0;

  /** Una conexión que se está cerrando (promesa). Lo siguiente espera por ella, como mucho 3 segundos. conDatos: ¿había llegado a dar vídeo? */
  cerrando(p, conDatos = true) {
    if (conDatos) { this.ultimoCierre = Date.now(); this.noesTrasCierre = 0; }
    const x = Promise.race([Promise.resolve(p).catch(() => {}), espera(3000)]).then(() => { this.cerrandose.delete(x); });
    this.cerrandose.add(x);
    return x;
  }
  /** Cuánto hay que esperar para la siguiente apertura (ms). */
  freno(ya = Date.now()) {
    const a = this.aperturas = this.aperturas.filter(t => ya - t < 30_000);
    const muchas = a.length >= MUCHAS ? a[a.length - MUCHAS] + 30_000 - ya : 0, no = this.noes >= 4 && !PRUEBA ? this.ultimoNo + Math.min(20_000, 1000 * 2 ** (this.noes - 3)) - ya : 0;
    return Math.max(0, muchas, no, this.noesTrasCierre ? 0 : this.ultimoCierre + this.pausa() - ya);
  }
  /** Si lo que hace esperar es el freno (y no que se cierre lo anterior), qué decir a quien está mirando la pantalla. "" si no toca. */
  aviso(ya = Date.now()) {
    const muchas = this.aperturas.filter(t => ya - t < 30_000).length >= MUCHAS, ms = muchas || this.noes >= 4 ? this.freno(ya) : 0, s = Math.ceil(ms / 1000);
    return s < 2 ? "" : muchas ? `Muchas aperturas seguidas. Espero ${s} s para que tu proveedor no te bloquee…` : `Tu proveedor ha dicho que no varias veces. Espero ${s} s antes de volver a pedirlo…`;
  }
  /** Cuánto se espera tras un cierre: lo que tarda en soltar. De vez en cuando se prueba con la mitad, por si ya no tarda tanto: al principio
   *  enseguida y, según se confirma, cada vez más de tarde en tarde. */
  pausa() { return this.faltan > 0 ? this.tarda : this.tarda / 2; }
  /** Esperar turno para abrir. sigue(): false = ya no hace falta. Devuelve si se puede abrir. */
  async paso(sigue = () => true) {
    while (this.cerrandose.size) await Promise.all([...this.cerrandose]);
    for (let ms; sigue() && (ms = this.freno()) > 0;) await espera(Math.min(ms, 250));
    if (!sigue()) return false;
    this.aperturas.push(Date.now());
    return true;
  }
  /** Lo que ha contestado al pedirle «de» ("" = ha dado el vídeo): con esto se sabe si hay que frenar, y cuánto tarda en soltar. */
  dicho(causa, de) {
    if (causa === "rechazada") { if (!this.noesTrasCierre) this.primerNo = Date.now(); this.noes++; this.noesTrasCierre++; this.ultimoNo = Date.now(); this.noDe = de; return; }
    if (causa) return;
    // Dijo que no a esto mismo, nada más cerrar nosotros lo anterior, y un momento después que sí: aún lo contaba. (Si no fue nada más cerrar, pudo ser por otro aparato.)
    const eraEso = this.noDe === de && Date.now() - this.ultimoNo < 6000 && this.primerNo - this.ultimoCierre < 5000;
    const hace = (this.aperturas.at(-1) || 0) - this.ultimoCierre;         // lo que ha pasado entre el cierre y la apertura buena
    if (this.noesTrasCierre) {
      if (eraEso && hace > 0 && hace < 20_000) {
        if (this.tarda && !this.faltan) this.confirmado = Math.min(4, this.confirmado + 1);          // se ha probado con la mitad, y no
        this.tarda = Math.min(10_000, hace); this.faltan = 2 ** (this.confirmado + 1) - 1; this.sabido = true;
      }
    } else {
      if (hace < 5000) this.sabido = true;
      if (this.tarda && hace < this.pausa() + 300) {
        if (this.faltan > 0) this.faltan--;
        else { this.tarda = this.tarda < 200 ? 0 : Math.round(this.tarda / 2); this.confirmado = 0; }
      }
    }
    this.noes = 0; this.noesTrasCierre = 0;
  }
  /** ¿Se acaba de cerrar algo? Entonces un «no» puede ser solo que aún lo cuenta. */
  reciente(soltado = 0, margen = 0, ya = Date.now()) { return ya - Math.max(this.ultimoCierre, soltado) < RECIENTE + margen; }
  /** Cuánto después de un cierre puede ser aún eso un «no». Si se sabe lo que tarda este proveedor en soltar, poco más; menos, si hay otra dirección donde probar. */
  paciencia(repetidas, otra) { return !this.sabido ? RECIENTE + (repetidas ? 10_000 : 0) : otra ? this.tarda * 1.5 + 1000 : this.tarda * 2 + 4000; }
  /**
   * No ha abierto por esta dirección. repetidas: cuántas veces se ha repetido ya esta; vuelta: por cuál se va;
   * otra: ¿queda otra dirección donde probar?; soltado: cuándo se cerró lo último en otro aparato de casa.
   * → { que: "repetir" | "otra" | "vuelta" | "dejar", ms }
   */
  siguiente({ causa, repetidas = 0, vuelta = 0, otra = false, soltado = 0 }, ya = Date.now()) {
    if (soltado > this.ultimoCierre) this.noDe = null;                    // el «no» es por lo de otro aparato: no dice lo que tarda en soltar lo nuestro
    if (causa === "rechazada" && repetidas < NO.length && ya - Math.max(this.ultimoCierre, soltado) < this.paciencia(repetidas, otra)) return { que: "repetir", ms: PRUEBA ? 200 : NO[repetidas] };
    if (otra) return { que: "otra", ms: 0 };
    if ((causa === "servidor" || causa === "red") && vuelta < 1) return { que: "vuelta", ms: PRUEBA ? 300 : 3000 };
    return { que: "dejar", ms: 0 };
  }
}
/** El servidor dice que no a una conexión que viene detrás de otra nuestra: cuánto esperar para repetir (null: ya no más). */
const trasNo = n => n < NO.length ? NO[n] : null;
/** Se ha cortado lo que se veía: cuánto esperar para pedirlo otra vez (null: ya no más). */
const trasCorte = n => n < CORTES.length ? (PRUEBA ? Math.min(CORTES[n], 300) : CORTES[n]) : null;

const cuentas = new Map();
const de = (clave = "mia") => { if (!cuentas.has(clave)) cuentas.set(clave, new Turno()); return cuentas.get(clave); };

module.exports = { de, mia: de(), Turno, trasNo, trasCorte, espera, _olvidar: () => { for (const t of cuentas.values()) Object.assign(t, { aperturas: [], noes: 0, ultimoNo: 0, ultimoCierre: 0, tarda: 0, sabido: false, noesTrasCierre: 0, noDe: null, primerNo: 0, confirmado: 0, faltan: 0 }); } };

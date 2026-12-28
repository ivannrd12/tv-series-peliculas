/* =============================================================================
   nativo/turno.js — Cuándo se puede pedir algo al servidor de la cuenta, y qué hacer cuando dice que no.

   Casi todas las cuentas IPTV admiten UNA conexión, y el proveedor bloquea a quien insiste demasiado. Todo lo que abre una
   conexión de vídeo (ver, grabar, descargar, comprobar) pasa por aquí. Las mismas reglas en Turno.java y Turno.swift:

     1. No se abre nada hasta que lo anterior está cerrado de verdad (cerrando / paso), y hasta que el proveedor lo ha soltado: cuánto
        tarda el tuyo se aprende solo (tarda). Así no hace falta preguntarle una y otra vez.
     2. Freno: como mucho 12 aperturas en 30 segundos, y si el servidor dice que no varias veces seguidas, cada vez se espera más.
     3. Qué hacer si no abre (siguiente), siempre con pocos intentos:
          no está (404)        otra dirección; si no hay, se dice
          dice que no (403…)   si se acaba de cerrar algo, puede que aún lo cuente: se espera y se repite, hasta 10 s. Si no, otra
                               dirección que no sea lo mismo con la misma cuenta; si no hay, se dice
          falla o no contesta  otra dirección; si no hay, una vuelta más al cabo de 3 s; si tampoco, se dice
     4. Si se corta lo que ya se veía: se vuelve a pedir esperando cada vez más (CORTES), y mientras se ve lo guardado.
   ============================================================================= */
const PRUEBA = !!process.env.TVSP_PRUEBA && !process.env.TVSP_PRUEBA_CUENTA;      // (en las pruebas, esperas cortas; en las de conexiones, las de verdad)
const RECIENTE = 15_000;                                          // lo que tarda un proveedor normal en soltar lo que se cierra
const NO = [400, 600, 1000, 1500, 2500, 4000];
const CORTES = [300, 700, 1500, 3000, 5000, 5000, 8000, 8000, 10_000, 15_000, 15_000, 20_000, 30_000, 30_000, 30_000];      // unos tres minutos
const espera = ms => new Promise(ok => setTimeout(ok, ms));

/** El turno de una cuenta. (La de tu lista es "mia"; una lista o un servidor aparte tienen el suyo.) */
class Turno {
  cerrandose = new Set(); aperturas = []; noes = 0; ultimoNo = 0; ultimoCierre = 0; tarda = 0; noesTrasCierre = 0;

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
    const muchas = a.length >= 12 ? a[a.length - 12] + 30_000 - ya : 0, no = this.noes >= 4 && !PRUEBA ? this.ultimoNo + Math.min(20_000, 1000 * 2 ** (this.noes - 3)) - ya : 0;
    return Math.max(0, muchas, no, this.noesTrasCierre ? 0 : this.ultimoCierre + this.tarda - ya);
  }
  /** Esperar turno para abrir. sigue(): false = ya no hace falta. Devuelve si se puede abrir. */
  async paso(sigue = () => true) {
    while (this.cerrandose.size) await Promise.all([...this.cerrandose]);
    for (let ms; sigue() && (ms = this.freno()) > 0;) await espera(Math.min(ms, 250));
    if (!sigue()) return false;
    this.aperturas.push(Date.now());
    return true;
  }
  /** Lo que ha contestado ("" = ha dado el vídeo): con esto se sabe si hay que frenar, y cuánto tarda en soltar. */
  dicho(causa) {
    if (causa === "rechazada") { this.noes++; this.noesTrasCierre++; this.ultimoNo = Date.now(); return; }
    if (causa) return;
    const hace = (this.aperturas.at(-1) || 0) - this.ultimoCierre;         // lo que ha pasado entre el cierre y la apertura buena
    if (this.noesTrasCierre) { if (hace > 0 && hace < 20_000) this.tarda = Math.min(10_000, hace); }
    else if (hace < this.tarda + 300) this.tarda = Math.round(this.tarda * .9);          // (de vez en cuando, un poco antes: puede que ya no tarde tanto)
    this.noes = 0; this.noesTrasCierre = 0;
  }
  /** ¿Se acaba de cerrar algo? Entonces un «no» puede ser solo que aún lo cuenta. */
  reciente(soltado = 0, margen = 0, ya = Date.now()) { return ya - Math.max(this.ultimoCierre, soltado) < RECIENTE + margen; }
  /**
   * No ha abierto por esta dirección. repetidas: cuántas veces se ha repetido ya esta; vuelta: por cuál se va;
   * otra: ¿queda otra dirección donde probar?; soltado: cuándo se cerró lo último en otro aparato de casa.
   * → { que: "repetir" | "otra" | "vuelta" | "dejar", ms }
   */
  siguiente({ causa, repetidas = 0, vuelta = 0, otra = false, soltado = 0 }, ya = Date.now()) {
    if (causa === "rechazada" && repetidas < NO.length && this.reciente(soltado, repetidas ? 10_000 : 0, ya)) return { que: "repetir", ms: PRUEBA ? 200 : NO[repetidas] };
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

module.exports = { de, mia: de(), Turno, trasNo, trasCorte, espera, _olvidar: () => { for (const t of cuentas.values()) Object.assign(t, { aperturas: [], noes: 0, ultimoNo: 0, ultimoCierre: 0, tarda: 0, noesTrasCierre: 0 }); } };

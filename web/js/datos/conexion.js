/* =============================================================================
   datos/conexion.js — ¿Está libre la conexión de la cuenta IPTV?

   La cuenta solo admite una conexión a la vez: si alguien ve algo y otro aparato
   abre otro canal, el proveedor corta a uno de los dos. Aquí se junta:
     · en casa, qué se ve en cada aparato: cada uno se lo dice a las teles y los ordenadores
       con Telón (/viendo). Es exacto y al momento, también al cerrar;
     · lo que dice el proveedor (Proveedor.estado: conexiones en uso / máximo). Funciona estés
       donde estés, pero NO es exacto: sigue contando un rato lo que ya se ha cerrado.
   Regla: solo se dice «en uso» cuando se sabe. Si el proveedor cuenta algo que nadie de casa explica,
   puede ser alguien de fuera o algo recién cerrado que aún no ha soltado: hasta que dura más de lo que
   ese proveedor tarda en soltar (se aprende de lo que se cierra aquí: tardanzas) no se enseña nada.
   ============================================================================= */

const Conexion = {
  SOLTAR: 300_000,                  // lo que puede tardar el proveedor en soltar una conexión (ms)
  ultimoMio: 0,                     // cuándo dejó de ver algo este aparato (el proveedor tarda en soltarlo)
  misAperturas: [],                 // cuándo ha abierto algo este aparato en los últimos 5 min: pasando canales deprisa, el proveedor cuenta varias a la vez
  viendoAqui: false,                // este aparato está viendo algo ahora (esa conexión es la suya)
  medido: null, horaMedido: 0,      // lo último preguntado: { estado (del proveedor), casa } y cuándo

  // IMPORTANTE: antes de reproducir NO se pregunta nada (eso retrasaba 2–3 s cada canal):
  // se usa lo último medido, que se refresca solo en segundo plano (vigilar).

  /** Las cajas de casa a las que preguntar (la tele, a sí misma). */
  cajas: () => ES_TELE ? ["http://127.0.0.1:8738"] : Teles.cajas.map(t => `http://${t.ip}:${t.puerto || 8738}`),
  /** A quién decirle qué se ve aquí, y a quién preguntarle qué se ve en los demás: las teles y también los ordenadores (con la tele
   *  apagada, uno encendido basta). Un ordenador, además, a sí mismo: es a él a quien se lo dicen los móviles. */
  puntos() {
    if (ES_TELE) return this.cajas();
    const p = EN_ESCRITORIO && /:(\d+)\/?$/.exec(Nativo.miDireccion?.() || "");
    return [...new Set([...this.cajas(), ...(p ? [`http://127.0.0.1:${p[1]}`] : []), ...Teles.app.map(t => `http://${t.ip}:${t.puerto || 8738}`)])];      // (primero las teles: es a quien preguntan los avisos)
  },
  miNombre: () => (EN_APP && Nativo.nombre ? Nativo.nombre() : "Este aparato"),

  /** Apuntar en la caja qué se ve en este aparato ("" = nada). La tele lo hace sola desde Android. */
  avisarViendo(que) {
    if (que && que !== this.queAqui) this.heAbierto();
    if (que && !this.viendoAqui) { this._desde = Date.now(); this._suelta = null; }
    // Al cerrar se mira cuánto tarda el proveedor en enterarse (si se ha visto un rato: al abrir y cerrar deprisa ni lo cuenta)
    if (!que && this.viendoAqui && Date.now() - this._desde > 15_000) this._suelta = { t: Date.now() };
    this.viendoAqui = !!que;
    if (this.queAqui !== (que || "")) setTimeout(() => Eventos.lanzar("conexion", this.yaSabido()));          // (con el vídeo en pequeño, se ve arriba)
    this.queAqui = que || "";
    if (!que) { this.ultimoMio = Date.now(); setTimeout(() => this.refrescar(), 8000); }
    if (ES_TELE || !EN_APP) return;
    this.mandarViendo();
    // Mientras se ve algo se repite cada minuto ("latido"): si este aparato se apaga o se cuelga sin
    // avisar, la caja lo olvida a los 3 min en vez de dejarlo "viendo" horas
    clearInterval(this._latido);
    if (que) this._latido = setInterval(() => this.mandarViendo(), 60_000);
  },
  /** Una media de lo que tarda el proveedor en soltar lo que se cierra aquí (segundos), o null si aún no se sabe. */
  tardaEnSoltar() { const l = [...this.tardanzas].sort((a, b) => a - b); return l.length ? l[l.length >> 1] : null; },
  heAbierto() { const t = Date.now(); this.misAperturas = [...this.misAperturas.filter(x => t - x < this.SOLTAR), t]; },
  /** Cuántas de las que cuenta el proveedor pueden ser de aquí. */
  mias() { return Math.max(1, this.misAperturas.filter(x => Date.now() - x < this.SOLTAR && x > this.ultimoCero - 20_000).length); },
  mandarViendo(extra = {}) { for (const c of this.puntos()) this.mandarA(c, extra); },
  /** A cada caja, una cosa detrás de otra: dos a la vez podían llegar cambiadas de orden, y un «ya no veo nada» que se perdía dejaba la cuenta
   *  «en uso» en los demás aparatos tres minutos. Va siempre lo último que pasa aquí, y si no llega se repite un par de veces. */
  _envios: new Map(),
  async mandarA(c, extra) {
    let e = this._envios.get(c);
    if (e) { e.otra = { ...e.otra, ...extra }; return; }
    this._envios.set(c, e = { otra: extra });
    for (let fallos = 0, x = {}; e.otra;) {
      x = { ...x, ...e.otra }; e.otra = null;
      const bien = await pedir(Teles.dir(c, "/viendo"), { aparato: this.miNombre(), que: this.queAqui, latido: true, ...x }, 2000).then(() => true, () => false);
      if (bien) x = {};
      if (bien || e.otra) fallos = 0; else if (++fallos < 3) { await new Promise(ok => setTimeout(ok, 1500)); e.otra ||= {}; }
    }
    this._envios.delete(c);
  },

  /** Qué partido se ve en este móvil (0 = ninguno): para que los avisos de gol de casa no lo destripen. */
  apuntarPartido(id) {
    if (ES_TELE || !EN_APP) return;                     // la tele lo apunta desde Android
    this.mandarViendo({ partido: id });
  },
  queAqui: "",
  /** Se ha cambiado de canal dentro del reproductor: apuntar el nuevo ("" si es gratuito: no ocupa la cuenta). */
  cambiarViendo(que) { if (que ? que !== this.queAqui || !this.viendoAqui : this.viendoAqui) this.avisarViendo(que); },

  /** Qué se ve en los aparatos de casa: [{aparato, que}] (sin este), o null si no se alcanza ninguna caja.
   *  De paso apunta si otro aparato de casa acaba de dejar de ver algo (soltadoHace, en ms). */
  soltadoHace: null,
  async enCasa() {
    const puntos = this.puntos(), listas = (await Promise.all(puntos.map(c => pedir(Teles.dir(c, "/viendo"), null, 1500).catch(() => null)))).filter(Array.isArray);
    if (listas.length < puntos.length || !puntos.length) Teles.buscarSiToca();        // alguno no contesta (¿ha cambiado de dirección?)
    if (!listas.length) return null;
    // Lo que dice cada uno, junto: de cada aparato, lo más reciente (a uno le puede haber llegado el «he cerrado» y a otro no)
    const de = new Map();
    for (const v of listas.flat()) {
      if (!v || v.aparato === this.miNombre()) continue;
      const hace = typeof v.hace === "number" ? v.hace : typeof v.edad === "number" ? v.edad : v.que ? 60_000 : Infinity, y = de.get(v.aparato);
      if (!y || hace < y.cuando) de.set(v.aparato, { ...v, cuando: hace });
    }
    const otros = [...de.values()], hace = otros.filter(v => !v.que && typeof v.hace === "number").map(v => v.hace);
    this.soltadoHace = hace.length ? Math.min(...hace) : null;
    return otros.filter(v => v.que);                                     // (que "" = ve un partido gratis o lo acaba de dejar: no ocupa)
  },

  /**
   * Cómo está ahora: { libre, enUso, maximo, quien: "Tele salón · DAZN 1" | "fuera de casa" | "" , caduca }
   * o null si el proveedor no lo dice. frescos: segundos que vale lo ya sabido.
   */
  async ahora(frescos = 15) {
    if (this.medido && Date.now() - this.horaMedido < frescos * 1000) return this.calcular(this.medido);
    return this.medir(frescos);
  },
  /** Preguntar en casa (siempre) y al proveedor (si lo último suyo tiene más de "frescos" segundos). */
  async medir(frescos = 0) {
    const turno = ++this._turno;
    const [estado, casa] = await Promise.all([Proveedor.estado(frescos), this.enCasa()]);
    if (!estado) return null;
    if (turno < this._aplicado) return this.calcular(this.medido);          // ha llegado tarde: ya hay una medida más nueva
    this._aplicado = turno;
    this.medido = { estado, casa }; this.horaMedido = Date.now();
    this.apuntarCeros(estado, casa);
    // Un uso que nadie de casa explica tiene que seguir ahí un rato para creérselo (ver CONFIRMAR)
    const base = this.calcular(this.medido, false);
    if (base.enUso > 0 && !(casa && casa.length)) this.sinExplicarDesde = this.sinExplicarDesde || this.horaMedido;
    else this.sinExplicarDesde = 0;
    const r = this.calcular(this.medido);
    // (se mide cada pocos segundos: solo se apunta si cambia algo o cada medio minuto)
    const x = { t: this.horaMedido, proveedor: `${estado.enUso}/${estado.maximo}`, casa: casa ? casa.map(v => `${v.aparato}: ${v.que}`) : null,
      aqui: this.viendoAqui ? "viendo" : this.ultimoMio ? `cerró hace ${Math.round((Date.now() - this.ultimoMio) / 1000)} s` : "nada",
      otro: this.soltadoHace != null ? `otro aparato cerró hace ${Math.round(this.soltadoHace / 1000)} s` : "",
      sale: r.dudoso ? "no se sabe: puede ser algo recién cerrado" : r.libre ? "libre" : `en uso${r.quien ? ": " + r.quien : ""}` };
    const u = this.historial[0];
    if (!u || u.proveedor !== x.proveedor || u.sale !== x.sale || JSON.stringify(u.casa) !== JSON.stringify(x.casa)) this.cambioEn = x.t;
    if (!u || x.t - u.t > 28_000 || u.proveedor !== x.proveedor || u.sale !== x.sale || JSON.stringify(u.casa) !== JSON.stringify(x.casa))
      this.historial = [x, ...this.historial].slice(0, 20);
    return r;
  },
  _turno: 0, _aplicado: 0,
  cambioEn: 0,                      // la última vez que cambió algo de lo medido

  ceroDesde: 0,                     // desde cuándo el proveedor dice 0 sin parar (0 = ahora no lo dice)
  ultimoCero: 0,                    // la última vez que dijo 0
  casaDesde: 0,                     // desde cuándo hay alguien de casa viendo algo
  soltadoEn: 0,                     // cuándo dejó de ver algo el último aparato de casa
  apuntarCeros(estado, casa) {
    const t = this.horaMedido;
    if (estado.enUso === 0) { this.ceroDesde = this.ceroDesde || t; this.ultimoCero = Proveedor._hora || t; } else this.ceroDesde = 0;
    this.casaDesde = casa && casa.length ? this.casaDesde || t : 0;
    this.soltadoEn = this.soltadoHace != null ? t - this.soltadoHace : 0;
    this.medirSuelta(estado, casa);
  },

  tardanzas: leerJSON("conexion-tarda", []),      // segundos que ha tardado el proveedor en soltar las últimas cerradas aquí
  _suelta: null, _desde: 0,
  /** Se cerró algo aquí: ¿ha dejado de contarlo ya? (con otro de casa viendo algo no se puede saber) */
  medirSuelta(estado, casa) {
    const s = this._suelta;
    if (!s) return;
    const seg = Math.round((Date.now() - s.t) / 1000);
    if (this.viendoAqui || casa?.length) { this._suelta = null; return; }
    if (estado.enUso > 0 && seg < 900) return;
    this._suelta = null;
    if (seg > 1800) return;                                            // (la app ha estado cerrada: no se sabe cuándo fue)
    this.tardanzas = [...this.tardanzas, seg].slice(-5);
    localStorage.setItem("conexion-tarda", JSON.stringify(this.tardanzas));
  },
  /** Cuánto tiene que durar un uso que nadie explica para darlo por bueno (ms): más de lo que ese proveedor tarda en soltar
   *  lo cerrado. Mientras no se sepa, cinco minutos; si tarda muchísimo, nunca: lo que cuenta no dice nada. */
  esperaFantasma() {
    const m = this.tardaEnSoltar();
    return m == null ? this.SOLTAR : m > 300 ? Infinity : Math.max(this.CONFIRMAR, m * 2000 + 20_000);
  },
  /** ¿Puede ser que el proveedor siga contando algo cerrado en "cuando"? No si han pasado 5 min, ni si después
   *  de cerrarlo ya ha dicho 0 (lo soltó): lo que cuente desde entonces es otra cosa. Se le dan 20 s porque al
   *  abrir y cerrar deprisa puede decir 0 antes de enterarse. */
  sinSoltar(cuando) { return !!cuando && Date.now() - cuando < this.SOLTAR && !(this.ultimoCero > cuando + 20_000); },
  historial: [],                    // las últimas mediciones (Ajustes → Conexión), para ver qué pasa
  sinExplicarDesde: 0,              // desde cuándo el proveedor cuenta un uso que nadie de casa explica
  CONFIRMAR: 40_000,                // lo mínimo que tiene que durar para contarlo (ver esperaFantasma)

  /** Lo último medido, al instante (o null si es viejo o no hay). Es lo que se usa antes de reproducir. */
  yaSabido(maxSegundos = 120) {
    return this.medido && Date.now() - this.horaMedido < maxSegundos * 1000 ? this.calcular(this.medido) : null;
  },

  /** Cuándo se cerró lo último que gastaba la cuenta, aquí o en otro aparato de casa. Si ahora mismo la usa alguien (y se le va a quitar), ya.
   *  Con esto el reproductor sabe si un «no» del proveedor puede ser solo que aún cuenta lo de antes: entonces espera un poco y repite. */
  soltada() {
    const c = this.yaSabido();
    return c && (!c.libre || c.dudoso) ? Date.now() : Math.max(this.ultimoMio, this.soltadoEn);
  },

  /** Volver a medir dentro de un rato: al abrir un canal no se le pregunta nada al proveedor a la vez (algunos tardan más en darlo). */
  refrescarLuego() { clearTimeout(this._luego); this._luego = setTimeout(() => this.refrescar(), 12_000); },

  /** Volver a medir y avisar (evento "conexion") para que la pantalla lo enseñe. */
  async refrescar() {
    const c = await this.medir(this.viendoAqui ? this.ritmo() : 0).catch(() => null);
    Eventos.lanzar("conexion", c);
  },

  /**
   * Medir mientras la app se ve, y al volver a ella (en la tele no se enseña, pero sirve para avisar
   * antes de quitarle la conexión a otro):
   *   · a la caja de casa, cada 10 s (es la red de casa: contesta en milésimas y sabe al momento quién ve qué);
   *   · al proveedor, lo justo (ritmo): cada minuto si todo está tranquilo, y cada 15 s los dos primeros minutos desde que algo
   *     cambia (en uso, un uso sin explicar o algo recién cerrado), para que «en uso» y «libre» salgan cuanto antes. Mientras se
   *     ve algo aquí, nada: lo que contaría es lo de aquí, y es otra petición a un servidor que está mandando el vídeo.
   */
  ritmo() {
    if (this.viendoAqui) return 900;
    if (!this.movido()) return 58;
    return Date.now() - Math.max(this.cambioEn, this.ultimoMio, this.soltadoEn) < 120_000 ? 14 : 28;
  },
  movido() {
    const m = this.medido;
    return !this.viendoAqui && (!!this.sinExplicarDesde || this.sinSoltar(this.ultimoMio) || this.sinSoltar(this.soltadoEn) || (!!(m && (m.estado.enUso > 0 || m.casa?.length)) && Date.now() - this.cambioEn < this.SOLTAR));
  },
  vigilar() {
    if (!EN_APP) return;
    this.refrescar();
    let midiendo = false;
    setInterval(async () => {
      if (document.hidden || midiendo) return;
      // Fuera de casa no hay caja que mirar: solo cuando toque preguntar al proveedor
      if (this.medido && !this.medido.casa && Date.now() - this.horaMedido < this.ritmo() * 1000) return;
      midiendo = true;
      try { Eventos.lanzar("conexion", await this.medir(this.ritmo())); } catch (e) { /* sin red: luego */ }
      midiendo = false;
    }, 10_000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.refrescar(); });
  },

  /**
   * De lo medido a lo que se enseña. Lo que ve ESTE aparato no cuenta como "ocupado", y lo que se acaba
   * de dejar de ver tampoco: el proveedor tarda en soltar una conexión cerrada (con HLS, a veces varios
   * minutos, porque no hay nada que "cerrar": la da por terminada cuando deja de recibir peticiones).
   *   · Viendo algo aquí y nadie más en casa: todo lo que cuenta el proveedor es lo mío (a veces cuenta
   *     una conexión de más al abrir un canal) → libre.
   *   · Recién cerrado aquí o en otro aparato de casa (la caja lo dice: "hace") y nadie ve nada → libre.
   *     (hasta que el proveedor dice 0: ya la ha soltado, y lo que cuente después es otra cosa)
   *   · Alguien de casa viendo algo: en uso ya, aunque el proveedor tarde en contarlo. Si pasado un minuto
   *     sigue diciendo 0, manda él (ese aparato se quedó colgado sin avisar).
   *   · Un uso que nadie de casa explica solo sale si dura más de lo que tarda el proveedor en soltar lo cerrado
   *     (esperaFantasma). Hasta entonces, «dudoso»: ni «en uso» ni «libre», y no se pregunta nada antes de reproducir.
   *   · Pasando canales deprisa, el proveedor puede contar dos o tres de aquí a la vez: se restan tantas como se hayan abierto (mias).
   */
  calcular({ estado, casa }, confirmar = true) {
    const otros = casa ? casa.length : 0;                     // aparatos de casa viendo algo (sin este)
    const recienMio = this.sinSoltar(this.ultimoMio), recienOtro = this.sinSoltar(this.soltadoEn);
    let enUso = estado.enUso;
    if (this.viendoAqui) enUso = casa && !otros ? 0 : Math.max(0, enUso - this.mias());
    else if (casa && !otros && (recienMio || recienOtro)) enUso = 0;
    else if (recienMio) enUso = Math.max(0, enUso - this.mias());      // fuera de casa: lo mío, las que haya abierto aquí hace poco
    const colgado = this.ceroDesde && this.casaDesde && this.horaMedido - Math.max(this.ceroDesde, this.casaDesde) > 60_000;
    if (otros && !colgado) enUso = Math.max(enUso, otros);
    // Uso sin explicar (nadie de casa ve nada): solo si se mantiene CONFIRMAR ms seguidos
    const dudoso = confirmar && enUso > 0 && !otros && (!this.sinExplicarDesde || this.horaMedido - this.sinExplicarDesde < this.esperaFantasma());
    if (dudoso) enUso = 0;
    let quien = "";
    if (otros) quien = casa.map(v => `${v.aparato} · ${v.que}`).join(", ");
    else if (enUso > 0 && casa) quien = "fuera de casa";      // en casa nadie ve nada, pero está en uso
    return { ...estado, enUso, libre: enUso < estado.maximo, quien, dudoso: dudoso && estado.enUso >= estado.maximo };
  },
};
// Se acaba de encontrar una tele o un ordenador mientras aquí se ve algo: que lo sepa ya, sin esperar al siguiente latido
Eventos.escuchar("teles", () => { if (Conexion.viendoAqui && EN_APP && !ES_TELE) Conexion.mandarViendo(); });

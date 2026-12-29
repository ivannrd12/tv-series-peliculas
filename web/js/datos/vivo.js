/* =============================================================================
   datos/vivo.js — Datos del partido que se está viendo (botón «Datos del partido»
   del reproductor). Sin pantallas: lo pinta reproduccion/panel.js.

   Mientras el reproductor tiene puesto un canal con partido (Deportes.enCanal):
     · cada 15 segundos mira cómo va ese partido y los demás de la competición (marcadores.js; ESPN
       renueva el marcador cada 1 a 10 s); lo grande (cambios, estadísticas, onces), cada minuto. Con los datos a la
       vista, más a menudo: cada 7 y cada 25. En el móvil y la tele el ritmo lo lleva el reproductor (alPulso): con el
       vídeo delante, el sistema duerme los relojes de la web y los datos llegaban con más de un minuto de retraso;
     · rehace la clasificación con esos resultados (tablaEnVivo);
     · si un gol de OTRO partido cambia el puesto o la zona de alguno de los
       equipos que ves (o de tus favoritos de esa liga), avisa dentro del reproductor;
     · los goles del partido que estás viendo NUNCA se avisan: su resultado solo se ve al abrir el panel (y si en
       Ajustes no se quieren ver resultados, ni ahí: entra en la clasificación con RETRASO de margen).
   Al cerrar el reproductor se para todo (ni una consulta más).
   ============================================================================= */

const Vivo = {
  RETRASO: 120e3,                 // margen para el resultado del partido que ves si no se puede medir el retraso
  medido: -1,                     // retraso real de la emisión (ms), medido por el reproductor (-1 = no se sabe)
  CADA: 15e3, MIRANDO: 7e3,
  mirando: false, _ultimo: 0,     // ¿están los datos a la vista? · cuándo se miró por última vez
  clave: null, f: null, _t: null,
  vistos: new Map(),              // id → {local, visit, goles} de los partidos vistos en juego (los otros)
  propio: [],                     // [[hora en que se vio, goles]] del partido que se ve
  tabla: null, tablaBase: null, otros: [], hora: 0, resumen: null,
  m: null,                        // cómo va el que se ve, entero (Marcadores.detalle)

  empezar(clave) {
    if (clave === this.clave && this.f) return;
    this.parar();
    const f = Deportes.activo() ? Deportes.enCanal(clave) : null;
    if (!f || f.propio) return;                                // (de los que solo salen en la guía no hay resultados)
    Object.assign(this, { clave, f, vistos: new Map(), propio: [], tabla: null, tablaBase: null, otros: [], hora: 0, medido: -1, resumen: null, m: null });
    Conexion.apuntarPartido(f.id);                             // la caja sabe qué partido se ve (los avisos de gol lo callan)
    this.tick();
    this._t = setInterval(() => this.siToca(), 3500);
  },
  siToca() { if (this.f && Date.now() - this._ultimo >= (this.mirando ? this.MIRANDO : this.CADA) - 500) this.tick(); },
  parar() {
    if (this.f) Conexion.apuntarPartido(0);
    clearInterval(this._t); this._t = null; this.clave = null; this.f = null; this.mirando = false;
  },

  /**
   * Margen para que el resultado del partido que ves entre en la tabla: el retraso medido
   * de la emisión + 30 s (lo que tarda la API en enterarse no cuenta a favor). Sin medir: 2 min.
   */
  margen() { return Marcadores.se() ? 0 : this.medido >= 0 ? this.medido + 30e3 : this.RETRASO; },

  /** ¿Tiene clasificación su competición? */
  conTabla() { return !!(Deportes.competiciones()[this.f.liga]?.tabla ?? COMPETICIONES[this.f.liga]?.[2]); },

  /** Lo que ya se ve en pantalla del partido propio: el último resultado con más de RETRASO. */
  golesPropios(ahora = Date.now()) {
    const ya = this.propio.filter(([t]) => ahora - t >= this.margen());
    return ya.length ? ya.at(-1)[1] : null;
  },

  async tick() {
    const f = this.f;
    if (!f) return;
    this._ultimo = Date.now();
    try {
      if (this.conTabla() && !this.tablaBase) this.tablaBase = await Deportes.clasificacion(f.liga).catch(() => null);
      const ahora = Date.now();
      const avisos = [];
      if (ahora / 1000 >= f.ini - 15 * 60 && this.f === f) {
        const m = await Marcadores.detalle(f, { prisa: true, vale: this.mirando ? 6e3 : undefined });
        if (this.f !== f) return;                                  // se cambió de canal mientras tanto
        this.m = m;
        const vivos = await Deportes.enVivo(f.liga);
        if (this.f !== f) return;
        for (const x of vivos) {
          if (x.id === f.id) {                                     // el que se ve: solo para la tabla, con retraso
            const k = x.goles.join("-");
            if (!this.propio.length || this.propio.at(-1)[1].join("-") !== k) this.propio.push([ahora, x.goles]);
            continue;
          }
          const antes = this.vistos.get(x.id);
          // (solo en fútbol: en baloncesto el marcador cambia cada pocos segundos)
          if (antes && antes.goles.join("-") !== x.goles.join("-") && this.tablaBase && esFutbol(f.liga)) {
            const aviso = this.golQueAfecta(antes, x);
            if (aviso) avisos.push(aviso);
          }
          this.vistos.set(x.id, x);
        }
        this.otros = vivos.filter(x => x.id !== f.id);
      }
      if (this.f === f) this.resumen = await Deportes.resumen(f).catch(() => this.resumen);   // racha y alineaciones (de lo guardado, si es reciente)
      if (this.f !== f) return;
      // En fútbol, la tabla con los resultados en juego; en otros deportes, la de siempre
      this.tabla = !this.tablaBase ? null : esFutbol(f.liga) ? tablaEnVivo(this.tablaBase, this.resultados()) : this.tablaBase;
      this.hora = ahora;
      Eventos.lanzar("vivo", { avisos });
    } catch (e) { /* sin red o sin consultas: se queda lo último */ }
  },

  /** Resultados que entran en la tabla: los otros partidos tal cual y el propio con retraso. */
  resultados(cambiar = null) {
    const r = [...this.vistos.values()].map(x => cambiar && x.id === cambiar.id ? cambiar : x);
    const g = this.golesPropios();
    if (g) r.push({ ...this.f, goles: g });
    return r;
  },

  /** Equipos a vigilar: los dos que se ven y los favoritos que están en esta tabla. */
  vigilados() {
    const ids = new Set([this.f.local.id, this.f.visit.id]);
    for (const e of Deportes.favoritos()) if (e.dep === familiaDe(this.f.liga) && this.tablaBase.some(r => r.id === e.id)) ids.add(e.id);
    return [...ids];
  },

  /** Si el gol (antes → ahora) cambia el puesto o la zona de algún vigilado: el texto del aviso. */
  golQueAfecta(antes, ahora) {
    const t1 = tablaEnVivo(this.tablaBase, this.resultados(antes)), t2 = tablaEnVivo(this.tablaBase, this.resultados(ahora));
    const marco = ahora.goles[0] > antes.goles[0] ? ahora.local : ahora.visit;
    const cambios = [];
    for (const id of this.vigilados()) {
      const a = t1.find(r => r.id === id), b = t2.find(r => r.id === id);
      if (!a || !b || a.pos === b.pos) continue;
      const za = zonaCorta(a.zona), zb = zonaCorta(b.zona);
      const sube = b.pos < a.pos;
      // Bajando importa de dónde sale (Champions); subiendo, adónde entra. Si no hay zona, lo otro.
      const zona = za === zb ? "" : sube ? (zb ? ` y entra en ${zonaTexto(zb)}` : ` y sale ${deZona(zonaTexto(za))}`)
        : (za ? ` y sale ${deZona(zonaTexto(za))}` : ` y entra en ${zonaTexto(zb)}`);
      cambios.push(`${b.n} ${sube ? "sube" : "baja"} al ${b.pos}.º${zona}`);
    }
    if (!cambios.length) return null;
    return `⚽ Gol del ${marco.n} (${ahora.local.n} ${ahora.goles[0]}-${ahora.goles[1]} ${ahora.visit.n}): ${cambios.join("; ")}`;
  },
};

/** El reproductor (Android, iPhone), cada pocos segundos mientras hay un vídeo puesto. */
window.alPulso = () => Vivo.siToca();
/** El reproductor abre o cierra los datos del partido: al abrirlos, lo último ya. */
window.alMirarPartido = si => { Vivo.mirando = !!si; if (si && Vivo.f && Date.now() - Vivo._ultimo > 4000) Vivo.tick(); };

/**
 * Clasificación con resultados en juego encima: a cada equipo se le suman el partido,
 * los puntos y la diferencia de goles; se reordena (puntos, diferencia, puesto de antes)
 * y la zona va con el PUESTO, no con el equipo (el 4.º es Champions sea quien sea).
 */
function tablaEnVivo(tabla, resultados) {
  const filas = tabla.map(r => ({ ...r, antes: r.pos }));
  const por = new Map(filas.map(r => [r.id, r]));
  for (const x of resultados) {
    const l = por.get(x.local.id), v = por.get(x.visit.id);
    if (!l || !v || !x.goles) continue;
    const [gl, gv] = x.goles;
    l.pj++; v.pj++; l.dg += gl - gv; v.dg += gv - gl;
    if (gl > gv) { l.pts += 3; l.g++; v.p++; } else if (gl < gv) { v.pts += 3; v.g++; l.p++; } else { l.pts++; v.pts++; l.e++; v.e++; }
  }
  const zonas = Object.fromEntries(tabla.map(r => [r.pos, r.zona]));
  return filas.sort((a, b) => b.pts - a.pts || b.dg - a.dg || a.antes - b.antes)
    .map((r, i) => ({ ...r, pos: i + 1, zona: zonas[i + 1] ?? r.zona }));
}

/** El reproductor mide cada 30 s cuánto va por detrás de la realidad lo que se ve. */
window.alRetrasoMedido = ms => { Vivo.medido = ms; };

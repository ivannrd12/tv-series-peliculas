// =============================================================================
// datos/avisos.js — Recordatorios de partidos y programas ("Avísame"). Solo en el móvil.
//
// Dos clases de aviso, guardadas en el perfil (se sincronizan con los demás aparatos):
//   - Regla: una palabra (equipo, programa…) + qué tipo de cosa. Ej.: "Barcelona" en
//     fútbol avisa de los partidos de fútbol del Barça, pero no de los de baloncesto.
//   - Un programa concreto de la guía ("avísame de este").
// Cada vez que cambia la guía o los avisos se calcula qué viene en las próximas 36 h y
// se programa en Android (suena con la app cerrada). Si la app está abierta, además
// sale un aviso dentro con un botón para verlo.
// =============================================================================

const DEPORTES = [
  ["futbol", "Fútbol"], ["baloncesto", "Baloncesto"], ["balonmano", "Balonmano"],
  ["tenis", "Tenis"], ["motor", "Motor (F1, MotoGP…)"], ["deporte", "Cualquier deporte"], ["todo", "Cualquier programa"],
];

// Cómo reconocer cada deporte por la competición o el canal. Va en orden: lo más
// concreto primero (la "Copa del Rey de baloncesto" no es la de fútbol).
const PISTAS_DEPORTE = [
  ["baloncesto", /\b(baloncesto|basket|acb|liga endesa|euroliga|euroleague|eurocup|nba|wnba|fiba|copa del rey de baloncesto|supercopa endesa)\b/],
  ["balonmano", /\b(balonmano|asobal|ehf|handball)\b/],
  ["tenis", /\b(tenis|atp|wta|roland garros|wimbledon|us open|open de australia|copa davis|masters 1000)\b/],
  ["motor", /\b(formula 1|f1|motogp|moto2|moto3|gran premio|gp de|rally|dakar|indycar|nascar|superbike)\b/],
  ["futbol", /\b(futbol|laliga|la liga|liga ea|hypermotion|liga f|champions|europa league|conference league|copa del rey|supercopa|premier|serie a|bundesliga|ligue 1|eurocopa|mundial|libertadores|primera rfef|segunda rfef|mls|saudi|uefa|fifa)\b/],
];

// Nombres que se escriben de varias formas (lo escrito por el usuario -> lo que puede salir en la guía)
const ALIAS_EQUIPOS = [
  ["barcelona", "barca", "fc barcelona", "fcb"], ["real madrid", "r madrid"],
  ["atletico", "atletico de madrid", "atleti", "at madrid", "atl madrid"], ["athletic", "athletic club", "ath bilbao"],
  ["real sociedad", "r sociedad"], ["betis", "real betis"], ["sevilla", "sevilla fc"], ["valencia", "valencia cf"],
  ["villarreal", "villarreal cf"], ["celta", "rc celta", "celta de vigo"], ["espanyol", "rcd espanyol"],
  ["osasuna", "ca osasuna"], ["rayo", "rayo vallecano"], ["deportivo", "depor", "rc deportivo"],
  ["burgos", "burgos cf", "san pablo burgos", "recoletas"],
];

const Avisos = {
  // ---------------------------------------------------------------- datos
  /** Reglas y programas del perfil abierto (los vivos). */
  lista() {
    return Object.entries(Perfil.A || {}).filter(([, v]) => v[0]).map(([id, v]) => ({ id, ...v[1] }));
  },
  anadirRegla(texto, deporte) {
    const q = normalizar(texto).replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
    if (!q) return false;
    const id = "r:" + q + "|" + deporte;
    Perfil.A[id] = [1, { q, texto: texto.trim(), d: deporte }, Date.now()];
    Perfil.guardar(); this.programar();
    return true;
  },
  anadirPrograma(canal, ini, titulo) {
    Perfil.A["p:" + canal + "|" + ini] = [1, { canal, ini, titulo }, Date.now()];
    Perfil.guardar(); this.programar();
  },
  quitar(id) {
    if (!Perfil.A[id]) return;
    Perfil.A[id] = [0, null, Date.now()];
    Perfil.guardar(); this.programar();
  },
  tienePrograma: (canal, ini) => !!Perfil.A?.["p:" + canal + "|" + ini]?.[0],

  // ---------------------------------------------------------------- reconocer
  /** ¿De qué deporte es este programa? null si no parece deporte. */
  deporteDe(titulo, canal) {
    const t = normalizar(titulo + " " + (canal.cat || "") + " " + canal.n);
    for (const [d, re] of PISTAS_DEPORTE) if (re.test(t)) return d;
    return canal.t === "Deportes" || / - | vs\.? /.test(titulo) ? "deporte" : null;
  },
  /** Las formas en que puede aparecer lo que escribió el usuario. */
  formas(q) {
    const g = ALIAS_EQUIPOS.find(l => l.includes(q));
    return g ? g : [q];
  },
  coincide(regla, titulo, canal) {
    const t = " " + normalizar(titulo).replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ") + " ";
    if (!this.formas(regla.q).some(f => t.includes(" " + f + " "))) return false;
    if (regla.d === "todo") return true;
    // Para deportes: solo emisiones en directo, ni previas ni resúmenes ni repeticiones
    if (!MARCA_DIRECTO.test(titulo) || NO_PARTIDO.test(titulo)) return false;
    const d = this.deporteDe(titulo, canal);
    if (!d) return false;
    return regla.d === "deporte" || d === regla.d;
  },

  // ---------------------------------------------------------------- calcular
  /** Lo que va a sonar en las próximas 36 h: [{id, ini, fin, titulo, canales:[item], motivo}] */
  proximos() {
    const avisos = this.lista();
    if (!avisos.length || !Catalogo.epg?.canales) return [];
    const { base, canales } = Catalogo.epg, ahora = Date.now() / 1000, hasta = ahora + 36 * 3600;
    const reglas = avisos.filter(a => a.q), sueltos = avisos.filter(a => a.canal);
    const res = new Map();
    const meter = (k, datos, it) => {
      const r = res.get(k) || { ...datos, canales: [] };
      if (!r.canales.some(c => c.c === it.c)) r.canales.push(it);
      res.set(k, r);
    };
    for (const it of canalesGuia("Todos", "")) {
      for (const [a, b, titulo] of canales[it.c] || []) {
        const ini = base + a * 60, fin = base + b * 60;
        if (fin <= ahora || ini > hasta) continue;
        for (const s of sueltos) if (s.canal === it.c && Math.abs(s.ini - ini) < 120)
          meter("p" + it.c + ini, { id: s.id, ini, fin, titulo, motivo: "Programa que marcaste" }, it);
        for (const r of reglas) if (this.coincide(r, titulo, it)) {
          // El mismo partido en varios canales: un solo aviso con todos sus canales
          const k = normalizar(titulo.replace(MARCA_DIRECTO, "").split(" · ")[0]).replace(/[^a-z0-9]/g, "") + "|" + Math.round(ini / 1800);
          meter(k, { id: "a" + k, ini, fin, titulo: titulo.replace(MARCA_DIRECTO, ""), motivo: r.texto }, it);
        }
      }
    }
    return [...res.values()].sort((x, y) => x.ini - y.ini);
  },

  // ---------------------------------------------------------------- programar
  /** Pasa a Android los avisos de las próximas horas (sustituye a los anteriores). */
  programar() {
    if (!ES_MOVIL) return;                     // en la tele no hay avisos
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      const antes = (Ajustes.valores.avisoAntes ?? 10) * 60;
      this.cola = this.proximos().map(p => ({
        id: String(p.id).slice(0, 80), t: Math.round((p.ini - antes) * 1000), ini: p.ini,
        titulo: p.ini - antes > Date.now() / 1000 ? `Empieza a las ${hora(p.ini)}: ${p.titulo}` : `Ya ha empezado: ${p.titulo}`,
        texto: `En ${p.canales.map(c => c.n).slice(0, 3).join(", ")}${p.motivo ? " · Aviso: " + p.motivo : ""}`,
        clave: p.canales[0].c,
      })).filter(a => a.t > Date.now() - 60_000).slice(0, 40);
      if (Nativo.programarAvisos) Nativo.programarAvisos(JSON.stringify(this.cola));
    }, 500);
  },

  /** Con la app abierta: comprobar cada medio minuto si toca avisar (en la tele las notificaciones apenas se ven). */
  vigilar() {
    if (ES_MOVIL) setInterval(() => this.revisar(), 30_000);
  },
  avisados: new Set(),
  revisar() {
    const ahora = Date.now();
    for (const a of this.cola || []) {
      if (a.t > ahora || ahora - a.t > 15 * 60_000 || this.avisados.has(a.id)) continue;
      this.avisados.add(a.id);
      window.mostrarAvisoDentro?.(a);
    }
  },
};

// Recalcular cuando cambia algo que les afecta
for (const e of ["perfil", "guia", "sincronizado", "catalogo"]) Eventos.escuchar(e, () => Avisos.programar());

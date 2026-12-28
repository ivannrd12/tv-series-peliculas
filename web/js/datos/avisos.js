// =============================================================================
// datos/avisos.js — Avisos de partidos y de programas. Solo en el móvil y el ordenador.
//
//   Equipos     de tus equipos favoritos, con los datos de deportes.js: antes de que empiece
//               cada partido (con los escudos y en qué canal), los goles y el final. Qué se
//               avisa se elige una vez para todos (este aparato) y cada equipo se puede callar.
//               Los goles y el final los vigila la app por su cuenta: Goles.java / nativo/goles.js.
//   Partidos    uno suelto, de quien sea (campana en su ficha).
//   Programas   una palabra ("Pasapalabra") o un programa concreto de la guía.
//
// Lo del perfil (se sincroniza): Perfil.A = "x:<equipo>" callado · "m:<id>" partido suelto ·
// "r:<palabra>|<tipo>" palabra · "p:<canal>|<hora>" programa. Lo de este aparato: Ajustes
// (avisoPartido, avisosGol, avisoFinal, avisoRivales, avisoAntes; avisoAntesProgramas).
// Cada vez que cambia algo se calcula lo que viene y se programa en el sistema (suena con la
// app cerrada). Con la app abierta, además, sale una tarjeta con un botón para verlo.
// =============================================================================

/** Cuándo avisa una palabra. Los tipos por deporte son de versiones anteriores: siguen valiendo, pero ya no se crean
 *  (los partidos de un equipo se avisan con sus datos, no buscando su nombre en la guía). */
const TIPOS_AVISO = [["todo", "Siempre que salga"], ["directo", "Solo en directo"]];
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
    return Object.entries(Perfil.A || {}).filter(([id, v]) => v[0] && /^[rpm]:/.test(id)).map(([id, v]) => ({ id, ...v[1] }));
  },
  /** Los de programas y palabras (sin los partidos sueltos). */
  programas() { return this.lista().filter(a => a.q || a.canal); },

  // ---------------------------------------------------------------- equipos y partidos
  /** Qué se avisa de los equipos en este aparato: [ajuste, nombre, explicación]. */
  QUE: [["avisoPartido", "Antes de que empiece", "Con la hora y el canal que lo echa"],
    ["avisosGol", "Goles", "De los partidos de tus equipos"],
    ["avisoFinal", "Resultado final", "Cuando acaba el partido"],
    ["avisoRivales", "Goles que les cambian el puesto", "De otros partidos de su liga"]],
  algoDeEquipos() { return this.QUE.some(([k]) => Ajustes.valores[k]); },
  /** Los favoritos de los que se avisa (los que no están callados). */
  equipos() { return Deportes.favoritos().filter(e => !this.callado(e)); },
  callado: e => !!Perfil.A?.["x:" + Deportes.claveEquipo(e.id, e.dep).slice(2)]?.[0],
  callar(e, si) {
    Perfil.A["x:" + Deportes.claveEquipo(e.id, e.dep).slice(2)] = [si ? 1 : 0, null, Date.now()];
    Perfil.guardar(); this.cambiado();
  },
  /** Que se avise de este equipo: favorito, sin callar y, si aún no se había elegido nada, con lo básico. */
  seguirEquipo(e) {
    if (!Deportes.esFavorito(e.id, e.dep)) Deportes.alternarFavorito(e);
    if (this.callado(e)) this.callar(e, false);
    if (!this.algoDeEquipos()) Ajustes.poner("avisoPartido", true);
    this.cambiado();
  },
  /** Ha cambiado qué se avisa o de quién: decírselo al sistema. */
  cambiado() { this.programar(); Deportes.configurarAvisosGol(); },
  tienePartido: id => !!Perfil.A?.["m:" + id]?.[0],
  alternarPartido(f) {
    const on = !this.tienePartido(f.id), eq = e => ({ id: e.id, n: e.n, l: f.propio ? e.l : logoEquipo(e) });
    Perfil.A["m:" + f.id] = [on ? 1 : 0, on ? { partido: { id: f.id, ini: f.ini, comp: f.comp, liga: f.liga, deporte: f.deporte, ...(f.propio ? { propio: true } : {}), local: eq(f.local), visit: eq(f.visit) } } : null, Date.now()];
    Perfil.guardar(); this.programar();
    return on;
  },
  /** Los partidos de los que hay que avisar en los próximos días: [{...partido, motivo}] (deEquipos: descargados antes). */
  deEquipos: [],
  partidos() {
    const res = new Map(), ahora = Date.now() / 1000, meter = (p, motivo) => { if (!p.sinHora && !p.raro && p.ini > ahora - 2 * 3600 && p.estado !== "post" && !res.has(p.id) && ![...res.values()].some(x => mismoDuelo(x, p))) res.set(p.id, { ...p, motivo }); };
    const hoy = id => Deportes.partidos.find(p => p.id === id);           // (los de hoy y mañana llevan la hora más al día)
    if (Ajustes.valores.avisoPartido && Deportes.activo()) {
      const suyos = this.equipos(), de = p => suyos.find(e => e.dep === (p.deporte || "soccer") && (e.id === p.local.id || e.id === p.visit.id));
      for (const p of [...Deportes.partidos, ...this.deEquipos, ...(suyos.some(e => e.dep === "club") ? Deportes.propios() : [])]) { const e = de(p); if (e) meter(p, e.n); }
    }
    for (const a of this.lista()) if (a.partido) meter({ ...a.partido, ...(hoy(a.partido.id) || {}) }, "Partido que marcaste");
    return [...res.values()].filter(p => p.ini < ahora + 7 * 864e2).sort((a, b) => a.ini - b.ini);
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
    if (regla.d === "directo") return MARCA_DIRECTO.test(titulo) && !NO_PARTIDO.test(titulo);
    // Para deportes: solo emisiones en directo, ni previas ni resúmenes ni repeticiones
    if (!MARCA_DIRECTO.test(titulo) || NO_PARTIDO.test(titulo)) return false;
    const d = this.deporteDe(titulo, canal);
    if (!d) return false;
    return regla.d === "deporte" || d === regla.d;
  },

  // ---------------------------------------------------------------- calcular
  /** Lo que viene: [{id, ini, fin, titulo, canales:[item], motivo, partido?}]. Partidos, de los próximos 7 días; programas, lo que llega la guía (36 h). */
  proximos() {
    const partidos = this.partidos(), dados = Catalogo.epg?.canales ? partidosDeHoy() : [];
    const de = new Map(partidos.map(p => {
      const g = dados.find(x => Deportes.emparejar(x)?.id === p.id);
      return [p.id, { id: "m" + p.id, ini: p.ini, fin: p.ini + (p.deporte && p.deporte !== "soccer" ? 9000 : 6900), titulo: `${p.local.n} – ${p.visit.n}`, canales: g ? g.canales : canalesDelPartido(p).canales, motivo: p.motivo, partido: p }];
    }));
    // Un programa que es uno de esos partidos no se avisa dos veces
    const yaEsta = p => { const c = partidos.length && partidos.find(x => Math.abs(x.ini - p.ini) <= 90 * 60 && equipoEn(x.local, normalizar(p.titulo)) && equipoEn(x.visit, normalizar(p.titulo))); return !!c; };
    return [...de.values(), ...this.deProgramas().filter(p => !yaEsta(p))].sort((x, y) => x.ini - y.ini);
  },
  deProgramas() {
    const avisos = this.programas();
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
  /** Con cuántos segundos de antelación se avisa de un partido (true) o de un programa (false). */
  antes: partido => (Ajustes.valores[partido ? "avisoAntes" : "avisoAntesProgramas"] ?? 10) * 60,
  /** Pasa al sistema los avisos de los próximos días (sustituye a los anteriores). */
  programar() {
    if (!ES_MOVIL) return;                     // en la tele no hay avisos
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      const perfil = Perfil.id;
      await this.traerEquipos();
      if (perfil !== Perfil.id) return;
      const sin = p => p.partido ? "" : ": " + p.titulo;
      this.cola = this.proximos().map(p => {
        const antes = this.antes(!!p.partido), aTiempo = p.ini - antes > Date.now() / 1000, donde = p.canales.map(c => c.n).slice(0, 3).join(", ");
        const cuandoEs = aTiempo ? `Empieza a las ${hora(p.ini)}` : "Ya ha empezado";
        return { id: String(p.id).slice(0, 80), t: Math.round((p.ini - antes) * 1000), ini: p.ini,
          titulo: p.partido ? p.titulo : cuandoEs + sin(p),
          texto: p.partido ? [cuandoEs, p.partido.comp, donde].filter(Boolean).join(", ") : `En ${donde}${p.motivo ? ". Aviso: " + p.motivo : ""}`,
          clave: p.canales[0]?.c || "",
          // De un partido: los escudos y su ficha (allí se elige canal)
          ...(p.partido ? { partido: p.partido.id, ...(l => l.every(u => /^https:/.test(u)) ? { logos: l } : {})([p.partido.local, p.partido.visit].map(logoEquipo)) } : {}) };
      }).filter(a => a.t > Date.now() - 60_000).slice(0, 40);
      if (Nativo.programarAvisos) Nativo.programarAvisos(JSON.stringify(this.cola));
    }, 500);
  },
  /** Próximos partidos de los equipos de los que se avisa (deportes.js los guarda 6 h: no se piden cada vez). */
  async traerEquipos() {
    if (!Ajustes.valores.avisoPartido || !Deportes.activo()) { this.deEquipos = []; return; }
    this.deEquipos = (await Promise.all(this.equipos().map(e => Deportes.proximosDe(e.id, e.dep).catch(() => [])))).flat();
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
for (const e of ["perfil", "guia", "sincronizado", "catalogo", "deportes"]) Eventos.escuchar(e, () => Avisos.programar());

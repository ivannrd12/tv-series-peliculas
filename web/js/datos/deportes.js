/* =============================================================================
   datos/deportes.js — Datos de fútbol: partidos, escudos, clasificación, alineaciones,
   equipos favoritos y competiciones que sigue cada perfil.

   Fuente: los datos públicos de ESPN (los que usan su web y su app): gratis, sin clave
   y sin límite de consultas. No es una API oficial: si un día cambia, se arregla solo
   en la parte «Fuente» de este archivo (espnPartido, espnTabla, espnResumen…).

   Cada dato pasa por tres sitios, en este orden (para ir rápido y no repetir):
     1. lo guardado en este aparato, si aún vale;
     2. lo que ya tenga la caja de casa (GET /deportes?k=…), si se alcanza;
     3. ESPN (y entonces se guarda aquí y se deja en la caja para los demás).
   Fuera de casa no hay caja: se salta el paso 2 y todo sigue funcionando.

   Emparejar: los partidos de la guía (partidosDeHoy, guia.js) se cruzan con los de ESPN
   por los nombres de los equipos y la hora → escudos, competición e id del partido.
   ============================================================================= */

/**
 * Competiciones conocidas (código de ESPN): [nombre, grupo, ¿tiene clasificación?, deporte].
 * Sin deporte = fútbol ("soccer" en ESPN). Los demás deportes: avisos solo del resultado final
 * y clasificación por victorias (no hay puntos ni «qué se juegan»).
 * Cada perfil elige cuáles sigue (Ajustes → Deportes → Competiciones); si no ha elegido
 * nada, se siguen las de POR_DEFECTO.
 */
const COMPETICIONES = {
  "esp.1": ["LaLiga", "España", 1], "esp.2": ["LaLiga Hypermotion", "España", 1],
  "esp.copa_del_rey": ["Copa del Rey", "España", 0], "esp.super_cup": ["Supercopa de España", "España", 0],
  "esp.w.1": ["Liga F", "España", 1], "esp.copa_de_la_reina": ["Copa de la Reina", "España", 0],
  "uefa.champions": ["Champions League", "Europa", 1], "uefa.europa": ["Europa League", "Europa", 1],
  "uefa.europa.conf": ["Conference League", "Europa", 1], "uefa.super_cup": ["Supercopa de Europa", "Europa", 0],
  "uefa.wchampions": ["Champions femenina", "Europa", 1],
  "eng.1": ["Premier League", "Otras ligas", 1], "eng.2": ["Championship", "Otras ligas", 1], "eng.fa": ["FA Cup", "Otras ligas", 0], "eng.league_cup": ["Copa de la Liga inglesa", "Otras ligas", 0],
  "ita.1": ["Serie A", "Otras ligas", 1], "ita.coppa_italia": ["Copa de Italia", "Otras ligas", 0], "ita.super_cup": ["Supercopa de Italia", "Otras ligas", 0],
  "ger.1": ["Bundesliga", "Otras ligas", 1], "ger.dfb_pokal": ["Copa de Alemania", "Otras ligas", 0],
  "fra.1": ["Ligue 1", "Otras ligas", 1], "fra.coupe_de_france": ["Copa de Francia", "Otras ligas", 0],
  "por.1": ["Primeira Liga", "Otras ligas", 1], "ned.1": ["Eredivisie", "Otras ligas", 1], "bel.1": ["Liga belga", "Otras ligas", 1],
  "sco.1": ["Premiership escocesa", "Otras ligas", 1], "tur.1": ["Superliga turca", "Otras ligas", 1],
  "ksa.1": ["Liga saudí", "Otras ligas", 1], "usa.1": ["MLS", "Otras ligas", 1], "mex.1": ["Liga MX", "Otras ligas", 1],
  "arg.1": ["Liga argentina", "Otras ligas", 1], "bra.1": ["Brasileirão", "Otras ligas", 1],
  "conmebol.libertadores": ["Copa Libertadores", "Otras ligas", 0], "conmebol.sudamericana": ["Copa Sudamericana", "Otras ligas", 0],
  "fifa.world": ["Mundial", "Selecciones", 0], "uefa.euro": ["Eurocopa", "Selecciones", 0],
  "uefa.nations": ["Nations League", "Selecciones", 0], "fifa.cwc": ["Mundial de Clubes", "Selecciones", 0],
  "conmebol.america": ["Copa América", "Selecciones", 0], "caf.nations": ["Copa África", "Selecciones", 0],
  "fifa.wwc": ["Mundial femenino", "Selecciones", 0], "uefa.weuro": ["Eurocopa femenina", "Selecciones", 0],
  "fifa.worldq.uefa": ["Clasificación Mundial (Europa)", "Selecciones", 1], "fifa.friendly": ["Amistosos de selecciones", "Selecciones", 0],
  // Baloncesto de aquí: no lo tiene ESPN, sale de baloncesto.js
  "acb": ["Liga Endesa", "Baloncesto", 1, "basketball"], "acb.copa": ["Copa del Rey de baloncesto", "Baloncesto", 0, "basketball"], "acb.supercopa": ["Supercopa Endesa", "Baloncesto", 0, "basketball"],
  "euroliga": ["Euroliga", "Baloncesto", 1, "basketball"], "eurocup": ["EuroCup", "Baloncesto", 1, "basketball"],
  // Otros deportes
  "nba": ["NBA", "Baloncesto", 1, "basketball"], "wnba": ["WNBA", "Baloncesto", 1, "basketball"],
  "mens-college-basketball": ["NCAA (universitario)", "Baloncesto", 0, "basketball"],
  "nfl": ["NFL", "Fútbol americano", 1, "football"], "college-football": ["NCAA de fútbol americano", "Fútbol americano", 0, "football"],
  "nhl": ["NHL", "Hockey hielo", 1, "hockey"], "mlb": ["MLB", "Béisbol", 1, "baseball"],
};
/** Deporte de una competición, como lo llama ESPN en sus direcciones. */
const deporteDe = slug => COMPETICIONES[slug]?.[3] || "soccer";
/** De qué "familia" es un equipo: ESPN da el mismo id a un equipo en todas sus competiciones de fútbol (el Barcelona es
 *  el 83 en LaLiga y en Champions), pero en baloncesto NBA, WNBA y NCAA repiten números para equipos distintos. */
/** Las de baloncesto.js van con los clubes de clubes.js ("club"). */
const familiaDe = slug => Baloncesto.tiene(slug) ? "club" : ({ wnba: "wnba", "mens-college-basketball": "ncaa", "college-football": "ncaaf" })[slug] || deporteDe(slug);
const esFutbol = slug => deporteDe(slug) === "soccer";
const POR_DEFECTO = ["esp.1", "esp.2", "esp.copa_del_rey", "esp.super_cup", "uefa.champions", "uefa.europa", "uefa.europa.conf", "eng.1", "acb", "euroliga", "nba"];
/**
 * Los deportes que salen en Inicio y en Deportes: [clave, nombre, icono, ¿de serie?]. De serie, los que sigue casi todo el mundo; los demás los
 * añade cada uno (Deportes → «Elegir deportes»), y mientras tanto no quitan sitio: están en la Agenda.
 */
const DEPORTES_A_ELEGIR = [["futbol", "Fútbol", "⚽", 1], ["baloncesto", "Baloncesto", "🏀", 1], ["motor", "Motor", "🏎️", 1], ["tenis y padel", "Tenis y pádel", "🎾"], ["futbol americano", "Fútbol americano", "🏈"], ["ciclismo", "Ciclismo", "🚴"], ["balonmano", "Balonmano", "🤾"],
  ["futbol sala", "Fútbol sala", "⚽"], ["rugby", "Rugby", "🏉"], ["boxeo y lucha", "Boxeo y lucha", "🥊"], ["hockey", "Hockey", "🏒"], ["beisbol", "Béisbol", "⚾"], ["golf", "Golf", "⛳"], ["nieve y hielo", "Nieve y hielo", "⛷️"], ["voleibol", "Voleibol", "🏐"], ["otros", "Todos los demás", "🏅"]];
/** Los que se siguen por separado en masculino y en femenino (o los dos). Cómo se sabe: por la competición de ESPN o, en la guía, por cómo la llama. */
const CON_FEMENINO = ["futbol", "baloncesto", "tenis y padel", "ciclismo", "balonmano", "futbol sala", "rugby", "hockey", "golf", "voleibol"];
const LIGA_FEMENINA = /\.w\.|copa_de_la_reina|wchampions|wwc|weuro|^wnba$/, ES_FEMENINO = /femen|\bfem\b|\bfeminin|\(f\)|\bwomen|\bladies\b|\bfrauen|\bliga f\b|\blf (endesa|challenge)|de la reina|\bwta\b|\bwnba\b|\blpga\b|\bwsl\b/;
/** Torneos de niños y juveniles con los nombres de los equipos grandes: un «Real Madrid – Atlético» que no es el que parece. */
const DE_CANTERA = /futures|promises|infantil|alevin|cadete|juvenil|\bsub ?-?1\d|\bu1\d\b|youth|minicopa|torneo internacional laliga/;
/** Qué deporte es, como lo dice la guía (deporteGuia); "" si no hay con qué comparar. */
const juegoDe = slug => esFutbol(slug) ? "futbol" : { basketball: "baloncesto", football: "futbol americano", hockey: "hockey" }[deporteDe(slug)] || "";
/** El número de cada competición de fútbol en ESPN: en «todo el fútbol de un día» solo viene eso. Las que no están aquí salen con el nombre que les da ESPN. */
const NUMERO_LIGA = Object.fromEntries(Object.entries({ "esp.1": 740, "esp.2": 3921, "esp.copa_del_rey": 3951, "esp.super_cup": 8102, "esp.w.1": 20956, "esp.copa_de_la_reina": 20381,
  "uefa.champions": 775, "uefa.europa": 776, "uefa.europa.conf": 20296, "uefa.super_cup": 5462, "uefa.wchampions": 19483, "eng.1": 700, "eng.2": 3914, "eng.fa": 3918, "eng.league_cup": 3920,
  "ita.1": 730, "ita.coppa_italia": 3956, "ita.super_cup": 8103, "ger.1": 720, "ger.dfb_pokal": 3954, "fra.1": 710, "fra.coupe_de_france": 3952, "por.1": 715, "ned.1": 725, "bel.1": 3901, "sco.1": 735, "tur.1": 3946,
  "ksa.1": 21231, "usa.1": 770, "mex.1": 760, "arg.1": 745, "bra.1": 630, "conmebol.libertadores": 783, "conmebol.sudamericana": 5454, "fifa.world": 606, "uefa.euro": 781, "uefa.nations": 2395, "fifa.cwc": 5501,
  "conmebol.america": 780, "caf.nations": 3908, "fifa.wwc": 795, "uefa.weuro": 17915, "fifa.worldq.uefa": 786, "fifa.friendly": 3922 }).map(([slug, n]) => [n, slug]));
/** De los ids de antes (API-Football) a los códigos de ESPN, para no perder lo ya elegido. */
const DE_API_FOOTBALL = { 140: "esp.1", 141: "esp.2", 143: "esp.copa_del_rey", 556: "esp.super_cup", 142: "esp.w.1",
  2: "uefa.champions", 3: "uefa.europa", 848: "uefa.europa.conf", 531: "uefa.super_cup", 39: "eng.1", 135: "ita.1",
  78: "ger.1", 61: "fra.1", 94: "por.1", 88: "ned.1", 1: "fifa.world", 4: "uefa.euro", 5: "uefa.nations", 15: "fifa.cwc" };

/** Escudo de un equipo: el que dio ESPN ({id, l}) o, en fútbol, el de siempre por su id. */
const logoEquipo = e => (e && typeof e === "object" ? (/^club:/.test(e.l) ? Clubes.escudo(e.l) : e.l) || (e.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${e.id}.png` : "")
  : e ? `https://a.espncdn.com/i/teamlogos/soccer/500/${e}.png` : "");
/** El logo de cada competición: su número (o su dirección) en ESPN o, si ESPN no lo tiene, el de Wikipedia. Así sale al momento, se siga o no. */
const LOGOS_LIGA = { "esp.1": 15, "esp.2": 107, "esp.copa_del_rey": 80, "esp.super_cup": 431, "esp.w.1": "t:en/b/b3/Ligafwomen.svg", "esp.copa_de_la_reina": "t:en/4/46/Copa-De-La-Reina-RFEF.svg", "uefa.champions": 2, "uefa.europa": 2310, "uefa.europa.conf": 20296, "uefa.super_cup": 1272, "uefa.wchampions": 2408,
  "eng.1": 23, "eng.2": 24, "eng.fa": 40, "eng.league_cup": 41, "ita.1": 12, "ita.coppa_italia": 2192, "ita.super_cup": "t:en/8/87/Supercoppa_Italiana_logo.svg", "ger.1": 10, "ger.dfb_pokal": 2061, "fra.1": 9, "fra.coupe_de_france": 182, "por.1": 14, "ned.1": 11, "bel.1": 6, "sco.1": 45, "tur.1": 18, "ksa.1": 2488,
  "usa.1": 19, "mex.1": 22, "arg.1": 1, "bra.1": 85, "conmebol.libertadores": 58, "conmebol.sudamericana": 1208, "fifa.world": 4, "uefa.euro": 74, "uefa.nations": 2395, "fifa.cwc": 1932, "conmebol.america": 83, "caf.nations": 76, "fifa.wwc": 60, "uefa.weuro": 2381, "fifa.worldq.uefa": 67, "fifa.friendly": 53,
  nba: "teamlogos/leagues/500/nba.png", wnba: "teamlogos/leagues/500/wnba.png", nfl: "teamlogos/leagues/500/nfl.png", nhl: "teamlogos/leagues/500/nhl.png", mlb: "teamlogos/leagues/500/mlb.png", "mens-college-basketball": "https://a.espncdn.com/redesign/assets/img/icons/NCAASports_MensBasketball.png", "college-football": "https://a.espncdn.com/redesign/assets/img/icons/NCAASports_Football.png",
  acb: "t:commons/e/e7/Liga_Endesa_2019_logo.svg", "acb.copa": "w:en/f/fd/Copa_del_Rey_ACB.png", "acb.supercopa": "w:en/1/14/Supercopa_Endesa.png", eurocup: "w:en/c/c3/Eurocup_new_logo.png" };
/** Las que solo dice la guía de la tele, por cómo las llama. */
const LOGOS_GUIA = [[/primera federacion|primera rfef/, "t:commons/d/d2/Primera_Federaci%C3%B3n.svg"], [/segunda federacion|segunda rfef/, "t:commons/3/36/Segunda_Federaci%C3%B3n.svg"], [/asobal/, "w:en/0/0c/Liga_ASOBAL.png"], [/\blf endesa|liga femenina endesa/, "t:en/b/bd/Liga_Femenina_Endesa.svg"],
  [/top 14/, "w:en/5/5d/Top_14_Logo.png"], [/prem rugby|premiership rugby/, "w:en/a/a8/Gallagher_prem_rugby_logo.png"], [/united rugby/, "t:en/0/07/United_Rugby_Championship_logo.svg"], [/champions cup/, "t:en/6/65/InvestecChampionsCupLogo.svg"], [/seis naciones|six nations/, "w:en/3/3c/Guinness_Men%27s_Six_Nations_logo.jpg"],
  [/division de honor/, "w:en/f/f7/Divisi%C3%B3n_de_Honor_de_Rugby_Logo.jpg"], [/futbol sala|futsal/, "t:en/0/09/Primera_Divisi%C3%B3n_de_Futsal_Logo.png"], [/ok liga/, "t:en/8/8a/OK_Liga_logo.png"], [/ehf|liga de campeones.*balonmano/, "t:commons/c/cf/EHF_Champions_League_Logo_2020.svg"],
  [/supercopa.*(femenin|\(f\))/, "t:en/f/fe/Supercopa-de-Espa%C3%B1a-Femenina-RFEF.svg"], [/youth league/, "t:commons/8/82/UEFA_Youth_League.svg"], [/kings league/, "t:en/c/c4/Kingsleaguelogo.png"]];
function logoLiga(slug) {
  const l = LOGOS_LIGA[slug];
  return !l ? Baloncesto.logo(slug) : typeof l === "number" ? `https://a.espncdn.com/i/leaguelogos/soccer/500/${l}.png` : /^[tw]:/.test(l) ? Escudos.direccion(l) : /^https:/.test(l) ? l : "https://a.espncdn.com/i/" + l;
}
/** El de la competición de un partido (también si solo sale en la guía). */
const logoDe = f => { if (COMPETICIONES[f.liga]) return logoLiga(f.liga); const c = normalizar(f.comp), l = LOGOS_GUIA.find(([re]) => re.test(c)); return l ? Escudos.direccion(l[1]) : logoLiga(ligaDeLaGuia(f.comp, f.juego || "")) || ""; };

const Deportes = {
  ESPN: "https://site.api.espn.com/apis",
  _mem: {},                                     // caché en memoria (además de localStorage)
  _pidiendo: {},                                // misma consulta a la vez: una sola

  /** Datos de fútbol encendidos (Ajustes → Deportes). Sin clave: siempre se puede. */
  activo() { return Ajustes.valores.deportes !== false; },

  /**
   * [{id, dep, n, l}] equipos favoritos del perfil abierto. En el perfil: "e:<id>" (fútbol)
   * o "e:<deporte>:<id>" (los ids de ESPN se repiten entre deportes).
   */
  favoritos() {
    return Object.entries(Perfil.D).filter(([k, v]) => k.startsWith("e:") && v[0]).map(([k, v]) => {
      const [dep, id] = k.slice(2).includes(":") ? k.slice(2).split(":") : ["soccer", k.slice(2)];
      return { id: +id, dep, ...v[1] };
    });
  },
  claveEquipo: (id, dep = "soccer") => "e:" + (dep && dep !== "soccer" ? dep + ":" : "") + id,
  esFavorito(id, dep = "soccer") { const v = Perfil.D[this.claveEquipo(id, dep)]; return !!(v && v[0]); },
  alternarFavorito(equipo) {
    const dep = equipo.dep || "soccer";
    const on = !this.esFavorito(equipo.id, dep);
    Perfil.D[this.claveEquipo(equipo.id, dep)] = [on ? 1 : 0, { n: equipo.n, l: equipo.l || "" }, Date.now()];
    Perfil.guardar();
    this._porCanal = null;
    this.configurarAvisosGol();
    Eventos.lanzar("deportes");
    return on;
  },

  // ------------------------------------------------------------- avisos de gol (móvil, Goles.java)
  /** Pasar a Android si se avisa de goles en este móvil, de qué equipos y qué competiciones mirar. */
  configurarAvisosGol() {
    if (!EN_APP || !ES_MOVIL || !Nativo.avisosGol) return;
    Nativo.avisosGol(JSON.stringify({
      activo: !!(Ajustes.valores.avisosGol || Ajustes.valores.avisoFinal || Ajustes.valores.avisoRivales) && this.activo() && Avisos.equipos().length > 0,
      goles: !!Ajustes.valores.avisosGol, final: !!Ajustes.valores.avisoFinal, rivales: !!Ajustes.valores.avisoRivales,
      favoritos: Avisos.equipos().filter(e => e.dep !== "club").map(e => ({ id: e.id, n: e.n, dep: e.dep })),
      ligas: Object.entries(this.competiciones()).filter(([slug]) => !Baloncesto.tiene(slug)).map(([slug, c]) => ({ slug, tabla: !!c.tabla, dep: deporteDe(slug), fam: familiaDe(slug) })),
      cajas: Conexion.puntos(), nombre: Conexion.miNombre(), firma: Teles.firma(),
    }));
  },

  // ------------------------------------------------------------- competiciones que se siguen
  /** {slug: {n, tabla}} de las competiciones del perfil (o las de por defecto). */
  competiciones() {
    this.migrarCompeticiones();
    const elegidas = Object.entries(Perfil.D).filter(([k]) => k.startsWith("c:") && !/^c:\d+$/.test(k));
    if (!elegidas.length) return Object.fromEntries(POR_DEFECTO.map(id => [id, { n: COMPETICIONES[id][0], tabla: !!COMPETICIONES[id][2] }]));
    return Object.fromEntries(elegidas.filter(([, v]) => v[0]).map(([k, v]) => [k.slice(2), v[1]]));
  },
  /** Lo elegido con la versión anterior (ids de API-Football) pasa a códigos de ESPN, una vez. */
  migrarCompeticiones() {
    const viejas = Object.entries(Perfil.D).filter(([k]) => /^c:\d+$/.test(k));
    if (!viejas.length || Object.keys(Perfil.D).some(k => k.startsWith("c:") && !/^c:\d+$/.test(k))) return;
    const t = Date.now();
    for (const [k, v] of viejas) {
      const slug = DE_API_FOOTBALL[k.slice(2)];
      if (slug) Perfil.D["c:" + slug] = [v[0], { n: COMPETICIONES[slug][0], tabla: !!COMPETICIONES[slug][2] }, t];
    }
    if (!Object.keys(Perfil.D).some(k => k.startsWith("c:") && !/^c:\d+$/.test(k))) return;
    Perfil.guardar();
  },
  sigue(id) { return !!this.competiciones()[id]; },

  // ------------------------------------------------------------- deportes que se ven en Inicio y en Deportes
  /** De qué deporte es un partido de la guía ({equipos, competicion, que, m}) o una prueba ({que}), con las claves de DEPORTES_A_ELEGIR. */
  deporteDe(p) {
    if (DE_CANTERA.test(normalizar(`${p.competicion || ""} ${p.m?.comp || ""}`))) return "otros";
    const k = p.m ? p.m.juego || juegoDe(p.m.liga) || (deporteDe(p.m.liga) === "baseball" ? "beisbol" : "") : p.equipos ? deporteGuia(p.competicion, p.que) || normalizar(familiaDeporte(p.que || "", p.competicion || "")) : normalizar(p.que || "").replace(/ \/ /g, " ");
    return DEPORTES_A_ELEGIR.some(([x]) => x === k) ? k : "otros";
  },
  /** ¿Sale ese deporte? Si no se ha dicho nada, los de serie y los de tus equipos y las competiciones que has elegido. */
  sigueDeporte(k, fem = null) {
    const v = Perfil.D["d:" + k];
    if (fem !== null && CON_FEMENINO.includes(k) && Perfil.D[`d:${k}:${fem ? "f" : "m"}`]?.[0] === 0) return false;       // de este deporte, solo el otro
    if (v) return !!v[0];
    return !!DEPORTES_A_ELEGIR.find(([x]) => x === k)?.[3] || (k !== "otros" && Object.keys(this.competiciones()).some(s => !POR_DEFECTO.includes(s) && this.deporteDe({ m: { liga: s } }) === k));
  },
  alternarDeporte(k) { const on = !this.sigueDeporte(k); Perfil.D["d:" + k] = [on ? 1 : 0, null, Date.now()]; Perfil.guardar(); Eventos.lanzar("deportes"); return on; },
  /** Masculino o femenino, por separado: de los dos, el que se quite. Si se quitan los dos, es que ese deporte no se quiere ver. */
  alternarGenero(k, fem) {
    const clave = f => `d:${k}:${f ? "f" : "m"}`, on = !this.sigueDeporte(k, fem), t = Date.now();
    if (!on && !this.sigueDeporte(k, !fem)) { Perfil.D["d:" + k] = [0, null, t]; Perfil.D[clave(!fem)] = [1, null, t]; } else Perfil.D[clave(fem)] = [on ? 1 : 0, null, t];
    Perfil.guardar(); Eventos.lanzar("deportes");
  },
  esFemenino: p => LIGA_FEMENINA.test(p.m?.liga || "") || ES_FEMENINO.test(normalizar([p.competicion, p.fase, p.equipos, p.m?.comp, p.t, p.sub].filter(Boolean).join(" "))),
  interesa(p) { return !!(p.m?.fav || p.fav) || this.sigueDeporte(this.deporteDe(p), this.esFemenino(p)); },
  /**
   * En qué orden salen: por día y, dentro del día, primero lo que se está jugando. Lo que falta por empezar va por hora, pero lo que más te toca se
   * adelanta unas horas: tu equipo de las 21:00 sale como si fuera a las 15:00. Nunca pasa por delante de lo de un día anterior.
   */
  adelanto(p) {
    if (p.m?.fav || p.fav) return 6;
    if (p.m && this.sigue(p.m.liga)) return 3;                      // una competición que sigues (de serie, las principales)
    const k = this.deporteDe(p);
    return Perfil.D["d:" + k]?.[0] ? 2 : this.sigueDeporte(k, this.esFemenino(p)) ? 1 : 0;
  },
  ordenar(l, ahora = Date.now() / 1000) {
    const puesto = new Map(l.map(p => { const a = this.adelanto(p), vivo = p.ini <= ahora && !p.m?.raro; return [p, [vivo ? 0 : Math.max(0, diasHasta(new Date((p.ini - 6 * 3600) * 1000))), vivo ? 0 : p.m?.raro ? 2 : 1, vivo ? -a : p.ini / 3600 - a, p.ini]]; }));      // (la madrugada es del día de antes)
    return [...l].sort((a, b) => { const x = puesto.get(a), y = puesto.get(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3]; });
  },

  alternarCompeticion(id) {
    // La primera vez que se toca, se apuntan las de por defecto (para que no desaparezcan)
    if (!Object.keys(Perfil.D).some(k => k.startsWith("c:") && !/^c:\d+$/.test(k))) {
      const t = Date.now() - 1;
      for (const d of POR_DEFECTO) Perfil.D["c:" + d] = [1, { n: COMPETICIONES[d][0], tabla: !!COMPETICIONES[d][2] }, t];
    }
    const on = !this.sigue(id);
    Perfil.D["c:" + id] = [on ? 1 : 0, { n: COMPETICIONES[id]?.[0] || id, tabla: !!COMPETICIONES[id]?.[2] }, Date.now()];
    Perfil.guardar();
    this.repartir();
    this.configurarAvisosGol();
    // Una competición nueva: traer ya sus partidos (si se quita, basta con repartir)
    clearTimeout(this._traer);
    if (on) this._traer = setTimeout(() => this.actualizar().catch(() => {}), 1500);
    return on;
  },

  // ------------------------------------------------------------- consultas
  /** Pedir un JSON a ESPN (por Android si se puede: sin límites del navegador). En español: si no, las
   *  selecciones vienen en inglés ("Spain") y no casan con la guía ("España"). */
  async pedirJson(ruta) {
    let texto;
    if (!/[?&]lang=/.test(ruta)) ruta += (ruta.includes("?") ? "&" : "?") + "lang=es&region=es";
    try { texto = await pedirSinNavegador(this.ESPN + ruta); }
    catch (e) { throw new Error("sin conexión con los datos de fútbol"); }
    try { return JSON.parse(texto); } catch (e) { throw new Error("los datos de fútbol han llegado mal"); }
  },

  /**
   * Un dato con nombre: aparato → caja → ESPN. "vale" = cuánto tiempo sirve (ms).
   * hacer() lo pide a ESPN y devuelve ya el dato simplificado (lo que se guarda). "vale" puede ser una función del dato.
   */
  async dato(nombre, vale, hacer) {
    const fresco = x => x && Date.now() - x.t < (typeof vale === "function" ? vale(x.datos) : vale), directo = /^vivo:/.test(nombre);          // (lo que se está jugando cambia a cada momento: ni se guarda ni se pregunta en casa)
    let x = this._mem[nombre];
    if (!fresco(x) && !directo) x = leerJSON("dep:" + nombre);
    if (fresco(x)) return (this._mem[nombre] = x).datos;
    if (this._pidiendo[nombre]) return this._pidiendo[nombre];
    return (this._pidiendo[nombre] = (async () => {
      try {
        if (!directo) for (const c of Conexion.cajas()) {        // ¿lo tiene ya la caja?
          try { const y = await pedir(`${c}/deportes?k=${encodeURIComponent(nombre)}`, null, 1500); if (fresco(y)) return this.guardarDato(nombre, y).datos; break; }
          catch (e) { /* no hay o no responde: siguiente */ }
        }
        const y = { t: Date.now(), datos: await hacer() };
        if (directo) return (this._mem[nombre] = y).datos;
        this.guardarDato(nombre, y);
        for (const c of Conexion.cajas()) pedir(`${c}/deportes`, { k: nombre, ...y }, 2000).catch(() => {});
        return y.datos;
      } catch (e) {
        if (x) return x.datos;                                    // sin red o sin consultas: lo último que hubiera
        throw e;
      } finally { delete this._pidiendo[nombre]; }
    })());
  },
  guardarDato(nombre, y) {
    this._mem[nombre] = y;
    try { localStorage.setItem("dep:" + nombre, JSON.stringify(y)); }
    catch (e) { this.limpiar(1); }                                 // lleno: este se queda solo en memoria
    return y;
  },
  /** Tirar lo guardado hace más de "dias" (partidos de días pasados…): si no, con los meses llenaría el almacén de la app. */
  limpiar(dias = 7) {
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("dep:")) continue;
        const t = leerJSON(k)?.t || 0;
        if (Date.now() - t > (k.startsWith("dep:temp:") ? Math.max(dias, 21) : dias) * 864e5) localStorage.removeItem(k);     // (una temporada entera, más: baloncesto.js)
      }
    } catch (e) { /* sin almacén */ }
  },

  // ------------------------------------------------------------- datos
  /** Cuánto vale la lista de un día: hoy, 30 min (horarios que cambian); otros días, 12 h, pero si vino vacía solo 1 h (puede que aún no estuviera). */
  valeDia: dia => dia === hoyTexto() || dia === hoyTexto(new Date(Date.now() - 864e5)) ? 30 * 60e3 : l => l?.length ? 12 * 3600e3 : 3600e3,
  /** Partidos de una competición un día (YYYY-MM-DD). (Pedir varios días de una vez, «dates=20261226-20270101», ESPN ya no lo deja: error 400.) */
  partidosDia(slug, dia) {
    if (Baloncesto.tiene(slug)) return Baloncesto.partidosDia(slug, dia);
    return this.dato(`dia:${slug}:${dia}`, this.valeDia(dia), async () => {
      const j = await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/scoreboard?dates=${dia.replace(/-/g, "")}`);
      return deLaLista(j).map(e => espnPartido(e, slug));
    });
  },
  /** TODO el fútbol de un día, de todas las competiciones que tiene ESPN, en una sola petición (un sábado, 1 MB). Las que la app no conoce llevan liga "all". */
  futbolDia(dia, vale = this.valeDia(dia)) {
    return this.dato("todo:" + dia, vale, async () => deLaLista(await this.pedirJson(`/site/v2/sports/soccer/all/scoreboard?dates=${dia.replace(/-/g, "")}&limit=500`))
      .map(e => espnPartido(e, NUMERO_LIGA[(/~l:(\d+)/.exec(e.uid) || [])[1]] || "all")));
  },
  /** Un partido por su id: de los de hoy y mañana, de los de otras competiciones que echa la guía o de los días que se han mirado. */
  partido(id) {
    const de = l => l.find(p => p.id === +id);
    return de(this.partidos) || de(this._prestados) || this._propios.get(+id) || this._otrosDias.get(+id)
      || (+id >= 1_300_000_000 && +id < 1_400_000_000 ? Baloncesto.porNumero(+id) : null)
      || (+id >= 1_600_000_000 && Catalogo.epg?.canales ? this.propios().find(p => p.id === +id) : this.deLoGuardado(+id)) || null;
  },
  /** El de un día que se miró en la agenda antes de cerrar la app. (Los que no están se recuerdan: se pregunta mucho por los mismos.) */
  _sinRastro: new Set(),
  deLoGuardado(id) {
    if (this._sinRastro.has(id)) return null;
    this._sinRastro.add(id);
    try {
      for (const k of Object.keys(localStorage)) if (/^dep:(todo|dia):/.test(k)) {
        const texto = localStorage.getItem(k), p = texto.includes(`"id":${id},`) && JSON.parse(texto).datos.find(x => x.id === id);
        if (p) { this._sinRastro.delete(id); this._otrosDias.set(id, p); return p; }
      }
    } catch (e) { /* sin almacén */ }
    return null;
  },

  /** Clasificación: [{pos, id, n, pts, pj, g, e, p, dg, zona}] (el primer grupo). Vale 1 h. */
  clasificacion(slug) {
    if (Baloncesto.tiene(slug)) return Baloncesto.clasificacion(slug);
    return this.dato("tabla:" + slug, 3600e3, async () => espnTabla(await this.pedirJson(`/v2/sports/${deporteDe(slug)}/${slug}/standings`), slug));
  },

  /**
   * Todo lo de un partido que no viene en la lista: racha de los dos, enfrentamientos anteriores, alineaciones y lo que
   * está pasando (vivo: cambios, estadísticas…). Mientras se juega vale 50 s; con alineaciones o acabado, un día; si no, 10 minutos.
   */
  async resumen(f) {
    if (Baloncesto.tiene(f.liga)) return Baloncesto.resumen(f);
    const vale = x => x.vivo?.estado === "in" || Marcadores.enJuego(f) ? (Vivo.mirando && Vivo.f?.id === f.id ? 22e3 : 50e3) : x.vivo?.estado === "post" || (x.alineaciones.length && f.ini > Date.now() / 1000) ? 864e5 : 10 * 60e3;
    return this.dato("resumen:" + f.id, vale, async () => espnResumen(await this.pedirJson(`/site/v2/sports/${deporteDe(f.liga)}/${f.liga}/summary?event=${f.id}`), f));
  },
  async enfrentamientos(f) { return (await this.resumen(f)).h2h; },
  async alineaciones(f) {
    if (f.ini - Date.now() / 1000 > 75 * 60) return [];           // demasiado pronto: ni preguntar
    return (await this.resumen(f)).alineaciones;
  },
  async racha(f) { return (await this.resumen(f)).racha; },

  /** Todos los equipos de una competición (la lista de ESPN, completa aunque la clasificación no lo esté). Vale 1 semana. */
  equiposLiga(slug) {
    if (Baloncesto.tiene(slug)) return Baloncesto.equiposLiga(slug);
    return this.dato("equipos:" + slug, 7 * 864e5, async () => espnEquipos(await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/teams`)));
  },

  /** Equipos de una competición: de su lista o, si ESPN no la da, de la clasificación. */
  async equiposDe(slug) {
    const lista = await this.equiposLiga(slug).catch(() => []);
    return lista.length ? lista : this.clasificacion(slug);
  },

  /** Próximos partidos de un equipo en una competición: [{id, ini, liga, comp, local, visit}]. Vale 6 h. */
  proximos(slug, idEquipo) {
    if (Baloncesto.tiene(slug)) return Baloncesto.proximos(slug, idEquipo);
    return this.dato(`prox:${slug}:${idEquipo}`, 6 * 3600e3, async () => {
      const j = await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/teams/${idEquipo}/schedule${esFutbol(slug) ? "?fixture=true" : ""}`);
      return (j.events || []).map(e => espnPartido({ ...e, status: e.status || e.competitions?.[0]?.status }, slug))
        .filter(p => p.estado === "pre").slice(0, 8);
    });
  },

  /** Próximos partidos de un equipo en todas las competiciones que sigues en las que juega. */
  async proximosDe(id, dep = "soccer") {
    if (dep === "club") {                                         // los de su liga y los que solo diga la guía
      const l = (await Promise.all(Object.keys(Baloncesto.deClub(id)).map(slug => this.proximos(slug, id).catch(() => [])))).flat();
      return [...l, ...this.propios().filter(p => (p.local.id === id || p.visit.id === id) && !l.some(x => mismoDuelo(x, p)))].sort((a, b) => a.ini - b.ini);
    }
    const listas = await Promise.all(Object.entries(this.competiciones()).filter(([slug]) => familiaDe(slug) === dep).map(async ([slug, c]) =>
      c.tabla && !(await this.equiposDe(slug).catch(() => [])).some(e => e.id === id) ? [] : this.proximos(slug, id).catch(() => [])));
    return listas.flat();
  },

  /**
   * Todo lo de un equipo, de TODAS las competiciones que sigues en las que juega:
   * { equipo: {id, n, l, dep}, comps: [{slug, n, tabla, fila}], proximos } (tabla y fila: null en las copas).
   */
  async delEquipo(id, dep = "soccer") {
    const fav = this.favoritos().find(e => e.id === id && e.dep === dep);
    let equipo = fav ? { ...fav } : null, error = null;
    // Las que sigues y, si sale en un partido de hoy de otra (la NFL sin seguirla), también esa
    const otras = [...this._prestados, ...this._otrosDias.values()].filter(p => COMPETICIONES[p.liga] && p.deporte === dep && (p.local.id === id || p.visit.id === id)).map(p => [p.liga, { n: COMPETICIONES[p.liga][0], tabla: !!COMPETICIONES[p.liga][2] }]);
    const comps = (await Promise.all(Object.entries({ ...(dep === "club" ? Baloncesto.deClub(id) : {}), ...Object.fromEntries(otras), ...this.competiciones() }).filter(([slug]) => familiaDe(slug) === dep).map(async ([slug, c]) => {
      try {
        // Con lista de equipos se sabe si juega; en las copas se mira si tiene partidos
        const esta = c.tabla ? (await this.equiposDe(slug)).find(e => e.id === id) : null;
        if (c.tabla && !esta) return null;
        if (esta && !equipo) equipo = { id, dep, n: esta.n, l: esta.l };
        const [tabla, prox] = await Promise.all([c.tabla ? this.clasificacion(slug).catch(() => []) : [], this.proximos(slug, id).catch(() => [])]);
        const fila = tabla.find(r => r.id === id) || null;
        return c.tabla || prox.length ? { slug, n: c.n, tabla: fila ? tabla : null, fila, prox } : null;
      } catch (e) { error = e; return null; }
    }))).filter(Boolean);
    if (!comps.length && error) throw error;
    const ahora = Date.now() / 1000 - 2 * 3600;
    return { equipo, comps, proximos: comps.flatMap(c => c.prox).filter(p => p.ini > ahora).sort((a, b) => a.ini - b.ini).slice(0, 8) };
  },

  /** Colores y balance (total, en casa y fuera) de un equipo en una competición: {co, co2, total, casa, fuera}. Vale 12 h. */
  infoEquipo(slug, id) {
    if (Baloncesto.tiene(slug)) return Baloncesto.infoEquipo(slug, id);
    return this.dato(`info:${slug}:${id}`, 12 * 3600e3, async () => espnInfoEquipo(await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/teams/${id}?lang=es&region=es`)));
  },
  /** Plantilla de un equipo, con goles y asistencias (en fútbol): [{n, num, pos, edad, pais, bandera, goles, asis}]. Vale 24 h. */
  plantilla(slug, id) {
    if (Baloncesto.tiene(slug)) return Promise.resolve([]);        // (no la da)
    return this.dato(`plan:${slug}:${id}`, 24 * 3600e3, async () => espnPlantilla(await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/teams/${id}/roster?lang=es&region=es`)));
  },
  /** Máximos goleadores de una liga de fútbol: [{n, goles, asis, pj, eq: {id, n, l}}]. Es una respuesta grande: vale 24 h. */
  goleadores(slug) {
    return this.dato("gol:" + slug, 24 * 3600e3, async () => {
      const j = await this.pedirJson(`/site/v2/sports/soccer/${slug}/statistics`), l = (j.stats || []).find(x => x.name === "goalsLeaders") || {};
      return (l.leaders || []).slice(0, 12).map(x => {
        const a = x.athlete || {}, st = Object.fromEntries((Array.isArray(a.statistics) ? a.statistics : []).map(k => [k.name, k.value])), t = a.team || {};
        return { n: a.displayName || "?", goles: +x.value || 0, asis: +st.goalAssists || 0, pj: +st.appearances || +(/\d+/.exec(x.displayValue || "") || [0])[0], eq: { id: +t.id || 0, n: t.displayName || t.name || "", l: t.logos?.[0]?.href || "" } };
      });
    });
  },
  /** Partidos ya jugados (los más recientes primero) y su campo: {partidos: [...], campo: {n, ciudad}}. Vale 3 h. */
  jugados(slug, id) {
    if (Baloncesto.tiene(slug)) return Baloncesto.jugados(slug, id);
    return this.dato(`jug:${slug}:${id}`, 3 * 3600e3, async () => {
      const j = await this.pedirJson(`/site/v2/sports/${deporteDe(slug)}/${slug}/teams/${id}/schedule`);
      const veces = new Map();                                       // el campo donde más juega en casa (una final se juega en otro)
      for (const e of j.events || []) {
        const c = e.competitions?.[0] || {}, v = c.venue;
        if (!v?.fullName || !(c.competitors || []).some(x => x.homeAway === "home" && +x.team?.id === id)) continue;
        const x = veces.get(v.fullName) || { n: v.fullName, ciudad: v.address?.city || "", k: 0 };
        x.k++; veces.set(v.fullName, x);
      }
      const campo = [...veces.values()].sort((a, b) => b.k - a.k)[0];
      return { campo: campo ? { n: campo.n, ciudad: campo.ciudad } : null,
        partidos: (j.events || []).map(e => espnPartido({ ...e, status: e.status || e.competitions?.[0]?.status }, slug))
          .filter(p => p.estado === "post").sort((a, b) => b.ini - a.ini).slice(0, 6) };
    });
  },
  /** Foto del estadio, de Wikipedia (gratis y sin clave): {img, pagina} o {} si no hay una que sea seguro suya. */
  fotoCampo(campo) {
    return this.dato((innerWidth > 1500 ? "campoG:" : "campo:") + normalizar(campo.n + " " + campo.ciudad), 6 * 864e5, async () => {
      let error = null;
      for (const [idioma, tipo] of [["es", "estadio"], ["en", "stadium"]]) {          // (la española a veces solo tiene un mapa)
        try {
          const f = fotoDeWikipedia(JSON.parse(await pedirAWikipedia(idioma, `${campo.n} ${tipo} ${campo.ciudad}`)), campo);
          if (f) return { ...f, pagina: `https://${idioma}.wikipedia.org/?curid=${f.id}` };
        } catch (e) { error = e; }
      }
      if (error) throw error;                                        // sin red: no apuntar «no hay»
      return {};
    });
  },

  /** Equipos para elegir favoritos: los de las competiciones con clasificación que se siguen
   *  (de la lista de equipos de ESPN; si no la da, de la clasificación). Cada equipo sale una vez,
   *  con todas sus competiciones en "liga" ("LaLiga · Champions League"). */
  async equipos() {
    const res = new Map(), ligas = Object.entries(this.competiciones()).filter(([, c]) => c.tabla);
    let error = null;
    const listas = await Promise.all(ligas.map(([slug]) => this.equiposDe(slug).catch(e => { error = e; return []; })));
    listas.forEach((lista, i) => {                                 // (en el orden de las competiciones, llegue antes la que llegue)
      const [slug, c] = ligas[i], dep = familiaDe(slug);
      for (const e of lista) {
        const k = this.claveEquipo(e.id, dep), ya = res.get(k);
        if (!ya) res.set(k, { id: e.id, n: e.n, l: e.l, ligas: [c.n], dep });
        else { if (!ya.ligas.includes(c.n)) ya.ligas.push(c.n); ya.l = ya.l || e.l; }
      }
    });
    if (!res.size && error) throw error;
    for (const c of Clubes.lista()) {                             // los clubes de la guía; los de baloncesto pueden haber salido ya con su liga
      const ya = res.get(this.claveEquipo(c.id, "club"));
      if (ya) ya.ligas = [...new Set([...ya.ligas, ...c.ligas])]; else res.set(this.claveEquipo(c.id, "club"), c);
    }
    return [...res.values()].map(e => ({ ...e, liga: e.ligas.join(", ") })).sort((a, b) => a.n.localeCompare(b.n, "es"));
  },

  /** Los que se están jugando de una competición, con su resultado (marcadores.js). */
  async enVivo(slug) { return (await Marcadores.pedir(slug)).filter(p => p.estado === "in"); },

  // ------------------------------------------------------------- emparejar con la guía
  partidos: [],                                  // hoy y mañana, de las competiciones que sigues
  _prestados: [],                                // hoy y mañana, de otras (para sus escudos, su ficha y encontrarlos en la guía)
  _propios: new Map(),                           // los que no tiene ESPN, montados con la guía (clubes.js)
  _otrosDias: new Map(),                         // los de los días que se han mirado en la agenda
  async actualizar() {
    if (!this.activo()) { this._todos = []; this._prestados = []; return this.repartir(); }
    // Desde lo que aún puede estar jugándose (a las 00:20, el partido de anoche) hasta la madrugada de pasado mañana, en días de ESPN
    const dias = diasDeESPN(Date.now() / 1000 - 4 * 3600, finDeHoy() + 24 * 3600);
    const listas = await Promise.all(Object.keys(this.competiciones()).flatMap(slug => dias.map(d => this.partidosDia(slug, d).catch(() => []))));
    this._todos = sinRepetir(listas.flat());
    this.repartir();
    await this.pedirPrestados();
  },
  /**
   * Un partido de una competición que no sigues (la NFL de esta noche en DAZN) también merece sus escudos. Del fútbol se pide todo el de hoy (y el de
   * mañana, si la guía echa alguno de otra competición): así también se encuentran los que un canal da sin decir que van en directo. De lo demás, solo
   * la competición de ese día, y solo si la guía la echa. No cuentan para los avisos ni para «lo que sigues».
   */
  async pedirPrestados() {
    if (!Catalogo.epg?.canales) return;
    const ahora = Date.now() / 1000, sigo = this.competiciones(), pedir = new Set(), futbol = new Set([diaDeESPN(ahora)]);
    for (const p of partidosDeLaGuia(ahora, ahora + 36 * 3600)) {
      const slug = ligaDeLaGuia(p.competicion, p.que);
      if (deporteGuia(p.competicion, p.que) === "futbol") { if (!sigo[slug]) futbol.add(diaDeESPN(p.ini)); continue; }
      if (!slug || sigo[slug]) continue;
      pedir.add(slug + "|" + diaDeESPN(p.ini));
    }
    const listas = await Promise.all([...[...futbol].map(d => this.futbolDia(d, 3 * 3600e3)), ...[...pedir].slice(0, 24).map(k => this.partidosDia(...k.split("|")))].map(l => l.catch(() => [])));
    const antes = this._prestados.length;
    this._prestados = sinRepetir(listas.flat()).filter(p => !sigo[p.liga]);
    if (this._prestados.length || antes) this.repartir();
    this.buscarRepeticiones().catch(() => {});
  },
  /**
   * La guía a veces dice «DIRECTO» de un partido que se jugó hace días (DAZN repone los de la Premier): saldría como si fuera de hoy y sin datos.
   * Si es de una competición que ESPN tiene y ese día no está, se mira si esos dos equipos han jugado hace poco: si es así, es una repetición y no sale.
   */
  _repes: [],                                    // [[equipos, hora]…]
  esRepeticion(equipos, ini) { return this._repes.some(([e, i]) => Math.abs(i - ini) < 7200 && e === normalizar(equipos)); },
  async buscarRepeticiones() {
    const ahora = Date.now() / 1000, antes = this._repes.length;
    for (const p of partidosDeLaGuia(ahora, ahora + 36 * 3600)) {
      const slug = ligaDeLaGuia(p.competicion, p.que);
      if (!slug || Baloncesto.tiene(slug) || !this.emparejar(p)?.propio) continue;
      const [a, b] = p.equipos.split(SEPARA_EQUIPOS), e = Clubes.deLiga(a, slug), rival = Clubes.deLiga(b || "", slug);
      if (!e || !rival) continue;
      const { partidos } = await this.jugados(slug, e.num).catch(() => ({ partidos: [] })), llave = Clubes_llave(rival.n);
      if (partidos.some(x => x.ini > p.ini - 12 * 864e2 && x.ini < p.ini - 5400 && [x.local, x.visit].some(y => [y.n, ...(y.a || [])].some(n => Clubes_llave(n) === llave)))) this._repes.push([normalizar(p.equipos), p.ini]);
    }
    if (this._repes.length > antes) { deUnaVez.hecho.clear(); this.repartir(); }
  },
  /** Los partidos que solo salen en la guía (baloncesto español, balonmano…), hasta donde llegue: el directo de varios días. */
  propios() {
    if (!this.activo() || !Catalogo.epg?.canales) return [];
    const ahora = Date.now() / 1000;
    return partidosDeLaGuia(ahora, ahora + Guia.DIRECTOS).map(p => this.emparejar(p)).filter(f => f?.propio);
  },

  /** Los días que tiene la agenda después de hoy: mañana y los seis siguientes. */
  dias: () => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i + 1); return hoyTexto(d); }),
  /**
   * Todo lo de un día (de las 6:00 a las 6:00; de hoy, lo que queda): { partidos: [{m, ini, liga, canales, fav, sigo}], otros: [lo que no son partidos: motor, esquí…],
   * faltan: [qué no se ha podido cargar], fallo: no se ha podido cargar nada }. Se juntan todas las COMPETICIONES (las sigas o no), el resto del fútbol que
   * tiene ESPN y lo que da la guía de tus canales.
   */
  async delDia(dia) {
    const d0 = new Date(dia + "T06:00:00"), d1 = new Date(d0), ahora = Date.now() / 1000, esHoy = dia === hoyTexto(); d1.setDate(d1.getDate() + 1);
    const desde = esHoy ? Math.min(d0 / 1000, ahora - 4 * 3600) : d0 / 1000, hasta = d1 / 1000, dias = diasDeESPN(desde, hasta);
    const sigo = this.competiciones(), faltan = new Set();
    let bien = 0;
    const de = slug => dias.map(d => this.partidosDia(slug, d).then(l => { bien++; return l; }, () => { faltan.add(COMPETICIONES[slug]?.[0] || slug); return []; }));
    // El fútbol, todo de una vez; si eso falla, al menos lo que sigues, una a una
    const futbol = Promise.all(dias.map(d => this.futbolDia(d))).then(l => { bien++; return l; }, () => { faltan.add("otras ligas de fútbol"); return Promise.all(Object.keys(sigo).filter(esFutbol).flatMap(de)); });
    const listas = !this.activo() ? [] : (await Promise.all([futbol, Promise.all(Object.keys(COMPETICIONES).filter(s => !esFutbol(s)).flatMap(de))])).flat();
    const suyo = m => this.esFavorito(m.local.id, m.deporte) || this.esFavorito(m.visit.id, m.deporte);
    const suyos = sinRepetir(listas.flat()).filter(f => f.ini >= desde && f.ini < hasta && (f.raro ? sigo[f.liga] || suyo(f) : (f.estado !== "post" && (!esHoy || f.ini > ahora - (f.deporte === "soccer" ? 2.1 : 3) * 3600 * (f.estado === "in" ? 1.7 : 1)))));      // («en juego» en unos datos de hace horas, sin internet, ya no lo está)
    for (const f of suyos) this._otrosDias.set(f.id, f);
    this._sinRastro.clear();
    // Lo que echan tus canales: los de ESPN, con su canal; los que ESPN no tiene (Liga Endesa, ASOBAL…), montados con la guía
    const res = new Map(suyos.map(f => [f.id, { m: f, ini: f.ini, liga: f.liga, canales: [] }])), otros = [];
    if (Catalogo.epg?.canales) {
      for (const p of esHoy ? partidosDeHoy() : partidosDeLaGuia(desde, hasta).filter(x => x.ini >= desde)) {
        let f = this.activo() && (elDeLaGuia(suyos, p) || this.emparejar(p));
        if (f?.estado === "post" && !f.raro) continue;                // ha acabado, aunque al canal le quede un rato
        if (f?.sinHora) { f = { ...f, ini: p.ini }; delete f.sinHora; this._otrosDias.set(f.id, f); }      // la hora la sabe la guía
        if (f) res.set(f.id, { m: f, ini: f.ini, liga: f.propio ? ligaDeLaGuia(p.competicion, p.que) || f.liga : f.liga, canales: p.canales });
        else otros.push({ canales: p.canales, ini: p.ini, fin: p.fin, t: p.equipos.replace(SEPARA_EQUIPOS, " – "), sub: p.competicion || p.fase, que: familiaDeporte(p.que, p.competicion) || "Otros deportes" });
      }
      for (const x of buscarEnGuia(suyos.filter(f => !res.get(f.id).canales.length && !f.raro), esHoy ? ahora : desde, hasta)) res.get(x.f.id).canales = x.canales;
      otros.push(...otrosDirectos(esHoy ? ahora : desde, hasta).filter(x => esHoy || x.ini >= desde));
    }
    return { partidos: [...res.values()].map(x => ({ ...x, fav: suyo(x.m), sigo: !!sigo[x.liga] })).sort((a, b) => a.ini - b.ini), otros: otros.sort((a, b) => a.ini - b.ini),
      faltan: [...faltan], fallo: this.activo() && !bien };
  },

  /** El próximo partido de un equipo tuyo, con lo que ya se sabe (sin pedir nada): el de la guía, el de hoy o mañana, o el último que se trajo. */
  _siguiente: new Map(),
  siguienteDe(e) {
    const ahora = Date.now() / 1000, suyo = p => p.deporte === e.dep && (p.local.id === e.id || p.visit.id === e.id) && p.estado !== "post" && p.ini > ahora - (p.estado === "in" ? 5 : 2.2) * 3600;       // (si se está jugando, aunque haya prórroga o sea de los largos)
    const lista = [...this.partidos, ...this._prestados, ...(e.dep === "club" ? this.propios() : []), ...(this._siguiente.get(this.claveEquipo(e.id, e.dep)) || [])].filter(suyo);
    return lista.sort((a, b) => a.ini - b.ini)[0] || null;
  },
  /** Traer los próximos de un equipo (lo guardado vale 6 h). Devuelve el primero, o null. */
  async traerSiguiente(e) {
    const l = await this.proximosDe(e.id, e.dep).catch(() => null);
    if (l) this._siguiente.set(this.claveEquipo(e.id, e.dep), l);
    return this.siguienteDe(e);
  },
  /** Quedarse con los partidos de las competiciones que sigue el perfil (sin consultar nada). */
  repartir() {
    const sigo = this.competiciones();
    this.partidos = (this._todos || []).filter(p => sigo[p.liga]);
    this._emparejados = new Map(); this._propios = new Map(); this._porCanal = null; deUnaVez.hecho.clear();
    Eventos.lanzar("deportes");
  },

  /** Los datos de un partido de la guía ({equipos, ini, competicion}): los de ESPN o, si no lo tiene, los que se montan con la guía (clubes.js). null: es un deporte individual. */
  emparejar(p) {
    if (!this.activo()) return null;
    const clave = p.equipos + p.ini + (p.competicion || "");
    if (this._emparejados.has(clave)) return this._emparejados.get(clave);
    let f = elDeLaGuia([...this.partidos, ...this._prestados], p) || null;
    if (!f && (f = Clubes.partido(p))) this._propios.set(f.id, f);
    this._emparejados.set(clave, f);
    return f;
  },

  /** Canales de la guía que echan un partido (por su id). */
  canalesDe(id) { const p = partidosDeHoy().find(x => this.emparejar(x)?.id === +id), f = this.partido(id); return p ? p.canales : f ? canalesDelPartido(f).canales : []; },
  /** Hora de inicio en la guía (para avisos y grabaciones, que van por la guía). */
  inicioEnGuia(id) { const p = partidosDeHoy().find(x => this.emparejar(x)?.id === +id), f = this.partido(id); return p ? p.ini : f ? canalesDelPartido(f).ini : 0; },

  /** Partido (de la API) que echa un canal ahora o en las próximas 3 h, o null. */
  enCanal(clave) { return this.porCanal().get(clave) || null; },

  /** Mapa canal → partido (se rehace como mucho una vez por minuto: la guía es grande). */
  porCanal() {
    if (this._porCanal && Date.now() - this._porCanalT < 60e3) return this._porCanal;
    const m = new Map(), ahora = Date.now() / 1000;
    if (this.activo() && Catalogo.epg?.canales) for (const p of partidosDeHoy()) {
      if (p.ini > ahora + 3 * 3600) continue;
      const f = this.emparejar(p);
      if (!f || f.raro) continue;                                     // (aplazado: el canal echará otra cosa)
      const x = { ...f, enJuego: p.ini <= ahora, fav: this.esFavorito(f.local.id, f.deporte) || this.esFavorito(f.visit.id, f.deporte) };
      for (const c of p.canales) if (!m.has(c.c)) m.set(c.c, x);
    }
    this._porCanal = m; this._porCanalT = Date.now();
    return m;
  },
  _emparejados: new Map(),
};

// ============================================================================= Fuente (ESPN)
// Lo único que sabe cómo responde ESPN. Si cambian algo, se arregla aquí.

/** /teams/<id> → colores y balance. En fútbol viene suelto (homeWins, awayTies…); en los demás, ya escrito ("10-3"). */
function espnInfoEquipo(j) {
  const t = j.team || {}, items = t.record?.items || [];
  const st = Object.fromEntries((items[0]?.stats || []).map(x => [x.name, x.value])), hay = k => st[k] !== undefined;
  const texto = tipo => items.find(x => x.type === tipo)?.summary || "";
  const v = t.franchise?.venue || t.venue;
  return { co: t.color || "", co2: t.alternateColor || "",
    casa: hay("homeWins") && hay("homeGamesPlayed") && hay("homeTies") ? { g: st.homeWins, e: st.homeTies, p: st.homeLosses, gf: st.homePointsFor, gc: st.homePointsAgainst } : texto("home"),
    fuera: hay("awayWins") && hay("awayGamesPlayed") && hay("awayTies") ? { g: st.awayWins, e: st.awayTies, p: st.awayLosses, gf: st.awayPointsFor, gc: st.awayPointsAgainst } : texto("road"),
    campo: v?.fullName ? { n: v.fullName, ciudad: v.address?.city || "" } : null };
}

/** Puestos en español de España (ESPN los da en inglés o en español de América). */
const PUESTOS = { goalkeeper: "Porteros", defender: "Defensas", midfielder: "Centrocampistas", forward: "Delanteros",
  guard: "Bases y escoltas", center: "Pívots" };
function espnPlantilla(j) {
  const lista = (j.athletes || []).flatMap(a => a.items || [a]);              // (en algunos deportes viene por grupos)
  return lista.map(a => {
    const st = Object.fromEntries((a.statistics?.splits?.categories || []).flatMap(c => c.stats || []).map(x => [x.name, x.value]));
    return { n: a.displayName || a.fullName || "?", num: a.jersey || "", pos: PUESTOS[(a.position?.name || "").toLowerCase()] || a.position?.displayName || "Otros",
      edad: a.age || 0, pais: a.citizenship || "", bandera: a.flag?.href || "", goles: +st.totalGoals || 0, asis: +st.goalAssists || 0, pj: +st.appearances || 0 };
  });
}

/** Buscar en Wikipedia una página con foto. (Pide que cada programa se identifique.) También la usa escudos.js. */
function pedirAWikipedia(idioma, texto, cuantas = 3, ancho = innerWidth > 1500 ? 1920 : 1280, mas = "") {
  const url = `https://${idioma}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=${cuantas}${mas}&prop=pageimages%7Cdescription&piprop=thumbnail%7Cname&pithumbsize=${ancho}&gsrsearch=${encodeURIComponent(texto)}`;
  if (EN_APP && Nativo.pedirWebCon) return pedirSinNavegador(url, { "User-Agent": "TVSP/3 (https://github.com/ivannrd12/tv-series-peliculas)" });
  return EN_APP ? pedirSinNavegador(url) : fetch(url + "&origin=*").then(r => r.text());
}
/** De lo encontrado, la foto de la página que es de verdad ese estadio (nada de mapas, escudos ni la estación de metro de al lado). */
function fotoDeWikipedia(j, campo) {
  const palabras = normalizar(campo.n).split(/[^a-z0-9]+/).filter(p => p.length > 3 && !/^(estadio|stadium|municipal|arena|center|centre|park)$/.test(p));
  for (const p of Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)) {
    const es = /estadio|stadium|arena|pabell|coliseo|recinto|venue|ballpark/.test(normalizar(p.description)), t = normalizar(p.title);
    if (!es || !p.thumbnail || !/\.jpe?g$/i.test(p.pageimage || "") || /map|mapa|logo|escudo|plano/i.test(p.pageimage) || p.thumbnail.width < 600) continue;
    if (!palabras.length || palabras.some(x => t.includes(x))) return { img: p.thumbnail.source, id: p.pageid };
  }
  return null;
}

/** El nombre corto de un equipo; si ESPN lo abrevia ("R Sociedad", "C Palace"), el entero. */
const nombreEquipo = t => { const c = t?.shortDisplayName || t?.displayName || t?.name || "?"; return /(^|\s)\p{L}\.?(\s|$)/u.test(c) && t.displayName ? t.displayName : c; };

const RAROS = { STATUS_POSTPONED: "Aplazado", STATUS_CANCELED: "Cancelado", STATUS_SUSPENDED: "Suspendido", STATUS_ABANDONED: "Suspendido", STATUS_FORFEIT: "No se juega" };
/** Los partidos de una respuesta. Sin la lista (un error que llega como si estuviera bien) no es «no hay partidos»: que no se guarde. */
function deLaLista(j) { if (!Array.isArray(j?.events)) throw new Error("los datos de deportes han llegado mal"); return j.events; }
/** El día en que ESPN apunta un partido: el de Nueva York. De 6:00 a 6:00 de España casi siempre es uno solo (no, en las semanas en que cambia la hora allí y aquí aún no). */
let RELOJ_ESPN = null;
function diaDeESPN(t) {
  try { const p = Object.fromEntries((RELOJ_ESPN ||= new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })).formatToParts(new Date(t * 1000)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; }
  catch (e) { return hoyTexto(new Date((t - 6 * 3600) * 1000)); }
}

/** Los días de ESPN que hay que mirar para ver lo que se juega entre dos horas (segundos), esté donde esté el aparato. */
function diasDeESPN(desde, hasta) {
  const l = new Set();
  for (let t = desde; t < hasta; t += 12 * 3600) l.add(diaDeESPN(t));
  return [...l.add(diaDeESPN(hasta - 1))];
}
/** Los que aún no tienen hora vienen a medianoche de Nueva York, que aquí puede ser el día de antes: se dejan al final de su día. */
const alFinalDelDia = t => new Date(diaDeESPN(t) + "T23:59:00") / 1000;
/** "21:00", o «sin hora». */
const horaDe = f => f.sinHora ? "sin hora" : hora(f.ini);

/** Un partido de ESPN → { id, ini, estado ("pre" | "in" | "post"), liga, comp, ronda, local, visit, goles, min } */
function espnPartido(e, slug) {
  const c = e.competitions?.[0] || {};
  const futbol = esFutbol(slug);
  const eq = lado => { const x = (c.competitors || []).find(k => k.homeAway === lado) || {}, t = x.team || {};
    const n = nombreEquipo(t);
    // Otros nombres con los que lo escribe la guía (NBA: "Golden State Warriors", "Golden State"; "Man City": "Manchester City").
    // En fútbol, la ciudad no: "Madrid" valdría para varios equipos.
    const a = (futbol ? [t.displayName, t.shortDisplayName] : [t.displayName, t.location]).filter(x => x && x !== n);
    return { id: +t.id || 0, n, a, l: t.logo || t.logos?.[0]?.href || "", g: +(x.score?.value ?? x.score) || 0, co: t.color || "", co2: t.alternateColor || "" }; };
  const l = eq("home"), v = eq("away");
  const raro = RAROS[e.status?.type?.name];                                    // (aplazado: ESPN lo da como acabado)
  const ini = Math.round(new Date(e.date) / 1000), sinHora = c.timeValid === false && !raro && (e.status?.type?.state || "pre") === "pre";
  return { id: +e.id, ini: sinHora ? alFinalDelDia(ini) : ini, estado: e.status?.type?.state || "pre", ...(raro ? { raro } : {}), ...(sinHora ? { sinHora: 1 } : {}),
    liga: slug, deporte: familiaDe(slug), comp: COMPETICIONES[slug]?.[0] || c.altGameNote?.split(",")[0] || e.season?.name || "Otras ligas", ronda: e.season?.slug || "",
    local: { id: l.id, n: l.n, a: l.a, l: l.l, co: l.co, co2: l.co2 }, visit: { id: v.id, n: v.n, a: v.a, l: v.l, co: v.co, co2: v.co2 }, goles: [l.g, v.g], min: e.status?.displayClock || "" };
}

/**
 * Clasificación de ESPN → [{pos, id, n, l, pts, pj, g, e, p, dg, pct, grupo, zona}].
 * Fútbol: la tabla de la liga. Otros deportes: todas las conferencias/divisiones juntas,
 * cada equipo con su puesto dentro de la suya (grupo) y ordenadas por grupo.
 */
function espnTabla(j, slug = "") {
  const futbol = !slug || esFutbol(slug);
  // Las tablas pueden venir por conferencias y, dentro, por divisiones: se baja hasta donde haya equipos
  const hojas = n => n.standings?.entries?.length ? [n] : (n.children || []).flatMap(hojas);
  const grupos = futbol ? [j.children?.[0] || j] : (hojas(j).length ? hojas(j) : [j]);
  const filas = [];
  for (const gr of grupos) {
    const lista = (gr.standings?.entries || []).map(x => {
      const st = Object.fromEntries((x.stats || []).map(k => [k.name || k.type, +k.value || 0]));
      // Lo que viene como texto ("12-3", "W4"): balance en casa, fuera, últimos 10 y racha
      const txt = {};
      for (const k of x.stats || []) for (const n of [k.name, k.type]) if (n) txt[String(n).toLowerCase()] = k.summary || k.displayValue || "";
      return { pos: st.rank || st.playoffSeed || 0, id: +x.team?.id || 0, n: nombreEquipo(x.team),
        l: x.team?.logos?.[0]?.href || "", pts: futbol ? st.points || 0 : st.wins || 0,
        pj: st.gamesPlayed || (st.wins || 0) + (st.losses || 0) + (st.ties || 0), g: st.wins || 0, e: st.ties || 0, p: st.losses || 0,
        dg: st.pointDifferential || 0, pct: st.winPercent || 0, grupo: futbol ? "" : ({ East: "Este", West: "Oeste" })[gr.abbreviation] || gr.abbreviation || gr.name || "",
        zona: x.note?.description || "",
        gf: st.pointsFor || 0, gc: st.pointsAgainst || 0, ppg: st.avgPointsFor || 0, oppg: st.avgPointsAgainst || 0,
        casa: txt.home || "", fuera: txt.road || txt.away || "", l10: txt.lasttengames || txt.l10 || "", racha: txt.streak || "" };
    });
    // Sin puesto (algunas tablas): por victorias
    if (lista.some(r => !r.pos)) lista.sort((a, b) => b.pct - a.pct || b.g - a.g).forEach((r, i) => { r.pos = i + 1; });
    filas.push(...lista.sort((a, b) => a.pos - b.pos));
  }
  return filas;
}

/** Lista de equipos de ESPN (/teams) → [{id, n, l}] */
function espnEquipos(j) {
  const lista = j.sports?.[0]?.leagues?.[0]?.teams || [];
  return lista.map(x => x.team || x).filter(t => t && t.id)
    .map(t => ({ id: +t.id, n: nombreEquipo(t), l: t.logos?.[0]?.href || "" }));
}

/** Resumen de un partido de ESPN → { racha: {idEquipo: "VVEDV" (el más reciente al final)}, h2h, alineaciones, vivo } (los dos últimos, en marcadores.js) */
function espnResumen(j, f) {
  const racha = {};
  for (const t of j.lastFiveGames || []) {
    const evs = [...(t.events || [])].sort((a, b) => new Date(a.gameDate) - new Date(b.gameDate));
    racha[+t.team?.id] = evs.map(x => ({ W: "W", D: "D", L: "L" })[x.gameResult] || "").join("");
  }
  // Enfrentamientos: solo los ya jugados (la serie de la NBA trae también el de hoy y los que quedan)
  const jugado = x => {
    const st = x.statusType || x.status?.type || {};
    if (st.completed === true || st.state === "post") return true;
    if (st.completed === false || st.state === "pre" || st.state === "in") return false;
    return new Date(x.date || x.gameDate) / 1000 < Date.now() / 1000 - 4 * 3600;        // sin estado: por la fecha
  };
  const serie = (j.seasonseries || []).find(x => /head/i.test(x.type || "")) || (j.seasonseries || [])[0];
  const deSerie = (serie?.events || []).filter(x => String(x.id) !== String(f.id) && jugado(x)).map(x => {
    const eq = lado => (x.competitors || []).find(k => k.homeAway === lado) || {};
    const l = eq("home"), v = eq("away");
    return { ini: Math.round(new Date(x.date) / 1000), comp: x.competitionName || "",
      local: { id: +l.team?.id || 0, n: nombreEquipo(l.team), l: l.team?.logo || "" },
      visit: { id: +v.team?.id || 0, n: nombreEquipo(v.team), l: v.team?.logo || "" },
      goles: [l.score ?? "-", v.score ?? "-"] };
  });
  // Fútbol: ESPN los da en "headToHeadGames" (desde un equipo: rival, quién jugaba en casa y el marcador)
  const deH2H = [];
  for (const g of j.headToHeadGames || []) {
    const yo = { id: +g.team?.id || 0, n: nombreEquipo(g.team), l: g.team?.logo || g.team?.logos?.[0]?.href || "" };
    for (const x of g.events || []) {
      if (String(x.id) === String(f.id) || !jugado(x)) continue;
      const r = x.opponent || {}, rival = { id: +r.id || 0, n: nombreEquipo(r), l: r.logo || r.logos?.[0]?.href || "" };
      const enCasa = x.homeTeamId ? String(x.homeTeamId) === String(yo.id) : x.atVs !== "@";
      const [gl, gv] = [x.homeTeamScore, x.awayTeamScore];
      deH2H.push({ ini: Math.round(new Date(x.gameDate || x.date) / 1000), comp: x.leagueName || x.leagueAbbreviation || "",
        local: enCasa ? yo : rival, visit: enCasa ? rival : yo, goles: [gl ?? "-", gv ?? "-"] });
    }
  }
  const vistos = new Set();
  const h2h = [...deSerie, ...deH2H].sort((a, b) => b.ini - a.ini)
    .filter(x => { const k = x.ini + ":" + x.local.id; return !vistos.has(k) && vistos.add(k); }).slice(0, 5);
  return { racha, h2h, alineaciones: espnAlineaciones(j), vivo: espnVivo(j, f) };
}

/** ¿Es el mismo partido, sacado de dos sitios? */
const mismoDuelo = (a, b) => a.deporte === b.deporte && a.local.id === b.local.id && a.visit.id === b.visit.id && a.local.id > 0 && Math.abs(a.ini - b.ini) < 3 * 3600;
const sinRepetir = l => { const vistos = new Set(); return l.filter(p => !vistos.has(p.id) && vistos.add(p.id)); };

/** La competición de ESPN de un partido de la guía, por cómo la llama la guía. Va en orden: lo más concreto, primero. */
const LIGAS_GUIA = [["acb", /^(?!.*(\blf\b|femen)).*(\bendesa\b|\bacb\b)/], ["euroliga", /^(?!.*femen).*\beuro(liga|league)\b/], ["eurocup", /^(?!.*(femen|women)).*\beurocup\b/], ["nfl", /\bnfl\b/], ["wnba", /\bwnba\b/], ["nba", /\bnba\b/], ["nhl", /\bnhl\b/], ["mlb", /\bmlb\b/], ["college-football", /ncaa.*(football|bowl)/], ["mens-college-basketball", /ncaa/]];
const LIGAS_GUIA_FUTBOL = [["eng.fa", /\bfa cup\b/], ["eng.league_cup", /carabao|efl cup/], ["eng.2", /championship/], ["eng.1", /premier league/],
  ["ita.super_cup", /supercopa.*ital/], ["ita.coppa_italia", /copp?a.*ital/], ["ita.1", /serie a\b/], ["ger.dfb_pokal", /dfb|copa.*aleman/], ["ger.1", /^(?!.*(2\.|segunda)).*bundesliga/],
  ["fra.coupe_de_france", /coupe de france|copa.*franc/], ["fra.1", /ligue 1|liga francesa(?! \(f)/], ["ned.1", /eredivisie/], ["por.1", /liga portug|primeira liga/], ["bel.1", /belga|jupiler/], ["sco.1", /escoces|scottish/], ["tur.1", /turca|super lig/],
  ["ksa.1", /liga saudi|saudi pro/], ["usa.1", /\bmls\b/], ["mex.1", /liga mx/], ["arg.1", /liga argentina/], ["bra.1", /brasileir/], ["conmebol.libertadores", /libertadores/], ["conmebol.sudamericana", /sudamericana/],
  ["uefa.wchampions", /(champions|campeones).*(\bf\b|femen|women)/], ["uefa.champions", /champions|liga de campeones/], ["uefa.europa", /europa league/], ["uefa.europa.conf", /conference/], ["uefa.super_cup", /supercopa.*europa/],
  ["esp.copa_de_la_reina", /copa de la reina/], ["esp.copa_del_rey", /copa del rey/], ["esp.super_cup", /supercopa.*espan/], ["esp.w.1", /\bliga f\b/], ["esp.2", /hypermotion/], ["esp.1", /laliga|la liga/],
  ["uefa.nations", /nations league|liga de naciones/], ["fifa.worldq.uefa", /clasifica.*mundial/], ["fifa.cwc", /mundial de clubes/], ["conmebol.america", /copa america/], ["caf.nations", /copa.*africa/], ["fifa.friendly", /amistoso.*(seleccion|internacional)/]];
function ligaDeLaGuia(competicion, que = "") {
  const t = normalizar(competicion);
  if (/supercopa.*endesa/.test(t)) return "acb.supercopa";
  if (deporteGuia(competicion, que) === "baloncesto" && /copa del rey/.test(t)) return "acb.copa";
  return (t && ((LIGAS_GUIA.find(([, re]) => re.test(t)) || (deporteGuia(competicion, que) === "futbol" && LIGAS_GUIA_FUTBOL.find(([, re]) => re.test(t))) || [])[0])) || "";
}

const hoyTexto = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * ¿Sale este equipo en el texto de la guía? (ya normalizado)
 * "Atletico Madrid" ↔ "Atlético de Madrid"; "Celta Vigo" ↔ "RC Celta"; "Real Madrid" ≠ "Real Sociedad".
 */
const PALABRAS_GENERICAS = new Set(["fc", "cf", "club", "de", "del", "la", "el", "ud", "cd", "sd", "sad", "cp", "rcd", "ad", "rc", "ca", "sc", "ac", "afc", "real", "city", "united", "madrid", "sporting", "deportivo", "athletic", "atletico", "racing", "union", "manchester"]);
const ALIAS_API_EQUIPOS = { "atletico madrid": ["atleti"], "athletic club": ["athletic"], "rayo vallecano": ["rayo"],
  "paris saint germain": ["psg"], "bayern munchen": ["bayern"], "internazionale": ["inter"], "inter": ["internazionale"],
  "deportivo la coruna": ["deportivo", "depor"], "sporting gijon": ["sporting"], "racing santander": ["racing"],
  "real sociedad": ["la real"], "tottenham hotspur": ["spurs"], "man city": ["manchester city"], "man utd": ["manchester united"],
  "celta vigo": ["rc celta", "celta de vigo"], "turquia": ["turkiye"], "paises bajos": ["holanda"], "chequia": ["republica checa"], "manchester united": ["man united", "man utd"], "manchester city": ["man city"] };
/** De una lista de partidos de ESPN, el que echa la guía: por los dos equipos y la hora (de haber varios —la liga masculina y la femenina a la vez—, el de
 *  hora más parecida) o, si un nombre lo escriben de otra forma («Al Nasser» y «Al Nassr»), por el otro, la misma competición y la hora justa. Y el mismo
 *  deporte: el Real Madrid – Valencia de fútbol y el de baloncesto pueden ser la misma tarde. */
function elDeLaGuia(lista, p) {
  const texto = normalizar(p.equipos), juego = deporteGuia(p.competicion, p.que), dif = x => x.sinHora ? (diaDeESPN(x.ini) === diaDeESPN(p.ini) ? 80 * 60 : 1e9) : Math.abs(x.ini - p.ini), slug = ligaDeLaGuia(p.competicion, p.que);
  // (los de baloncesto.js, con los nombres enteros —«Barcelona Atlètic» es otro equipo— y no los de la femenina)
  const nombres = p.equipos.split(SEPARA_EQUIPOS).map(x => x.trim()).filter(Boolean), otro = OTRO_EQUIPO.test(normalizar(p.competicion));
  const esta = (x, eq) => x.deporte === "club" ? !otro && nombres.some(n => Clubes.esEste(eq, n)) : equipoEn(eq, texto);
  const cerca = lista.filter(x => dif(x) <= 90 * 60 && (!juego || juego === "otro" || !juegoDe(x.liga) || juegoDe(x.liga) === juego)).map(x => [x, esta(x, x.local), esta(x, x.visit)]);
  return cerca.filter(([, l, v]) => l && v).sort(([x], [y]) => dif(x) - dif(y))[0]?.[0] || (slug && cerca.find(([x, l, v]) => (l || v) && x.liga === slug && dif(x) <= 25 * 60)?.[0]);
}
/** ¿Sale este equipo (de un partido de ESPN) en el texto? Por su nombre o, si los tiene, por los otros. */
const equipoEn = (eq, texto) => eq.juego ? deporteGuia(texto) === eq.juego && !OTRO_EQUIPO.test(texto) && Clubes.enTexto(eq, texto)
  : !/\bendesa\b|euroliga|eurocup/.test(texto) && [eq.n, ...(eq.a || [])].some(n => n && equipoEnTexto(n, texto));
function equipoEnTexto(nombre, texto) {
  const n = normalizar(nombre).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const t = " " + texto.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ") + " ";
  const esta = palabra => t.includes(" " + palabra + " ");
  const palabras = n.split(" ");
  if (palabras.every(esta)) return true;                                         // todas sus palabras
  if ((ALIAS_API_EQUIPOS[n] || []).some(a => t.includes(" " + a + " "))) return true;
  // Si no, su palabra más distintiva (la más larga que no sea genérica): "Celta Vigo" → "celta"
  const propia = palabras.filter(p => p.length >= 4 && !PALABRAS_GENERICAS.has(p)).sort((a, b) => b.length - a.length)[0];
  return !!propia && esta(propia);
}

// Avisos de gol: con el perfil abierto (sus favoritos) y cuando se conocen las teles de casa
Eventos.escuchar("perfil", () => Deportes.configurarAvisosGol());
Eventos.escuchar("teles", () => Deportes.configurarAvisosGol());
// Al cambiar de día o con guía nueva: partidos de hoy y mañana
Eventos.escuchar("guia", () => Deportes.actualizar().catch(() => {}));

setTimeout(() => Deportes.limpiar(), 15_000);                     // con la app ya abierta, sin prisa

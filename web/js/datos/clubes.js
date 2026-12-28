/* =============================================================================
   datos/clubes.js — Los clubes que no están en ESPN: baloncesto español y europeo,
   balonmano, fútbol sala, rugby, hockey, Primera Federación…

   La Liga Endesa, la Euroliga y la EuroCup tienen su propia fuente (baloncesto.js). De lo demás, la guía de
   la tele trae los partidos, con su hora y su canal. Con eso se montan igual que los demás:
     Clubes.partido(p)   un partido de la guía → lo mismo que da ESPN ({id, local, visit, comp…}, con propio: true)
     Clubes.escudo(l)    el escudo de verdad (escudos.js) o, si no se conoce, el dibujado
     Clubes.dibujo(l)    un escudo dibujado aquí con las siglas y los colores del club (no es el oficial)
   Los clubes de la tabla se pueden marcar como favoritos y avisan de sus partidos, como los demás.
   ============================================================================= */

/** [id (fijo: va en los favoritos), deporte, nombre, siglas, color, segundo color, otros nombres, dónde juega] */
const TABLA_CLUBES = [
  // Baloncesto: Liga Endesa y Euroliga
  [1, "baloncesto", "Real Madrid", "RMB", "ffffff", "00529f", "", "Liga Endesa, Euroliga"], [2, "baloncesto", "Barça", "FCB", "a50044", "004d98", "barcelona,fc barcelona,barca", "Liga Endesa, Euroliga"],
  [3, "baloncesto", "Unicaja", "UNI", "0a8f4b", "4b2683", "unicaja malaga,baloncesto malaga,malaga", "Liga Endesa"], [4, "baloncesto", "Valencia Basket", "VBC", "f28c00", "111111", "valencia", "Liga Endesa, Euroliga"],
  [5, "baloncesto", "Baskonia", "BAS", "0b2a5b", "c8102e", "kosner baskonia,saski baskonia", "Liga Endesa, Euroliga"], [6, "baloncesto", "Joventut", "CJB", "00834b", "111111", "joventut badalona,asisa joventut,badalona", "Liga Endesa"],
  [7, "baloncesto", "San Pablo Burgos", "BUR", "1b4fa0", "ffd200", "burgos,recoletas salud san pablo burgos,recoletas salud,recoletas salud burgos,silbo san pablo", "Liga Endesa, EuroCup"], [8, "baloncesto", "Bilbao Basket", "BIL", "111111", "e30613", "surne bilbao,surne bilbao basket", "Liga Endesa"],
  [9, "baloncesto", "La Laguna Tenerife", "CAN", "ffd400", "111111", "tenerife,canarias,lenovo tenerife,la laguna tfe,cb canarias", "Liga Endesa, EuroCup"], [10, "baloncesto", "UCAM Murcia", "MUR", "c8102e", "0b2a5b", "murcia", "Liga Endesa"],
  [11, "baloncesto", "Manresa", "MAN", "c8102e", "ffffff", "baxi manresa,kids us manresa,k u manresa,basquet manresa", "Liga Endesa, EuroCup"], [12, "baloncesto", "Zaragoza", "ZAR", "c8102e", "ffffff", "casademont zaragoza,casademont zgz,basket zaragoza", "Liga Endesa"],
  [13, "baloncesto", "Bàsquet Girona", "GIR", "c8102e", "ffffff", "girona,fiatc girona", "Liga Endesa"], [14, "baloncesto", "Río Breogán", "BRE", "5bb5e8", "ffffff", "breogan", "Liga Endesa"],
  [15, "baloncesto", "Andorra", "AND", "0b3b8c", "ffd200", "morabanc andorra,morabanc and,bc andorra", "Liga Endesa"], [16, "baloncesto", "Lleida", "LLE", "6a1b3d", "ffffff", "hiopos lleida,ilerna lleida,forca lleida", "Liga Endesa"],
  [17, "baloncesto", "Obradoiro", "OBR", "0069b4", "ffffff", "monbus obradoiro,monbus obra,obradoiro cab", "Liga Endesa"], [18, "baloncesto", "Básquet Coruña", "COR", "f28c00", "0b2a5b", "leyma coruna,coruna", "Liga Endesa"],
  [19, "baloncesto", "Gran Canaria", "GCA", "ffd400", "005baa", "dreamland gran canaria", "Baloncesto"], [20, "baloncesto", "Granada", "GRA", "c8102e", "111111", "coviran granada", "Baloncesto"],
  [31, "baloncesto", "Panathinaikos", "PAO", "007a3d", "ffffff", "panathinaikos aktor", "Euroliga"], [32, "baloncesto", "Olympiacos", "OLY", "d2001f", "ffffff", "olympiakos,olympiacos piraeus", "Euroliga"], [33, "baloncesto", "Fenerbahçe", "FEN", "0b2a5b", "ffed00", "fenerbahce beko,fenerbahce tarfin", "Euroliga"],
  [34, "baloncesto", "Anadolu Efes", "EFS", "0b2a7a", "ffffff", "efes,anadolu efes istanbul", "Euroliga"], [35, "baloncesto", "Žalgiris", "ZAL", "00693e", "ffffff", "zalgiris kaunas", "Euroliga"], [36, "baloncesto", "Maccabi Tel Aviv", "MTA", "ffd400", "0b2a7a", "maccabi", "Euroliga"],
  [37, "baloncesto", "Hapoel Tel Aviv", "HTA", "d2001f", "ffffff", "hapoel", "Euroliga"], [38, "baloncesto", "Olimpia Milano", "MIL", "d2001f", "ffffff", "milan,milano,armani milan,armani olimpia milan,ea7 emporio armani milan", "Euroliga"], [39, "baloncesto", "Virtus Bolonia", "VIR", "111111", "ffffff", "virtus,virtus bologna,virtus segafredo bolonia", "Euroliga"],
  [40, "baloncesto", "Bayern Múnich", "BAY", "dc052d", "0066b2", "bayern,bayern munich,fc bayern munich", "Euroliga"], [41, "baloncesto", "Partizan", "PAR", "111111", "ffffff", "partizan belgrado,partizan mozzart bet", "Euroliga"], [42, "baloncesto", "Estrella Roja", "CZV", "d2001f", "ffffff", "crvena zvezda,estrella roja belgrado,crvena zvezda meridianbet", "Euroliga"],
  [43, "baloncesto", "ASVEL", "ASV", "111111", "ffffff", "lyon villeurbanne,villeurbanne,ldlc asvel", "Euroliga"], [44, "baloncesto", "Paris Basketball", "PRS", "0b1f3f", "e4c17a", "paris", "Euroliga"], [45, "baloncesto", "Dubai", "DUB", "111111", "c9a14a", "dubai basketball", "Euroliga"], [46, "baloncesto", "Beşiktaş", "BJK", "111111", "ffffff", "besiktas", "Euroliga"], [47, "baloncesto", "Mónaco", "ASM", "c8102e", "e4c17a", "as monaco,as monaco basket", "Baloncesto"],
  // Baloncesto: EuroCup
  [48, "baloncesto", "Aris", "ARI", "ffd400", "111111", "aris salonica,aris thessaloniki", "EuroCup"], [49, "baloncesto", "Derthona", "DER", "111111", "ffffff", "derthona tortona,tortona,baglietto derthona tortona", "EuroCup"], [50, "baloncesto", "Bahçeşehir", "BAH", "c8102e", "0b2a5b", "bahcesehir college,bahcesehir koleji", "EuroCup"],
  [51, "baloncesto", "Balkan Botevgrad", "BLK", "0a7a45", "ffffff", "balkan", "EuroCup"], [52, "baloncesto", "Bosna Sarajevo", "BOS", "6a1b3d", "ffffff", "bosna,bosna bh telecom,bosna bh telecom sarajevo", "EuroCup"], [53, "baloncesto", "Budućnost", "BUD", "0069b4", "ffffff", "buducnost voli,buducnost podgorica", "EuroCup"],
  [54, "baloncesto", "Cedevita Olimpija", "COL", "f28c00", "0a7a45", "cedevita olimpija ljubljana,olimpija ljubljana,cedevita olimp,cedevita", "EuroCup"], [55, "baloncesto", "Bourg", "JLB", "c8102e", "005baa", "jl bourg,bourg en bresse,cosea jl bourg", "EuroCup"], [56, "baloncesto", "Trento", "TRE", "111111", "ffffff", "aquila trento,dolomiti energia trento", "EuroCup"],
  [57, "baloncesto", "Hapoel Jerusalén", "JLM", "d2001f", "111111", "jerusalem,jerusalen,hapoel jlm,hapoel midtown jerusalem", "EuroCup"], [58, "baloncesto", "Le Mans", "MSB", "f28c00", "111111", "le mans sarthe,le mans sarthe basket", "EuroCup"], [59, "baloncesto", "Lietkabelis", "LIE", "c8102e", "111111", "lietkabelis panevezys", "EuroCup"],
  [60, "baloncesto", "London Lions", "LDN", "111111", "ffffff", "london,londres", "EuroCup"], [61, "baloncesto", "Maxima Roma", "RMA", "6a1b3d", "e4c17a", "roma", "EuroCup"], [62, "baloncesto", "Napoli", "NAP", "0069b4", "ffffff", "napoli basketball,napoli basket,napoles", "EuroCup"],
  [63, "baloncesto", "Neptunas", "NEP", "005baa", "ffffff", "neptunas klaipeda", "EuroCup"], [64, "baloncesto", "Chemnitz", "CHE", "f28c00", "111111", "niners chemnitz,niners", "EuroCup"], [65, "baloncesto", "PAOK", "PAO", "111111", "ffffff", "paok salonica,paok thessaloniki", "EuroCup"],
  [66, "baloncesto", "Ulm", "ULM", "f28c00", "111111", "ratiopharm ulm", "EuroCup"], [67, "baloncesto", "Riga Zelli", "RIG", "6a1b3d", "ffffff", "riga", "EuroCup"], [68, "baloncesto", "Roma Basketball", "ROM", "c8102e", "ffd200", "roma", "EuroCup"],
  [69, "baloncesto", "Rostock Seawolves", "ROS", "0b2a5b", "5bb5e8", "rostock", "EuroCup"], [70, "baloncesto", "Šiauliai", "SIA", "ffd400", "111111", "siauliai basketball", "EuroCup"], [71, "baloncesto", "Skyliners", "SKY", "f28c00", "0b2a5b", "skyliners frankfurt,fraport skyliners,frankfurt", "EuroCup"],
  [72, "baloncesto", "Slask Wroclaw", "WKS", "0a7a45", "ffffff", "slask", "EuroCup"], [73, "baloncesto", "Tofaş", "TOF", "0b2a5b", "c8102e", "tofas bursa,bursa", "EuroCup"], [74, "baloncesto", "Türk Telekom", "TTA", "0069b4", "ffffff", "turk telekom ankara", "EuroCup"],
  [75, "baloncesto", "Cluj-Napoca", "UBT", "111111", "ffffff", "u bt cluj,u bt cluj napoca,cluj", "EuroCup"], [76, "baloncesto", "Reyer Venecia", "URV", "6a1b3d", "f28c00", "reyer venice,umana reyer venice,umana reyer venezia,venecia,venezia", "EuroCup"],
  // Balonmano: Liga ASOBAL
  [101, "balonmano", "Barça", "FCB", "a50044", "004d98", "barcelona,fc barcelona,barca", "Liga ASOBAL"], [102, "balonmano", "Ademar León", "ADE", "c8102e", "0b2a5b", "ademar", "Liga ASOBAL"], [103, "balonmano", "Bidasoa Irún", "BID", "ffd400", "0b2a7a", "bidasoa", "Liga ASOBAL"],
  [104, "balonmano", "Granollers", "BMG", "005baa", "ffffff", "fraikin granollers", "Liga ASOBAL"], [105, "balonmano", "Logroño La Rioja", "LOG", "0b2a5b", "c8102e", "logrono", "Liga ASOBAL"], [106, "balonmano", "Torrelavega", "TOR", "f28c00", "111111", "bathco torrelavega", "Liga ASOBAL"], [107, "balonmano", "Cuenca", "CUE", "f28c00", "111111", "rebi cuenca,ciudad encantada", "Liga ASOBAL"], [108, "balonmano", "Atlético Valladolid", "VAL", "4b2683", "ffffff", "recoletas atletico valladolid", "Liga ASOBAL"],
  // Fútbol sala
  [201, "futbol sala", "Barça", "FCB", "a50044", "004d98", "barcelona,fc barcelona,barca", "Primera de fútbol sala"], [202, "futbol sala", "Movistar Inter", "INT", "00a3e0", "0b2a5b", "inter,inter movistar", "Primera de fútbol sala"], [203, "futbol sala", "ElPozo Murcia", "POZ", "c8102e", "ffffff", "elpozo,el pozo murcia", "Primera de fútbol sala"],
  [204, "futbol sala", "Jimbee Cartagena", "CAR", "0b2a5b", "e4007c", "cartagena,jimbee", "Primera de fútbol sala"], [205, "futbol sala", "Palma Futsal", "PAL", "00a551", "0b2a5b", "illes balears palma,palma", "Primera de fútbol sala"], [206, "futbol sala", "Valdepeñas", "VAL", "0069b4", "ffffff", "vina albali valdepenas", "Primera de fútbol sala"],
  [207, "futbol sala", "Jaén", "JAE", "ffd400", "6a1b3d", "jaen fs,jaen paraiso interior", "Primera de fútbol sala"], [208, "futbol sala", "Osasuna Magna", "MAG", "c8102e", "0b2a5b", "xota", "Primera de fútbol sala"], [209, "futbol sala", "Manzanares", "MZN", "005baa", "ffffff", "quesos el hidalgo manzanares", "Primera de fútbol sala"],
];

/** De qué deporte de equipo es, por la competición o por lo que dice la guía ("Deportes, Baloncesto"): "" = individual (sin escudos), "otro" = no se sabe. */
const NOMBRE_DEPORTE = { baloncesto: "Baloncesto", balonmano: "Balonmano", "futbol sala": "Fútbol sala", rugby: "Rugby", hockey: "Hockey", voleibol: "Voleibol", waterpolo: "Waterpolo", "futbol americano": "Fútbol americano", futbol: "Fútbol", otro: "Partido" };
const DEPORTES_GUIA = [["baloncesto", /baloncesto|endesa|euroliga|eurocup|\bacb\b|\bnba\b|basket|\bliga u\b/], ["balonmano", /asobal|balonmano|\behf\b/], ["futbol sala", /futsal|futbol sala/],
  ["rugby", /rugby|top 14|seis naciones/], ["hockey", /ok liga|hockey/], ["voleibol", /voleibol|voley/], ["waterpolo", /waterpolo/], ["futbol americano", /\bnfl\b|futbol americano/], ["", /boxeo|tenis|snooker|esqui|motor|ciclismo|golf|luge|dardos|padel|carrera|invierno|atletismo|programa deportes/],
  ["futbol", /futbol|liga|copa|premier|federacion|serie a|bundes|ligue|champions|europa league|conference league|nations league|uefa|libertadores|sudamericana|eredivisie|\bmls\b|championship|soccer|fussball/]];
const deporteGuia = (...textos) => { const t = normalizar(textos.filter(Boolean).join(" ")); return (DEPORTES_GUIA.find(([, re]) => re.test(t)) || ["otro"])[0]; };

/** Categorías en las que un club juega con otro equipo (femenina, sub-22…): lleva su escudo, pero no es el equipo que se sigue. */
const OTRO_EQUIPO = /\blf\b|femen|women|\(f\)|\bf$|\bliga u\b|\bsub ?-?\d\d|\bu\d\d\b|juvenil|junior|cadete|minicopa/;

const Clubes = {
  porId: new Map(TABLA_CLUBES.map(([id, dep, n, sig, co, co2, otros, liga]) => [id, { id, deporte: dep, n, sig, co, co2, liga, l: "club:" + id, nombres: [n, ...otros.split(",")].filter(Boolean).map(x => Clubes_llave(x)) }])),
  /** Los de la tabla que se llaman así ("roma" puede ser dos). */
  buscar(nombre, deporte) { const k = Clubes_llave(nombre); return [...this.porId.values()].filter(x => x.deporte === deporte && x.nombres.includes(k)); },
  /** Un club que da su liga y no está en la tabla (un recién ascendido): se apunta mientras la app está abierta. */
  apuntar(c) { if (!this.porId.has(c.id)) this.porId.set(c.id, { deporte: "baloncesto", l: "club:" + c.id, ...c }); return this.porId.get(c.id); },
  /** El club que se llama así en ese deporte, o uno hecho con su nombre (sin sitio en la tabla: no se puede hacer favorito). */
  de(nombre, deporte, comp = "") {
    const k = Clubes_llave(nombre), l = this.buscar(nombre, deporte), c = l.length === 1 && l[0];
    if (c) return { ...c, id: OTRO_EQUIPO.test(normalizar(comp)) ? 0 : c.id, n: nombre.length <= 16 ? nombre : c.n };
    // Un equipo de fútbol que ESPN tiene en otra competición: su escudo de verdad
    if (deporte === "futbol") for (const p of [...Deportes.partidos, ...Deportes._prestados]) for (const e of [p.local, p.visit]) if (!e.juego && [e.n, ...(e.a || [])].some(x => Clubes_llave(x) === k)) return { id: 0, n: nombre, l: logoEquipo(e), co: e.co, co2: e.co2 };
    // O de los que se saben de memoria, de esa competición (equipos-liga.js)
    const suyo = this.deLiga(nombre, ligaDeLaGuia(comp, deporte));
    if (suyo) return { id: 0, n: nombre.length <= 18 ? nombre : suyo.n, l: suyo.l, co: suyo.co, co2: suyo.co2 };
    const [co, co2] = COLORES_ESCUDO[numeroDe(k) % COLORES_ESCUDO.length];
    // La llave del final es para su escudo de verdad (escudos.js). En fútbol, el de las tablas solo si es de España: «Cartagena» también es de Colombia
    const llave = (deporte === "futbol" && !/federaci|rfef|copa del rey|copa de la reina/.test(normalizar(comp)) ? "futbol de fuera" : deporte) + "|" + k;
    if (!l.length) Escudos.buscar(llave, nombre);
    return { id: 0, n: nombre, sig: siglas(nombre), co, co2, l: `club:${siglas(nombre)}:${co}:${co2}${l.length ? "" : ":" + llave}` };
  },
  /** Un equipo por su nombre, de los que juegan en esa competición (también en las copas de su país): { num (de ESPN), n, l, co, co2 } o null. */
  _deLiga: new Map(),
  deLiga(nombre, slug) {
    if (!slug || !nombre) return null;
    const k = slug + "|" + Clubes_llave(nombre);
    if (this._deLiga.has(k)) return this._deLiga.get(k);
    const pais = slug.split(".")[0], mujeres = /\.w\.|reina|wchampions/.test(slug), l = this.tabla(mujeres ? /^uefa/.test(slug) ? [] : ["esp.w.1"] : EQUIPOS_LIGA[slug] && !/^(eng|esp)\./.test(slug) ? [slug]
      : /^(uefa|fifa)$/.test(pais) ? ["esp.1", "eng.1", "ita.1", "ger.1", "fra.1", "por.1", "ned.1", "bel.1", "sco.1", "tur.1", "uefa"] : pais === "conmebol" ? ["arg.1", "bra.1"] : Object.keys(EQUIPOS_LIGA).filter(s => s.split(".")[0] === pais && !/\.w\./.test(s)));
    const q = Clubes_llave(nombre).replace(/\butd\b/, "united"), exactos = l.filter(e => e.k === q), texto = normalizar(nombre).replace(/\butd\b\.?/, "united"), casi = exactos.length ? exactos : l.filter(e => equipoEnTexto(e.n, texto));
    // («Real Sociedad B» no es la Real: un filial no lleva el escudo por parecerse)
    const e = casi.length === 1 && (exactos.length || !/\b(b|ii|sub ?\d+|castilla|atletic|promesas)$/.test(q)) ? casi[0] : null;
    this._deLiga.set(k, e);
    return e;
  },
  _tablas: {},
  tabla(ligas) {
    return ligas.flatMap(s => this._tablas[s] ||= (EQUIPOS_LIGA[s] || "").split("|").filter(Boolean).map(x => { const [n, num, co, co2] = x.split(";"), otro = !/\./.test(s) && s !== "uefa";
      return { n, num, co, co2, k: Clubes_llave(n), l: otro ? `https://a.espncdn.com/i/teamlogos/${s}/500/${num}.png` : `https://a.espncdn.com/i/teamlogos/soccer/500/${num}.png` }; }));
  },
  /** ¿Se llama así este equipo de un partido? (por cualquiera de sus nombres, enteros: «Barcelona Atlètic» no es el Barça) */
  esEste(eq, nombre) { const k = Clubes_llave(nombre); return this.nombresDe(eq).includes(k); },
  /** ¿Sale en este texto de la guía (sin tildes)? */
  enTexto(eq, texto) { const t = ` ${Clubes_llave(texto)} `; return this.nombresDe(eq).some(n => n.length > 2 && t.includes(` ${n} `)); },
  nombresDe(eq) { return this.porId.get(eq.id)?.nombres || [eq.n, ...(eq.a || [])].map(x => Clubes_llave(x)); },
  /** Un partido de la guía ({equipos, competicion, que, fase, ini}) con la forma de los de ESPN; null si es un deporte individual. */
  partido(p) {
    const deporte = deporteGuia(p.competicion, p.que), otro = OTRO_EQUIPO.test(normalizar(p.competicion)) ? "|f" : "", [a, b] = p.equipos.split(SEPARA_EQUIPOS);
    if (!deporte || !b) return null;
    const visitaPrimero = /\s@\s|\sat\s/i.test(p.equipos), eq = x => { const c = this.de(x.trim(), deporte, p.competicion); return { id: c.id, n: c.n, l: c.l, co: c.co, co2: c.co2 }; };
    const [local, visit] = visitaPrimero ? [eq(b), eq(a)] : [eq(a), eq(b)], dia = hoyTexto(new Date((p.ini - 6 * 3600) * 1000));
    return { id: 1_600_000_000 + numeroDe(Clubes_llave(local.n) + "|" + Clubes_llave(visit.n) + "|" + dia + "|" + deporte + otro) % 500_000_000, propio: true, juego: deporte,
      ini: p.ini, estado: "pre", liga: "guia:" + deporte, deporte: "club", comp: p.competicion || NOMBRE_DEPORTE[deporte], ronda: "", fase: p.fase || "", local, visit, goles: [0, 0], min: "" };
  },
  /** Para elegirlos como favoritos, junto a los de ESPN. */
  lista() { return [...this.porId.values()].map(c => ({ id: c.id, n: c.n, l: c.l, dep: "club", liga: c.liga, ligas: c.liga.split(", ") })); },
  /** Su escudo: "club:7" (de la tabla) o "club:TER:c1:c2:futbol|teruel". El de verdad si se conoce (escudos.js) y, si no, el dibujado. */
  escudo(l) { return Escudos.real(l) || this.dibujo(l); },
  /** Un dibujo propio, no el oficial. */
  _dibujos: new Map(), _deDibujo: new Map(),
  dibujo(l) {
    if (this._dibujos.has(l)) return this._dibujos.get(l);
    const [, a, b, c] = l.split(":"), t = b ? null : this.porId.get(+a), sig = t ? t.sig : a || "", hex = (x, si) => /^[0-9a-f]{6}$/i.test(x || "") ? x : si, co = hex(t ? t.co : b, "333333"), co2 = hex(t ? t.co2 : c, "ffffff");
    const claro = Color.luz("#" + co) > .58;                       // letras oscuras si el fondo es claro
    const u = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="200" height="200" data-n="${this._dibujos.size}"><defs><clipPath id="c"><path d="M50 4 90 14v34c0 25-17 40-40 48C27 88 10 73 10 48V14z"/></clipPath></defs><g clip-path="url(#c)"><rect width="100" height="100" fill="#${co}"/><path d="M0 66h100v34H0z" fill="#${co2}"/></g><path d="M50 4 90 14v34c0 25-17 40-40 48C27 88 10 73 10 48V14z" fill="none" stroke="#${co2}" stroke-width="5"/><text x="50" y="52" font-family="Archivo,Arial,sans-serif" font-weight="800" font-size="${sig.length > 3 ? 24 : 30}" text-anchor="middle" fill="${claro ? "#111" : "#fff"}">${sig.replace(/[^\p{L}\d]/gu, "")}</text></svg>`);
    this._dibujos.set(l, u); this._deDibujo.set(u, l);
    return u;
  },
};
/** Un nombre sin tildes, mayúsculas ni signos: "Kids&Us Manresa" → "kids us manresa". */
function Clubes_llave(t) { return normalizar(t.replace(/&amp;/g, "&")).replace(/[^a-z0-9]+/g, " ").trim(); }
/** Un número fijo para cada texto. */
function numeroDe(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; }
/** "Unió Esportiva Santboiana" → "UES" · "Teruel" → "TER" · "Leeds United" → "LEE" */
function siglas(n) {
  const todas = Clubes_llave(n).split(" ").filter(Boolean), p = todas.filter(x => !/^(de|del|la|el|los|las|y|al|as|ac|afc|ca|cb|cd|cf|fc|rc|rcd|sc|sd|ssc|ud|us|club|real|united|city|town|rovers|basket|rugby|futsal)$/.test(x));
  return (p.length > 2 ? p.map(x => x[0]).join("").slice(0, 3) : (p.find(x => x.length > 2) || p[0] || todas.join("")).slice(0, 3)).toUpperCase();
}
const COLORES_ESCUDO = [["1b4fa0", "ffffff"], ["c8102e", "ffffff"], ["0a7a45", "ffffff"], ["6a1b3d", "e4c17a"], ["111111", "ffffff"], ["f28c00", "111111"], ["0b2a5b", "ffd200"], ["4b2683", "ffffff"], ["5bb5e8", "0b2a5b"], ["b01f5b", "ffffff"]];

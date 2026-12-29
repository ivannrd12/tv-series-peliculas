"""Deportes y su agenda: qué va en directo según la guía (títulos reales de la guía), qué hay cada día y qué pasa si algo no se puede cargar."""
import datetime
import gzip
from html import escape

from pruebas import GUIA_FALSA, R, preparado, prueba

HOY = datetime.datetime.now().astimezone()


def t(dias, hora):
    """Segundos de «dentro de tantos días, a tal hora» (la de aquí)."""
    h, m = hora.split(":")
    return int((HOY.replace(hour=int(h), minute=int(m), second=0, microsecond=0) + datetime.timedelta(days=dias)).timestamp())


def xmltv(programas):
    """[(canal, segundo en que empieza, minutos, título, qué es)] → la guía, como la de verdad (comprimida)."""
    f = lambda s: datetime.datetime.fromtimestamp(s, datetime.timezone.utc).strftime("%Y%m%d%H%M%S +0000")
    canales = "".join(f'<channel id="{escape(c)}"><display-name>{escape(c)}</display-name></channel>\n' for c in dict.fromkeys(p[0] for p in programas))
    lista = "".join(f'<programme start="{f(i)}" stop="{f(i + m * 60)}" channel="{escape(c)}"><title lang="es">{escape(n)}</title><sub-title lang="es">[COLOR red]{escape(que)}[/COLOR] | 2026</sub-title></programme>\n'
                    for c, i, m, n, que in programas)
    return gzip.compress(f"<tv>\n{canales}{lista}</tv>".encode())


def con_guia(a, programas):
    """Mete esos canales en la lista y lee la guía de verdad (Guia.actualizar), como si se acabara de bajar."""
    a.ctx.route("https://raw.githubusercontent.com/**", lambda r: r.fulfill(status=200, body=xmltv(programas), headers={"Access-Control-Allow-Origin": "*"}))
    a.js("""nombres => { const d = Catalogo.items.find(i => i.d && i.t === 'Deportes'); Catalogo.items = Catalogo.items.filter(i => !i.d);
      nombres.forEach((n, k) => { const i = { ...d, n, c: 'live:' + n, t: /^(Cuatro|La 1|ETB)/.test(n) ? 'TV' : 'Deportes', cat: '', o: 900 + k, l: '' }; Catalogo.items.push(i); Catalogo.porClave.set(i.c, i); }); }""", list(dict.fromkeys(p[0] for p in programas)))
    return a.js("Guia.actualizar(true)")




@prueba
def agenda_guia(nav, srv):
    print("Qué va en directo según la guía (títulos reales): ni se pierde nada ni se cuelan repeticiones y tertulias")
    a = preparado(nav); a.js = lambda c, *x: a.pag.evaluate(c, *x); a.esperar(1.5)            # (que acabe lo del arranque: con la fecha cambiada volvería a bajar la lista)
    a.js("(() => { const D = Date, dif = %d - D.now(); window.Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + dif); } static now() { return D.now() + dif; } }; })()" % (t(1, "09:00") * 1000))
    B, F, P, N, O = "Deportes,Baloncesto", "Deportes,Fútbol", "Deportes,Programa deportes", "Deportes,Esquí alpino", "Deportes,Otros deportes"
    g = [
        # La Euroliga nunca lleva la marca: la lleva su previa
        ("M+ Baloncesto", t(1, "20:25"), 20, "DIRECTO Jornada 18: Real Madrid - Valencia Basket T26/27 · Previa Euroliga de baloncesto", P),
        ("M+ Baloncesto", t(1, "20:45"), 125, "Jornada 18: Real Madrid - Valencia Basket T26/27 · Euroliga de baloncesto", B),
        ("M+ Deportes", t(2, "00:28"), 120, "Jornada 18: Real Madrid - Valencia Basket T26/27 · Euroliga de baloncesto", B),        # repetición de esa noche
        ("M+ Deportes", t(1, "13:52"), 128, "Euroliga de baloncesto T26/27 · Jornada 17: Real Madrid - Bayern Munich", B),          # de la semana pasada
        ("M+ Baloncesto", t(4, "19:46"), 14, "DIRECTO Jornada 19: ASVEL - FC Barcelona T26/27 · Previa Euroliga de baloncesto", P),
        ("M+ Baloncesto", t(4, "20:00"), 115, "Jornada 19: ASVEL - FC Barcelona T26/27 · Euroliga de baloncesto", B),
        # Un canal lo marca y el otro no
        ("DAZN Baloncesto", t(1, "15:53"), 153, "DIRECTO Jornada 14: Barcelona Atlètic - Basket Zaragoza T26/27 · Liga U", B),
        ("Teledeporte", t(1, "15:55"), 105, "Jornada 14: Barcelona Atlètic - Basket Zaragoza T26/27 · Liga U", B),
        ("Teledeporte", t(2, "05:15"), 85, "Jornada 14: Barcelona Atlètic - Basket Zaragoza T26/27 · Liga U", B),
        # Una repetición que conserva la marca (el directo fue ayer) y otra que se alarga 12 horas
        ("Esport3", t(0, "18:10"), 95, "DIRECTO Jornada 14: Barcelona - Ademar León T26/27 · ASOBAL", "Deportes,Balonmano"),
        ("Esport3", t(1, "09:30"), 80, "DIRECTO Jornada 14: Barcelona - Ademar León T26/27 · ASOBAL", "Deportes,Balonmano"),
        ("M+ Vamos 2", t(1, "19:25"), 720, "DIRECTO Jornada 14: Movistar Estudiantes - Azulmarino Mallorca Palma T26/27 · LF Endesa", B),
        # El guion pegado a un nombre
        ("M+ Vamos 3", t(1, "18:20"), 130, "DIRECTO Jornada 14: Leipzig- Borussia Dortmund T26/27 · Bundesliga", F),
        # Unos playoffs: el mismo partido dos días después no es una repetición
        ("DAZN 1", t(1, "21:00"), 120, "DIRECTO Final: Real Madrid - Barça T26/27 · Liga Endesa", B), ("DAZN 1", t(3, "21:00"), 120, "DIRECTO Final: Real Madrid - Barça T26/27 · Liga Endesa", B),
        # Lo que no son partidos: también lo que dura media hora
        ("Eurosport 1", t(1, "11:45"), 135, "DIRECTO Descenso - Día 1 T26/27 · Copa del mundo de esquí alpino M - Val Gardena", N),
        ("Eurosport 1", t(1, "14:00"), 240, "DIRECTO Día 4 - 3ª ronda T26/27 · Abierto de Escocia de snooker", "Deportes,Snooker"),
        ("Eurosport 1", t(1, "18:35"), 70, "DIRECTO Mol - Carrera F T26/27 · HG Cross", "Deportes,Ciclismo"),
        ("Eurosport 2", t(1, "12:50"), 30, "DIRECTO 5km Salida en masa T26/27 · Copa del mundo de combinada nórdica F - Ramsau", "Deportes,Deporte invierno"),
        ("Eurosport 2", t(1, "10:20"), 85, "DIRECTO Final de Skeet M T2026 · European Champions League de tiro", "Deportes,Tiro"),
        ("DAZN 2", t(1, "19:57"), 123, "DIRECTO Anthony Cacace vs. Nick Ball T2026 · Boxeo: velada", "Deportes,Boxeo"),
        ("Eurosport 1", t(3, "13:40"), 65, "DIRECTO Hofstade - Carrera F T2026 · Trofeo X²O", "Deportes,Ciclismo"),
        ("Cuatro", t(1, "15:30"), 200, "Retransmisión deportiva · Retransmissió esportiva", O), ("Cuatro", t(2, "02:15"), 185, "Retransmisión deportiva · Retransmissió esportiva", O),
        # Tertulias, previas, resúmenes, sorteos y programas que se llaman «Directo…»
        ("DAZN LaLiga", t(1, "15:00"), 90, "DIRECTO Programa 56 T26/27 · Trending", P), ("Teledeporte", t(1, "14:20"), 40, "DIRECTO Jueves 17 diciembre T2026 · Estadio 2.0", P),
        ("DAZN LaLiga", t(1, "13:45"), 15, "DIRECTO Sevilla - Racing T26/27 · DAZN Previa", P), ("DAZN LaLiga", t(1, "23:00"), 65, "DIRECTO Dieciseisavos de final: 17/12/2026 T26/27 · Resumen Copa del Rey", P),
        ("Teledeporte", t(1, "13:00"), 49, "DIRECTO Sorteos: Sorteo Octavos de Final T26/27 · Copa del Rey Mapfre", F), ("La 1", t(1, "15:50"), 120, "Directo al grano T3 E249", "Información,Informativo"),
        ("DAZN LaLiga", t(1, "10:00"), 105, "LALIGA EA SPORTS T26/27 · Jornada 16: Betis - Racing", F),
    ]
    R.comprobar("la guía se lee", con_guia(a, g))
    p = a.js("(() => { const h = Date.now() / 1000; return partidosDeLaGuia(h, h + 36 * 3600).map(p => [p.equipos, p.canales.map(c => c.n), p.ini, Math.round((p.fin - p.ini) / 60)]); })()"); de = {x[0]: x for x in p}
    R.comprobar("la Euroliga (sin marca, con la previa delante): en directo, y no su repetición de esa noche", de.get("Real Madrid - Valencia Basket", [0, 0, 0])[1:3] == [["M+ Baloncesto"], t(1, "20:45")], p)
    R.comprobar("el canal que no lo marca se junta con el que sí", de.get("Barcelona Atlètic - Basket Zaragoza", [0, 0])[1] == ["DAZN Baloncesto", "Teledeporte"], p)
    R.comprobar("una repetición con la marca puesta no es un directo", "Barcelona - Ademar León" not in de, p)
    R.comprobar("ni un partido dura 12 horas", 0 < de["Movistar Estudiantes - Azulmarino Mallorca Palma"][3] <= 210, p)
    R.comprobar("«Leipzig- Borussia Dortmund» también es un partido", "Leipzig- Borussia Dortmund" in de)
    R.comprobar("y ninguno más (ni tertulias, ni previas, ni resúmenes, ni sorteos)", len(p) == 6, sorted(de))
    o = a.js("(() => { const h = Date.now() / 1000; return otrosDirectos(h, h + 40 * 3600).map(x => [x.que, x.t, x.sub, x.canales.map(c => c.n).join()]); })()")
    R.comprobar("lo que no son partidos: el esquí, el snooker, el ciclocrós, lo de media hora, el tiro y lo de Cuatro", o == [
        ["Tiro", "European Champions League de tiro", "Final de Skeet masc.", "Eurosport 2"], ["Nieve y hielo", "Copa del mundo de esquí alpino masc. - Val Gardena", "Descenso - Día 1", "Eurosport 1"],
        ["Nieve y hielo", "Copa del mundo de combinada nórdica fem. - Ramsau", "5km Salida en masa", "Eurosport 2"], ["Billar y dardos", "Abierto de Escocia de snooker", "Día 4 - 3ª ronda", "Eurosport 1"],
        ["Otros deportes", "Retransmisión deportiva", "", "Cuatro"], ["Ciclismo", "HG Cross", "Mol - Carrera fem.", "Eurosport 1"]], o)
    R.comprobar("«Directo al grano» se sigue llamando así", a.js("['Directo al grano T3 E249', 'DIRECTO Mol - Carrera F T26/27 · HG Cross', 'En directo: la gala'].map(tituloPrograma)") == ["Directo al grano T3 E249", "Mol - Carrera F, HG Cross", "la gala"], a.js("['Directo al grano T3 E249', 'DIRECTO Mol - Carrera F T26/27 · HG Cross', 'En directo: la gala'].map(tituloPrograma)"))
    # Más allá de las 36 horas: de los días siguientes se guarda solo el deporte en directo
    d = a.js(f"Deportes.delDia(hoyTexto(new Date({t(4, '12:00')} * 1000)))")
    R.comprobar("dentro de tres días también se sabe qué echan y en qué canal", [[x["m"]["local"]["n"], x["canales"][0]["n"], x["ini"]] for x in d["partidos"]] == [["ASVEL", "M+ Baloncesto", t(4, "20:00")]], d["partidos"])
    d = a.js(f"Deportes.delDia(hoyTexto(new Date({t(3, '12:00')} * 1000)))")
    R.comprobar("(y el segundo partido de unos playoffs, y el ciclocrós)", [x["m"]["visit"]["n"] for x in d["partidos"]] == ["Barça"] and [x["t"] for x in d["otros"]] == ["Trofeo X²O"], d)
    R.comprobar("la pantalla Guía no cambia: sus programas llegan a donde llegaban", a.js("Object.values(Catalogo.epg.canales).flat().every(p => p[0] * 60 + Catalogo.epg.base < Date.now() / 1000 + 36 * 3600)"))
    R.sin_errores(a, "directos de la guía"); a.cerrar()


ESPN = """(() => { Baloncesto.partidosDia = async () => { if (window.__espnFalla === 'espn' || window.__espnMal) throw new Error('nada'); return []; };       // (el baloncesto, en pruebas_acb.py)
  const s = (d, h, m = 0) => { const x = new Date(); x.setHours(h, m, 0, 0); return Math.floor(x / 1000) + d * 86400; };
  window.__iniPartido = 1e6; window.__iniNba = 1e6; window.__iniNba2 = 1e6;        // (los de siempre de las pruebas, fuera)
  window.__espn = { 'esp.1': [[1, s(1, 21), [529, 'Barcelona'], [97, 'Osasuna']], [2, s(1, 18, 30), [533, 'Villarreal'], [546, 'Getafe']]], 'uefa.champions': [[3, s(3, 21), [529, 'Barcelona'], [364, 'Liverpool']]],
    'eng.1': [[11, s(1, 13, 30), [362, 'Aston Villa'], [357, 'Leeds United']], [12, s(1, 16), [368, 'Everton'], [366, 'Sunderland']], [13, s(1, 21), [361, 'Newcastle'], [382, 'Manchester City']]],
    'por.1': [[14, s(1, 19), [2994, 'Braga'], [2995, 'Marítimo']]], 'otra:National League': [[15, s(1, 16), [13884, 'AFC Fylde'], [3138, 'Gateshead']], [16, s(1, 16), [633, 'Altrincham'], [642, 'Barrow']]],
    nba: [[21, s(1, 21, 30), [10, 'Rockets'], [25, 'Thunder']], [22, s(2, 4), [9, 'Warriors'], [6, 'Mavericks']], [23, s(2, 21), [18, 'Knicks'], [17, 'Nets']]], nfl: [[24, s(2, 2, 15), [12, 'Chiefs'], [25, '49ers']]] }; })()"""
ABRE = "document.querySelector('[data-agenda]').click()"
GRUPOS = "Object.fromEntries([...document.querySelectorAll('.ag-g')].map(g => [(g.querySelector('.ag-t') || g.querySelector('.ag-mas b')).innerText, [...g.querySelectorAll('[data-px]')].map(b => b.innerText.replace(/\\s+/g, ' ')).concat([...g.querySelectorAll('.ag-mas')].map(b => b.innerText.replace(/\\s+/g, ' ')))]))"


def olvidar(a):
    """Como si la app se abriera por primera vez: sin ningún partido guardado (ni en el aparato ni en la caja)."""
    a.js("(async () => { await Promise.allSettled(Object.values(Deportes._pidiendo)); for (const k of Object.keys(localStorage)) if (k.startsWith('dep:')) localStorage.removeItem(k); Deportes._mem = {}; Conexion.cajas = () => []; Agenda.hechos.clear(); Agenda.dia = ''; })()")


@prueba
def agenda(nav, srv):
    print("La agenda: todos los partidos de cada día, se sigan o no")
    a = preparado(nav); a.js(GUIA_FALSA); a.js(ESPN); olvidar(a)
    a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' }); void 0"); a.ir("#/s/Deportes", 1); olvidar(a)
    a.js("window.__apiLlamadas = 0; " + ABRE); a.esperar(1); a.js("document.querySelectorAll('[data-dia]')[1].click()"); a.esperar(1.2)
    R.comprobar("hoy, mañana y los seis días siguientes", a.js("[...document.querySelectorAll('.px-dias .chip')].slice(0, 2).map(b => b.innerText)") == ["Hoy", "Mañana"] and a.js("document.querySelectorAll('.px-dias .chip').length") == 8)
    g = a.js(GRUPOS)
    R.comprobar("primero, tus equipos; luego, lo que sigues", list(g)[:2] == ["Tus equipos", "LaLiga"] and "Barcelona Osasuna 21:00" in g["Tus equipos"][0] and "Villarreal Getafe" in g["LaLiga"][0], g)
    R.comprobar("lo que no sigues, plegado pero a la vista: cuántos y desde qué hora", g.get("Primeira Liga") == ["Primeira Liga 1 partido, a las 19:00"], g)
    R.comprobar("y de serie, desplegadas las más seguidas (la Premier)", len(g.get("Premier League", [])) == 3, g)
    R.comprobar("también la NBA y la NFL de esa madrugada (ESPN las apunta en el día de EE. UU.)", len(g.get("NBA", [])) == 2 and g.get("NFL") == ["NFL 1 partido, a las 02:15"], g)
    R.comprobar("y las ligas que la app no conoce, juntas", g.get("Otras ligas") == ["Otras ligas 2 partidos, desde las 16:00"], g)
    n = a.js("window.__apiLlamadas"); R.comprobar("sin cientos de peticiones: todo el fútbol del día, en una", n <= 36, n)
    a.js("[...document.querySelectorAll('.ag-mas')].find(b => b.innerText.includes('Primeira')).click()"); a.esperar(.3)
    R.comprobar("al pulsar se despliega", len(a.js(GRUPOS)["Primeira Liga"]) == 2 and a.js("document.querySelector('.ag-mas[aria-expanded=true]').innerText").startswith("Primeira"))
    a.js("[...document.querySelectorAll('.ag-mas')].find(b => b.innerText.includes('Otras')).click()"); a.esperar(.3)
    R.comprobar("en «Otras ligas», cada uno con la suya", "National League" in a.js(GRUPOS)["Otras ligas"][0], a.js(GRUPOS)["Otras ligas"])
    a.js("document.querySelector('[data-px=\"15\"]').click()"); a.esperar(1)
    R.comprobar("y su ficha se abre, también la de una liga que la app no conoce", a.js("location.hash") == "#/partido/15" and "Gateshead" in a.js("document.querySelector('.ficha-partido')?.innerText || ''"))
    a.pag.reload(); a.esperar(1.5); a.js("document.querySelector('.perfil[data-id]')?.click()"); a.esperar(1); a.ir("#/partido/15", 1)
    R.comprobar("(también después de cerrar la app)", "Gateshead" in a.js("document.querySelector('.ficha-partido')?.innerText || ''"), a.js("document.querySelector('#contenido')?.innerText.slice(0, 80)"))
    r = a.js("[Date.UTC(2027, 0, 1, 4) / 1000, Date.UTC(2026, 11, 31, 8) / 1000, Date.UTC(2026, 6, 1, 3, 59) / 1000].map(diaDeESPN)")
    R.comprobar("el día de ESPN es el de Nueva York", r == ["2026-12-31", "2026-12-31", "2026-06-30"], r)
    r = a.js("""(() => { const m = (id, liga, l, v, mas = 0) => ({ id, liga, ini: 1000 + mas, local: { n: l }, visit: { n: v } }), g = (equipos, competicion) => ({ equipos, competicion, que: '', ini: 1000 });
      const l = [m(1, 'esp.1', 'Real Madrid', 'Valencia'), m(2, 'nba', 'Lakers', 'Celtics'), m(3, 'ksa.1', 'Al Nassr', 'Al Kholood', 600), m(4, 'ksa.1', 'Al Hilal', 'Al Riyadh', 600)];
      return [elDeLaGuia(l, g('Real Madrid - Valencia', 'LALIGA EA SPORTS')), elDeLaGuia(l, g('Real Madrid - Valencia Basket', 'Euroliga de baloncesto')), elDeLaGuia(l, g('Al Nasser - Al Kholood', 'Liga Saudí')), elDeLaGuia(l, g('Al Nasser - Al Kholood', 'Copa'))].map(x => x?.id || 0); })()""")
    R.comprobar("el de la guía con el de ESPN: del mismo deporte, y aunque un nombre lo escriban distinto", r == [1, 0, 3, 0], r)
    # Aplazados y sin hora
    r = a.js("""(() => { const e = (name, mas = {}) => espnPartido({ id: '5', date: '2026-12-27T15:00Z', status: { type: { name, state: name === 'STATUS_SCHEDULED' ? 'pre' : 'post' } }, competitions: [{ competitors: [], ...mas }] }, 'esp.1');
      const x = e('STATUS_POSTPONED'), y = e('STATUS_SCHEDULED', { timeValid: false }); return [x.raro, textoEstado(x), tarjetaProximo({ m: x, ini: x.ini, canales: [] }).includes('Aplazado'), tarjetaProximo({ m: y, ini: y.ini, canales: [] }).includes('Sin hora')]; })()""")
    R.comprobar("un aplazado dice «Aplazado» (no «Terminado»), y sin hora fija, «Sin hora»", r == ["Aplazado", "Aplazado", True, True], r)
    R.sin_errores(a, "agenda"); a.cerrar(); srv.reiniciar_caja()


@prueba
def agenda_con_fallos(nav, srv):
    print("La agenda cuando algo falla: lo dice, y no se guarda un «no hay» que no es verdad")
    a = preparado(nav); a.js(GUIA_FALSA); a.js(ESPN); a.ir("#/s/Deportes", 1); olvidar(a)
    manana = "document.querySelectorAll('[data-dia]')[1].click()"; caja = "document.querySelector('.px-caja').innerText.replace(/\\s+/g, ' ')"
    a.js("window.__espnFalla = 'espn'; Catalogo.epg.canales = {}; " + ABRE); a.esperar(1); a.js(manana); a.esperar(1)
    t1 = a.js(caja); R.comprobar("sin internet: que no se han podido cargar (no «no hay partidos»)", "No se han podido cargar los partidos" in t1 and "Reintentar" in t1 and "no hay" not in t1, t1)
    a.js("window.__espnFalla = ''; document.querySelector('[data-otra-vez]').click()"); a.esperar(1.2)
    R.comprobar("y al reintentar, salen", "Villarreal" in a.js(caja), a.js(caja))
    # Todo el fútbol de una vez falla: al menos, lo que sigues
    olvidar(a); a.js("window.__espnFalla = 'soccer/all'; " + manana); a.esperar(1.2)
    t2 = a.js(caja); R.comprobar("si falla «todo el fútbol», lo que sigues se pide aparte, y se avisa de que falta", "Villarreal" in t2 and "falta otras ligas de fútbol" in t2 and "Ligue 1" not in t2, t2)
    olvidar(a); a.js("window.__espnFalla = 'nba'; " + manana); a.esperar(1.2)
    t2 = a.js(caja); R.comprobar("si falla una competición, las demás salen", "Villarreal" in t2 and "Premier League" in t2 and "falta NBA" in t2, t2[:200])
    # ESPN contesta un error con cara de respuesta buena: antes se guardaba 12 horas como «no hay partidos»
    olvidar(a); a.js("window.__espnFalla = ''; window.__espnMal = 'scoreboard'; " + manana); a.esperar(1.2)
    R.comprobar("un error de ESPN disfrazado de respuesta no se da por bueno", "No se han podido cargar" in a.js(caja), a.js(caja))
    a.js("window.__espnMal = ''; " + manana); a.esperar(1.2); R.comprobar("ni se guarda: a la siguiente, salen", "Villarreal" in a.js(caja))
    # De verdad no hay nada
    olvidar(a); a.js("window.__espn = {}; " + manana); a.esperar(1.2)
    t3 = a.js(caja); R.comprobar("si de verdad no hay nada, lo dice, y de dónde se ha mirado", "Ese día no hay nada" in t3 and "competiciones" in t3 and "guía" in t3, t3)
    R.comprobar("un día vacío se vuelve a mirar en una hora; con partidos, en doce", a.js("(f => [f([]), f([1])])(Deportes.valeDia(Deportes.dias()[2]))") == [3600e3, 12 * 3600e3])
    R.sin_errores(a, "agenda con fallos"); a.cerrar(); srv.reiniciar_caja()


MUCHOS = """(() => { const E = Catalogo.epg, m = Math.round((Date.now() / 1000 - E.base) / 60), d = Catalogo.items.find(i => i.d && i.t === 'Deportes'), X = ['Fútbol', 'Baloncesto', 'Balonmano', 'Fútbol americano'], C = ['Liga Saudí', 'Liga Endesa', 'ASOBAL', 'NFL']; Catalogo.extra = {};
  const pon = (n, a, l, t, que) => { const i = { ...d, n, c: 'x' + n, o: 900 + Catalogo.items.length, cat: '' }; Catalogo.items.push(i); Catalogo.porClave.set(i.c, i); E.canales[i.c] = [[0, a, 'Antes en ' + n], [a, a + l, t]]; Catalogo.extra[i.c] = { [E.base + a * 60]: ['', '', 'Deportes, ' + que] }; };
  for (let k = 0; k < 16; k++) pon('Canal ' + k, m + (k % 5 ? 20 + k * 3 : -30), 120, `DIRECTO Jornada 3: Equipo${k} Uno - Rival${k} Dos · ${C[k % 4]}`, X[k % 4]);
  pon('Euro 1', m - 20, 90, 'DIRECTO Eslalon - 1ª manga T26/27 · Copa del mundo de esquí alpino F - Saint Moritz', 'Esquí alpino'); pon('Euro 2', m + 45, 90, 'DIRECTO Hofstade - Carrera M T2026 · Trofeo X²O', 'Ciclismo'); })()"""


@prueba
def deportes_corta(nav, srv):
    print("Deportes: por encima de los canales, solo la portada, una fila de partidos y tus equipos")
    for tele in (False, True):
        a = preparado(nav, tele=tele); donde = "tele" if tele else "móvil"
        a.js(GUIA_FALSA); a.js(MUCHOS); a.js(ESPN); a.js("renovarDeportes()"); a.esperar(1)
        a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' }); void 0"); a.ir("#/s/Deportes", 1.2)
        filas = a.js("[...document.querySelectorAll('.debajo > .fila-titulo')].map(e => e.innerText.trim().split('\\n')[0])")
        o = a.js("document.querySelector('[data-otros-hoy]').innerText.replace(/\\s+/g, ' ')")
        R.comprobar(f"{donde}: lo de los demás deportes, en un renglón debajo que dice cuánto hay", "Otros deportes, hoy" in o and "10 directos" in o and "balonmano" in o and a.js("document.querySelector('.otros-hoy .ag-dentro').hidden"), o)
        a.js("document.querySelector('[data-otros-hoy]').click()"); a.esperar(.3); d = a.js("document.querySelector('.otros-hoy .ag-dentro').innerText.replace(/\\s+/g, ' ')")
        R.comprobar(f"{donde}: que se despliega, por deportes", all(x in d for x in ("Balonmano", "Fútbol americano", "Equipo2", "Hofstade")) and "Equipo1 " not in d, d[:300])
        a.js("document.querySelector('[data-otros-hoy]').click()"); a.esperar(.2)
        R.comprobar(f"{donde}: una sola fila de partidos, tus equipos y los canales", filas == ["Partidos de hoy", "Tus equipos", "Canales de deportes"], filas)
        alto = a.js("(() => { const z = document.querySelector('.tele') ? document.scrollingElement : document.querySelector('#contenido'), t = [...document.querySelectorAll('.fila-titulo')].at(-1); return (t.getBoundingClientRect().top + z.scrollTop) / innerHeight; })()")
        R.comprobar(f"{donde}: a los canales se llega con menos de una pantalla y media", alto < 1.5, alto)
        v = a.js("[...document.querySelectorAll('.partido')].map(b => b.classList.contains('en-juego'))"); R.comprobar(f"{donde}: primero lo que se está jugando", v[0] and v == sorted(v, reverse=True) and len(v) >= 10, v)
        t = lambda: a.js("[...document.querySelectorAll('.partido')].map(b => b.innerText).join(' ')")
        R.comprobar(f"{donde}: de serie, fútbol y baloncesto; lo demás no ocupa sitio", "Equipo1 " in t() and "Equipo2 " not in t() and "Equipo3 " not in t(), t()[:300])
        a.js("Deportes.alternarDeporte('balonmano')"); a.ir("#/", .5); a.ir("#/s/Deportes", 1)
        R.comprobar(f"{donde}: y al elegir balonmano, sale", "Equipo2 " in t() and "Equipo3 " not in t(), t()[:300]); a.js("Deportes.alternarDeporte('balonmano')"); a.ir("#/", .5); a.ir("#/s/Deportes", 1)
        if tele:
            foco = lambda: a.js("(e => e.matches('.principal') ? 'portada' : e.matches('.partido') ? 'partido' : e.dataset.agenda !== undefined ? 'agenda' : e.closest('.fila.equipos') ? 'equipos' : e.closest('.rejilla') ? 'canales' : e.dataset.dia ? 'dia' : e.className)(document.activeElement)")
            a.js("document.querySelector('#destacado .principal').focus()")
            pasos = []
            for k in ("ArrowDown", "ArrowUp", "Enter"): a.pag.keyboard.press(k); a.esperar(.5); pasos.append(foco())
            R.comprobar("tele: ▼ lleva a los partidos y ▲ desde ellos, a la agenda, que se abre con OK", pasos == ["partido", "agenda", "dia"], pasos)
            a.esperar(1); a.pag.keyboard.press("ArrowDown"); a.esperar(.2)
            R.comprobar("tele: ▼ entra en los partidos de la agenda", a.js("document.activeElement.classList.contains('prox')"))
        else:
            r = a.js("(b => [b.innerText.trim(), Math.round(b.getBoundingClientRect().height), document.querySelectorAll('.fila.partidos [data-agenda]').length])(document.querySelector('.a-agenda'))")
            R.comprobar("móvil: el botón de la agenda, pequeño y junto al título; y otra vez al final de la fila", r[0] == "Agenda" and r[1] < 36 and r[2] == 1, r)
            a.js(ABRE); a.esperar(1.2)
        g = a.js("[...document.querySelectorAll('.ag-t')].map(e => e.innerText)"); h = a.js("document.querySelector('.ag-g').innerText.replace(/\\s+/g, ' ')")
        R.comprobar(f"{donde}: en «Hoy», lo primero es lo que se está emitiendo de los deportes que sigues", g[0] == "Ahora en directo" and "esquí" not in h and "En directo" in h, [g, h])
        o = a.js("[...document.querySelectorAll('[data-mas^=\"d:\"]')].map(b => b.innerText.replace(/\\s+/g, ' '))")
        R.comprobar(f"{donde}: y los demás deportes, recogidos y cada uno en su renglón", "Otros deportes" in g and any("Nieve y hielo 1 directo" in x for x in o) and any("Ciclismo" in x for x in o) and any("Balonmano 4 directos" in x for x in o), [g, o])
        a.js("document.querySelector('[data-mas=\"d:Nieve y hielo\"]').click()"); a.esperar(.3)
        a.js("window.__reproducido = null; [...document.querySelectorAll('[data-prueba]')].find(b => b.innerText.includes('esquí')).click()"); a.esperar(.8)
        R.comprobar(f"{donde}: al pulsar lo que va en directo se abre su canal", a.js("window.__reproducido && window.__reproducido.clave === 'xEuro 1' || JSON.stringify(window.__reproducido).includes('Euro 1')") and not a.js("!!document.querySelector('.dialogo')"), a.js("JSON.stringify(window.__reproducido)"))
        R.sin_errores(a, f"Deportes en {donde}"); a.cerrar(); srv.reiniciar_caja()

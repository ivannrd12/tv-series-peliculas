"""Liga Endesa, Euroliga y EuroCup (web/js/datos/baloncesto.js) y los escudos de verdad (escudos.js).
Los datos de pruebas/datos/ son partidos reales de la temporada 2026-27, con los campos que dan las fuentes."""
import copy, datetime, json, os
from pruebas import R, prueba, preparado, GUIA_FALSA

DATOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "datos")
leer = lambda f: json.load(open(os.path.join(DATOS, f), encoding="utf-8"))
MANANA = datetime.datetime.now().date() + datetime.timedelta(days=1)


def mover(texto, desde=datetime.date(2026, 12, 27), hasta=None):
    """La misma fecha y hora, tantos días después (la jornada 14 es siempre mañana)."""
    d = datetime.datetime.fromisoformat(texto.replace("Z", "+00:00"))
    return (d + (((hasta or MANANA) - desde))).strftime("%Y-%m-%dT%H:%M:%S") + ("Z" if texto.endswith("Z") else "")


def pagina_acb(cambiar=None):
    """La página del calendario de acb.com: los datos van dentro, en trozos de texto (self.__next_f.push)."""
    d = leer("acb.json")
    for r in d["rounds"]:
        for m in r["matches"]: m["startDateTime"] = mover(m["startDateTime"])
    if cambiar: cambiar(d)
    t = '2f:["$","$L30",null,{"titulo":"Calendario \\"Liga Endesa\\"","filtros":{"teams":"todos"}}]\n30:' + json.dumps(["$", "div", None, {"data": {"teams": d["teams"], "rounds": d["rounds"]}}], ensure_ascii=False, separators=(",", ":")) + "\n31:null"
    trozos = [t[i:i + 7001] for i in range(0, len(t), 7001)]
    return '<!DOCTYPE html><html><body><p>Jornada "14"</p>' + "".join(f"<script>self.__next_f.push([1,{json.dumps(x)}])</script>" for x in trozos) + '<script>self.__next_f.push([2,null])</script></body></html>'


def euro():
    d = leer("euroliga.json")
    for m in d["data"]:
        if m["round"] == 38: m["utcDate"] = mover(m["utcDate"], datetime.date(2027, 4, 16), MANANA + datetime.timedelta(days=2))
        else: m["utcDate"] = mover(m["utcDate"])
    return json.dumps(d)


# Olvidar lo pedido (la app ya lo ha intentado al arrancar) y volver a pedirlo con las fuentes de la prueba
def poner(a, **fuera):
    a.pag.evaluate("""async f => { for (let q = 0; q < 4; q++) { await Promise.allSettled(Object.values(Deportes._pidiendo)); await new Promise(ok => setTimeout(ok, 120)); } window.__fuera = Object.fromEntries(Object.entries(f).map(([k, v]) => [k.replace('_', '.'), v])); window.__fueraPedidas = [];
      Baloncesto._fallo = {}; for (const k of Object.keys(localStorage)) if (/^dep:temp:/.test(k)) localStorage.removeItem(k); for (const k of Object.keys(Deportes._mem)) if (/^temp:/.test(k)) delete Deportes._mem[k]; await Deportes.actualizar(); }""", fuera)
    a.esperar(.3)


@prueba
def acb_lector(nav, srv):
    print("Liga Endesa: leer la página de la ACB (y lo que pasa si cambia)")
    a = preparado(nav)
    t = a.pag.evaluate("h => { const t = leerAcb(h); window.__t = t; return { ids: t.eq.map(e => e.id).sort((x, y) => x - y), n: t.p.length, bbk: t.eq.find(e => e.id === 5), estados: t.p.map(p => p[2]).join() }; }", pagina_acb())
    R.comprobar("los 18 equipos son los de la tabla de clubes", t["ids"] == list(range(1, 19)), t["ids"])
    R.comprobar("45 partidos: 27 jugados y 18 por jugar", t["n"] == 45 and t["estados"].count("post") == 27 and t["estados"].count("pre") == 18, t["n"])
    R.comprobar("con su color y el escudo para fondo oscuro", t["bbk"]["co"] == "c8102e" and t["bbk"]["u"].endswith("KosnerBaskoniaLogoNegativo.png"), t["bbk"])
    f = a.js("tablaBaloncesto(__t, 'acb').map(r => [r.pos, r.n, r.g, r.p, r.dg, r.casa, r.fuera, r.racha, r.zona])")
    por = {x[1]: x for x in f}
    R.comprobar("la clasificación, contada de los resultados", len(f) == 18 and [x[0] for x in f] == list(range(1, 19)) and {x[1] for x in f[:3]} == {"Real Madrid", "Baskonia", "Río Breogán"}
                and por["Real Madrid"][2:8] == [3, 0, 46, "2-0", "1-0", "V3"] and por["Manresa"][2:4] == [0, 3], f)
    R.comprobar("a igualdad de victorias, la diferencia de puntos", [x[1] for x in f[:3]] == ["Baskonia", "Real Madrid", "Río Breogán"] or [x[4] for x in f[:3]] == sorted([x[4] for x in f[:3]], reverse=True), f[:3])
    R.comprobar("los ocho primeros van a los playoffs y los dos últimos bajan", [bool(x[8]) for x in f] == [True] * 8 + [False] * 8 + [True] * 2 and f[-1][8] == "Descenso")

    # Los dos ya han jugado entre sí ida y vuelta: manda eso, no la diferencia general
    def vuelta(d): d["rounds"].append({"roundNumber": 18, "matches": [{**d["rounds"][0]["matches"][8], "id": 9, "homeTeam": d["rounds"][0]["matches"][8]["awayTeam"], "awayTeam": d["rounds"][0]["matches"][8]["homeTeam"], "homeTeamScore": 80, "awayTeamScore": 79, "startDateTime": mover("2026-12-20T17:00:00Z")}]})
    r = a.pag.evaluate("h => { const t = leerAcb(h), f = (l, v, a, b) => ({}); return tablaBaloncesto(t, 'acb').filter(r => [1, 3].includes(r.id)).map(r => [r.n, r.g, r.p]); }", pagina_acb(vuelta))
    R.comprobar("y sigue cuadrando con un partido de la segunda vuelta", r == [["Real Madrid", 3, 1], ["Unicaja", 2, 2]], r)

    def raros(d):
        m = d["rounds"][3]["matches"]; m[0]["matchStatus"] = "POSTPONED"; m[1]["matchStatus"] = "LIVE"; m[1]["homeTeamScore"] = 50; m[2]["matchStatus"] = "UNSCHEDULED"; m[3]["matchStatus"] = "ALGO_NUEVO"; m[4]["startDateTime"] = None; m[5]["homeTeam"] = None
        d["teams"][5] = {"id": 9999, "clubId": 700, "fullName": "Recién Ascendido", "shortName": "Ascendido", "logo": "https://static.acb.com/x.png", "primaryColorHex": "rojo"}
        m[7]["homeTeam"] = "$30:props:data:rounds:3:matches:8:homeTeam"           # una referencia a otra referencia
        d["rounds"].append({"roundNumber": 35, "matches": [{**d["rounds"][0]["matches"][0], "id": 777, "matchStatus": "NOT_STARTED", "startDateTime": "2027-05-30T18:00:00Z"}]})
    r = a.pag.evaluate("""h => { const t = leerAcb(h), de = id => t.p.find(p => p[0] === 1300000000 + id), ids = t.p.filter(p => p[3] === 14).map(p => p[0] - 1300000000 - 105402);
      return { ids, est: [0, 1, 3].map(i => de(105402 + i)?.[2]), nuevo: t.eq.find(e => e.n === 'Recién Ascendido'), ref: t.eq[de(105409)[4]].n, playoff: [de(777)[3], de(777)[8]] }; }""", pagina_acb(raros))
    R.comprobar("aplazados, en juego y sin fecha: cada uno como es, y lo que no se entiende se salta", r["est"] == ["PST", "in", "pre"] and r["ids"] == [0, 1, 3, 6, 7, 8], r)
    R.comprobar("un equipo que no está en la tabla entra con su número", r["nuevo"]["id"] == 5700 and r["nuevo"]["co"] == "", r["nuevo"])
    R.comprobar("un cruce repetido o más allá de la jornada 34 es de los playoffs", r["playoff"] == [0, "Playoff por el título"], r["playoff"])
    R.comprobar("una referencia que lleva a otra", r["ref"] == "Barça", r["ref"])
    r = a.pag.evaluate("l => l.map(h => { try { leerAcb(h); return 'bien'; } catch (e) { return e.message; } })", ["", "<html>Página nueva</html>", pagina_acb()[:9000], pagina_acb().replace("rounds", "jornadas"), "<script>self.__next_f.push([1,\"mal"])
    R.comprobar("si la página cambia o llega cortada, lo dice (y no se rompe)", all("sin datos" in x for x in r), r)
    a.js("Clubes.porId.delete(5700)"); R.sin_errores(a, "lector de la ACB"); a.cerrar()


TODO_EL_ANO = "for (const L of Object.values(Baloncesto.LIGAS)) if (L.meses) L.meses = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]"         # (la Copa y la Supercopa se miran en sus meses: aquí siempre, y su página trae los de la Liga)

@prueba
def acb_liga(nav, srv):
    print("Liga Endesa: una competición más (partidos, clasificación, equipos, fichas y avisos)")
    a = preparado(nav); a.js(TODO_EL_ANO); a.js(GUIA_FALSA); dia = MANANA.isoformat()
    a.js("""(() => { const E = Catalogo.epg, dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes'); window.__hoy = (E.base + 260 * 60);
      E.canales[dep[1].c] = [[0, 260, 'Algo'], [260, 380, 'DIRECTO Jornada 14: Barcelona - Real Madrid T26/27 · Liga Endesa']]; })()""")
    ini = a.js("__hoy"); iso = datetime.datetime.fromtimestamp(ini, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    def hoy(d): d["rounds"][3]["matches"][8]["startDateTime"] = iso                          # el Barça – Madrid, hoy: lo echa un canal
    poner(a, acb_com=pagina_acb(hoy))
    R.comprobar("se sigue de serie, en el grupo de Baloncesto", a.js("Deportes.sigue('acb') && COMPETICIONES.acb[1] === 'Baloncesto' && COMPETICIONES.acb[2]") == 1)
    d = a.js(f"Deportes.partidosDia('acb', '{dia}')")
    R.comprobar("los de mañana, con la forma de los de ESPN", len(d) == 8 and all(set(p) >= {"id", "ini", "estado", "liga", "deporte", "comp", "ronda", "local", "visit", "goles", "min"} for p in d) and d[0]["comp"] == "Liga Endesa" and {"Joventut", "Baskonia", "Unicaja"} <= {x for p in d for x in (p["local"]["n"], p["visit"]["n"])}, d[:1])
    R.comprobar("una sola petición para todo", len(a.js("__fueraPedidas.filter(u => u.includes('acb.com'))")) == 1, a.js("__fueraPedidas"))
    R.comprobar("clasificación y equipos", a.js("(async () => [(await Deportes.clasificacion('acb')).length, (await Deportes.equiposLiga('acb')).length, (await Deportes.equiposDe('acb')).every(e => e.l.startsWith('club:'))])()") == [18, 18, True])
    r = a.js("Deportes.proximos('acb', 2)"); R.comprobar("los próximos de un equipo, por orden", [(p["local"]["n"], p["visit"]["n"]) for p in r] == [("Barça", "Real Madrid"), ("Manresa", "Barça")] and r[0]["ronda"] == "regular-season 14", r)
    # El de la guía y el de la fuente: el mismo partido, una sola vez
    m = a.js("partidosDeHoy().map(p => Deportes.emparejar(p)).filter(f => f && f.local.id === 2)")
    R.comprobar("el de la guía es el de la ACB (no se duplica)", len(m) == 1 and m[0]["liga"] == "acb" and not m[0].get("propio") and m[0]["id"] == 1300105410, m)
    R.comprobar("y se sabe qué canal lo echa", a.js("Deportes.canalesDe(1300105410).length") == 1)
    r = a.js("""(() => { const p = (equipos, competicion, que = '') => { Deportes._emparejados.clear(); const f = Deportes.emparejar({ equipos, competicion, que, ini: __hoy }); return f && [f.liga, f.propio ? f.local.id : 'fuente', logoEquipo(f.local).slice(0, 26)]; };
      const x = [p('Barcelona - Real Madrid', 'LF Endesa', 'Deportes, Baloncesto'), p('Barcelona Atlètic - Real Madrid', 'Liga U', 'Deportes, Baloncesto'), p('Barça - Real Madrid', 'Liga Endesa')];
      Deportes.partidos.push({ ...Deportes.partidos.find(q => q.liga === 'esp.1'), id: 5, ini: __hoy, local: { id: 529, n: 'Barcelona' }, visit: { id: 541, n: 'Real Madrid' } });
      x.push(p('FC Barcelona - Real Madrid', 'LaLiga EA Sports', 'Deportes, Fútbol')[0], p('FC Barcelona - Real Madrid', 'Liga Endesa', 'Deportes, Baloncesto')[0]); Deportes._emparejados.clear(); return x; })()""")
    R.comprobar("el femenino y el sub-22 son otro partido y no el equipo que sigues, pero con su escudo", r[0][:2] == ["guia:baloncesto", 0] and r[0][2].startswith("https://thumb.wikimedia.or") and r[1][:2] == ["guia:baloncesto", 0] and r[2][:2] == ["acb", "fuente"], r)
    R.comprobar("a la misma hora en fútbol y en baloncesto: cada uno con el suyo", r[3:] == ["esp.1", "acb"], r)
    r = a.js("""(() => { deUnaVez.hecho.clear(); Deportes._emparejados.clear(); const l = partidosDeHoy().map(p => [p.equipos, p.canales.length, Deportes.emparejar(p)?.liga]); return [...new Set(l.filter(x => x[0] === 'Barcelona - Real Madrid').map(x => x[2]))].sort(); })()""")
    R.comprobar("en la guía de hoy, los dos «Barcelona - Real Madrid» no se juntan en uno", r == ["acb", "esp.1"], r)
    # Un favorito de antes (con su id de siempre) vale igual
    a.js("Perfil.D['e:club:2'] = [1, { n: 'Barça', l: 'club:2' }, Date.now()]; Deportes.repartir()")
    r = a.js("Deportes.proximosDe(2, 'club')"); R.comprobar("un favorito de antes trae los partidos nuevos, sin repetir el de la guía", [p["liga"] for p in r] == ["acb", "acb"], r)
    r = a.js("Deportes.equipos().then(l => [l.filter(e => e.n === 'Barça' && e.dep === 'club' && Clubes.porId.get(e.id).deporte === 'baloncesto').map(e => e.liga), new Set(l.map(e => e.dep + e.id)).size === l.length, l.filter(e => e.n === 'Unicaja').length])")
    R.comprobar("en la lista de equipos sale una vez", r == [["Liga Endesa, Euroliga"], True, 1], r)
    a.js("Ajustes.poner('avisoPartido', true); Avisos.programar()"); a.esperar(1.2)
    r = a.js("(window.__avisos || []).filter(x => x.titulo.includes('Barça'))")
    R.comprobar("avisa de sus partidos una vez, con los dos escudos de verdad", len([x for x in r if x["ini"] == ini]) == 1 and len(r[0].get("logos", [])) == 2 and all("wikimedia.org" in u for u in r[0]["logos"]), r)
    R.comprobar("al vigilante de goles de Android no se le pide (ESPN no la tiene)", a.js("(() => { let j; const v = Nativo.avisosGol; Nativo.avisosGol = x => { j = JSON.parse(x); }; Deportes.configurarAvisosGol(); Nativo.avisosGol = v; return j.ligas.every(l => l.slug !== 'acb') && j.ligas.length > 3; })()"))
    # Las fichas
    a.ir("#/partido/1300105410", 1); t = a.js("document.querySelector('.ficha-partido')?.innerText || ''")
    R.comprobar("la ficha: jornada, puesto de cada uno, cara a cara, forma y tabla", all(x in t for x in ("Liga Endesa", "Jornada 14", "Puntos por partido", "Forma", "Clasificación")) and "3-0" in t and a.js("document.querySelectorAll('#fp-tabla .marcado').length") == 2, t[:500])
    R.comprobar("sin bloques que nunca se llenarían", "Quintetos" not in t and "minutos antes" not in t and a.js("[...document.querySelectorAll('#fp-tabla .fp-grupo')].length") == 0, t[-300:])
    r = a.js("Deportes.partido(1300105419)"); R.comprobar("se abre la ficha de cualquiera de la temporada", r and [r["local"]["n"], r["visit"]["n"]] == ["Manresa", "Barça"] and a.js("Deportes.partido(1399999999)") is None, r)
    a.ir("#/equipo/club:2", 1.2); t = a.js("document.querySelector('.ficha-equipo')?.innerText || ''")
    R.comprobar("la ficha del equipo: próximo partido, los siguientes, la temporada y la tabla", all(x in t for x in ("Próximo partido", "Después", "La temporada", "En casa", "Clasificación de Liga Endesa")) and "Manresa" in t, t[:600])
    R.comprobar("sin spoilers: los resultados, solo si los pides", "119" not in t and "Ver los resultados" in t, t[:300])
    a.js("document.querySelector('#eq-ver-res').click()"); a.esperar(.3); t = a.js("document.querySelector('#eq-resultados').innerText.replace(/\\s+/g, ' ')")
    R.comprobar("y al pedirlos, los de verdad", "89 – 86" in t and "119 – 101" in t and "100 – 94" in t, t)
    # Quien ya eligió las suyas la puede añadir
    a.js("Perfil.D['c:esp.1'] = [1, { n: 'LaLiga', tabla: true }, Date.now()]; Deportes.repartir()")
    R.comprobar("quien ya eligió competiciones no la recibe sin pedirla…", not a.js("Deportes.sigue('acb')"))
    a.js("elegirCompeticiones()"); a.esperar(.4)
    R.comprobar("…pero está en la lista, con las demás de baloncesto", a.js("['acb', 'acb.copa', 'euroliga', 'eurocup'].every(s => document.querySelector(`.comp-fila[data-id=\"${s}\"]`))"))
    a.js("document.querySelector('.comp-fila[data-id=acb]').click()"); a.esperar(.3); R.comprobar("y se añade", a.js("Deportes.sigue('acb')"))
    a.js("cerrarDialogo()"); a.esperar(.3); R.sin_errores(a, "Liga Endesa"); a.cerrar(); srv.reiniciar_caja()


@prueba
def acb_reserva(nav, srv):
    print("Liga Endesa: si acb.com falla o cambia, lo guardado; y si no hay nada, la guía")
    a = preparado(nav); a.js(GUIA_FALSA); dia = MANANA.isoformat()
    olvidar = """(() => { Baloncesto._fallo = {}; for (const k of Object.keys(localStorage)) if (/^dep:temp:/.test(k)) localStorage.removeItem(k); for (const k of Object.keys(Deportes._mem)) if (/^temp:/.test(k)) delete Deportes._mem[k]; })()"""
    # Ya se tenía la temporada, de hace tres días, y ahora la página es otra
    poner(a, acb_com=pagina_acb())
    a.js("""(() => { const x = Deportes._mem['temp:acb']; x.t = Date.now() - 72 * 3600e3; localStorage.setItem('dep:temp:acb', JSON.stringify(x)); window.__fuera = { 'acb.com': '<html>otra cosa</html>' }; window.__fueraPedidas = []; })()"""); srv.reiniciar_caja()
    d = a.js(f"Deportes.partidosDia('acb', '{dia}')"); R.comprobar("con lo guardado hace tres días, la jornada entera", len(d) == 9 and d[-1]["id"] == 1300105410, [p["id"] for p in d])
    R.comprobar("y la clasificación, la última que hubiera", len(a.js("Deportes.clasificacion('acb')")) == 18)
    n = a.js("__fueraPedidas.filter(u => u.includes('acb.com')).length")
    a.js(f"Promise.all([1, 2, 3].map(() => Deportes.partidosDia('acb', '{dia}')))"); R.comprobar("a acb.com no se la machaca (dos intentos y a esperar diez minutos)", n == 2 and a.js("__fueraPedidas.filter(u => u.includes('acb.com')).length") == 2, n)
    a.js("Deportes.limpiar()"); r1 = a.js("!!localStorage.getItem('dep:temp:acb')")
    a.js("(() => { const x = JSON.parse(localStorage.getItem('dep:temp:acb')); x.t = Date.now() - 30 * 864e5; localStorage.setItem('dep:temp:acb', JSON.stringify(x)); Deportes.limpiar(); })()")
    R.comprobar("el calendario guardado se conserva tres semanas, no para siempre", r1 and not a.js("!!localStorage.getItem('dep:temp:acb')"))
    # Nada guardado y nada contesta: lo de siempre, con la guía
    a.js(olvidar); a.js("window.__fuera = {}"); srv.reiniciar_caja()
    a.js("Deportes.actualizar()"); a.esperar(.3)
    m = a.js("partidosDeHoy().map(p => Deportes.emparejar(p)).filter(f => f && f.propio).map(f => [f.id, f.local.n, f.visit.n])")
    R.comprobar("sin ninguna fuente, el partido sale igual, de la guía", len(m) == 1 and m[0][1:] == ["Barça", "Real Madrid"], m)
    a.ir(f"#/partido/{m[0][0]}", .6); R.comprobar("con su ficha", "Barça" in a.js("document.querySelector('.ficha-partido')?.innerText || ''"))
    a.ir("#/equipo/club:2", 2.6); t = a.js("document.querySelector('.ficha-equipo')?.innerText || ''"); R.comprobar("y la del club, con lo de la guía", "Barça" in t and "Real Madrid" in t, t[:200])
    R.comprobar("los equipos se pueden elegir igual", a.js("Deportes.equipos().then(l => l.filter(e => e.dep === 'club' && /Endesa/.test(e.liga)).length)") >= 18)
    R.sin_errores(a, "reserva de la ACB"); a.cerrar(); srv.reiniciar_caja()


@prueba
def acb_europa(nav, srv):
    print("Euroliga y EuroCup, de su API")
    a = preparado(nav, tele=True); a.js(TODO_EL_ANO); a.js(GUIA_FALSA); poner(a, **{"competitions/E": euro(), "acb_com": pagina_acb()})
    r = a.js("Promise.all([Deportes.clasificacion('euroliga'), Deportes.proximos('euroliga', 4), Deportes.equiposLiga('euroliga')]).then(([t, p, e]) => [t.length, t.find(x => x.id === 1), p.map(x => [x.local.n, x.visit.n, x.comp]), e.length])")
    R.comprobar("clasificación, próximos y equipos, con los de la tabla de clubes", r[0] == 20 and r[1]["g"] == 1 and r[1]["casa"] == "1-0" and r[2] == [["Olympiacos", "Valencia Basket", "Euroliga"]] and r[3] == 20, r)
    R.comprobar("si una no contesta (EuroCup), las demás siguen", a.js("Deportes.clasificacion('eurocup').then(() => 'bien', () => 'error')") == "error")
    r = a.js("Deportes.resumen({ id: 1, liga: 'euroliga', local: { id: 1 }, visit: { id: 4 } })")
    R.comprobar("forma y enfrentamientos (de todas sus competiciones)", r["racha"] == {"1": "W", "4": "L"} and [x["goles"] for x in r["h2h"]] == [[107, 101]] and r["alineaciones"] == [], r)
    a.js("Perfil.D['e:club:1'] = [1, { n: 'Real Madrid', l: 'club:1' }, Date.now()]; Deportes.repartir()")
    a.ir("#/equipo/club:1", 1.4); t = a.js("document.querySelector('.ficha-equipo')?.innerText || ''")
    R.comprobar("la ficha junta la Liga Endesa y la Euroliga", "Liga Endesa, Euroliga" in t and a.js("document.querySelectorAll('[data-tabla]').length") == 2, t[:300])
    a.pag.keyboard.press("ArrowDown"); a.esperar(.3); R.comprobar("y con el mando se recorre", a.js("document.activeElement !== document.body && !!document.activeElement.closest('.ficha-equipo')"))
    r = a.js("['Euroliga de baloncesto', 'EuroCup', 'Liga Endesa', 'LF Endesa', 'Euroliga femenina', 'Supercopa Endesa', 'ACB'].map(t => ligaDeLaGuia(t, 'Deportes, Baloncesto')).concat(ligaDeLaGuia('Copa del Rey', 'Deportes, Baloncesto'), ligaDeLaGuia('Copa del Rey', 'Deportes, Fútbol'))")
    R.comprobar("reconoce la competición por cómo la llama la guía", r == ["euroliga", "eurocup", "acb", "", "", "acb.supercopa", "acb", "acb.copa", "esp.copa_del_rey"], r)
    R.sin_errores(a, "Euroliga"); a.cerrar(); srv.reiniciar_caja()


@prueba
def escudos_reales(nav, srv):
    print("Escudos de verdad en los clubes que ESPN no tiene; el dibujado, de reserva")
    a = preparado(nav); a.js(GUIA_FALSA)
    sin = a.js("TABLA_CLUBES.filter(([id]) => !/^https:/.test(logoEquipo({ id, l: 'club:' + id }))).map(x => x[2])")
    R.comprobar("todos los de la tabla menos los seis que no se han encontrado", sorted(sin) == ["Lleida", "Manzanares", "Palma Futsal", "Río Breogán", "Torrelavega", "Valdepeñas"], sin)
    R.comprobar("cada dirección es válida y ninguna se repite entre clubes distintos", a.js("(() => { const l = Object.entries(ESCUDOS_CLUBES).filter(([id]) => ![201].includes(+id)).map(([, c]) => Escudos.direccion(c)); return l.every(u => /^https:\\/\\/[\\w.-]+\\/[^\\s]+\\.(png|jpg)$/i.test(u)) && new Set(l).size === l.length; })()"))
    r = a.js("[['Teruel', 'futbol', 'Primera Federación'], ['Real Madrid Castilla', 'futbol', 'Primera Federación'], ['Cartagena', 'futbol', 'Liga BetPlay'], ['Ademar León', 'balonmano', 'ASOBAL'], ['Unicaja', 'baloncesto', 'Liga Endesa'], ['Coria', 'futbol', 'Primera Federación'], ['Roma', 'baloncesto', 'EuroCup']].map(x => logoEquipo(Clubes.de(...x)).slice(0, 60))")
    R.comprobar("Primera Federación, filiales y balonmano; y dibujado si puede ser otro", "wikimedia" in r[0] and r[1].endswith("/500/86.png") and r[2].startswith("data:") and "wikimedia" in r[3] and "wikimedia" in r[4] and r[5].startswith("data:") and r[6].startswith("data:"), r)
    a.js("Escudos.poner('club:3', 'https://static.acb.com/img/x.png')"); R.comprobar("nunca se enlazan las imágenes de acb.com (su aviso legal no lo deja)", "acb.com" not in a.js("logoEquipo({ l: 'club:3' })"))
    # Una imagen que ya no está: el dibujo, en su sitio y sin huecos
    a.js("Escudos.poner('club:3', 'https://media-cdn.incrowdsports.com/falla/x.png'); window.__roto = logoEquipo({ l: 'club:3' }); document.body.insertAdjacentHTML('beforeend', `<p id=p1>${Img.html(__roto)}</p><p id=p2><img src=\"${logoEquipo({ l: 'club:3' })}\" onerror=\"this.remove()\"></p>`)")
    try: a.pag.wait_for_function("['#p1', '#p2'].every(s => document.querySelector(s + ' img')?.src.startsWith('data:') && document.querySelector(s + ' img').naturalWidth > 0)", timeout=6000)
    except Exception: pass
    R.comprobar("si no carga, se ve el dibujado (y no un hueco)", a.js("['#p1', '#p2'].every(s => document.querySelector(s + ' img')?.getAttribute('src').startsWith('data:image/svg') && document.querySelector(s + ' img').naturalWidth > 0)"), a.js("['#p1', '#p2'].map(s => [document.querySelector(s)?.innerHTML.slice(0, 80), document.querySelector(s + ' img')?.naturalWidth])"))
    R.comprobar("y ya no se vuelve a intentar", a.js("logoEquipo({ l: 'club:3' })").startswith("data:"))
    # La búsqueda en Wikipedia: estricta
    pag = lambda t, d, f: {"title": t, "description": d, "pageimage": f, "thumbnail": {"source": f"https://thumb.wikimedia.org/wikipedia/en/thumb/a/ac/{f}/330px-{f}.png?utm_source=x"}}
    LEI = pag("Leicester Tigers", "English rugby union club, based in Leicester", "Leicester_Tigers_logo.svg")
    casos = [([LEI, pag("George Ford (rugby union)", "English rugby union player (born 1993)", "George_Ford.jpg"), pag("Leicester Tigers Women", "Women's rugby union club, based in Leicester, England", "W.svg")], "Leicester Tigers", "rugby"),
             ([pag("CD Coria", "Association football club", "CD_Coria_logo.svg"), pag("Coria CF", "Association football club in Spain", "Coria_CF_logo.svg")], "Coria", "futbol"),
             ([pag("BM Valladolid", "Defunct Spanish handball club", "V.png")], "Valladolid", "balonmano"), ([pag("BM Valladolid", "Spanish handball club", "V.png")], "Atlético Valladolid", "balonmano"),
             ([pag("CB Granada", "Basketball team in Andalusia, Spain", "CB_Granada.jpg")], "Granada", "baloncesto"), ([pag("Jaén FS", "Spanish futsal club", "Jaen.png")], "Jaén", "futbol sala"), ([pag("Jaén FS", "Spanish futsal club", "Jaen.png")], "Jaén", "futbol")]
    r = a.pag.evaluate("c => c.map(([p, n, d]) => Escudos.elegir({ query: { pages: Object.fromEntries(p.map((x, i) => [i, x])) } }, n, d))", casos)
    R.comprobar("la búsqueda solo acepta el club exacto: ni jugadores, ni el femenino, ni dos posibles, ni uno desaparecido, ni otro deporte", r[0] == "https://thumb.wikimedia.org/wikipedia/en/thumb/a/ac/Leicester_Tigers_logo.svg/330px-Leicester_Tigers_logo.svg.png" and r[1:5] == [""] * 4 and r[5] and not r[6], r)
    a.pag.evaluate("""p => { window.__fuera = { 'en.wikipedia.org': JSON.stringify({ query: { pages: { 1: p } } }) }; window.__fueraPedidas = []; clearTimeout(Escudos._t); Escudos._t = null; Escudos._cola.length = 0;
      const e = Clubes.de('Bristol Bears', 'rugby', 'Premiership'); document.body.insertAdjacentHTML('beforeend', `<p id=p3>${Img.html(logoEquipo(e))}</p>`); clearTimeout(Escudos._t); Escudos.siguiente(); }""", pag("Bristol Bears", "English rugby union club", "Bristol_Bears_logo.svg")); a.esperar(1)
    R.comprobar("uno que no está en ninguna tabla: se busca y se cambia en la pantalla, sin repintar", a.js("document.querySelector('#p3 img').src").startswith("https://thumb.wikimedia.org") and a.js("logoEquipo(Clubes.de('Bristol Bears', 'rugby', 'Premiership'))").startswith("https://thumb"), a.js("document.querySelector('#p3 img').src")[:60])
    n = len([u for u in a.js("__fueraPedidas") if "Bristol" in u]); a.js("Escudos._pedidos.clear(); Clubes.de('Bristol Bears', 'rugby', '')"); R.comprobar("y se recuerda semanas (no se vuelve a pedir)", n == 1 and not a.js("Escudos._cola.some(x => x[0].includes('bristol'))") and a.js("JSON.parse(localStorage.escudos)['rugby|bristol bears'][0]") != "", n)
    R.sin_errores(a, "escudos"); a.cerrar()

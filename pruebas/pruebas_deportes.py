"""Deportes: masculino y femenino por separado, y en qué orden salen los partidos."""
from pruebas import GUIA_FALSA, R, preparado, prueba

# Hoy a las 10:00 · canal inventado con lo que se ponga: [[horas desde ahora, título, clase]]
PON = """(l => { const E = Catalogo.epg, d = Catalogo.items.find(i => i.d && i.t === 'Deportes'); Catalogo.extra = {}; const A = Date.now() / 1000;
  E.canales = {}; E.despues = {};
  l.forEach(([h, t, que], k) => { const i = { ...d, n: 'Canal ' + k, c: 'x' + k, o: 900 + k, cat: '' }; if (!Catalogo.porClave.has(i.c)) Catalogo.items.push(i); Catalogo.porClave.set(i.c, i);
    const m = Math.round((A - E.base) / 60 + h * 60); E.canales[i.c] = [[m, m + 120, t]]; Catalogo.extra[i.c] = { [E.base + m * 60]: ['', '', 'Deportes, ' + que] }; });
  deUnaVez.hecho.clear(); Deportes.repartir(); return 1; })"""


@prueba
def femenino_y_masculino(nav, srv):
    print("Fútbol masculino, femenino o los dos")
    a = preparado(nav); a.js(GUIA_FALSA)
    a.pag.evaluate(PON, [[1, "DIRECTO Jornada 9: Levante - Elche · LaLiga", "Fútbol"], [2, "DIRECTO Jornada 5: Levante UD - Eibar · Liga F Moeve", "Fútbol"], [3, "DIRECTO Final: Uno Dos - Tres Cuatro · Copa de la Reina de baloncesto", "Baloncesto"],
                          [3, "DIRECTO Cuartos: Alcaraz - Sinner · ATP Masters 1000", "Tenis"], [4, "DIRECTO Cuartos: Badosa - Swiatek · WTA 1000", "Tenis"]])
    fila = lambda: a.js("(() => { ir('#/'); return 0; })()") or a.esperar(.5) or a.js("ir('#/s/Deportes')") or a.esperar(.9) or a.js("[...document.querySelectorAll('.fila.partidos .partido')].map(b => b.innerText.replace(/\\s+/g, ' ')).join(' | ')")
    t = fila(); R.comprobar("sin decir nada, salen los dos", "Elche" in t and "Eibar" in t and "Tres Cuatro" in t, t)
    a.js("elegirDeportes()"); a.esperar(.4)
    R.comprobar("en «Elegir deportes», cada uno que sigues dice cuál", a.js("[...document.querySelectorAll('.gu-cual')].map(x => x.getAttribute('aria-label'))") == ["Fútbol: cuál", "Baloncesto: cuál"], a.js("[...document.querySelectorAll('.gu-cual')].map(x => x.getAttribute('aria-label'))"))
    a.js("document.querySelector('[data-de=futbol][data-fem=\"1\"]').click()"); a.esperar(.2)
    R.comprobar("al quitar el femenino, se nota", a.js("[...document.querySelectorAll('[data-de=futbol]')].map(b => b.getAttribute('aria-pressed'))") == ["true", "false"])
    a.js("document.querySelector('[data-deporte-si=\"tenis y padel\"]').click()"); a.esperar(.2); a.js("document.querySelector('[data-de=\"tenis y padel\"][data-fem=\"\"]').click()"); a.esperar(.2); a.js("document.querySelector('[data-listo]').click()"); a.esperar(.6)
    t = fila(); R.comprobar("solo fútbol masculino, y el baloncesto como estaba", "Elche" in t and "Eibar" not in t and "Tres Cuatro" in t, t)
    R.comprobar("y del tenis, solo el femenino", "Badosa" in t and "Alcaraz" not in t, t)
    o = a.js("document.querySelector('[data-otros-hoy]').innerText.replace(/\\s+/g, ' ')"); R.comprobar("lo otro queda en «Otros deportes», con su nombre", "2 directos" in o and "fútbol femenino" in o and "tenis y pádel masculino" in o, o)
    R.comprobar("y el renglón lo dice", "fútbol masculino" in a.js("document.querySelector('.elige-dep').innerText"), a.js("document.querySelector('.elige-dep').innerText"))
    a.js("Deportes.alternarFavorito({ id: Deportes.emparejar(partidosDeHoy().find(p => /Eibar/.test(p.equipos)))?.local.id || 1, n: 'Levante', dep: Deportes.emparejar(partidosDeHoy().find(p => /Eibar/.test(p.equipos)))?.deporte }); 0")
    a.js("Deportes.alternarGenero('futbol', false)"); R.comprobar("si se quitan los dos, es que ese deporte no se quiere", a.js("Deportes.sigueDeporte('futbol')") is False)
    a.js("Deportes.alternarDeporte('futbol')"); R.comprobar("y al volver a ponerlo, vuelve", a.js("Deportes.sigueDeporte('futbol', true) || Deportes.sigueDeporte('futbol', false)"))
    casos = [("esp.w.1", "", True), ("uefa.wchampions", "", True), ("esp.1", "", False), ("", "Liga F Moeve", True), ("", "LF Endesa", True), ("", "WTA 1000 Madrid", True), ("", "ATP 500", False), ("", "Mundial femenino", True), ("", "Copa del Rey", False), ("", "EHF (F)", True), ("", "Euroliga femenina", True), ("", "LaLiga", False)]
    mal = [c for c in casos if a.pag.evaluate("([liga, competicion]) => Deportes.esFemenino({ competicion, equipos: 'A - B', ...(liga ? { m: { liga } } : {}) })", list(c[:2])) != c[2]]
    R.comprobar("se reconoce por la competición", not mal, mal)
    R.sin_errores(a, "femenino y masculino"); a.cerrar(); srv.reiniciar_caja()


@prueba
def orden_de_los_partidos(nav, srv):
    print("El orden: lo que más te toca, antes, sin saltarse los días")
    a = preparado(nav)
    # A las 10:00: [nombre, horas desde ahora, lo que es]
    r = a.js("""(() => { const d = new Date(); d.setHours(10, 0, 0, 0); const A = d / 1000; Perfil.D['d:balonmano'] = [1, null, Date.now()];
      const p = (n, h, competicion, que, m) => ({ equipos: n + ' - Otro', n, ini: A + h * 3600, competicion, que, canales: [], ...(m ? { m: { id: h, liga: m, local: { id: 1, n }, visit: { id: 2, n: 'Otro' }, deporte: 'soccer', comp: '' } } : {}) });
      const l = [p('LaLiga dentro de 7 días', 24 * 7 + 5, 'LaLiga', 'Fútbol', 'esp.1'), p('Rugby a las 12', 2, 'Top 14', 'Rugby'), p('LaLiga a las 14', 4, 'LaLiga', 'Fútbol', 'esp.1'), p('Balonmano a las 13', 3, 'ASOBAL', 'Balonmano'),
        p('Rugby en juego', -.5, 'Top 14', 'Rugby'), p('LaLiga en juego', -.2, 'LaLiga', 'Fútbol', 'esp.1'), p('LaLiga a las 22', 12, 'LaLiga', 'Fútbol', 'esp.1'), p('Mi equipo a las 21', 11, 'Copa', 'Fútbol', 'esp.1'), p('Rugby a las 20', 10, 'Top 14', 'Rugby'),
        p('NBA de madrugada', 16.5, 'NBA', 'Baloncesto', 'nba'), p('Mi equipo mañana', 24, 'LaLiga', 'Fútbol', 'esp.1')];
      l.filter(x => /^Mi equipo/.test(x.n)).forEach(x => x.m.fav = true);
      return Deportes.ordenar(l, A).map(x => x.n); })()""")
    pos = {n: i for i, n in enumerate(r)}
    R.comprobar("primero lo que se está jugando, y de eso, lo que sigues", r[:2] == ["LaLiga en juego", "Rugby en juego"], r)
    R.comprobar("lo de hoy, antes que lo de mañana; y lo de mañana, antes que lo de dentro de siete días", r[-2:] == ["Mi equipo mañana", "LaLiga dentro de 7 días"], r)
    R.comprobar("una competición que sigues pasa por delante de otro deporte de un poco antes", pos["LaLiga a las 14"] < pos["Balonmano a las 13"] < pos["Rugby a las 12"] or pos["LaLiga a las 14"] < pos["Rugby a las 12"], r)
    R.comprobar("tu equipo de la noche se adelanta a lo de la tarde que no es tuyo", pos["Mi equipo a las 21"] < pos["Rugby a las 20"], r)
    R.comprobar("pero lo que está a punto de empezar va antes que lo de la noche", pos["Rugby a las 12"] < pos["Mi equipo a las 21"] < pos["LaLiga a las 22"], r)
    R.comprobar("la madrugada cuenta como hoy", pos["NBA de madrugada"] < pos["Mi equipo mañana"], r)
    R.sin_errores(a, "orden de los partidos"); a.cerrar()


@prueba
def deportes_en_la_bienvenida(nav, srv):
    print("La bienvenida pregunta qué deportes se siguen")
    a = preparado(nav); a.js("Bienvenida.abrir()"); a.esperar(.6)
    t = a.js("[...document.querySelectorAll('.bv-hoja h3')].map(x => x.textContent)")
    R.comprobar("antes de los equipos", "¿Qué deportes sigues?" in t and t.index("¿Qué deportes sigues?") + 1 == t.index("¿De qué equipos eres?"), t)
    a.js("document.querySelector('.bv-hoja [data-deporte-si=rugby]').click()"); a.esperar(.2)
    R.comprobar("y se queda guardado al tocarlo", a.js("Deportes.sigueDeporte('rugby')") and a.js("document.querySelector('.bv-hoja [data-deporte-si=rugby]').getAttribute('aria-checked')") == "true")
    R.sin_errores(a, "deportes en la bienvenida"); a.cerrar()

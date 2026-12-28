"""Lo que encontró el probador del ordenador (3.24): la agenda a deshoras, desde otro país y con datos raros; idiomas, filtros y ventanitas."""
import datetime, json, time, zoneinfo

from pruebas import R, prueba, preparado
from pruebas_agenda import olvidar

# El próximo día 27 de diciembre a mediodía (o el que toque): los casos son de fechas concretas, no de la hora a la que se pasan
def madrid(texto, zona="Europe/Madrid"): return int(datetime.datetime.fromisoformat(texto).replace(tzinfo=zoneinfo.ZoneInfo(zona)).timestamp())


# Nada de los partidos de siempre; __sinHora: los que ESPN da «sin hora» (a medianoche de Nueva York) · __raros: los aplazados
LIMPIO = """(() => { window.__iniPartido = 1e6; window.__iniNba = 1e6; window.__iniNba2 = 1e6; window.__sinHora = new Set(); window.__raros = new Set(); window.__acb = []; window.__espn = {};
  const pedir = Deportes.pedirJson; Deportes.pedirJson = async function (r) { const j = await pedir.call(this, r); for (const e of j.events || []) { if (__sinHora.has(+e.id)) e.competitions[0].timeValid = false; if (__raros.has(+e.id)) e.status.type = { state: 'post', name: 'STATUS_POSTPONED' }; } return j; };
  Baloncesto.temporada = async s => ({ eq: [{ id: 1, n: 'Real Madrid', a: [] }, { id: 3, n: 'Unicaja', a: [] }], p: __acb.filter(p => p[0] === s).map(p => p[1]) }); })()"""


def en(nav, srv, hora, zona="Europe/Madrid", guia=(), espn=None, **k):
    """La app, abierta a esa hora (la de Madrid) en un aparato de esa zona. guia: [(canal, inicio, minutos, título, qué es)]"""
    srv.reiniciar_caja(); a = preparado(nav, zona=zona, hora=madrid(hora), **k); a.js = lambda c, *x: a.pag.evaluate(c, *x)
    a.js(LIMPIO); a.js("e => { window.__espn = e; }", espn or {}); poner_guia(a, guia); olvidar(a); a.js("Deportes.actualizar()"); a.esperar(.3)
    return a


def poner_guia(a, l):
    a.js("""l => { const cs = Catalogo.items.filter(i => i.t === 'Deportes'), b = Math.floor(Date.now() / 36e5) * 3600 - 6 * 3600; Catalogo.epg = { base: b, canales: Object.fromEntries(Catalogo.items.filter(i => i.d).map(i => [i.c, []])) }; Catalogo.extra = {};
      for (const [k, ini, min, t, que] of l) { const c = cs[k].c; Catalogo.epg.canales[c].push([(ini - b) / 60, (ini - b) / 60 + min, t]); (Catalogo.extra[c] = Catalogo.extra[c] || {})[ini] = ['', '', que]; } deUnaVez.hecho.clear(); }""", [list(x) for x in l])


DEL_DIA = "d => Deportes.delDia(d).then(r => r.partidos.map(x => [x.m.id, x.m.local.n, x.m.sinHora ? 'sin hora' : hora(x.ini), x.canales.length, x.fav]))"
FUTBOL, BASKET, SALA = "Deportes,Fútbol", "Deportes,Baloncesto", "Deportes,Fútbol sala"
BARCA, OSASUNA = [529, "Barcelona"], [97, "Osasuna"]


@prueba
def agenda_otra_zona(nav, srv):
    print("La agenda, desde otro país: ni falta ni sobra ningún partido, y cada uno en su día")
    liga, euro, nba = madrid("2026-12-27 21:00"), madrid("2026-12-27 20:45"), madrid("2026-12-28 01:30")
    for zona, dias in {"Europe/Madrid": [2, 3, 1], "Atlantic/Canary": [2, 3, 1], "America/New_York": [2, 3, 1], "Asia/Tokyo": [1300000001, 1]}.items():
        a = en(nav, srv, "2026-12-26 12:00", zona, espn={"esp.1": [[1, liga, BARCA, OSASUNA]], "nba": [[2, nba, [13, "Lakers"], [2, "Celtics"]]]})
        a.js("e => { __acb = [['euroliga', [1300000001, e, 'pre', 1, 0, 1, 0, 0, '', '']]]; }", euro); a.js("Deportes._mem = {}; void 0")
        r = {d: sorted(x[0] for x in a.js(DEL_DIA, d)) for d in ("2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29")}
        # De 6:00 a 6:00 de allí: en Tokio la LaLiga y la Euroliga son a las 5 de la mañana (la noche del 27) y la NBA, el 28 a las 9:30
        bien = {"2026-12-26": [], "2026-12-27": [1, 1300000001] if zona == "Asia/Tokyo" else [1, 2, 1300000001], "2026-12-28": [2] if zona == "Asia/Tokyo" else [], "2026-12-29": []}
        R.comprobar(f"{zona}: los tres, en su día", r == bien, r); a.cerrar()
    a = en(nav, srv, "2026-12-27 21:10", "Asia/Tokyo", espn={"esp.1": [[1, liga, BARCA, OSASUNA]]})
    R.comprobar("y el que se está jugando a las 5 de la mañana de Tokio, también en Deportes", a.js("Deportes.partidos.map(p => p.id)") == [1]); a.cerrar()


@prueba
def agenda_medianoche(nav, srv):
    print("Pasada la medianoche: el partido de anoche que sigue en juego no se pierde")
    ini = madrid("2026-12-27 22:30"); g = [(0, ini, 135, "DIRECTO Jornada 17: Barcelona - Osasuna · LaLiga EA Sports", FUTBOL)]
    a = en(nav, srv, "2026-12-28 00:20", guia=g, espn={"esp.1": [[1, ini, BARCA, OSASUNA, "in", 1, 0]]})
    a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' })")
    R.comprobar("en Deportes es el de ESPN, con sus escudos, y sale como de tu equipo", a.js("partidosConDatos().map(p => [p.m && p.m.id, p.m && p.m.fav])") == [[1, True]], a.js("partidosConDatos().map(p => [p.equipos, p.m && p.m.id])"))
    R.comprobar("y en la agenda, una sola vez", [x[0] for x in a.js(DEL_DIA, "2026-12-28")] == [1]); a.cerrar()


@prueba
def agenda_acabados(nav, srv):
    print("Lo que ya ha acabado no sale «en directo», aunque la guía le dé más rato o los datos sean de hace horas")
    g = [(0, madrid("2026-12-27 20:55"), 135, "DIRECTO Jornada 17: Barcelona - Osasuna · LaLiga EA Sports", FUTBOL), (1, madrid("2026-12-27 22:30"), 120, "DIRECTO Jornada 17: Girona - Getafe · LaLiga EA Sports", FUTBOL)]
    a = en(nav, srv, "2026-12-27 22:55", guia=g, espn={"esp.1": [[1, madrid("2026-12-27 21:00"), BARCA, OSASUNA, "post", 1, 0], [3, madrid("2026-12-27 14:00"), [530, "Sevilla"], [98, "Celta"], "in", 1, 0], [4, madrid("2026-12-27 21:30"), [531, "Betis"], [99, "Alavés"], "in", 1, 0],
                                                                 [5, madrid("2026-12-27 22:30"), [9812, "Girona"], [2922, "Getafe"]]]})
    a.js("__raros.add(5)"); olvidar(a); a.js("Deportes.actualizar()"); a.esperar(.3)
    R.comprobar("agenda: solo el que sigue y el aplazado", [x[0] for x in a.js(DEL_DIA, "2026-12-27")] == [4, 5], a.js(DEL_DIA, "2026-12-27"))
    R.comprobar("Deportes: el acabado, no", a.js("partidosConDatos().map(p => p.m && p.m.id)") == [5], a.js("partidosConDatos().map(p => p.m && p.m.id)"))
    a.ir("#/s/Deportes", 1); t = a.js("document.querySelector('.partido').innerText")
    R.comprobar("y el aplazado lo dice, sin «En directo»", "Aplazado" in t and "directo" not in t.lower() and not a.js("!!document.querySelector('.destacado .directo')"), t); R.sin_errores(a, "acabados"); a.cerrar()


@prueba
def agenda_sin_hora(nav, srv):
    print("Los que aún no tienen hora: en su día, todo el día, y sin inventarse una")
    ny = lambda d: madrid(d + " 00:00", "America/New_York")
    a = en(nav, srv, "2026-12-27 12:00", espn={"esp.1": [[1, ny("2026-12-27"), BARCA, OSASUNA], [6, ny("2026-12-28"), [530, "Sevilla"], [98, "Celta"]]]}, guia=[(0, madrid("2026-12-28 19:00"), 120, "DIRECTO Jornada 17: Sevilla - Celta · LaLiga EA Sports", FUTBOL)])
    a.js("__sinHora.add(1).add(6); Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' })"); olvidar(a); a.js("Deportes.actualizar()"); a.esperar(.3)
    R.comprobar("hoy a mediodía sigue saliendo", a.js(DEL_DIA, "2026-12-27") == [[1, "Barcelona", "sin hora", 0, True]], a.js(DEL_DIA, "2026-12-27"))
    R.comprobar("si la guía ya sabe la hora, esa (y una sola vez)", a.js(DEL_DIA, "2026-12-28") == [[6, "Sevilla", "19:00", 1, False]], a.js(DEL_DIA, "2026-12-28"))
    a.ir("#/s/Deportes", 1); t = a.js("document.querySelector('.tj-equipo').innerText"); a.js("Agenda.abrir()"); a.esperar(1); s = a.js("document.querySelector('.px-caja').innerText")
    a.js("cerrarDialogo()"); a.esperar(.3); a.ir("#/partido/1", 1); f = a.js("document.querySelector('.fp-centro').innerText")
    R.comprobar("ni en la agenda, ni en tus equipos, ni en su ficha se pone una hora", not any(x in y for x in (":59", "06:00", "Jugándose", "directo", "Empieza") for y in (t, s, f)) and all("in hora" in y for y in (t, s, f)), [t, s, f])
    R.comprobar("ni se avisa a las 23:49", a.js("Ajustes.poner('avisoPartido', true); Avisos.partidos().map(p => p.id)") == [], a.js("Avisos.partidos().map(p => p.id)")); R.sin_errores(a, "sin hora"); a.cerrar()
    # La semana en que en Nueva York ya ha cambiado la hora y aquí no: su medianoche son aquí las 5 (del día de antes, para la agenda)
    a = en(nav, srv, "2027-03-12 12:00", espn={"esp.1": [[1, ny("2027-03-15"), BARCA, OSASUNA]]}); a.js("__sinHora.add(1); void 0"); olvidar(a)
    R.comprobar("en marzo, con las horas cambiadas, en su día", [a.js(DEL_DIA, "2027-03-14"), [x[0] for x in a.js(DEL_DIA, "2027-03-15")]] == [[], [1]], [a.js(DEL_DIA, "2027-03-14"), a.js(DEL_DIA, "2027-03-15")]); a.cerrar()


@prueba
def agenda_mismos_equipos(nav, srv):
    print("Los mismos dos equipos, el mismo día, en dos deportes o en la femenina: son partidos distintos")
    t = lambda h: madrid("2026-12-27 " + h)
    g = [(0, t("12:00"), 110, "DIRECTO Jornada 1: Barcelona - Real Madrid · Primera División de Fútbol Sala", SALA), (0, t("18:00"), 110, "DIRECTO Jornada 1: Barcelona - Real Madrid · Liga Endesa", BASKET),
         (1, t("16:00"), 110, "DIRECTO Jornada 1: Sevilla - Valencia · Liga F", FUTBOL), (2, t("18:15"), 110, "DIRECTO Jornada 1: Sevilla - Valencia · LaLiga EA Sports", FUTBOL)]
    a = en(nav, srv, "2026-12-27 10:00", guia=g, espn={"mlb": [[10, t("19:00"), [1, "Yankees"], [2, "Mets"]], [11, t("23:00"), [1, "Yankees"], [2, "Mets"]]]})
    r = a.js(DEL_DIA, "2026-12-27")
    R.comprobar("cada uno, con su hora y su canal", [x[1:4] for x in r] == [["Barcelona", "12:00", 1], ["Sevilla", "16:00", 1], ["Barcelona", "18:00", 1], ["Sevilla", "18:15", 1], ["Yankees", "19:00", 0], ["Yankees", "23:00", 0]], r)
    a.js("Deportes.alternarDeporte('futbol sala')")
    R.comprobar("y cada ficha es la suya", a.js("partidosConDatos().map(p => Deportes.partido(p.m.id).comp)") == ["Primera División de Fútbol Sala", "Liga F", "Liga Endesa", "LaLiga EA Sports"], a.js("partidosConDatos().map(p => Deportes.partido(p.m.id).comp)")); a.cerrar()


@prueba
def almacen_lleno(nav, srv):
    print("Con el almacén de la app lleno, los ajustes y lo demás se siguen guardando")
    a = preparado(nav, escritorio=True); a.js = lambda c, *x: a.pag.evaluate(c, *x)
    a.js("""() => { localStorage.setItem('dep:temp:acb', '{"t":' + Date.now() + ',"datos":{"eq":[],"p":[]}}');
      for (let largo = 200000, n = 0; largo >= 1; largo = Math.floor(largo / 4)) try { for (;; n++) localStorage.setItem('dep:todo:' + n, 'x'.repeat(largo)); } catch (e) { /* lleno */ } }""")
    r = a.js("""() => { const mal = [], ver = (n, f) => { try { if (!f()) mal.push(n); } catch (e) { mal.push(n + ': ' + e.name); } };
      ver('un ajuste', () => { Ajustes.poner('ocultarCaidos', true); return JSON.parse(localStorage.getItem('ajustes')).ocultarCaidos; });
      ver('lo que no funciona', () => { Caidos.fallo('live:zz'); return JSON.parse(localStorage.getItem('caidos'))['live:zz']; });
      ver('la temporada de baloncesto, que se conserva', () => localStorage.getItem('dep:temp:acb')); return mal; }""")
    R.comprobar("se hace sitio con los partidos guardados", r == [], r)
    a.ir("#/s/TV", 1); a.js("document.querySelector('[data-f=orden]').click()"); a.esperar(.3); a.js("document.querySelectorAll('.selector [data-v]')[1].click()"); a.esperar(.5)
    R.comprobar("y la app sigue como si nada", a.js("localStorage.getItem('orden:TV')") == "favoritos" and a.js("document.querySelectorAll('#contenido .tarjeta').length") > 0); R.sin_errores(a, "almacén lleno"); a.cerrar()


@prueba
def idiomas_sin_confundir(nav, srv):
    print("Castellano y latino: ni se juntan dos películas distintas ni se esconde la que solo está en uno")
    a = preparado(nav, escritorio=True); a.js = lambda c, *x: a.pag.evaluate(c, *x)
    r = a.js("""() => { let o = 0; const C = 'CINE CASTELLANO', L = 'CINE LATINO', mk = (n, g, a = '') => ({ c: 'mov:' + ++o, t: 'Películas', n, a, g, cat: 'Cine', u: 'http://x/' + o + '.mp4', o, gen: [], l: '', b: normalizar(n) });
      const it = [mk('Bambi', C, '1942'), mk('Bambi', L, '2025'), mk('Una sola', L, '2020'), mk('???', C, '2001'), mk('!!!', L, '2001'), mk('[REC]', C, '2007'), mk('[REC]', L, '2007'), mk('[SEC]', L, '2007'), mk('Aladdin [4K]', C, '1992'), mk('Aladdin', L, '1992')];
      Catalogo.items = it; Catalogo.porClave = new Map(it.map(i => [i.c, i])); Catalogo.pares = null; return Catalogo.sinRepetir(it).map(i => i.n + ' ' + Catalogo.idioma(i)[0]); }""")
    R.comprobar("solo se juntan las que son la misma", r == ["Bambi C", "Bambi L", "Una sola L", "??? C", "!!! L", "[REC] C", "[SEC] L", "Aladdin [4K] C"], r); a.cerrar()


@prueba
def recordado_que_ya_no_esta(nav, srv):
    print("Filtros y orden recordados que ya no existen")
    a = preparado(nav, escritorio=True)
    a.js("""(() => { sessionStorage.setItem('filtros', JSON.stringify({ TV: { cat: 'Ya no está' }, Deportes: { cat: 'Nada' }, Películas: { cat: 'No', genero: 'Ninguno', idioma: 'Otro' }, 'Guía': { cat: 'Perdida', hora: 5 } }));
      for (const s of ['TV', 'Deportes', 'Películas', 'Series']) localStorage.setItem('orden:' + s, 'inventado'); })()""")
    a.pag.reload(); a.esperar(1.5); a.js("document.querySelector('.perfil[data-id]')?.click()"); a.esperar(1)
    for r in ("TV", "Deportes", "Películas", "Series"):
        a.ir("#/s/" + r, 1); R.comprobar(f"{r}: como si no se hubiera elegido nada", a.js("document.querySelectorAll('#contenido .tarjeta').length") > 0 and a.js("document.querySelectorAll('.filtro.puesto').length") == 0 and a.js("[...document.querySelectorAll('.f-boton')].every(b => b.textContent.trim())"), a.js("[...document.querySelectorAll('.f-boton')].map(b => b.textContent.trim())"))
    R.sin_errores(a, "filtros perdidos"); a.cerrar()


CAJA = "s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }"


@prueba
def ventanitas_del_raton(nav, srv):
    print("Ordenador: los menús y los selectores, enteros dentro de la ventana, también al cambiarla de tamaño")
    a = preparado(nav, escritorio=True); a.js = lambda c, *x: a.pag.evaluate(c, *x); a.pag.set_viewport_size({"width": 1440, "height": 860}); a.ir("#/s/TV", 1)
    a.js("document.querySelector('#contenido .tarjeta').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1436, clientY: 856 }))"); a.esperar(.5); c = a.js(CAJA, ".menu-ctx")
    R.comprobar("clic derecho en la esquina: no se sale", c and c[2] <= 1440 and c[3] <= 860, c)
    a.pag.set_viewport_size({"width": 1000, "height": 700}); a.esperar(.4); R.comprobar("al cambiar la ventana, el menú se cierra", a.js(CAJA, ".dialogo") is None)
    a.pag.set_viewport_size({"width": 1440, "height": 860}); a.esperar(.3); a.js("document.querySelector('[data-f=cat]').click()"); a.esperar(.3)
    a.pag.set_viewport_size({"width": 1000, "height": 600}); a.esperar(.4); b, c = a.js(CAJA, "[data-f=cat]"), a.js(CAJA, ".selector")
    R.comprobar("y el selector de un filtro sigue a su botón", c and c[2] <= 1000 and c[3] <= 600 and 0 <= c[1] - b[3] < 14 and c[0] < b[2] and c[2] > b[0], [b, c])
    a.pag.set_viewport_size({"width": 700, "height": 600}); a.esperar(.5); R.comprobar("(si la ventana se queda pequeña, se cierra)", a.js(CAJA, ".dialogo") is None)
    a.pag.set_viewport_size({"width": 1440, "height": 860}); a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' })"); a.ir("#/s/Deportes", 1)
    a.pag.locator(".te-ficha").first.click(button="right"); a.esperar(.4); t = a.js("(document.querySelector('.menu-ctx') || document.body).innerText")
    R.comprobar("clic derecho en uno de tus equipos: su ficha y quitarlo", "Ficha del equipo" in t and "Quitar de favoritos" in t and t.startswith("Barcelona"), t[:120])
    a.js("[...document.querySelectorAll('.menu-ctx button')].find(b => b.innerText.includes('Quitar')).click()"); a.esperar(1)
    R.comprobar("y al quitarlo desaparece de la fila", a.js("location.hash.includes('Deportes')") and not a.js("!!document.querySelector('.te-ficha')")); R.sin_errores(a, "ventanitas"); a.cerrar()


@prueba
def ventanas_que_no_saltan(nav, srv):
    print("La agenda y «Tus equipos» no se mueven de sitio al cambiar de día o al buscar")
    a = en(nav, srv, "2026-12-26 12:00", escritorio=True, espn={"esp.1": [[100 + i, madrid("2026-12-27 12:00") + i * 600, [900 + i, f"Local {i}"], [950 + i, f"Visita {i}"]] for i in range(40)]})
    a.pag.set_viewport_size({"width": 1440, "height": 860}); a.ir("#/s/Deportes", 1); a.js("Agenda.abrir()"); a.esperar(1); r = []
    for d in range(4): a.js("d => document.querySelectorAll('[data-dia]')[d].click()", d); a.esperar(.6); r.append(a.js(CAJA, "[data-dia]")[1])
    R.comprobar("los días, siempre a la misma altura", len(set(r)) == 1, r); a.js("cerrarDialogo()"); a.esperar(.3)
    a.js("Perfil.D['e:club:99999'] = [1, { n: 'De otra versión', l: '' }, 1]; elegirEquiposFavoritos()"); a.esperar(1); r = []
    for t in ("", "real", "zzz"): a.js("t => { const q = document.querySelector('.buscar-equipo'); q.value = t; q.dispatchEvent(new Event('input')); }", t); a.esperar(.3); r.append(a.js(CAJA, ".buscar-equipo")[1])
    R.comprobar("y el buscador de equipos", len(set(r)) == 1, r)
    R.comprobar("sin botones en blanco, aunque haya un equipo de otra versión", a.js("[...document.querySelectorAll('[data-deporte]')].every(b => b.innerText.trim())"), a.js("[...document.querySelectorAll('[data-deporte]')].map(b => b.innerText)")); a.cerrar()


@prueba
def equipos_que_se_llaman_igual(nav, srv):
    print("El Real Madrid de fútbol y el de baloncesto se distinguen")
    a = preparado(nav, escritorio=True); a.js = lambda c, *x: a.pag.evaluate(c, *x); a.pag.set_viewport_size({"width": 1440, "height": 860})
    a.js("for (const e of [{ id: 541, n: 'Real Madrid', dep: 'soccer' }, { id: 1, n: 'Real Madrid', dep: 'club', l: 'club:1' }, { id: 3, n: 'Unicaja', dep: 'club', l: 'club:3' }]) Deportes.alternarFavorito(e)")
    a.ir("#/buscar", .6); a.js("(() => { const q = document.querySelector('#q'); q.readOnly = false; q.value = 'madrid'; q.dispatchEvent(new Event('input')); })()"); a.esperar(1.5); t = a.js("[...document.querySelectorAll('.chip-equipo')].map(b => b.innerText.replace(/\\s+/g, ' '))")
    R.comprobar("en Buscar", "Real Madrid fútbol" in t and "Real Madrid baloncesto" in t and all(x.split()[-1] in ("fútbol", "baloncesto") or not x.startswith("Real Madrid") for x in t), t)
    a.ir("#/avisos", 1); t = a.js("[...document.querySelectorAll('.av-equipo[data-eq]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())")
    R.comprobar("y en Avisos; los demás, sin nada detrás", sorted(t) == ["Real Madrid baloncesto", "Real Madrid fútbol", "Unicaja"], t); R.sin_errores(a, "mismo nombre"); a.cerrar()


@prueba
def arrepentirse_de_cambiar_de_perfil(nav, srv):
    print("Ordenador: «Cambiar de perfil» y Atrás, con el ratón o con Escape, vuelve a donde se estaba")
    a = preparado(nav, escritorio=True); a.pag.set_viewport_size({"width": 1440, "height": 860})
    raton = lambda: a.js("document.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })); void 0")
    for como, atras in (("el botón del ratón", raton), ("Escape", lambda: a.pag.keyboard.press("Escape"))):
        a.ir("#/mio", 1); a.pag.locator("#cambiar").click(); a.esperar(.7); antes = a.js("!!document.querySelector('.perfiles')"); atras(); a.esperar(1)
        R.comprobar(f"con {como}", antes and a.js("location.hash") == "#/mio" and a.js("!!document.querySelector('.marco') && !document.querySelector('.perfiles') && !!estado.perfil"), a.js("location.hash"))
        if a.js("!estado.perfil"): a.js("document.querySelector('.perfil[data-id]').click()"); a.esperar(1)
    a.ir("#/inicio", 1); raton(); a.esperar(.6); R.comprobar("(y en Inicio no hace nada)", a.js("location.hash") == "#/inicio" and a.js("!!document.querySelector('.marco')")); R.sin_errores(a, "perfiles"); a.cerrar()


@prueba
def ficha_en_ventana_estrecha(nav, srv):
    print("La ficha en la ventana más pequeña del ordenador: el título y «Ver», a la vista sin bajar; en el móvil, como estaba")
    a = preparado(nav, escritorio=True); a.js("ir('#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Películas').c))"); a.esperar(1.2)
    for w, h in ((820, 560), (804, 560), (700, 600)):
        a.pag.set_viewport_size({"width": w, "height": h}); a.esperar(.5)
        r = a.js("['.f-titulo', '.f-datos .boton'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().bottom))"); R.comprobar(f"{w} × {h}", all(0 < y < h - 56 for y in r), r)
    a.pag.set_viewport_size({"width": 390, "height": 844}); a.esperar(.5); y = a.js("Math.round(document.querySelector('.f-escena').offsetHeight)"); R.comprobar("móvil: la imagen, igual de alta que antes", y == 499, y); a.cerrar()

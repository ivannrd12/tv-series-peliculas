"""
pruebas.py — Pruebas automáticas de la app (web) en móvil y tele simulados.

    cd pruebas && python3 pruebas.py            (todas)
    python3 pruebas.py navegacion avisos        (solo algunas)

Cada prueba abre aparatos limpios (sin datos guardados). Al final dice cuántas
comprobaciones han ido bien y cuáles no. Pasarlas antes de cada versión.
"""
import glob
import importlib
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

from arnes import Aparato, Resultados, Servidores

R = Resultados()
PRUEBAS = {}


def prueba(f):
    PRUEBAS[f.__name__] = f
    return f


def preparado(nav, tele=False, nombre="Móvil", perfil="Iván", **otros):
    """Aparato con la lista cargada y un perfil abierto."""
    a = Aparato(nav, tele=tele, nombre=nombre, **otros)
    a.cargar_lista()
    a.esperar(0.5)
    if a.js("!document.querySelector('.perfil[data-id]')"):
        a.crear_perfil(perfil)
    else:                                   # el perfil ya vino sincronizado desde la caja: abrirlo
        a.pag.click(".perfil[data-id]")
        a.esperar(0.8)
    return a


def escribir(a, texto):
    """Escribir en Buscar (hay que estar en esa pantalla)."""
    a.pag.evaluate("t => { const q = document.querySelector('#q'); q.readOnly = false; q.value = t; q.dispatchEvent(new Event('input')); }", texto); a.esperar(0.8)


def abrir_filtro(a, f):
    """Pulsar un botón de filtro (cat, idioma, genero, orden, hora, tipo) y devolver lo que deja elegir."""
    a.js(f"document.querySelector('[data-f={f}]').click()"); a.esperar(0.35)
    return a.js("[...document.querySelectorAll('.selector [data-v]')].filter(b => !b.hidden).map(b => b.querySelector('.crece').textContent)")


def filtrar(a, f, texto):
    abrir_filtro(a, f)
    a.pag.evaluate("t => [...document.querySelectorAll('.selector [data-v]')].find(b => b.querySelector('.crece').textContent === t).click()", texto); a.esperar(0.5)


GUIA_FALSA = """(() => {
  const b = Math.floor(Date.now() / 1000 / 3600) * 3600 - 3600;
  Catalogo.epg = { base: b, canales: {} };
  const dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes'), tv = Catalogo.items.filter(i => i.d && i.t === 'TV');
  for (const i of Catalogo.items.filter(i => i.d)) Catalogo.epg.canales[i.c] = [[0, 90, 'Programa de ' + i.n], [90, 200, 'Otro'], [200, 400, 'Más']];
  Catalogo.epg.canales[dep[0].c] = [[0, 200, 'Otro'], [200, 320, 'DIRECTO LaLiga EA Sports: Barcelona - Real Madrid · LaLiga EA Sports'], [320, 400, 'Resumen: Barcelona - Real Madrid']];
  Catalogo.epg.canales[dep[1].c] = [[0, 260, 'Algo'], [260, 380, 'DIRECTO Liga Endesa: Barça - Real Madrid · Liga Endesa']];
  Catalogo.epg.canales[tv[0].c] = [[0, 300, 'Noticias'], [300, 360, 'Pasapalabra']];
})()"""


# =====================================================================
@prueba
def primera_vez(nav, srv):
    print("Primera vez: elegir lista y crear perfil")
    a = Aparato(nav)
    R.comprobar("sale la pantalla de elegir lista", a.js("!!document.querySelector('#url-lista')"))
    a.pag.fill("#url-lista", "http://mal/x"); a.pag.click("#cargar-url"); a.esperar(0.8)
    R.comprobar("una dirección mala da un error claro", "404" in a.pag.inner_text("#estado-lista"))
    a.cargar_lista()
    R.comprobar("tras cargar, pide crear perfil", a.js("!!document.querySelector('#nuevo')"))
    a.crear_perfil()
    R.comprobar("llega a Inicio", a.js("location.hash") == "#/inicio")
    tipos = a.js("[...new Set(Catalogo.items.map(i => i.t))].sort()")
    R.comprobar("hay TV, Deportes, Películas y Series", tipos == ["Deportes", "Películas", "Series", "TV"], tipos)
    serie = a.js("(() => { const s = Catalogo.items.find(i => i.t === 'Series'); return [s.eps.length, s.eps[0].c]; })()")
    R.comprobar("las series traen sus episodios", serie[0] > 1 and serie[1].startswith("ep:"), serie)
    R.sin_errores(a, "primera vez")
    a.cerrar()


@prueba
def navegacion(nav, srv):
    print("Navegación en el móvil: volver al mismo sitio, buscar y volver")
    a = preparado(nav)
    a.ir("#/s/Películas")
    a.js("document.querySelector('#contenido').scrollTop = 3000"); a.esperar(0.5)
    antes = a.js("document.querySelector('#contenido').scrollTop")
    a.js("[...document.querySelectorAll('#rejilla .tarjeta')].find(t => t.getBoundingClientRect().top > 100).click()"); a.esperar(0.6)
    R.comprobar("tocar una peli abre su ficha", a.js("location.hash").startswith("#/ficha/"))
    a.js("history.back()"); a.esperar(1.0)
    despues = a.js("document.querySelector('#contenido').scrollTop")
    R.comprobar("al volver sigue a la misma altura", abs(antes - despues) < 5, f"{antes} -> {despues}")

    a.ir("#/inicio")
    a.js("document.querySelector('#contenido').scrollTop = 200; document.querySelectorAll('#contenido .fila')[1].scrollLeft = 300"); a.esperar(0.3)
    antes = a.js("[document.querySelector('#contenido').scrollTop, document.querySelectorAll('#contenido .fila')[1].scrollLeft]")
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.8)
    despues = a.js("[document.querySelector('#contenido').scrollTop, document.querySelectorAll('#contenido .fila')[1].scrollLeft]")
    R.comprobar("Inicio no se mueve al cerrar un vídeo", antes == despues, f"{antes} -> {despues}")

    a.ir("#/buscar")
    escribir(a, "pelicula 1")
    a.js("document.querySelector('.b-res .ver-todo[data-filtro=\"Películas\"]').click()"); a.esperar(0.6)
    filtradas = a.js("document.querySelectorAll('#rejilla .tarjeta').length")
    a.js("document.querySelector('#rejilla .tarjeta').click()"); a.esperar(0.8)
    ficha = a.js("location.hash"); a.js("history.back()"); a.esperar(0.8)
    R.comprobar("de una ficha se vuelve a los mismos resultados", ficha.startswith("#/ficha/") and a.js("estado.q") == "pelicula 1" and a.js("document.querySelectorAll('#rejilla .tarjeta').length") == filtradas > 0, [ficha, a.js("location.hash"), filtradas])
    R.comprobar("lo buscado queda en recientes", a.js("Buscadas.lista") == ["pelicula 1"])
    a.js("history.back()"); a.esperar(0.8)
    R.comprobar("atrás vuelve a todos los resultados", a.js("estado.q") == "pelicula 1" and a.js("estado.buscarTipo") == "" and a.js("!!document.querySelector('.b-res .fila')"))
    a.js("history.back()"); a.esperar(0.8)
    R.comprobar("atrás quita lo escrito y se queda en Buscar", a.js("estado.q") == "" and a.js("$('#q').value") == "" and a.js("location.hash").startswith("#/buscar"), a.js("location.hash"))
    a.js("history.back()"); a.esperar(0.8)
    R.comprobar("y otra vez atrás, a la pantalla de antes", "buscar" not in a.js("location.hash"), a.js("location.hash"))
    R.sin_errores(a, "navegación")
    a.cerrar()


@prueba
def tele(nav, srv):
    print("Tele: mando (flechas, OK, atrás)")
    a = preparado(nav, tele=True, nombre="Tele salón")
    R.comprobar("modo tele activo", a.js("modoTele()"))
    a.ir("#/s/Películas")
    for _ in range(3):
        a.pag.keyboard.press("ArrowDown"); a.esperar(0.15)
    a.pag.keyboard.press("ArrowRight"); a.esperar(0.15)
    elegida = a.js("document.activeElement?.dataset?.clave || ''")
    R.comprobar("las flechas mueven la selección por las tarjetas", elegida.startswith("mov:"), elegida)
    a.pag.keyboard.press("Enter"); a.esperar(0.8)
    R.comprobar("OK abre la ficha", a.js("location.hash").startswith("#/ficha/"))
    a.js("history.back()"); a.esperar(1.2)
    R.comprobar("al volver, la misma tarjeta seleccionada", a.js("document.activeElement?.dataset?.clave || ''") == elegida)
    a.ir("#/ajustes")
    R.comprobar("en la tele no hay avisos", not a.js("!!document.querySelector('[data-accion=avisos]')"))
    R.sin_errores(a, "tele")
    a.cerrar()


@prueba
def sincronizar(nav, srv):
    print("Sincronizar perfiles entre dos móviles a través de la caja")
    a = preparado(nav, nombre="Móvil A")
    peli = a.js("Catalogo.items.find(i => i.t === 'Películas').c")
    a.js(f"Perfil.alternarFav({json.dumps(peli)}); Perfil.guardarProgreso({json.dumps(peli)}, 600, 6000)")
    a.esperar(3.5)
    b = preparado(nav, nombre="Móvil B")
    a.esperar(1.0)
    R.comprobar("el perfil aparece en el otro móvil", b.js("Perfil.id") != "")
    R.comprobar("con sus favoritos", b.js("Perfil.fav") == [peli], b.js("Perfil.fav"))
    R.comprobar("y por dónde iba", peli in b.js("Object.keys(Perfil.prog)"))
    b.js(f"Perfil.alternarFav({json.dumps(peli)})"); b.esperar(3.5)
    a.js("Sync.ahora()"); a.esperar(1.5)
    R.comprobar("quitar un favorito en uno lo quita en el otro", a.js("Perfil.fav") == [])
    a.js("Avisos.anadirRegla('Barcelona', 'futbol')"); a.esperar(3.5)
    b.js("Sync.ahora()"); b.esperar(1.5)
    R.comprobar("los avisos también viajan", b.js("Avisos.lista().length") == 1)
    a.js("borrarPerfil(estado.perfil)"); a.esperar(3.5)
    b.js("Sync.ahora()"); b.esperar(1.5)
    R.comprobar("borrar el perfil lo borra en el otro", b.js("perfilesDisponibles().then(l => l.length)") == 0)
    R.sin_errores(a, "móvil A"); R.sin_errores(b, "móvil B")
    a.cerrar(); b.cerrar()


@prueba
def destino(nav, srv):
    print("«Dónde ver» (otra tele) solo en Inicio y las secciones")
    a = preparado(nav)
    vis = lambda: a.js("(() => { const b = document.querySelector('#destino'); return !!b && getComputedStyle(b).display !== 'none'; })()")
    for ruta, debe in [("#/inicio", True), ("#/s/Películas", True), ("#/s/Guía", True), ("#/ajustes", False), ("#/grabaciones", True), ("#/avisos", False)]:
        a.ir(ruta, 0.6)
        R.comprobar(f"{ruta}: {'sale' if debe else 'no sale'}", vis() == debe)
    peli = a.js("Catalogo.items.find(i => i.t === 'Películas').c")
    a.ir("#/ficha/" + peli, 0.8)
    R.comprobar("en la ficha de una peli no sale", not vis())
    R.sin_errores(a, "destino")
    a.cerrar()


@prueba
def clave_tmdb(nav, srv):
    print("Clave de TMDB de cada uno: aviso una vez, comprobarla y que llegue a la tele")
    a = preparado(nav, nombre="Móvil A", clave_aviso=True)
    a.esperar(7.0)
    R.comprobar("sin clave, lo explica una vez", "carátulas" in a.js("document.querySelector('.dialogo')?.innerText || ''"))
    a.pag.click(".dialogo [data-si]"); a.esperar(0.5)
    R.comprobar("«Poner mi clave» abre los pasos", a.js("!!document.querySelector('.dlg-pasos')"))
    a.pag.fill(".dialogo .dlg-texto", "mala"); a.pag.click(".dialogo [data-si]"); a.esperar(1.0)
    R.comprobar("una clave mala no se guarda", "no es válida" in a.pag.inner_text(".dlg-estado") and not a.js("localStorage.getItem('tmdb')"))
    a.pag.fill(".dialogo .dlg-texto", " abc123buena "); a.pag.click(".dialogo [data-si]"); a.esperar(1.0)
    R.comprobar("una buena se guarda (sin espacios)", a.js("localStorage.getItem('tmdb')") == "abc123buena")
    R.comprobar("y se cierra la ventanita", not a.js("!!document.querySelector('.dialogo')"))
    a.ir("#/ajustes")
    R.comprobar("Ajustes dice que usa tu clave", "Usando tu clave" in a.pag.inner_text("[data-accion='tmdb']"))
    a.esperar(3.0)                          # se sincroniza con la caja
    t = preparado(nav, tele=True, nombre="Tele", clave_aviso=True)
    t.js("Sync.ahora()"); t.esperar(1.5)
    R.comprobar("la clave llega a la tele sola", t.js("localStorage.getItem('tmdb')") == "abc123buena")
    R.comprobar("y la tele no pide la clave", not t.js("!!document.querySelector('.dialogo')"))
    R.comprobar("la clave no sale como perfil", t.js("perfilesDisponibles().then(l => l.map(p => p.nombre))") == ["Iván"])
    a.ir("#/ajustes"); a.pag.click("[data-accion='tmdb']"); a.esperar(0.4)
    a.pag.click(".dialogo [data-quitar]"); a.esperar(3.5)
    t.js("Sync.ahora()"); t.esperar(1.5)
    R.comprobar("quitarla en el móvil la quita en la tele", not t.js("localStorage.getItem('tmdb')"))
    R.sin_errores(a, "móvil"); R.sin_errores(t, "tele")
    a.cerrar(); t.cerrar()


@prueba
def avisos(nav, srv):
    print("Avisos de equipos y programas")
    a = preparado(nav)
    a.js(GUIA_FALSA)
    a.js("Avisos.anadirRegla('Barcelona', 'futbol')"); a.esperar(0.8)
    t = a.js("Avisos.proximos().map(p => p.titulo)")
    R.comprobar("Barcelona/fútbol: el partido de LaLiga y nada más", len(t) == 1 and "LaLiga" in t[0], t)
    R.comprobar("se programa en Android", len(a.js("window.__avisos || []")) == 1)
    a.js("Avisos.anadirRegla('Barça', 'baloncesto'); Avisos.anadirRegla('pasapalabra', 'todo')"); a.esperar(0.8)
    t = a.js("Avisos.proximos().map(p => p.titulo)")
    R.comprobar("baloncesto y programa normal también", len(t) == 3, t)
    R.comprobar("los resúmenes no avisan", not any("Resumen" in x for x in t))
    a.ir("#/avisos/programas")
    R.comprobar("pantalla de avisos de programas con sus 3 reglas", a.js("document.querySelectorAll('[data-quitar]').length") == 3)
    a.js("document.querySelector('[data-quitar]').click()"); a.esperar(0.6)
    R.comprobar("quitar un aviso", a.js("Avisos.lista().length") == 2)
    R.sin_errores(a, "avisos")
    a.cerrar()
    t = Aparato(nav, tele=True)
    t.cargar_lista(); t.crear_perfil("Tele"); t.js(GUIA_FALSA)
    t.js("Avisos.anadirRegla('Barcelona', 'futbol')"); t.esperar(0.8)
    R.comprobar("la tele no programa notificaciones", not t.js("window.__avisos"))
    t.cerrar()


@prueba
def busqueda(nav, srv):
    print("Búsqueda: con faltas y por actor")
    a = preparado(nav)
    r = a.js("Catalogo.filtrar('Todo', 'pelicual 5').slice(0, 3).map(i => i.n)")
    R.comprobar("encuentra con una letra mal", "Película 5" in r, r)
    R.comprobar("y lo marca como aproximado", a.js("Catalogo.aproximada"))
    r = a.js("Donde.persona('brad pitt').then(r => r && r.items.map(i => i.n))")
    R.comprobar("por actor: sus pelis de la lista", r == ["Película 5"], r)
    R.sin_errores(a, "búsqueda")
    a.cerrar()


@prueba
def pantallas(nav, srv):
    print("Todas las pantallas se pintan sin errores")
    for tele in (False, True):
        a = preparado(nav, tele=tele)
        a.js(GUIA_FALSA)
        rutas = ["#/inicio", "#/s/TV", "#/s/Deportes", "#/s/Películas", "#/s/Series", "#/s/Favoritos", "#/s/Guía", "#/ajustes", "#/lista"]
        for ruta in rutas + ([] if tele else ["#/avisos", "#/mando", "#/s/Guardado"]):
            a.ir(ruta, 0.5)
            R.comprobar(f"{'tele' if tele else 'móvil'} {ruta}", a.js("document.querySelector('#contenido, .lista-config')?.innerText.length > 0"))
        a.ir("#/s/Guía")
        canales = abrir_filtro(a, "cat"); a.js("cerrarDialogo()"); a.esperar(0.3)
        R.comprobar("guía: todos, deportes y TV", canales[:3] == ["Todos los canales", "Deportes", "TV, sin deportes"], canales)
        a.ir("#/ficha/" + a.js("encodeURIComponent(Catalogo.items.find(i => i.t === 'Series').c)"))
        R.comprobar("ficha de serie con episodios", a.js("document.querySelectorAll('.episodio').length") > 0)
        a.ir("#/ajustes")
        a.js("document.querySelector('#contenido').scrollTop = 400; scrollTo(0, 400)"); a.esperar(0.2)
        antes = a.js("[document.querySelector('#contenido').scrollTop, scrollY]")
        a.js("Eventos.lanzar('meta'); mostrarAjustes()"); a.esperar(0.4)
        R.comprobar("Ajustes no salta al actualizarse", antes == a.js("[document.querySelector('#contenido').scrollTop, scrollY]"))
        R.sin_errores(a, "tele" if tele else "móvil")
        a.cerrar()


@prueba
def mando(nav, srv):
    print("El móvil como mando")
    a = preparado(nav)
    a.esperar(0.5)
    a.ir("#/mando")
    a.js("document.querySelector('[data-o=arriba]').click(); document.querySelector('[data-o=ok]').click()"); a.esperar(0.6)
    a.pag.fill("#m-texto", "barça"); a.pag.click("#m-enviar"); a.esperar(0.6)
    recibido = json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/mando').then(r => r.text())"))
    R.comprobar("la caja recibe las teclas y el texto", recibido == [{"o": "arriba"}, {"o": "ok"}, {"texto": "barça"}], recibido)
    R.sin_errores(a, "mando")
    a.cerrar()


@prueba
def mando_solo_en_el_movil(nav, srv):
    print("El mando es el móvil: de la tele y del ordenador")
    a = preparado(nav); a.esperar(0.5)
    a.js("Teles.app.push({ nombre: 'Ordenador casa', ip: '127.0.0.9', puerto: 8738, pc: true }); localStorage.setItem('mando-tele', '127.0.0.9')")
    a.ir("#/mando")
    t = a.js("document.querySelector('.mando').innerText + document.querySelector('#m-texto').placeholder")
    R.comprobar("el móvil maneja también el ordenador", "Ordenador casa" in t and "Escribir en el ordenador" in t, t)
    a.ir("#/ajustes"); R.comprobar("está en Ajustes del móvil", a.js("!!document.querySelector('[data-accion=mando]')"))
    a.cerrar()
    p = preparado(nav, escritorio=True); p.esperar(0.5)
    p.ir("#/ajustes"); R.comprobar("en el ordenador no se ofrece", not p.js("!!document.querySelector('[data-accion=mando]')"))
    p.ir("#/inicio"); p.js("menuDestino()"); p.esperar(0.5)
    R.comprobar("ni en «Dónde lo quieres ver»", p.js("!!document.querySelector('.menu-destino')") and not p.js("!!document.querySelector('[data-mando]')"))
    p.js("cerrarDialogo()"); p.esperar(0.4); p.ir("#/mando")
    R.comprobar("y su dirección lleva a Inicio", p.js("location.hash") == "#/inicio")
    # «Opciones» del mando: el menú de lo seleccionado; sin nada, Ajustes
    p.js("document.querySelector('.tarjeta')?.focus(); alPulsarMenu()"); p.esperar(0.4)
    R.comprobar("«Opciones» abre el menú de lo seleccionado", p.js("!!document.querySelector('.menu-ctx')") or p.js("location.hash") == "#/ajustes")
    R.sin_errores(p, "mando en el ordenador"); p.cerrar()


@prueba
def deteccion_partidos(nav, srv):
    print("Detección de partidos en la guía")
    a = preparado(nav); a.js(GUIA_FALSA)
    a.js("""(() => { const d = Catalogo.items.find(i => i.n === 'DAZN 1'), x = Math.floor((Date.now() / 1000 - Catalogo.epg.base) / 60) + 30;
      const otro = (n, p, t = 'Deportes') => { const i = { ...d, n, c: 'x' + n, t, o: 900 + Catalogo.items.length, cat: '' }; Catalogo.items.push(i); Catalogo.porClave.set(i.c, i); Catalogo.epg.canales[i.c] = [[0, x, 'Antes en ' + (p === null ? 'DAZN 1' : n)], ...(p || [])]; };
      Catalogo.epg.canales[d.c] = [[0, x, 'Antes en DAZN 1'], [x, x + 120, 'DIRECTO Jornada 17: Fulham - Brighton & Hove Albion T26/27 · Premier League']];
      otro('DAZN 1 HD', null); Catalogo.epg.canales['xDAZN 1 HD'] = Catalogo.epg.canales[d.c];
      otro('DAZN 2', [[x, x + 120, 'DIRECTO Jornada 17: Tottenham - Bournemouth T26/27 · Premier League']]);
      otro('DAZN 3', [[x, x + 120, 'DIRECTO Jornada 17: Everton - Sunderland T2026 · Premier League']]);
      otro('M+ Vamos 2', [[x, x + 120, 'DIRECTO Everton FC - Sunderland AFC · Premier League']]);
      otro('Euro X', [[x, x + 90, 'DIRECTO Zolder - Carrera F T26/27 · Ciclocross']]);
      otro('Euro Y', [[x, x + 90, 'DIRECTO Eslalon - 2ª manga T26/27 · Copa del mundo']]);
      otro('Autonómica', [[x, x + 120, 'Fútbol: Manchester City-Newcastle']], 'TV');
      const y = x + 24 * 60; otro('DAZN 4', [[y, y + 120, 'DIRECTO Jornada 18: España - Inglaterra · Nations League']]);
      const b = Catalogo.epg.base, p = (id, m, l, v, dl, dv) => ({ id, ini: b + m * 60, estado: 'pre', liga: 'esp.1', deporte: 'soccer', comp: 'P', local: { id: id * 10, n: l, a: [dl || l] }, visit: { id: id * 10 + 1, n: v, a: [dv || v] } });
      Deportes.repartir = () => {};          // (los de verdad, si acaban de llegar ahora, que no pisen estos)
      Deportes.partidos = [p(1, x, 'Spurs', 'Bournemouth', 'Tottenham Hotspur', 'AFC Bournemouth'), p(2, x, 'Man City', 'Newcastle', 'Manchester City', 'Newcastle United'), p(3, y, 'España', 'Inglaterra')];
      Deportes._emparejados = new Map(); Deportes._porCanal = null; })()""")
    l = a.js("partidosDeHoy().map(p => [p.equipos, p.canales.map(c => c.n)])")
    e = {k: v for k, v in l}
    R.comprobar("DAZN 1, 2 y 3 son canales distintos: los tres partidos", all(any(x in k for k in e) for x in ["Fulham", "Tottenham", "Everton"]), l)
    R.comprobar("la versión HD del mismo canal no se repite", next((v for k, v in e.items() if "Fulham" in k), []) == ["DAZN 1"], l)
    R.comprobar("el mismo partido escrito de otra forma en otro canal: una vez, con los dos", [v for k, v in e.items() if "Everton" in k] == [["DAZN 3", "M+ Vamos 2"]], l)
    R.comprobar("una carrera o un eslalon no son un partido", not any("Zolder" in k or "manga" in k for k in e), l)
    R.comprobar("uno sin «DIRECTO» en un canal de TV: se encuentra por los datos", ["Autonómica"] in list(e.values()), l)
    R.comprobar("nombres distintos en ESPN y en la guía («Spurs» = Tottenham)", a.js("Deportes.canalesDe(1).map(c => c.n)") == ["DAZN 2"])
    R.comprobar("el de mañana también dice en qué canal", a.js("Deportes.canalesDe(3).map(c => c.n)") == ["DAZN 4"] and a.js("Deportes.inicioEnGuia(3) === Deportes.partido(3).ini"))
    R.comprobar("la Guía enseña los cuatro DAZN", a.js("canalesGuia('Deportes', '').filter(i => i.n.startsWith('DAZN')).map(i => i.n)") == ["DAZN 1", "DAZN 2", "DAZN 3", "DAZN 4"], a.js("canalesGuia('Deportes', '').map(i => i.n)"))
    k = a.js("['M+ LaLigaTV 2 HD', 'M+ LaLiga 2', '#VAMOS HD', 'M+ Vamos', 'M.LCAMPEONES HD', 'M+ Liga de Campeones', 'DAZN 1 FHD'].map(n => Guia.claveCanal(n))")
    R.comprobar("nombres de canales como en la guía", k == ["m+laliga2", "m+laliga2", "m+vamos", "m+vamos", "m+ligadecampeones", "m+ligadecampeones", "dazn1"], k)
    R.comprobar("un canal de deportes sin guía propia no coge la de su hermano", a.js("[Guia.clavesDe({ n: 'M+ LaLiga 3', t: 'Deportes' }).length, Guia.clavesDe({ n: 'M+ Drama 2', t: 'TV' }).length]") == [1, 2])
    z = a.js("['Promotion', 'Promotion playoffs', 'Relegation', 'Califica para octavos de final', 'Knockout phase playoffs - seeded', 'Eliminado', 'Champions League'].map(zonaCorta)")
    R.comprobar("las zonas se entienden en inglés y en español", z == ["ascenso directo", "playoff de ascenso", "descenso", "octavos", "playoff de octavos", "eliminación", "Champions"], z)
    R.sin_errores(a, "detección de partidos"); a.cerrar()


@prueba
def avisos_de_equipos(nav, srv):
    print("Avisos de tus equipos, con escudos")
    a = preparado(nav); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(0.8)
    R.comprobar("de serie, nada", not a.js("Avisos.algoDeEquipos()") and a.js("(window.__avisos || []).length") == 0)
    a.ir("#/equipo/529", 1.0); a.js("document.querySelector('#eq-avisar').click()"); a.esperar(1.6)
    v = a.js("window.__avisos")
    R.comprobar("«Avisarme» en su ficha: favorito y sus partidos programados", a.js("Deportes.esFavorito(529)") and len(v) >= 3 and v[0]["titulo"] == "Barcelona – Real Madrid", v)
    R.comprobar("con los escudos, la hora, la competición y el canal", len(v[0]["logos"]) == 2 and "Empieza a las" in v[0]["texto"] and "LaLiga" in v[0]["texto"] and "M+ LaLiga TV" in v[0]["texto"] and v[0]["partido"] == 1001, v[0])
    R.comprobar("también los de los próximos días, aunque aún no estén en la guía", any(x["partido"] == 3002 and "Champions" in x["texto"] for x in v), v)
    a.js("Avisos.anadirRegla('Barcelona', 'futbol'); Avisos.anadirRegla('Pasapalabra', 'todo')"); a.esperar(1.2)
    v = a.js("window.__avisos")
    R.comprobar("un aviso antiguo por palabra no repite el mismo partido", sum("Barcelona" in x["titulo"] and "Madrid" in x["titulo"] for x in v) == 1 and any("Pasapalabra" in x["titulo"] for x in v), v)
    texto = lambda ruta: (a.ir(ruta, 0.8), a.js("document.querySelector('.av-prox').innerText"))[1]
    p = texto("#/avisos/programas"); R.comprobar("los de programas, en su pantalla y sin equipos", "Pasapalabra" in p and "Champions" not in p and a.js("!document.querySelector('[data-eq], [data-que]')"), p)
    p = texto("#/avisos"); R.comprobar("los de equipos, en la suya y sin programas", "Pasapalabra" not in p and a.js("document.querySelectorAll('.av-prox .av-img img').length") >= 4 and a.js("!document.querySelector('[data-quitar], #av-texto')"), p)
    R.comprobar("cada cosa con su antelación", a.js("!!document.querySelector('[data-antes=avisoAntes]') && !document.querySelector('[data-antes=avisoAntesProgramas]')"))
    a.ir("#/mio", .6); R.comprobar("y en «Lo mío», dos accesos distintos", a.js("['#/avisos', '#/avisos/programas'].every(r => document.querySelector(`[data-ir='${r}']`))"))
    a.ir("#/s/Guía", .8); a.js("document.querySelector('[data-avisos]').click()"); a.esperar(.6); R.comprobar("la campana de la Guía lleva a los de programas", a.js("location.hash") == "#/avisos/programas", a.js("location.hash"))
    a.ir("#/avisos", .8)
    a.js("document.querySelector('[data-eq]').click()"); a.esperar(1.3)
    R.comprobar("un equipo se puede callar sin quitarlo de favoritos", a.js("Deportes.esFavorito(529)") and not any(x.get("partido") == 3002 for x in a.js("window.__avisos")), a.js("window.__avisos"))
    a.ir("#/partido/1001", 0.8); a.js("document.querySelector('[data-avisar]').click()"); a.esperar(1.3)
    R.comprobar("y avisar solo de un partido, desde su ficha", [x["partido"] for x in a.js("window.__avisos") if x.get("partido")] == [1001], a.js("window.__avisos"))
    a.ir("#/inicio"); a.js("alPulsarAviso({ partido: 1001 })"); a.esperar(0.6)
    R.comprobar("pulsar la notificación: su canal o su ficha", a.js("location.hash") == "#/partido/1001" or a.js("!!window.__reproducido"), a.js("location.hash"))
    R.sin_errores(a, "avisos de equipos"); a.cerrar()


@prueba
def ajustes_con_datos(nav, srv):
    print("Ajustes con todo puesto: avisos, favoritos, caídos, a medias… (recién instalada está vacío y no se nota lo que falla)")
    for que in ("movil", "pc", "tele"):
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc"); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(.8)
        a.js("""(() => { const it = Catalogo.items, t = Math.floor(Date.now() / 1000);
          Avisos.anadirRegla('Pasapalabra', 'todo'); Avisos.anadirPrograma(it.find(i => i.d).c, t + 7200, 'Algo'); Avisos.alternarPartido(Deportes.partidos[0]);
          Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' }); Ajustes.poner('avisoPartido', true); Ajustes.poner('vigilarCuenta', true);
          Perfil.alternarFav(it[0].c); Perfil.P[it.find(i => i.t === 'Películas').c] = [900, 6000, Date.now()]; Perfil.visto(it[0].c); Perfil.guardar();
          for (let i = 0; i < 4; i++) Caidos.fallo(it[1].c); Teles.ocultas.push('10.0.0.9'); Nativo.historialCuenta = () => JSON.stringify([{ t: Date.now(), n: 1 }]);
          Nativo.ocupa = () => JSON.stringify({ app: 27e6, datos: 61e6, temporal: 9e6 }); })()""")
        for dev in (False, True):
            a.js(f"Ajustes.poner('desarrollador', {str(dev).lower()})"); a.ir("#/mio", .5); a.ir("#/ajustes", .8)
            t = a.js("document.querySelector('.ajustes')?.innerText || document.querySelector('#app').innerText")
            if dev: R.comprobar(f"{que}: y dice lo que ocupa", "la app, 2" in t and "imágenes y temporales" in t, t[-900:])
            R.comprobar(f"{que}: se abre{' (con las opciones de desarrollador)' if dev else ''}", "Algo ha fallado" not in t and "Reproducción" in t, t[:200])
        if que != "tele":
            v = [a.js(f"document.querySelector('[data-accion={k}] small').innerText") for k in ("avisos", "avisos-programas")]
            R.comprobar(f"{que}: y resume tus avisos, los de equipos y los de programas aparte", v == ["Barcelona, 1 partido suelto", "2 programas"], v)
        R.sin_errores(a, que); a.cerrar(); srv.reiniciar_caja()


@prueba
def menu_contextual(nav, srv):
    print("Menú con clic derecho, pulsación larga u OK mantenido")
    p = preparado(nav, escritorio=True); p.pag.set_viewport_size({"width": 1366, "height": 800}); p.js(GUIA_FALSA)
    p.ir("#/s/TV")
    n = p.js("document.querySelector('#rejilla .tarjeta').dataset.clave")
    p.pag.click("#rejilla .tarjeta", button="right"); p.esperar(0.4)
    t = p.js("document.querySelector('.menu-ctx')?.innerText || ''")
    R.comprobar("ordenador: clic derecho en un canal", "Añadir a favoritos" in t and "Ver su programación" in t and p.js("!!document.querySelector('.junto')"), t)
    p.pag.click(".menu-ctx >> text=Añadir a favoritos"); p.esperar(0.6)
    R.comprobar("se pone en favoritos y sale la estrella", p.js(f"Perfil.esFav({json.dumps(n)})") and p.js("!!document.querySelector('#rejilla .tarjeta .fav')") and p.js("location.hash.startsWith('#/s/TV')"), p.js("location.hash"))
    p.ir("#/s/Favoritos"); p.pag.click("#rejilla .tarjeta", button="right"); p.esperar(0.3); p.pag.click(".menu-ctx >> text=Quitar de favoritos"); p.esperar(0.6)
    R.comprobar("al quitarlo desde Favoritos, desaparece de la lista", p.js("document.querySelectorAll('#rejilla .tarjeta').length") == 0)
    p.ir("#/s/Películas"); p.pag.click("#rejilla .tarjeta", button="right"); p.esperar(0.3)
    R.comprobar("películas: ver, favorito, ficha y descargar", all(x in p.js("document.querySelector('.menu-ctx').innerText") for x in ["Ver ahora", "favoritos", "Ver la ficha"]))
    p.pag.keyboard.press("Escape"); p.esperar(0.4)
    R.comprobar("Escape lo cierra sin cambiar de pantalla", not p.js("!!document.querySelector('.menu-ctx')") and p.js("decodeURIComponent(location.hash)") == "#/s/Películas")
    p.js("(() => { const x = Catalogo.items.find(i => i.t === 'Películas'); Perfil.P[x.c] = [1500, 6000, Date.now()]; Perfil.guardar(); })()"); p.ir("#/inicio")
    p.pag.click(".fila .tarjeta.ancha", button="right"); p.esperar(0.3)
    p.pag.click(".menu-ctx >> text=Quitar de «Seguir viendo»"); p.esperar(0.6)
    R.comprobar("quitar de «Seguir viendo»", not p.js("Object.keys(Perfil.prog).length"))
    R.sin_errores(p, "menú (ordenador)"); p.cerrar()
    m = preparado(nav); m.js(GUIA_FALSA); m.ir("#/s/TV")
    toque = """async ms => { const b = document.querySelector('#rejilla .tarjeta'), r = b.getBoundingClientRect(), t = new Touch({ identifier: 1, target: b, clientX: r.x + 20, clientY: r.y + 20 });
      b.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t], changedTouches: [t] })); await new Promise(o => setTimeout(o, ms));
      document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t] })); b.click(); }"""
    m.pag.evaluate(toque, 750); m.esperar(0.4)
    R.comprobar("móvil: dejar el dedo puesto abre el menú (y no el canal)", m.js("!!document.querySelector('.menu-ctx')") and not m.js("window.__reproducido"))
    m.js("cerrarDialogo()"); m.esperar(0.6)
    m.pag.evaluate(toque, 80); m.esperar(0.5)
    R.comprobar("un toque normal sigue abriendo el canal", not m.js("!!document.querySelector('.menu-ctx')") and bool(m.js("window.__reproducido")))
    R.sin_errores(m, "menú (móvil)"); m.cerrar()
    t = preparado(nav, tele=True); t.js(GUIA_FALSA); t.ir("#/s/TV")
    t.js("document.querySelector('#rejilla .tarjeta').focus()")
    t.pag.keyboard.down("Enter"); t.esperar(0.3); t.pag.keyboard.down("Enter"); t.esperar(0.6); t.pag.keyboard.down("Enter"); t.esperar(0.1)
    ab = t.js("!!document.querySelector('.menu-ctx')"); t.pag.keyboard.up("Enter"); t.esperar(0.3)
    R.comprobar("tele: mantener OK abre el menú, y al soltar no pulsa nada", ab and t.js("!!document.querySelector('.menu-ctx')") and not t.js("window.__reproducido"))
    t.pag.keyboard.press("ArrowDown"); t.pag.keyboard.press("Enter"); t.esperar(0.6)
    R.comprobar("y con las flechas y OK se elige (favorito)", t.js("Perfil.fav.length") == 1 and not t.js("!!document.querySelector('.menu-ctx')"))
    t.js("document.querySelector('#rejilla .tarjeta').focus()"); t.pag.keyboard.press("Enter"); t.esperar(0.6)
    R.comprobar("OK corto: ver el canal, como siempre", bool(t.js("window.__reproducido")))
    R.sin_errores(t, "menú (tele)"); t.cerrar()


@prueba
def vistos_al_salir(nav, srv):
    print("«Vistos hace poco» se pone al día al salir de un canal")
    a = preparado(nav); a.js(GUIA_FALSA); a.js("localStorage.setItem('orden:TV', 'vistos')"); a.ir("#/s/TV")
    l = a.js("[...document.querySelectorAll('#rejilla .tarjeta')].map(b => b.dataset.clave)")
    a.js("document.querySelectorAll('#rejilla .tarjeta')[2].click()"); a.esperar(0.5)
    a.js(f"alSalirDelReproductor({json.dumps(l[2])}, 0, 0, false, null)"); a.esperar(0.5)
    R.comprobar("el canal visto pasa a ser el primero", a.js("document.querySelector('#rejilla .tarjeta').dataset.clave") == l[2])
    a.js(f"alSalirDelReproductor({json.dumps(l[1])}, 0, 0, false, null)"); a.esperar(0.5)          # se acabó en otro, cambiando con ▲ ▼
    R.comprobar("y si se cambió de canal dentro, el último", a.js("[...document.querySelectorAll('#rejilla .tarjeta')].slice(0, 2).map(b => b.dataset.clave)") == [l[1], l[2]])
    R.comprobar("con todos los canales en la lista", a.js("document.querySelectorAll('#rejilla .tarjeta').length") == len(l))
    R.sin_errores(a, "vistos"); a.cerrar()


@prueba
def novedades(nav, srv):
    print("Capítulos nuevos")
    import os, shutil
    from arnes import DATOS
    lista = os.path.join(DATOS, "lista.m3u")
    copia = lista + ".orig"
    shutil.copy(lista, copia)
    try:
        a = preparado(nav)
        serie = a.js("Catalogo.items.find(i => i.n === 'Serie 0').c")
        a.js(f"Perfil.alternarFav({json.dumps(serie)})")
        with open(lista, "a") as f:
            f.write('\n#EXTINF:-1 tvg-name="Serie 0 S09 E01" group-title="SERIES NETFLIX",Serie 0 S09 E01\nhttp://srv/series/u/p/99999.mkv\n')
        a.js("Lista.actualizarSiToca(true)"); a.esperar(2.0)
        a.ir("#/inicio")
        R.comprobar("fila «Capítulos nuevos» en Inicio", "Capítulos nuevos" in a.js("[...document.querySelectorAll('.fila-titulo')].map(t => t.textContent)"))
        a.ir("#/ficha/" + a.js(f"encodeURIComponent({json.dumps(serie)})")); a.js("history.back()"); a.esperar(0.8)
        R.comprobar("desaparece al abrir la serie", "Capítulos nuevos" not in a.js("[...document.querySelectorAll('.fila-titulo')].map(t => t.textContent)"))
        R.sin_errores(a, "novedades")
        a.cerrar()
    finally:
        shutil.move(copia, lista)


CABECERA_BIEN = """(() => {
  // En Inicio el título es el nombre de la app (el h1 está solo para los lectores de pantalla)
  const h = [...document.querySelectorAll('#titulo, .cabecera .logo')].find(e => e.offsetParent && e.clientWidth > 2) || document.querySelector('#titulo'), cab = document.querySelector('.cabecera').getBoundingClientRect();
  const enteroTitulo = h.clientWidth <= 2 || h.scrollWidth <= h.clientWidth + 1;
  const dentro = [...document.querySelectorAll('.cabecera > *')].filter(e => e.offsetParent)
    .every(e => { const r = e.getBoundingClientRect(); return r.left >= cab.left - 1 && r.right <= cab.right + 1; });
  return [enteroTitulo, dentro, h.textContent];
})()"""


@prueba
def avatares(nav, srv):
    print("Avatares de los perfiles")
    a = Aparato(nav, nombre="Móvil A")
    a.cargar_lista()
    a.crear_perfil("Iván", avatar="balon")
    R.comprobar("tras crear el perfil se llega a Inicio", a.js("location.hash") == "#/inicio")
    R.comprobar("el avatar elegido se guarda", a.js("Perfil.ficha.avatar") == "balon")
    R.comprobar("y sale en la cabecera", a.js("!!document.querySelector('#mio2 .avatar svg')"))
    a.ir("#/ajustes")
    a.js("document.querySelector('[data-accion=avatar]').click()"); a.esperar(0.5)
    a.js("document.querySelector('[data-av=gato]').click(); document.querySelectorAll('[data-color]')[2].click()")
    a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(3.5)
    R.comprobar("cambiarlo desde Ajustes", a.js("Perfil.ficha.avatar") == "gato" and a.js("location.hash") == "#/ajustes")
    b = preparado(nav, nombre="Móvil B")
    b.esperar(0.5)
    R.comprobar("el avatar llega al otro móvil", b.js("Perfil.ficha && Perfil.ficha.avatar") == "gato", b.js("JSON.stringify(Perfil.ficha)"))
    b.js("salirDelPerfil()"); b.esperar(0.6)
    R.comprobar("y se ve en «¿Quién está viendo?»", b.js("!!document.querySelector('.perfil[data-id] .avatar svg')"))
    R.sin_errores(a, "móvil A"); R.sin_errores(b, "móvil B")
    a.cerrar(); b.cerrar()


@prueba
def cuenta(nav, srv):
    print("Cuenta protegida: usuario y contraseña fuera de lo guardado")
    a = preparado(nav)
    guardado = a.js("BD.leer('paquete').then(g => JSON.stringify(g.datos))")
    R.comprobar("el catálogo guardado ya no lleva usuario/contraseña", "/usr/pwd/" not in guardado and "{U}/{P}" in guardado)
    R.comprobar("se le han dado a Android para guardarlos cifrados", a.js("JSON.stringify(window.__cuenta)") == '{"u":"usr","p":"pwd"}')
    R.comprobar("la lista descargada se borra tras leerla", a.js("!!window.__listaBorrada"))
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'TV').c, 0)"); a.esperar(0.3)
    urls = a.js("window.__reproducido.urls")
    R.comprobar("al reproducir, Android recibe {U}/{P} (los pone él)", all("{U}/{P}" in u for u in urls[:-1]) and not a.js("JSON.stringify(window.__reproducido).includes('/usr/pwd/')"), urls)         # (la última es la emisión gratuita de la cadena)
    R.comprobar("y en «Tu lista» no se ve nada", "usr" not in a.js("(ir('#/lista'), document.body.innerText)"))
    # Versión anterior: catálogo y dirección con la contraseña a la vista
    a.js("""(async () => {
      const g = await BD.leer('paquete');
      const s = JSON.stringify(g.datos).replaceAll('{U}/{P}', 'usr/pwd');
      await BD.guardar('paquete', { version: g.version, datos: JSON.parse(s) });
      localStorage.removeItem('cuenta-revisada');
      localStorage.setItem('lista-fuente', JSON.stringify({ tipo: 'url', url: 'http://srv:8080/get.php?username=usr&password=pwd&type=m3u_plus' }));
    })()"""); a.esperar(0.5)
    a.pag.reload(); a.esperar(2.0)
    guardado = a.js("BD.leer('paquete').then(g => JSON.stringify(g.datos))")
    R.comprobar("al abrir la versión nueva, lo de antes se protege solo", "/usr/pwd/" not in guardado)
    R.comprobar("también la dirección de la lista", a.js("Lista.fuente.url") == "http://srv:8080/get.php?username={U}&password={P}&type=m3u_plus", a.js("Lista.fuente.url"))
    R.sin_errores(a, "cuenta")
    a.cerrar()


@prueba
def conexion(nav, srv):
    print("Conexión en uso (proveedor) y quién está viendo en casa")
    a = preparado(nav, nombre="Móvil A")
    linea = lambda: a.js("document.querySelector('#estado-cuenta')?.textContent || ''")
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: Math.floor(Date.now() / 1000) + 3 * 86400 }; Proveedor.disponible = null")
    a.js("Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("«Conexión libre» bajo la cabecera", "Conexión libre" in linea(), linea())
    a.ir("#/s/Películas", 0.5)
    R.comprobar("también en las demás secciones", "Conexión libre" in linea(), linea())
    # Otro aparato de casa está viendo algo
    a.js("fetch('http://127.0.0.1:8738/viendo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aparato: 'Tele salón', que: 'DAZN 1' }) })")
    a.js("window.__proveedor.enUso = 1; Conexion.ultimoMio = 0"); a.esperar(0.3)
    a.js("Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("se actualiza sola: «En uso: Tele salón · DAZN 1»", "Tele salón · DAZN 1" in linea(), linea())
    t0 = a.js("Date.now()")
    a.js("window.__reproducido = null; void reproducir(Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c, 0)"); a.esperar(0.3)
    R.comprobar("avisa al momento (sin esperar a preguntar)", "Tele salón" in a.js("document.querySelector('.dialogo')?.textContent || ''"))
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.2)
    R.comprobar("«Cancelar» no reproduce", a.js("window.__reproducido") is None)
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c, 0)"); a.esperar(0.4)
    a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(1.2)
    R.comprobar("«Ver igualmente» reproduce", a.js("!!window.__reproducido"))
    viendo = json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())"))
    R.comprobar("y apunta en la caja qué ve este móvil", any(v["aparato"] == "Móvil A" for v in viendo), viendo)
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.3)
    # Libre: reproducir es inmediato
    a.js("fetch('http://127.0.0.1:8738/viendo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aparato: 'Tele salón', que: '' }) })")
    a.js("window.__proveedor.enUso = 0"); a.esperar(0.2); a.js("Conexion.refrescar()"); a.esperar(0.3)
    a.js("window.__reproducido = null; window.__t = performance.now(); Nativo.reproducir = j => { window.__reproducido = JSON.parse(j); window.__tarda = performance.now() - window.__t; }")
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c, 0)"); a.esperar(0.5)
    R.comprobar("con la conexión libre, el canal se abre al momento", (a.js("window.__tarda") or 9999) < 200, a.js("window.__tarda"))
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.2)
    # Otro aparato de casa acaba de cerrar un canal: el proveedor aún lo cuenta un rato, pero no está «en uso»
    for que in ["DAZN 1", ""]:
        a.js(f"fetch('http://127.0.0.1:8738/viendo', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, body: JSON.stringify({{ aparato: 'Ordenador salón', que: '{que}' }}) }})"); a.esperar(0.2)
    a.js("window.__proveedor.enUso = 1; Conexion.ultimoMio = 0"); a.esperar(0.2); a.js("Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("lo que otro aparato acaba de dejar de ver no sale «en uso»", "Conexión libre" in linea(), linea())
    # En casa nadie ve nada (ni acaba de ver) pero la cuenta está en uso -> fuera de casa
    a.js("Conexion.SOLTAR = 0; Conexion.CONFIRMAR = 0; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("«En uso: fuera de casa» si en casa nadie ve nada", "fuera de casa" in linea(), linea())
    a.js("Conexion.SOLTAR = 300000; Conexion.CONFIRMAR = 90000")
    # Un uso que nadie explica (el proveedor cuenta de más un momento) no sale enseguida: tiene que durar
    a.js("Conexion.SOLTAR = 0; Conexion.tardanzas = [10]; Conexion.sinExplicarDesde = 0; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("un uso sin explicar no sale «en uso» hasta que dura un rato (ni «libre»: no se sabe)", linea() == "", linea())
    a.js("Conexion.sinExplicarDesde = Date.now() - 120000; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("si sigue ahí, sí", "fuera de casa" in linea(), linea())
    a.js("Conexion.SOLTAR = 300000")
    R.comprobar("el detalle de la conexión guarda lo medido", a.js("Conexion.historial.length") > 0 and "proveedor" in json.dumps(a.js("Conexion.historial[0]")))
    # Viendo algo en este aparato y nadie más en casa: aunque el proveedor cuente 2 (pasa al abrir un canal), libre
    a.js("Conexion.viendoAqui = true; window.__proveedor.enUso = 2; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("viendo aquí, lo que cuenta el proveedor es lo mío: no sale «en uso»", "Conexión libre" in linea(), linea())
    a.js("Conexion.avisarViendo('Antena 3')"); a.esperar(0.3)
    R.comprobar("con el vídeo en pequeño, se dice qué se ve aquí", linea() == "Viendo aquí: Antena 3", linea())
    a.js("Conexion.avisarViendo('')"); a.esperar(0.3); R.comprobar("y al cerrarlo, libre", "Conexión libre" in linea(), linea())
    a.js("Conexion.viendoAqui = false; window.__proveedor.enUso = 1; Conexion.ultimoMio = Date.now(); Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("recién cerrado aquí: tampoco", "Conexión libre" in linea(), linea())
    a.js("Conexion.ultimoMio = 0")
    a.ir("#/ajustes", 1.2)
    R.comprobar("Ajustes → Tu cuenta: caducidad", "en 3 días" in a.js("document.querySelector('#aj-caduca').textContent"), a.js("document.querySelector('#aj-caduca')?.textContent"))
    # Sin proveedor que lo dé: nada de esto aparece y se reproduce sin preguntar
    a.js("window.__proveedor = null; Proveedor.disponible = null; Proveedor._estado = null; Proveedor._hora = 0; Conexion.medido = null; window.__reproducido = null")
    a.js("Conexion.refrescar()"); a.esperar(0.4)
    R.comprobar("si el proveedor no lo da, no sale la línea", linea() == "", linea())
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c, 0)"); a.esperar(0.5)
    R.comprobar("y se ve sin preguntar", a.js("!!window.__reproducido && !document.querySelector('.dialogo')"))
    R.sin_errores(a, "conexión")
    a.cerrar()


@prueba
def capitulos(nav, srv):
    print("Títulos y resúmenes de los capítulos (del proveedor)")
    a = preparado(nav)
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor.disponible = null")
    a.ir("#/ficha/" + a.js("encodeURIComponent(Catalogo.items.find(i => i.n === 'Serie 0').c)"), 1.5)
    t = a.js("[...document.querySelectorAll('.episodio')].slice(0, 2).map(e => e.innerText)")
    R.comprobar("el capítulo 1 trae su título y su resumen", "El principio" in t[0] and "pueblo pequeño" in t[0], t)
    R.comprobar("el capítulo 2 (sin datos buenos) se queda como estaba", "·" not in t[1].split("\n")[1] if len(t[1].split("\n")) > 1 else True, t)
    R.sin_errores(a, "capítulos")
    a.cerrar()


@prueba
def grabaciones(nav, srv):
    print("Grabar programas (móvil)")
    a = preparado(nav)
    a.js(GUIA_FALSA)
    canal = a.js("Catalogo.items.find(i => i.d && i.t === 'TV').c")
    a.ir("#/guia/" + a.js(f"encodeURIComponent({json.dumps(canal)})"), 0.8)
    R.comprobar("en la programación no hay botón de grabar suelto", a.js("document.querySelectorAll('.resultado [data-grabar], .resultado .grabar').length") == 0)
    a.js("document.querySelectorAll('.resultado')[0].click()"); a.esperar(0.4)
    R.comprobar("lo que se emite ahora: menú con ver y grabar lo que queda", a.js("[...document.querySelectorAll('.dialogo [data-a]')].map(b => b.dataset.a)") == ["ver", "grabar"])
    a.js("cerrarDialogo()"); a.esperar(0.4)
    a.js("document.querySelectorAll('.resultado')[1].click()"); a.esperar(0.4)
    R.comprobar("tocar un programa no graba nada: sale el menú", a.js("!window.__grabaciones") and a.js("!!document.querySelector('.dialogo [data-a=grabar]')"))
    a.js("document.querySelector('.dialogo [data-a=grabar]').click()"); a.esperar(0.8)
    R.comprobar("pregunta antes, con lo que ocupará", "Ocupará" in a.js("document.querySelector('.dialogo').textContent"))
    a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(1.2)
    g = a.js("window.__grabaciones[0]")
    R.comprobar("se manda a Android con su hora de inicio y fin", g and g["fin"] > g["ini"], g)
    R.comprobar("con la dirección original primero y sin la contraseña", g["urls"][0].endswith("/{U}/{P}/1000") or "{U}/{P}" in g["urls"][0], g["urls"])
    R.comprobar("y con la caja para avisar de que está grabando", g["cajas"] == ["http://127.0.0.1:8738"] and g["aparato"] == "Móvil")
    R.comprobar("en la programación pone que se graba", a.js("document.querySelectorAll('.se-graba').length") == 1)
    a.ir("#/s/Guardado", 0.6)
    R.comprobar("sale en «Guardado»", "Se grabará" in a.js("document.querySelector('#contenido').textContent"))
    # Mientras graba, ver otra cosa avisa de que se parará la grabación
    a.js("window.__grabaciones[0].estado = 'grabando'; window.__reproducido = null"); a.esperar(0.2)
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'Películas').c, 0)"); a.esperar(0.8)
    R.comprobar("ver otra cosa mientras graba: avisa", "grabando" in a.js("document.querySelector('.dialogo')?.textContent || ''"))
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    R.comprobar("y «Cancelar» no lo abre", a.js("window.__reproducido") is None)
    R.sin_errores(a, "grabaciones")
    a.cerrar()
    t = preparado(nav, tele=True)
    t.js(GUIA_FALSA)
    canal = t.js("Catalogo.items.find(i => i.d && i.t === 'TV').c")
    t.ir("#/guia/" + t.js(f"encodeURIComponent({json.dumps(canal)})"), 0.8)
    R.comprobar("en la tele no se graba", t.js("Grabaciones.disponible()") is False)
    R.comprobar("en la tele no está «Guardado»", t.js("!document.querySelector('[data-s=Guardado]')"))
    t.cerrar()


@prueba
def qr(nav, srv):
    print("QR en la tele para mandar la lista")
    t = Aparato(nav, tele=True)
    R.comprobar("la tele, la primera vez, enseña un QR", t.js("!!document.querySelector('#qr-lista svg')"))
    R.comprobar("con su dirección en la Wi‑Fi", "192.168.1.20:8738" in t.js("document.querySelector('#qr-direccion').textContent"))
    R.sin_errores(t, "qr")
    t.cerrar()


@prueba
def cabecera(nav, srv):
    print("Cabecera: ningún texto tapa el título ni se sale")
    for tele in (False, True):
        a = preparado(nav, tele=tele)
        donde = "tele" if tele else "móvil"
        for ruta in ["#/s/Películas", "#/s/Series", "#/s/TV", "#/inicio"]:
            a.ir(ruta, 0.5)
            entero, dentro, titulo = a.js(CABECERA_BIEN)
            R.comprobar(f"{donde} {ruta}: título «{titulo}» entero y todo dentro", entero and dentro, (entero, dentro))
            a.js("document.querySelector('#contador').textContent = 'un texto larguísimo que antes empujaba el título fuera de la pantalla y lo tapaba'"); a.esperar(0.2)
            entero, dentro, _ = a.js(CABECERA_BIEN)
            R.comprobar(f"{donde} {ruta} con un contador larguísimo", entero and dentro, (entero, dentro))
        a.ir("#/buscar", 0.5); escribir(a, "pelicual 5")
        entero, dentro, _ = a.js(CABECERA_BIEN)
        R.comprobar(f"{donde}: buscar con faltas lo dice encima de los resultados", dentro and "más parecido" in a.js("document.querySelector('.aviso-resultados').textContent") and "Película 5" in a.js("document.querySelector('.b-res').innerText"))
        R.sin_errores(a, donde)
        a.cerrar()


@prueba
def abierto(nav, srv):
    print("Canales en abierto: emisión gratuita oficial sin gastar la conexión")
    a = preparado(nav, nombre="Móvil A")
    a.esperar(0.5)
    a.js("Conexion.esperaFantasma = () => 0")          # (aquí el «ocupada» simulado vale desde la primera medida)
    R.comprobar("descarga la lista de TDTChannels al abrir", a.js("Abierto.cuantos()") == 2, a.js("Abierto.canales"))
    R.comprobar("sin YouTube ni duplicados (vale la nacional)", a.js("Abierto.canales.la1") == "https://rtve.falso/la1/main.m3u8" and a.js("!Abierto.canales.antena3"))
    R.comprobar("«ES: LA 1 HD», «TVE La 1» y «La 1 HD» son el mismo canal",
                a.js("['ES: LA 1 HD', 'TVE La 1', 'La 1 HD'].every(n => canonCanal(n) === 'la1')") and a.js("canonCanal('La 2') !== 'la1'"))
    la1 = a.js("Catalogo.items.find(i => i.n === 'La 1 HD').c")
    dazn = a.js("Catalogo.items.find(i => i.n === 'DAZN 1').c")
    R.comprobar("La 1 de la lista tiene emisión gratuita; DAZN no", a.js(f"!!Abierto.urlDe({json.dumps(la1)}) && !Abierto.urlDe({json.dumps(dazn)})"))
    # Cuenta libre: se usa la de la cuenta (como siempre)
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor.disponible = null"); a.js("Conexion.refrescar()"); a.esperar(0.3)
    a.js(f"window.__reproducido = null; void reproducir({json.dumps(la1)}, 0)"); a.esperar(0.5)
    r = a.js("window.__reproducido")
    R.comprobar("con la cuenta libre se ve por la cuenta", r and not r["gratis"] and "rtve.falso" not in r["urls"][0], r and r["urls"])
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.3)
    # Cuenta ocupada en otro sitio: emisión gratuita, sin preguntar, sin apuntarse en la caja
    a.js("window.__proveedor.enUso = 1; Conexion.ultimoMio = 0"); a.esperar(0.2); a.js("Conexion.refrescar()"); a.esperar(0.3)
    canales = a.js("Catalogo.items.filter(i => i.d && i.g === Catalogo.porClave.get(" + json.dumps(la1) + ").g).map(i => i.c)")
    a.js(f"window.__reproducido = null; void reproducir({json.dumps(la1)}, 0, {json.dumps(canales)})"); a.esperar(0.5)
    r = a.js("window.__reproducido")
    R.comprobar("cuenta ocupada: se abre la emisión gratuita sin preguntar", r and r["gratis"] and r["urls"] == ["https://rtve.falso/la1/main.m3u8"] and not a.js("!!document.querySelector('.dialogo')"), r and r["urls"])
    R.comprobar("para cambiar con ▲ ▼ solo los canales gratuitos (no quitarle la cuenta a nadie)",
                r and all(c["g"] for c in r["canales"]) and len(r["canales"]) < len(canales), r and [c["n"] for c in r["canales"]])
    viendo = json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())"))
    R.comprobar("y no cuenta como «usando la cuenta» en la caja", not any(v["aparato"] == "Móvil A" and v["que"] for v in viendo), viendo)
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.3)
    # Un canal sin emisión gratuita sigue preguntando
    a.js(f"window.__reproducido = null; void reproducir({json.dumps(dazn)}, 0)"); a.esperar(0.4)
    R.comprobar("un canal de pago con la cuenta ocupada sigue avisando", "La conexión está en uso" in a.js("document.querySelector('.dialogo')?.textContent || ''"))
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    # Ajuste «Siempre»: gratuita primero aunque la cuenta esté libre, y la de la cuenta de reserva
    a.js("Ajustes.poner('abierto', 'siempre'); window.__proveedor.enUso = 0"); a.js("Conexion.refrescar()"); a.esperar(0.3)
    a.js(f"window.__reproducido = null; void reproducir({json.dumps(la1)}, 0)"); a.esperar(0.5)
    r = a.js("window.__reproducido")
    R.comprobar("«Siempre»: primero la gratuita y luego la de la cuenta", r and r["gratis"] and r["urls"][0].startswith("https://rtve.falso") and len(r["urls"]) > 1, r and r["urls"])
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.3)
    a.js("Ajustes.poner('abierto', 'nunca'); Abierto._porClave.clear()")
    R.comprobar("«Nunca»: no se usa", a.js(f"!Abierto.urlDe({json.dumps(la1)})"))
    a.js("Ajustes.poner('desarrollador', true)"); a.ir("#/ajustes", 0.8)
    R.comprobar("está en Ajustes → opciones de desarrollador", "Canales en abierto" in a.js("document.querySelector('#contenido').textContent"))
    R.sin_errores(a, "abierto")
    a.cerrar()


@prueba
def vigilancia(nav, srv):
    print("Vigilancia de la cuenta: avisos opcionales (desactivados por defecto) e historial")
    a = preparado(nav, nombre="Móvil A")
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor.disponible = null; Proveedor.estado()"); a.esperar(0.4)
    R.comprobar("por defecto desactivado (y Android lo sabe)", a.js("Ajustes.valores.vigilarCuenta") is False and a.js("window.__vigila && window.__vigila.activa") is False, a.js("window.__vigila"))
    a.ir("#/ajustes", 1.0)
    a.js("Ajustes.poner('desarrollador', true); mostrarAjustes()"); a.esperar(0.3)
    fila = "[data-elegir=\"vigilarCuenta\"]"
    R.comprobar("está en Ajustes → Tu cuenta", a.js(f"!!document.querySelector('{fila}')"))
    R.comprobar("sin activar no sale el historial", a.js("!document.querySelector('[data-accion=\"historial-cuenta\"]')"))
    a.js(f"document.querySelector('{fila}').click()"); a.esperar(0.4)
    a.js("document.querySelector('.dialogo [data-v=\"true\"]').click()"); a.esperar(1.0)
    v = a.js("window.__vigila")
    R.comprobar("al activarlo se pasa a Android con la dirección del proveedor (sin contraseña) y la caja",
                v["activa"] and "player_api.php?username={U}&password={P}" in v["api"] and v["cajas"] == ["http://127.0.0.1:8738"] and v["nombre"] == "Móvil A", v)
    ahora = a.js("Date.now()")
    a.js(f"window.__historial = [{{ desde: {ahora} - 7200e3, hasta: {ahora} - 3600e3, donde: 'Tele salón · La 1', fuera: false }}, {{ desde: {ahora} - 600e3, hasta: 0, donde: 'Fuera de casa', fuera: true }}]")
    a.ir("#/ajustes", 0.8)
    a.js("document.querySelector('[data-accion=\"historial-cuenta\"]').click()"); a.esperar(0.5)
    t = a.js("document.querySelector('.dialogo').innerText")
    R.comprobar("el historial enseña lo último arriba, marcado si fue fuera de casa", t.index("Fuera de casa") < t.index("Tele salón") and "ahora" in t, t)
    a.js("document.querySelector('.dialogo [data-borrar]').click()"); a.esperar(1.0)
    R.comprobar("se puede borrar", a.js("window.__historial.length") == 0)
    R.sin_errores(a, "vigilancia")
    a.cerrar()
    t = preparado(nav, tele=True)
    t.ir("#/ajustes", 0.8)
    R.comprobar("en la tele no aparece", t.js("!document.querySelector('[data-elegir=\"vigilarCuenta\"]')"))
    t.cerrar()


@prueba
def deportes(nav, srv):
    print("Deportes (ESPN): equipos favoritos y carátulas de partidos")
    a = preparado(nav, nombre="Móvil A")
    a.js(GUIA_FALSA); a.esperar(0.2)
    casos = a.js("""[
      equipoEnTexto('Atletico Madrid', normalizar('Atlético de Madrid - Getafe')),
      equipoEnTexto('Celta Vigo', normalizar('RC Celta - Osasuna')),
      equipoEnTexto('Real Madrid', normalizar('Real Sociedad - Elche')),
      equipoEnTexto('Manchester City', normalizar('Manchester United - Chelsea')),
      equipoEnTexto('Rayo Vallecano', normalizar('Rayo - Betis')),
      equipoEnTexto('Barcelona', normalizar('FC Barcelona - Girona'))]""")
    R.comprobar("reconoce los equipos en la guía sin confundirlos", casos == [True, True, False, False, True, True], casos)
    a.js("renovarDeportes()"); a.esperar(1.0)
    R.comprobar("sin clave: los datos de fútbol funcionan desde el principio", a.js("Deportes.activo()") and a.js("Deportes.partidos.length") == 4)
    a.ir("#/ajustes", 0.8)
    R.comprobar("solo partidos de las competiciones que se siguen", a.js("Deportes.partidos.map(p => p.id)") == [1001, 1002, 2001, 2002], a.js("Deportes.partidos"))
    llamadas = a.js("window.__apiLlamadas")
    # Favoritos
    a.js("document.querySelector('[data-accion=\"deportes-favoritos\"]').click()"); a.esperar(0.8)
    R.comprobar("equipos de Primera y Segunda para elegir", a.js("document.querySelectorAll('.equipo-fila:not([data-id^=\"e:club\"])').length") == 15)
    barsa = a.js("[...document.querySelectorAll('.equipo-fila')].filter(b => b.textContent.includes('Barcelona')).map(b => b.querySelector('small').textContent)")
    R.comprobar("un equipo que juega en dos competiciones sale una vez, con las dos", barsa == ["LaLiga, Champions League"], barsa)
    a.pag.fill(".buscar-equipo", "champ"); a.esperar(0.2)
    R.comprobar("se puede buscar por competición", a.js("document.querySelectorAll('.equipo-fila').length") == 2)
    a.pag.fill(".buscar-equipo", "burg"); a.esperar(0.2)
    filtro = a.js("[...document.querySelectorAll('.equipo-fila')].map(b => b.querySelector('span').firstChild.textContent)")
    R.comprobar("el buscador filtra", filtro == ["Burgos", "San Pablo Burgos"], filtro)
    a.js("document.querySelector('.equipo-fila').click()"); a.esperar(0.2)
    a.pag.fill(".buscar-equipo", "barc"); a.esperar(0.2); a.js("document.querySelector('.equipo-fila').click()"); a.esperar(0.2)
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    t = a.js("document.querySelector('[data-accion=\"deportes-favoritos\"]').textContent")
    R.comprobar("los favoritos se ven en Ajustes y van en el perfil", "Burgos" in t and "Barcelona" in t and a.js("!!Perfil.D['e:7001'][0]"), t)
    llamadas = a.js("window.__apiLlamadas")
    a.js("document.querySelector('[data-accion=\"deportes-favoritos\"]').click()"); a.esperar(0.8)
    R.comprobar("la lista de equipos no se vuelve a pedir", a.js("window.__apiLlamadas") == llamadas and a.js("document.querySelectorAll('.equipo-fila:not([data-id^=\"e:club\"])').length") == 15)
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    # Carátula del partido en el canal
    a.ir("#/s/Deportes", 1.0)
    caja = a.js("""(() => { const b = document.querySelector('.tarjeta.con-partido'); return b && {
      titulo: [...b.querySelectorAll('.lado b')].map(x => x.textContent).join(' – '), escudos: [...b.querySelectorAll('.escudo')].map(i => i.getAttribute('src')),
      comp: b.querySelector('.comp')?.getAttribute('src'), canal: b.querySelector('.logo-canal')?.getAttribute('src'),
      fav: !!b.querySelector('.fav'), meta: b.querySelector('.d-donde').textContent } })()""")
    R.comprobar("el canal que echa el partido sale con los escudos y la competición",
                caja and caja["titulo"] == "Barcelona – Real Madrid" and caja["escudos"][0].endswith("/teamlogos/soccer/500/529.png") and caja["escudos"][1].endswith("/teamlogos/soccer/500/541.png") and caja["comp"].endswith("/leaguelogos/soccer/500/15.png"), caja)
    R.comprobar("con el logo del canal y ★ por ser de un equipo favorito", caja and caja["canal"] == "http://logo/4.png" and caja["fav"] and "M+ LaLiga TV" in caja["meta"], caja)
    a.ir("#/", 1.0)
    p = a.js("(() => { const b = document.querySelector('.partido'); return b && { esc: b.querySelectorAll('img').length, fav: b.classList.contains('favorito'), txt: b.textContent } })()")
    R.comprobar("en «Partidos de hoy», con escudos y el favorito primero", p and p["esc"] == 3 and p["fav"] and "Barcelona" in p["txt"], p)
    # Otro aparato de casa: lo coge de la caja, sin gastar consultas
    b = preparado(nav, nombre="Móvil B", perfil="Otra")
    b.js(GUIA_FALSA); b.js("window.__apiLlamadas = 0; Deportes.actualizar()"); b.esperar(1.2)
    R.comprobar("otro aparato usa lo que ya tiene la caja (sin pedir nada a ESPN)", b.js("Deportes.partidos.length") == 4 and not b.js("window.__apiLlamadas"), b.js("window.__apiLlamadas"))
    # Sin red: lo último guardado
    a.js("Deportes.pedirJson = () => Promise.reject(new Error('sin red')); Deportes._mem = {}; Object.keys(localStorage).filter(k => k.startsWith('dep:dia:')).forEach(k => { const x = JSON.parse(localStorage.getItem(k)); x.t = 1; localStorage.setItem(k, JSON.stringify(x)); })")
    a.js("Deportes.actualizar()"); a.esperar(3.5)
    R.comprobar("sin red: se sigue viendo lo último guardado", a.js("Deportes.partidos.length") == 4)
    # Desactivar los datos de fútbol: nada de escudos ni peticiones
    a.js("Ajustes.poner('deportes', false); renovarDeportes()"); a.esperar(0.3)
    R.comprobar("se pueden desactivar en Ajustes", a.js("Deportes.partidos.length") == 0 and a.js("!Deportes.enCanal(Catalogo.items.find(i => i.n === 'M+ LaLiga TV').c)"))
    R.sin_errores(a, "deportes"); R.sin_errores(b, "deportes (B)")
    a.cerrar(); b.cerrar()


@prueba
def ficha_partido(nav, srv):
    print("Ficha del partido y competiciones que sigues")
    a = preparado(nav, nombre="Móvil A")
    a.js(GUIA_FALSA)
    a.js("renovarDeportes()"); a.esperar(1.0)
    # Competiciones: por defecto, las más seguidas; el resto, cuando se elijan
    R.comprobar("por defecto: LaLiga, Champions, Premier y NBA, y no las demás", a.js("['esp.1', 'uefa.champions', 'eng.1', 'nba', 'acb'].every(k => Deportes.sigue(k)) && !['nfl', 'nhl', 'mlb', 'fra.1'].some(k => Deportes.sigue(k))") and a.js("Deportes.partidos.length") == 4)
    a.ir("#/ajustes", 0.8)
    a.js("document.querySelector('[data-accion=\"deportes-competiciones\"]').click()"); a.esperar(0.6)
    R.comprobar("lista por grupos con las que sigues marcadas", a.js("document.querySelectorAll('.comp-fila.elegido').length") == 11 and "Premier League" in a.js("document.querySelector('.lista-equipos').textContent"))
    a.pag.fill(".buscar-comp input", "premier"); a.esperar(0.3)
    R.comprobar("el buscador filtra la lista", a.js("[...document.querySelectorAll('.comp-fila')].map(b => b.dataset.id)") == ["eng.1", "sco.1"])
    a.js("document.querySelector('.comp-fila[data-id=\"eng.1\"]').click()"); a.esperar(0.3)
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.2)
    R.comprobar("dejar de seguir la Premier: sus partidos se van", a.js("!Deportes.sigue('eng.1')") and a.js("Deportes.partidos.some(p => p.liga === 'eng.1')") is False and a.js("Perfil.D['c:eng.1'][0]") == 0)
    texto = lambda: a.js("document.querySelector('[data-accion=\"deportes-competiciones\"]').textContent")
    R.comprobar("en Ajustes se ven las que sigues", "Premier League" not in texto() and "LaLiga" in texto(), texto())
    a.js("Deportes.alternarCompeticion('eng.1'); Deportes.actualizar()"); a.esperar(1.0); R.comprobar("y al volver a seguirla, vuelven", a.js("Deportes.partidos.some(p => p.liga === 'eng.1')"))
    # Lo elegido con la 3.8 (ids de API-Football) se mantiene
    m = a.js("""(() => { const D = Perfil.D; for (const k of Object.keys(D)) if (k.startsWith('c:')) delete D[k];
      D['c:140'] = [1, { n: 'LaLiga', tabla: true }, 1]; D['c:39'] = [1, { n: 'Premier League', tabla: true }, 1]; D['c:2'] = [0, { n: 'Champions League' }, 1];
      return Object.keys(Deportes.competiciones()).sort(); })()""")
    R.comprobar("lo elegido en la versión anterior se pasa solo a ESPN", m == ["eng.1", "esp.1"], m)
    a.js("for (const k of Object.keys(Perfil.D)) if (k.startsWith('c:')) delete Perfil.D[k]; Deportes.repartir()")
    # Ficha desde «Partidos de hoy»
    a.ir("#/", 1.0)
    a.js("document.querySelector('.partido').click()"); a.esperar(1.5)
    R.comprobar("«Partidos de hoy» abre la ficha del partido", a.js("location.hash") == "#/partido/1001", a.js("location.hash"))
    t = a.js("document.querySelector('.ficha-partido').innerText")
    R.comprobar("cabecera: equipos, competición y jornada; sin resultado", "Barcelona" in t and "Real Madrid" in t and "LaLiga" in t, t[:300])
    R.comprobar("botón para verlo en su canal", "Abrir M+ LaLiga TV" in t)
    R.comprobar("puesto y puntos bajo cada escudo", "1.º, 40 puntos" in t and "2.º, 38 puntos" in t)
    R.comprobar("qué se juegan, con números de verdad", "Líder con 2 pts de ventaja" in t and "A 2 pts del líder" in t and "Saca 8 pts al 5.º (fuera de puestos de Champions)" in t, t)
    R.comprobar("racha de cada uno (de ESPN, la más reciente a la derecha)", a.js("document.querySelectorAll('#fp-racha i').length") == 10 and a.js("document.querySelectorAll('#fp-racha i.r-W').length") == 8 and "a la derecha" in t)
    R.comprobar("clasificación con los dos marcados y zonas", a.js("document.querySelectorAll('#fp-tabla tr.marcado').length") == 2 and a.js("!!document.querySelector('#fp-tabla tr.zona-descenso')"))
    t1 = re.sub(r"\s+", " ", a.js("document.querySelector('#fp-h2h').innerText"))
    R.comprobar("últimos enfrentamientos", "Real Madrid 2 – 3 Barcelona" in t1, t1)
    R.comprobar("también los de antes (fútbol: headToHeadGames)", "Barcelona 2 – 1 Real Madrid" in t1, t1)
    R.comprobar("cara a cara de la temporada con barras", a.js("document.querySelectorAll('#fp-cara .fp-cara').length") >= 4)
    a.pag.set_viewport_size({"width": 1366, "height": 800}); a.esperar(0.3)
    R.comprobar("en pantalla ancha, tres columnas", a.js("getComputedStyle(document.querySelector('.fp-rejilla')).gridTemplateColumns.split(' ').length") == 3)
    R.comprobar("y no los que aún no se han jugado", "0 – 0" not in t and "2027" not in t, t)
    R.comprobar("alineaciones: aún no, y dice cuándo", "Salen unos 40 minutos antes" in t)
    # Qué se juegan en otras zonas
    ctx = a.js("Deportes.clasificacion('esp.1').then(t => [contextoEquipo(t, t[5]), contextoEquipo(t, t[6]), contextoEquipo(t, t[4])])")
    R.comprobar("zona media / descenso / Europa", ctx[0][1] == "A 5 pts de puestos de Europa League" and ctx[0][2] == "Saca 10 pts al descenso"
                and ctx[1][1] == "A 10 pts de salir del descenso" and ctx[2][2] == "Saca 5 pts al 6.º (fuera de puestos de Europa League)", ctx)
    R.comprobar("rondas en español", a.js("[textoRonda('round-of-16'), textoRonda('regular-season'), textoRonda('semifinals'), textoRonda('round-of-32')]") == ["Octavos de final", "", "Semifinales", "Dieciseisavos"])
    # Alineaciones cuando ya están
    a.js("""window.__alineaciones = [{ team: { id: '529' }, formation: '4-3-3', coach: [{ displayName: 'Míster' }],
        roster: [{ starter: true, jersey: '1', athlete: { displayName: 'Portero Uno' }, position: { abbreviation: 'G' } }, { starter: false, jersey: '13', athlete: { displayName: 'Suplente' } }] }];
      Deportes.partidos[0].ini = Math.floor(Date.now() / 1000) + 1800; localStorage.removeItem('dep:resumen:1001'); delete Deportes._mem['resumen:1001'];
      pedir('http://127.0.0.1:8738/deportes', { k: 'resumen:1001', t: 0, datos: {} })"""); a.esperar(0.3)
    a.ir("#/", 0.5); a.ir("#/partido/1001", 1.5)
    t = a.js("document.querySelector('#fp-alin').innerText")
    R.comprobar("alineaciones con formación y entrenador, y los suplentes plegados", "4-3-3" in t and "Portero Uno" in t and "Míster" in t and t.strip().endswith("Suplentes") and not a.js("document.querySelector('#fp-alin details').open"), t)
    # Desde la guía (programa futuro): opción «Ficha del partido»
    canal = a.js("Catalogo.items.find(i => i.n === 'M+ LaLiga TV')")
    a.js(f"dialogoPrograma(Catalogo.porClave.get({json.dumps(canal['c'])}), Catalogo.epg.base + 200 * 60, 'Barcelona - Real Madrid', () => {{}})"); a.esperar(0.5)
    R.comprobar("en la guía: «Ficha del partido»", a.js("!!document.querySelector('[data-a=\"partido\"]')"))
    R.sin_errores(a, "ficha del partido")
    a.cerrar()
    t = preparado(nav, tele=True, nombre="Tele")
    t.js(GUIA_FALSA); t.js("renovarDeportes()"); t.esperar(1.0)
    t.ir("#/partido/1001", 1.5)
    R.comprobar("en la tele: el foco empieza en «Ir en…»", "M+ LaLiga TV" in t.js("document.activeElement.textContent"))
    R.sin_errores(t, "ficha del partido (tele)")
    t.cerrar()


@prueba
def datos_partido(nav, srv):
    print("«Datos del partido» en el reproductor: tabla en directo y goles que afectan, sin spoilers")
    a = preparado(nav, nombre="Móvil A")
    a.js(GUIA_FALSA)
    # El Barcelona - Real Madrid empezó hace 10 minutos en M+ LaLiga TV
    a.js("""(() => { const b = Catalogo.epg.base, x = Math.floor((Date.now() / 1000 - b) / 60) - 10;
      const c = Catalogo.items.find(i => i.n === 'M+ LaLiga TV').c;
      Catalogo.epg.canales[c] = [[0, x, 'Otro'], [x, x + 120, 'DIRECTO LaLiga EA Sports: Barcelona - Real Madrid · LaLiga EA Sports']];
      window.__iniPartido = b + x * 60; })()""")
    a.js("renovarDeportes()"); a.esperar(1.0)
    a.js("Ajustes.poner('resultados', false)")            # sin resultados a la vista: el del partido que se ve entra en la tabla con margen (con ellos, pruebas_directos.py)
    a.js("Deportes.alternarFavorito({ id: 533, n: 'Villarreal' })")
    a.js("""window.__vivo = [[1001, [529, 'Barcelona'], [541, 'Real Madrid'], 0, 0, 10], [1003, [533, 'Villarreal'], [543, 'Real Betis'], 0, 0, 10]]""")
    canal = a.js("Catalogo.items.find(i => i.n === 'M+ LaLiga TV').c")
    a.js(f"void reproducir({json.dumps(canal)}, 0)"); a.esperar(1.5)
    p = a.js("window.__panel")
    R.comprobar("al poner el canal del partido se prepara el panel", p and p["c"] == canal and all(x in p["h"] for x in ("Barcelona", "Real Madrid", "LaLiga")), p and p["h"][:200])
    nuevo_tick = "(async () => { delete Deportes._mem['vivo:esp.1']; await Vivo.tick(); })()"          # (como si hubieran pasado los segundos que vale un marcador)
    a.js(nuevo_tick); p = a.js("window.__panel")
    R.comprobar("con otros partidos en juego y la clasificación en directo", "Otros partidos" in p["h"] and re.search(r"Villarreal.{0,900}0–0.{0,900}Real Betis", p["h"], re.S) and "Clasificación en directo" in p["h"])
    R.comprobar("el resultado del partido que ves aún no entra (margen de 2 min)", a.js("Vivo.tabla.find(r => r.id === 529).pts") == 40)
    R.comprobar("Android sabe qué partido es (para no avisar de sus goles)", p["p"] == "1001", p)
    viendo = json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())"))
    R.comprobar("y la caja también: los otros móviles de casa no lo destripan", any(v["aparato"] == "Móvil A" and v.get("partido") == 1001 for v in viendo), viendo)
    # Gol en el partido que se ve: ni aviso ni cambio en la tabla todavía
    a.js("window.__vivo[0][3] = 1"); a.js(nuevo_tick); a.esperar(0.5)
    R.comprobar("un gol del partido que ves no se avisa", not a.js("window.__avisosGol"))
    R.comprobar("ni entra en la tabla antes de tiempo", a.js("Vivo.tabla.find(r => r.id === 529).pts") == 40)
    # Gol del Betis en Villarreal (favorito): le saca de Champions → aviso
    a.js("window.__vivo[1][4] = 1"); a.js(nuevo_tick); a.esperar(0.5)
    av = a.js("window.__avisosGol || []")
    R.comprobar("gol de otro partido que cambia el puesto de un favorito: aviso claro", len(av) == 1 and "Gol del Real Betis" in av[0] and "Villarreal baja al 5.º y sale de puestos de Champions" in av[0], av)
    # Gol que no cambia nada: sin aviso
    a.js("window.__vivo.push([1004, [548, 'Real Sociedad'], [546, 'Getafe'], 0, 0, 5])"); a.js(nuevo_tick); a.esperar(0.3)
    a.js("window.__vivo[2][3] = 1"); a.js(nuevo_tick); a.esperar(0.3)
    R.comprobar("un gol que no cambia nada a los tuyos no avisa", len(a.js("window.__avisosGol")) == 1, a.js("window.__avisosGol"))
    # Pasado el margen, el resultado propio entra en la tabla
    a.js("Vivo.RETRASO = 0"); a.js(nuevo_tick); a.esperar(0.3)
    R.comprobar("pasado el margen, el resultado propio cuenta en la tabla", a.js("Vivo.tabla.find(r => r.id === 529).pts") == 43)
    R.comprobar("la zona va con el puesto (el 4.º es Champions sea quien sea)", a.js("Vivo.tabla.find(r => r.id === 543).pos === 4 && zonaCorta(Vivo.tabla.find(r => r.id === 543).zona) === 'Champions'"))
    # Cambio de canal dentro del reproductor a uno sin partido: panel vacío y se deja de consultar
    otro = a.js("Catalogo.items.find(i => i.n === 'DAZN 1').c")
    a.js(f"alCanalReproductor({json.dumps(otro)})"); a.esperar(0.3)
    R.comprobar("cambiar a un canal sin partido: sin panel ni consultas", a.js("window.__panel.c") == otro and a.js("window.__panel.h") == "" and a.js("Vivo.f") is None)
    a.js(f"alCanalReproductor({json.dumps(canal)})"); a.esperar(0.8)
    R.comprobar("volver al del partido: vuelve el panel", a.js("Vivo.f && Vivo.f.id") == 1001)
    # Retraso medido por el reproductor: el margen es ese retraso + 30 s, y el panel lo dice
    a.js("alRetrasoMedido(45000)"); a.js(nuevo_tick); a.esperar(0.4)
    R.comprobar("con el retraso medido, el margen es ese retraso + 30 s", a.js("Vivo.margen()") == 75000)
    R.comprobar("y el panel dice cuánto va por detrás tu emisión", "va 45 s por detrás" in a.js("window.__panel.h"))
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.5)
    R.comprobar("al cerrar el reproductor se para todo", a.js("Vivo.f") is None and a.js("Vivo._t") is None)
    viendo = json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())"))
    R.comprobar("y la caja ya no lo cuenta como visto", not any(v.get("partido") for v in viendo), viendo)
    # Avisos de gol (Android): desactivados por defecto; al activarlos, con la clave y los favoritos
    R.comprobar("avisos de gol: desactivados por defecto", a.js("window.__goles && window.__goles.activo") is False, a.js("window.__goles"))
    a.ir("#/avisos", 0.8)
    a.js("document.querySelector('[data-que=\"avisosGol\"]').click()"); a.esperar(1.0)
    g = a.js("window.__goles")
    R.comprobar("solo lo elegido: goles, y no el final ni los de otros partidos", g["goles"] and not g["final"] and not g["rivales"], g)
    R.comprobar("al activarlos, Android recibe los favoritos y las competiciones", g["activo"] and [e["id"] for e in g["favoritos"]] == [533]
                and {"slug": "esp.1", "tabla": True, "dep": "soccer", "fam": "soccer"} in g["ligas"] and g["cajas"] == ["http://127.0.0.1:8738"], g)
    a.js("Deportes.alternarFavorito({ id: 7001, n: 'Burgos' })"); a.esperar(0.2)
    R.comprobar("y se entera al cambiar de favoritos", sorted(e["id"] for e in a.js("window.__goles.favoritos")) == [533, 7001])
    R.sin_errores(a, "datos del partido")
    a.cerrar()


@prueba
def otros_deportes(nav, srv):
    print("Otros deportes (NBA…) y logos de todas las competiciones")
    a = preparado(nav, nombre="Móvil A")
    a.js(GUIA_FALSA)
    a.js("""(() => { const dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes');
      Catalogo.epg.canales[dep[2].c] = [[0, 200, 'Otro'], [200, 330, 'DIRECTO NBA: Los Angeles Lakers - Boston Celtics']];
      window.__iniNba = Catalogo.epg.base + 200 * 60; })()""")
    a.js("renovarDeportes()"); a.esperar(1.2)
    R.comprobar("la NBA se sigue de serie", a.js("Deportes.partidos.some(p => p.id === 2001 && p.deporte === 'basketball')"))
    canal = a.js("Catalogo.items.filter(i => i.d && i.t === 'Deportes')[2].c")
    R.comprobar("y su partido sale en el canal de la guía", a.js(f"Deportes.enCanal({json.dumps(canal)})?.id") == 2001)
    a.ir("#/partido/2001", 1.5)
    t = a.js("document.querySelector('.ficha-partido').innerText")
    R.comprobar("ficha: puesto en su conferencia y victorias-derrotas", "1.º Oeste, 21-8" in t and "2.º Este, 20-9" in t, t[:400])
    R.comprobar("sin «qué se juegan» (no hay puntos ni zonas)", a.js("document.querySelector('#fp-juegan').hidden"))
    R.comprobar("clasificación por conferencias, con G, P y %", a.js("document.querySelectorAll('#fp-tabla .fp-grupo').length") == 2 and ".724" in a.js("document.querySelector('#fp-tabla').innerText"))
    # Favoritos de otro deporte: no se confunden con los de fútbol aunque el id coincida
    a.ir("#/ajustes", 0.8)
    a.js("document.querySelector('[data-accion=\"deportes-favoritos\"]').click()"); a.esperar(0.8)
    a.pag.fill(".buscar-equipo", "lakers"); a.esperar(0.2); a.js("document.querySelector('.equipo-fila').click()"); a.esperar(0.2)
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    R.comprobar("favorito de la NBA guardado aparte del fútbol", a.js("!!Perfil.D['e:basketball:13'][0] && !Deportes.esFavorito(13) && Deportes.esFavorito(13, 'basketball')"))
    R.comprobar("el partido de tu equipo de la NBA sale con ★", a.js(f"(Deportes._porCanal = null, Deportes.enCanal({json.dumps(canal)}).fav)") is True)
    # Todos los equipos (de la lista de ESPN, no solo de la clasificación) y partidos con otro formato en la guía
    a.ir("#/ajustes", 0.8)
    a.js("document.querySelector('[data-accion=\"deportes-favoritos\"]').click()"); a.esperar(0.8)
    a.pag.fill(".buscar-equipo", "warriors"); a.esperar(0.2)
    R.comprobar("salen equipos que no están en la clasificación (Warriors)", "Warriors" in a.js("document.querySelector('.lista-equipos').innerText"))
    a.js("document.querySelector('.equipo-fila').click()"); a.esperar(0.2)
    a.js("document.querySelector('.dialogo [data-no]').click()"); a.esperar(1.0)
    a.js("""(() => { const dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes');
      Catalogo.epg.canales[dep[1].c] = [[0, 230, 'Otro'], [230, 380, 'NBA: Golden State-Phoenix Suns']];
      window.__iniNba2 = Catalogo.epg.base + 240 * 60;
      window.__nbaDiaUS = diaDeESPN(window.__iniNba2).replace(/-/g, '');
      Object.keys(localStorage).filter(k => k.startsWith('dep:dia:nba:')).forEach(k => localStorage.removeItem(k)); Deportes._mem = {}; })()""")
    a.js("renovarDeportes()"); a.esperar(1.2)
    canal2 = a.js("Catalogo.items.filter(i => i.d && i.t === 'Deportes')[1].c")
    R.comprobar("el partido de esta madrugada, que ESPN pone en el día anterior (EE. UU.), también se trae", a.js("Deportes.partidos.some(p => p.id === 2002)"))
    R.comprobar("partido de la guía sin «DIRECTO» y con la ciudad (Golden State-Phoenix Suns)", a.js(f"(Deportes._porCanal = null, Deportes.enCanal({json.dumps(canal2)})?.id)") == 2002)
    a.ir("#/inicio", 1.0)
    R.comprobar("y sale en «Partidos de hoy» con ★ (favorito)", "Warriors" in a.js("document.querySelector('#partidos')?.innerText || ''")
                and a.js("partidosDeHoy().some(p => Deportes.emparejar(p)?.id === 2002)"))
    a.ir("#/ajustes", 0.8)
    # Logos de todas las competiciones al abrir la lista (van de memoria: no se piden)
    antes = a.js("window.__apiLlamadas")
    a.js("document.querySelector('[data-accion=\"deportes-competiciones\"]').click()"); a.esperar(2.0)
    sin = a.js("[...document.querySelectorAll('.comp-fila')].filter(b => !b.querySelector('img')).map(b => b.dataset.id)")
    R.comprobar("todas las competiciones con su logo", sin == [], sin)
    R.comprobar("sin pedir nada, y también las de otros deportes", a.js("window.__apiLlamadas") == antes and "Baloncesto" in a.js("document.querySelector('.lista-equipos').textContent"))
    R.sin_errores(a, "otros deportes")
    a.cerrar()


@prueba
def segundo_plano(nav, srv):
    print("Mientras se ve algo: por dónde ibas, la conexión en segundo plano y el canal que se ve")
    a = preparado(nav, nombre="Móvil A")
    viendo = lambda: [v["que"] for v in json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())")) if v["aparato"] == "Móvil A" and v["que"]]
    peli = a.js("Catalogo.items.find(i => i.t === 'Películas').c")
    a.js(f"void reproducir({json.dumps(peli)}, 0)"); a.esperar(0.6)
    titulo = a.js(f"Catalogo.porClave.get({json.dumps(peli)}).n")
    R.comprobar("la caja sabe qué se ve", viendo() == [titulo], viendo())
    a.js(f"alGuardarSitio({json.dumps(peli)}, 1234, 6000)"); a.esperar(0.2)
    R.comprobar("por dónde ibas se guarda sin cerrar el vídeo", a.js(f"Perfil.progreso({json.dumps(peli)})?.pos") == 1234)
    a.js("alSoltarConexion(true)"); a.esperar(0.4)
    R.comprobar("peli en segundo plano: ya no sale «en uso»", viendo() == [] and not a.js("Conexion.viendoAqui"), viendo())
    a.js("alSoltarConexion(false)"); a.esperar(0.4)
    R.comprobar("al volver, otra vez sí", viendo() == [titulo], viendo())
    a.js(f"alSalirDelReproductor({json.dumps(peli)}, 1300, 6000, false, null)"); a.esperar(0.4)
    a.js("(() => { const l = Catalogo.items.filter(i => i.t === 'TV').map(i => i.c); void reproducir(l[0], 0, l); })()"); a.esperar(0.6)
    a.js("alCanalReproductor(Catalogo.items.filter(i => i.t === 'TV')[1].c)"); a.esperar(0.4)
    R.comprobar("al cambiar de canal dentro del vídeo, la caja dice el nuevo", viendo() == [a.js("Catalogo.items.filter(i => i.t === 'TV')[1].n")], viendo())
    a.js("alSalirDelReproductor('x', 0, 0, false, null)"); a.esperar(0.4)
    R.comprobar("al cerrar, nada", viendo() == [], viendo())
    # Serie: se ofrece el capítulo que se dejó a medias más recientemente, no el último de la lista
    a.js("""(() => { const s = Catalogo.items.find(i => i.t === 'Series'), e = s.eps; window.__s = s.c;
      Perfil.P[e[9].c] = [600, 2400, Date.now() - 9e8]; Perfil.P[e[2].c] = [300, 2400, Date.now()]; Perfil.U[s.c] = [e[2].c, Date.now() - 1000]; Perfil.guardar(); window.__t = e[2].t; })()""")
    a.ir("#/ficha/" + a.js("encodeURIComponent(__s)"), 0.8)
    R.comprobar("serie: reanuda el último que se estaba viendo", a.js("document.querySelector('#play').textContent.includes(capituloCorto(__t))"), a.js("document.querySelector('#play').textContent"))
    R.comprobar("en la ficha, el menú marca su sección", a.js("document.querySelector('.pestanas .activo')?.dataset.s") == "Cine y series")
    # El proveedor no contestó la primera vez (sin red): se vuelve a probar, no se da por perdido
    a.js("window.__proveedor = null; Proveedor.olvidar(); Conexion.medido = null"); a.js("Proveedor.estado(0)"); a.esperar(0.3)
    mal = a.js("Proveedor.disponible")
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor._reintentar = 0; Conexion.refrescar()"); a.esperar(0.5)
    R.comprobar("si el proveedor no contestó a la primera, se vuelve a intentar", mal is False and a.js("Proveedor.disponible") is True)
    # Sincronizar sin cambios no vuelve a escribir en la caja
    a.js("Sync.ahora()"); a.esperar(0.8)
    v = "fetch('http://127.0.0.1:8738/sync').then(r => r.json()).then(d => d.v)"
    antes = a.js(v); a.js("Sync.ahora()"); a.esperar(0.6); a.js("Sync.ahora()"); a.esperar(0.6)
    R.comprobar("sincronizar sin cambios no reescribe nada en la caja", a.js(v) == antes, (antes, a.js(v)))
    # La caja cambia de dirección (router reiniciado): no queda repetida y se sigue mandando a ella
    a.js("Teles.app = [{ nombre: 'Caja', ip: '192.168.1.77', puerto: 8738 }]; Teles.elegir('192.168.1.77'); alEncontrarTeles([{ nombre: 'Caja', ip: '127.0.0.1', puerto: 8738 }])")
    R.comprobar("una tele con dirección nueva no sale dos veces", a.js("Teles.app.length === 1 && Teles.destino === '127.0.0.1'"), a.js("JSON.stringify(Teles.app)"))
    a.js("Teles.elegir('')")
    R.sin_errores(a, "segundo plano")
    a.cerrar()


@prueba
def guia_y_guardado(nav, srv):
    print("Guía en una fila y sección «Guardado»")
    a = preparado(nav)
    a.js(GUIA_FALSA); a.ir("#/s/Guía", 0.8)
    R.comprobar("una sola fila: canales y hora, junto a las pestañas", a.js("[...document.querySelectorAll('.linea-sub [data-f]')].map(b => b.dataset.f)") == ["cat", "hora"] and a.js("!!document.querySelector('.campana-avisos')"))
    ys = a.js("[...document.querySelectorAll('.linea-sub .filtro, .linea-sub [data-sub]')].filter(e => e.offsetWidth).map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })")
    R.comprobar("y a la misma altura", max(ys) - min(ys) <= 4, ys)
    antes = a.js("document.querySelector('.guia-tarjeta b').textContent")
    hora = abrir_filtro(a, "hora")[4]; a.js("document.querySelectorAll('.selector [data-v]')[4].click()"); a.esperar(0.5)
    puesta = lambda: a.js("document.querySelector('[data-f=hora]').innerText.trim()")
    R.comprobar("el desplegable cambia la hora", puesta() == hora and a.js("document.querySelector('.guia-tarjeta b').textContent") != antes, [puesta(), hora])
    filtrar(a, "cat", "Deportes")
    R.comprobar("al cambiar de canales se mantiene la hora", puesta() == hora)
    a.js("document.querySelector('.campana-avisos').click()"); a.esperar(0.5)
    R.comprobar("la campana lleva a los avisos de programas", a.js("location.hash") == "#/avisos/programas")
    a.js("""(() => { const p = Catalogo.items.find(i => i.t === 'Películas'); window.__bajadas = [{ clave: p.c, titulo: p.n, estado: 'lista', mb: 900 }, { clave: 'mov:x|Ya no está', titulo: 'Ya no está', estado: 'lista', mb: 1 },
      { clave: 'y', titulo: 'Bajándose', estado: 'bajando', progreso: .4, mb: 10 }];
      Nativo.descargas = () => JSON.stringify(window.__bajadas); Nativo.descargar = () => {}; Nativo.descargada = c => '/m/' + c; Nativo.borrarDescarga = c => { window.__bajadas = window.__bajadas.filter(x => x.clave !== c); }; })()""")
    a.js("window.__grabaciones = [{ id: 'g1', titulo: 'Partido', canal: 'La 1', ini: Date.now() - 9e6, fin: Date.now() - 5e6, estado: 'lista', bytes: 2e9, archivo: '/m/g1.ts' }]")
    a.ir("#/s/Guardado", 0.6)
    t = a.js("document.querySelector('.guardado').innerText")
    R.comprobar("grabaciones y descargas juntas", all(x in t for x in ["Partido", "2,0 GB", "Ya no está", "40 %"]), t)
    fila = lambda t: a.js(f"[...document.querySelectorAll('.guardada')].find(b => b.innerText.includes('{t}')).click()")
    fila("Partido"); a.esperar(0.3)
    R.comprobar("se ve una grabación", a.js("window.__reproducido.urls[0]") == "/m/g1.ts")
    a.js("alSalirDelReproductor(rep.datos.clave, 0, 0, false, {})"); a.esperar(0.3)
    fila("Ya no está"); a.esperar(0.3)
    R.comprobar("y una descarga, aunque ya no esté en la lista", "Ya no" in a.js("window.__reproducido.urls[0]"), a.js("window.__reproducido.urls"))
    a.js("document.querySelector('[data-que=grabaciones]').click()"); a.esperar(0.3)
    R.comprobar("se puede ver solo una cosa", a.js("[...document.querySelectorAll('.guardada')].map(b => b.dataset.clave).join()") == "g1")
    a.js("document.querySelector('[data-que=\"\"]').click()"); a.esperar(0.3)
    a.js("document.querySelector('[data-mas=y]').click()"); a.esperar(0.4); a.js("[...document.querySelectorAll('.dlg-opcion')].find(b => b.innerText.includes('Cancelar')).click()"); a.esperar(0.6)
    a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(1.2)
    R.comprobar("cancelar una descarga la quita", "Bajándose" not in a.js("document.querySelector('.guardado').innerText"))
    R.sin_errores(a, "guía y guardado"); a.cerrar()


@prueba
def orden_e_idioma(nav, srv):
    print("Más formas de ordenar y castellano / latino")
    a = preparado(nav); a.js(GUIA_FALSA)
    nombres = lambda: a.js("[...document.querySelectorAll('#rejilla .tarjeta .titulo')].map(x => x.textContent)")
    a.ir("#/s/TV", 0.6)
    ordenes = abrir_filtro(a, "orden"); a.js("cerrarDialogo()"); a.esperar(0.3)
    R.comprobar("TV se ordena de muchas maneras", len(ordenes) >= 8, ordenes)
    a.js("Perfil.alternarFav(Catalogo.items.find(i => i.n === 'Clan').c)")
    elegir = lambda v: filtrar(a, "orden", a.js(f"ORDENES_DIRECTO.find(o => o[0] === '{v}')[1]"))
    elegir("favoritos"); R.comprobar("favoritos primero", nombres()[0] == "Clan", nombres())
    elegir("calidad"); R.comprobar("mejor calidad primero", nombres()[0] == "La 1 HD", nombres())
    elegir("az"); az = nombres(); elegir("za"); R.comprobar("Z–A es A–Z del revés", nombres() == az[::-1], nombres())
    a.js("Perfil.visto(Catalogo.items.find(i => i.n === 'Cuatro').c)"); elegir("vistos"); R.comprobar("vistos hace poco", nombres()[0] == "Cuatro", nombres())
    a.js("localStorage.removeItem('orden:TV')")
    idi = a.js("['SRS-ESP', 'SRS-LAT', 'CIMA Latino', '[ES] CINE', 'SERIES LATINO', 'NETFLIX', 'Platino', 'Españolas'].map(idiomaDe)")
    R.comprobar("reconoce el idioma del grupo", idi == ["Castellano", "Latino", "Latino", "Castellano", "Latino", "", "", ""], idi)
    lista = "#EXTM3U\\n" + "".join(f'#EXTINF:-1 group-title="{g}",{n} S01E0{k}\\nhttp://srv/series/u/p/{i}{k}.mkv\\n' for i, (g, n) in enumerate([("SRS-ESP", "Dark"), ("SRS-LAT", "Dark"), ("SRS-LAT", "Solo Latina")]) for k in (1, 2))
    r = a.js("(async () => { const p = await Lista.procesar(new Blob(['%s']).stream()); return [p.items.map(i => i[0]), Object.values(p.eps).map(e => e.length)]; })()" % lista)
    R.comprobar("la misma serie en los dos idiomas: dos fichas, sin capítulos repetidos", sorted(r[0]) == ["ser:Dark", "ser:Dark|Latino", "ser:Solo Latina"] and r[1] == [2, 2, 2], r)
    a.js("Catalogo.items.filter(i => i.t === 'Series').forEach((i, k) => { i.g = k ? 'SRS-ESP' : 'SRS-LAT'; i.cat = 'Series'; i.idi = undefined; })")
    a.ir("#/s/Series", 0.6)
    total = len(nombres())
    filtrar(a, "idioma", "Latino")
    R.comprobar("en Series se filtra por latino", len(nombres()) == 1 and total > 1, nombres())
    a.js("Catalogo.items.filter(i => i.t === 'Series').forEach(i => { i.g = 'SRS-ESP'; i.idi = undefined; })")
    a.ir("#/inicio", 0.4); a.ir("#/s/Series", 0.6)
    R.comprobar("si todas son del mismo idioma, no se ofrece elegirlo", not a.js("!!document.querySelector('[data-f=idioma]')") and len(nombres()) == total, nombres())
    R.sin_errores(a, "orden e idioma"); a.cerrar()


@prueba
def primera_vez(nav, srv):
    print("Ajustes sencillos, bienvenida y lista por QR en el ordenador")
    a = Aparato(nav, bienvenida=True); a.cargar_lista(); a.esperar(0.5); a.crear_perfil(); a.esperar(1.0)
    R.comprobar("la primera vez sale la bienvenida", a.js("!!document.querySelector('.bienvenida')"))
    R.comprobar("recién instalada, deportes y conexión arrancan sin tener que reabrirla", a.js("enMarcha && window.__apiLlamadas > 0"))
    n = a.js("Bienvenida.pasos().length")
    for _ in range(n - 1): a.js("document.querySelector('.bienvenida [data-sigue]').click()"); a.esperar(0.1)
    R.comprobar("se recorre entera", a.js("document.querySelector('.bienvenida [data-sigue]').textContent") == "Empezar")
    a.js("document.querySelector('.bienvenida [data-sigue]').click()"); a.esperar(0.5)
    a.ir("#/ajustes"); a.ir("#/inicio", 1.2)
    R.comprobar("y no vuelve a salir sola", a.js("!document.querySelector('.bienvenida')"))
    a.ir("#/ajustes")
    filas = a.js("document.querySelectorAll('.aj-fila').length")
    R.comprobar("Ajustes: solo lo importante", filas <= 24 and a.js("!document.querySelector('[data-elegir=stats], [data-accion=fav], [data-accion=guia], [data-accion=borrar-perfil]')"), filas)
    a.js("document.querySelector('[data-accion=desarrollador]').click()"); a.esperar(0.3)
    R.comprobar("con las opciones de desarrollador sale lo técnico", a.js("['[data-elegir=stats]', '[data-accion=fav]', '[data-accion=guia]', '[data-accion=\"borrar-perfil\"]'].every(s => document.querySelector(s))"))
    a.js("document.querySelector('[data-accion=desarrollador]').click()"); a.esperar(0.3)
    R.comprobar("y se vuelve a esconder", a.js("document.querySelectorAll('.aj-fila').length") == filas)
    a.js("document.querySelector('[data-accion=bienvenida]').click()"); a.esperar(0.3)
    R.comprobar("la explicación se puede volver a ver", a.js("!!document.querySelector('.bienvenida')"))
    R.sin_errores(a, "primera vez"); a.cerrar()
    p = Aparato(nav, escritorio=True); p.esperar(0.6)
    R.comprobar("ordenador, primera vez: QR para mandar la lista desde el móvil", p.js("!!document.querySelector('#qr-lista svg')") and "192.168.1.20" in p.js("document.querySelector('#qr-direccion').textContent"))
    R.sin_errores(p, "lista en el ordenador"); p.cerrar()
    m = Aparato(nav)
    R.comprobar("en el móvil no hace falta", m.js("!document.querySelector('#qr-lista')")); m.cerrar()
    t = Aparato(nav, tele=True, bienvenida=True); t.cargar_lista(); t.esperar(0.5)
    if t.js("!!document.querySelector('.perfil[data-id]')"): t.pag.click(".perfil[data-id]"); t.esperar(1.6)
    else: t.crear_perfil(); t.esperar(1.0)
    R.comprobar("tele: la bienvenida, con el foco en «Siguiente»", t.js("document.activeElement?.dataset.sigue !== undefined"))
    t.pag.keyboard.press("Enter"); t.esperar(0.3); t.pag.keyboard.press("ArrowLeft"); t.pag.keyboard.press("Enter"); t.esperar(0.3)
    R.comprobar("y se maneja con el mando", t.js("!!document.querySelector('.bienvenida [data-saltar]')"))
    R.sin_errores(t, "bienvenida (tele)"); t.cerrar()


@prueba
def equipo(nav, srv):
    print("Ficha del equipo: todas sus competiciones juntas")
    a = preparado(nav)
    a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(0.8)
    a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' })"); a.ir("#/", 0.8)
    R.comprobar("tus equipos salen en Inicio", a.js("document.querySelector('.tj-equipo b')?.textContent") == "Barcelona")
    a.js("Deportes.partidos = []; localStorage.removeItem('dep-colores'); mostrarInicio()"); a.esperar(.8)
    R.comprobar("aunque hoy no juegue: su próximo partido y su color", "contra " in a.js("document.querySelector('.te-juega').innerText") and a.js("!!document.querySelector('.tj-equipo').style.getPropertyValue('--c')"), a.js("document.querySelector('.tj-equipo').outerHTML"))
    a.js("renovarDeportes()"); a.esperar(.8)
    a.js("document.querySelector('.te-ficha').click()"); a.esperar(1.0)
    t = a.js("document.querySelector('.ficha-equipo')?.innerText || ''")
    R.comprobar("clasificación de su liga, con él marcado", "40 pts" in t and a.js("document.querySelector('#eq-clasif .marcado').innerText").startswith("1"), t[:300])
    a.js("document.querySelectorAll('[data-tabla]')[1].click()"); a.esperar(0.2)
    R.comprobar("y si juega en otra, se elige cuál", "13 pts" in a.js("document.querySelector('#eq-clasif').innerText") and a.js("document.querySelectorAll('[data-tabla]').length") == 2)
    c = a.js("document.querySelector('.eq-cartel').innerText")
    p = a.js("[...document.querySelectorAll('.eq-partido')].map(b => b.dataset.p)")
    R.comprobar("el próximo partido en grande y los demás por fecha, de ambas", "Espanyol" in c and "Empieza en" in c and p == ["3002", "3003"], [c, p])
    R.comprobar("la cabecera de la tabla no es transparente (tapaba la primera fila)", a.js("getComputedStyle(document.querySelector('.fp-tabla th')).opacity") == "1")
    a.esperar(0.6)
    R.comprobar("estadio, con su foto (nada de mapas)", "Camp Nou" in a.js("document.querySelector('#eq-campo').textContent") and "campo.svg" in a.js("document.querySelector('.eq-fondo.foto')?.style.backgroundImage || ''"))
    R.comprobar("colores del equipo", a.js("(c => c[0] > c[1] * 4 && c[0] > c[2])(Color.rgb(document.querySelector('.ficha-equipo').style.getPropertyValue('--c1')))"))
    R.comprobar("la temporada, en casa y fuera", "9-0-1" in a.js("document.querySelector('#eq-temporada').innerText") and "8-1-0" in a.js("document.querySelector('#eq-temporada').innerText"), a.js("document.querySelector('#eq-temporada').innerText"))
    R.comprobar("goleadores de su liga, con los suyos marcados", a.js("document.querySelector('#eq-goleadores .suyo')?.innerText || ''").replace("\n", " ").startswith("1 Goleador Uno 15"), a.js("document.querySelector('#eq-goleadores').innerText"))
    R.comprobar("goleadores y asistentes", all(x in a.js("document.querySelector('#eq-destacados').innerText") for x in ["Delantero Uno", "12", "Medio Uno", "9"]))
    R.comprobar("los resultados no se enseñan sin pedirlos", "3 – 0" not in a.js("document.querySelector('.ficha-equipo').innerText"))
    a.js("document.querySelector('#eq-ver-res').click()"); a.esperar(0.2)
    R.comprobar("y al pedirlos, sí", "3 – 0" in a.js("document.querySelector('#eq-resultados').innerText"))
    a.js("document.querySelector('#eq-ver-plan').click()"); a.esperar(0.2)
    R.comprobar("plantilla por puestos", a.js("[...document.querySelectorAll('.eq-grupo h3')].map(h => h.textContent)") == ["Porteros", "Centrocampistas", "Delanteros"])
    a.js("document.querySelector('#eq-fav').click()"); a.esperar(0.2)
    R.comprobar("se quita de favoritos desde su ficha", not a.js("Deportes.esFavorito(529)"))
    a.pag.set_viewport_size({"width": 2560, "height": 1400}); a.ir("#/inicio"); a.ir("#/equipo/529", 1.6)
    r = a.js("(() => { const x = s => document.querySelector(s).getBoundingClientRect(); return [x('.eq-a'), x('.eq-b'), x('.eq-c'), x('.eq-cabecera')].map(k => [Math.round(k.left), Math.round(k.right)]); })()")
    R.comprobar("pantalla muy ancha: tres columnas que la llenan", r[0][1] < r[1][0] and r[1][1] < r[2][0] and r[2][1] > 2450 and r[3][1] > 2450, r)
    R.comprobar("con sitio, la plantilla sale a la vista", a.js("document.querySelectorAll('.eq-grupo').length") == 3)
    a.pag.set_viewport_size({"width": 390, "height": 844})
    a.ir("#/partido/1001", 1.0)
    R.comprobar("en el móvil nada se sale por la derecha", a.js("Math.max(...[...document.querySelectorAll('.fp-bloque')].map(b => b.getBoundingClientRect().right))") <= 390)
    R.comprobar("en el partido, los goleadores de cada equipo", "Delantero Uno" in a.js("document.querySelector('#fp-mejores').innerText"))
    R.comprobar("en el partido, cómo van en sus otras competiciones", "Champions League: 5.º, 13 pts" in a.js("document.querySelector('#fp-otras').textContent"))
    a.js("document.querySelector('.fp-equipo').click()"); a.esperar(0.8)
    R.comprobar("el escudo abre la ficha del equipo", a.js("location.hash") == "#/equipo/529" and a.js("!!document.querySelector('.ficha-equipo')"))
    # NBA y WNBA repiten números para equipos distintos
    a.js("Deportes.alternarFavorito({ id: 9, n: 'Warriors', dep: 'basketball' })")
    R.comprobar("el 9 de la NBA no es el 9 de la WNBA", a.js("Deportes.esFavorito(9, familiaDe('nba'))") and not a.js("Deportes.esFavorito(9, familiaDe('wnba'))"))
    a.js("localStorage.setItem('dep:dia:esp.1:2026-01-01', JSON.stringify({ t: 1, datos: [] })); Deportes.limpiar()")
    R.comprobar("los datos de deportes viejos se borran (y los de hoy no)", a.js("!localStorage.getItem('dep:dia:esp.1:2026-01-01') && Object.keys(localStorage).some(k => k.startsWith('dep:dia:'))"))
    a.ir("#/equipo/99999", 0.8)
    R.comprobar("un equipo que no está: se explica", "No sigues su competición" in a.js("$('#contenido').textContent") and a.js("!!$('#contenido [data-va]')"))
    R.sin_errores(a, "equipo"); a.cerrar()
    t = preparado(nav, tele=True); t.js(GUIA_FALSA); t.js("renovarDeportes()"); t.esperar(0.8)
    for ruta in ["#/partido/1001", "#/equipo/529"]:
        t.ir(ruta, 1.2)
        for _ in range(14): t.pag.keyboard.press("ArrowDown"); t.esperar(0.06)
        t.esperar(0.5)
        R.comprobar("tele: con el mando se llega hasta abajo en " + ruta, t.js("innerHeight + scrollY >= document.documentElement.scrollHeight - 80"), t.js("[scrollY, innerHeight, document.documentElement.scrollHeight]"))
    R.sin_errores(t, "equipo (tele)"); t.cerrar()


@prueba
def conexion_rapida(nav, srv):
    print("Conexión: lo que tarda en verse un cambio")
    a = preparado(nav, nombre="Móvil A")
    linea = lambda: a.js("document.querySelector('#estado-cuenta')?.textContent || ''")
    tele = lambda que: a.js("fetch('http://127.0.0.1:8738/viendo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aparato: 'Tele salón', que: '%s' }) }).then(() => 1)" % que)
    a.js("window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor.olvidar(); Conexion.ultimoMio = 0"); a.js("Conexion.refrescar()"); a.esperar(0.3)
    tele("DAZN 1"); a.js("Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("la tele abre un canal: sale ya, aunque el proveedor aún diga 0", "En uso: Tele salón · DAZN 1" in linea(), linea())
    a.js("Conexion.ceroDesde = Conexion.casaDesde = Date.now() - 90000; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("si el proveedor sigue en 0 más de un minuto, manda él", "Conexión libre" in linea(), linea())
    a.js("window.__proveedor.enUso = 1; Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("mientras algo cambia se mide más a menudo", a.js("Conexion.movido()") is True)
    tele(""); a.js("Conexion.refrescar()"); a.esperar(0.3)
    R.comprobar("la tele cierra: libre ya, aunque el proveedor aún diga 1", "Conexión libre" in linea(), linea())
    # El proveedor ya la soltó (dijo 0 después de cerrar): un uso nuevo es de otro, sin esperar los 5 minutos
    tele("")
    a.js("Conexion.ultimoMio = Date.now() - 60000; Conexion.soltadoHace = null; Conexion.soltadoEn = 0; Conexion.ultimoCero = Date.now() - 30000")
    R.comprobar("si ya dijo 0 después de cerrar, lo mío ya no cuenta", a.js("Conexion.sinSoltar(Conexion.ultimoMio)") is False)
    a.js("Conexion.ultimoCero = Date.now() - 55000")
    R.comprobar("un 0 justo al cerrar no vale (aún no se ha enterado)", a.js("Conexion.sinSoltar(Conexion.ultimoMio)") is True)
    R.sin_errores(a, "conexión rápida"); a.cerrar()


@prueba
def ordenador(nav, srv):
    print("Ordenador: flechas, Escape, ratón y ventanitas")
    a = preparado(nav)
    a.pag.set_viewport_size({"width": 1366, "height": 820})
    a.ir("#/s/Películas", 0.8)
    a.pag.keyboard.press("ArrowDown"); a.pag.keyboard.press("ArrowRight"); a.esperar(0.2)
    R.comprobar("las flechas mueven la selección sin cambiar a la pantalla de tele",
                a.js("document.documentElement.classList.contains('teclado') && !document.documentElement.classList.contains('tele') && !!document.activeElement.closest('#contenido')"))
    a.pag.mouse.move(400, 400); a.pag.mouse.move(500, 500); a.pag.mouse.move(600, 500); a.esperar(0.2)
    R.comprobar("al mover el ratón se quita el marco de selección", not a.js("document.documentElement.classList.contains('teclado')"))
    a.js("menuDestino()"); a.esperar(0.4)
    R.comprobar("«¿Dónde lo quieres ver?» es una ventanita como las demás", a.js("!!document.querySelector('.dialogo.menu-destino [data-ip=\"\"]')"))
    a.pag.keyboard.press("Escape"); a.esperar(0.5)
    R.comprobar("Escape la cierra y no cambia de pantalla", not a.js("!!document.querySelector('.dialogo')") and "#/s/" in a.js("location.hash"))
    a.ir("#/ajustes", 0.6); a.pag.keyboard.press("Escape"); a.esperar(0.6)
    R.comprobar("Escape vuelve a la pantalla anterior", "#/s/" in a.js("location.hash"), a.js("location.hash"))
    a.pag.keyboard.press("/"); a.esperar(0.6); a.pag.keyboard.type("peli 1"); a.esperar(0.6)
    R.comprobar("con «/» se busca en todo", a.js("location.hash") == "#/buscar" and a.js("estado.q") == "peli 1", [a.js("location.hash"), a.js("estado.q")])
    a.pag.keyboard.press("Escape"); a.esperar(0.6)
    R.comprobar("Escape en el buscador borra lo escrito", a.js("$('#q').value") == "" and a.js("estado.q") == "")
    R.sin_errores(a, "ordenador")
    a.cerrar()


@prueba
def navegador(nav, srv):
    print("En un navegador sin la app (base de la tele LG)")
    a = Aparato(nav, sin_app=True)
    R.comprobar("pide la lista", a.js("!!document.querySelector('#url-lista')"))
    a.pag.set_input_files("#archivo-lista", __import__("arnes").DATOS + "/lista.m3u"); a.esperar(2.0)
    a.crear_perfil()
    R.comprobar("llega a Inicio", a.js("location.hash") == "#/inicio")
    a.js("void reproducir(Catalogo.items.find(i => i.t === 'Películas').c, 0)"); a.esperar(1.0)
    R.comprobar("abre el reproductor web", a.js("reproductorAbierto()"))
    a.js("history.back()"); a.esperar(0.8)
    R.comprobar("Atrás lo cierra", not a.js("reproductorAbierto()"))
    R.sin_errores(a, "navegador")
    a.cerrar()


# --------------------------------------------------------------------- 3.20
TDT_JSON = {"countries": [{"name": "Spain", "ambits": [
    {"name": "Generalistas", "channels": [
        {"name": "La 1", "web": "https://www.rtve.es/play", "logo": "", "options": [{"format": "m3u8", "url": "https://falso/la1-mal.m3u8"}, {"format": "m3u8", "url": "https://falso/la1.m3u8"}]},
        {"name": "Trece", "web": "https://www.trecetv.es", "options": [{"format": "m3u8", "url": "https://falso/trece.m3u8"}]},
        {"name": "Ten", "web": "https://www.tentv.es", "options": [{"format": "youtube", "url": "https://www.youtube.com/watch?v=abc"}]},
        {"name": "Canal Roto", "options": [{"format": "m3u8", "url": "https://falso/roto-mal.m3u8"}]}]},
    {"name": "Castilla y León", "channels": [{"name": "La 8 Burgos", "options": [{"format": "m3u8", "url": "https://falso/la8.m3u8"}]}]},
    {"name": "Galicia", "channels": [{"name": "TVG", "options": [{"format": "m3u8", "url": "https://falso/tvg.m3u8"}]}]},
    {"name": "Religiosos", "channels": [{"name": "Otro", "options": [{"format": "m3u8", "url": "https://falso/o.m3u8"}]}]}]}]}
MUNDO = """#EXTM3U
#EXTINF:-1 tvg-name="Canal 7" tvg-logo="https://i/x.png" group-title="Argentina",Canal 7 Ⓖ
https://falso/canal7.m3u8
#EXTINF:-1 group-title="Argentina",Canal Tubo
https://www.youtube.com/c/tubo/live
#EXTINF:-1 group-title="Italy",Rai 1
https://falso/rai1.m3u8
"""
ARCHIVE = {"response": {"numFound": 3, "docs": [
    {"identifier": "Prueba_1920", "title": "Charlie Chaplin's \"La prueba\"", "year": 1920},
    {"identifier": "Malo_Sexy", "title": "Erotic movie", "year": 1925},
    {"identifier": "../raro", "title": "Raro", "year": 1925}]}}
METADATOS = {"metadata": {"title": "La prueba", "year": "1920", "description": "<p>Una sinopsis</p>"}, "files": [
    {"name": "virus.exe", "size": "9000000"}, {"name": "peli.ogv", "size": "9000000", "height": "240"},
    {"name": "peli grande.mp4", "size": "500000000", "height": "720"}, {"name": "peli.es.srt", "size": "3000"}]}
VERSION = {"tag_name": "v9.1", "body": "# Novedades\n\n## 9.1 — Mucho\n\n- **Uno** nuevo\n- Dos\n\n## 9.0\n\n- Viejo", "assets": [
    {"name": "TVSP-9.1-android.apk", "size": 10485760, "digest": "sha256:" + "a" * 64, "browser_download_url": "https://github.com/ivannrd12/tv-series-peliculas/releases/download/v9.1/TVSP-9.1-android.apk"},
    {"name": "TVSP-9.1.0-win-x64.exe", "size": 1, "digest": "sha256:" + "b" * 64, "browser_download_url": "https://github.com/x.exe"},
    {"name": "TVSP-9.1.0-linux-amd64.deb", "size": 1, "digest": None, "browser_download_url": "https://github.com/x.deb"}]}


def red_320(a, version="3.20"):
    """Internet de mentira para lo de la 3.20 (canales, cine y versiones) y lo que la app nativa sabe hacer nuevo."""
    a.pag.evaluate(r"""([tdt, mundo, arch, meta, ver, v]) => {
      window.__pedidas = []; const antes = pedirSinNavegador;
      window.pedirSinNavegador = async (u, c) => { __pedidas.push(u);
        if (u.includes('tv.json')) return JSON.stringify(tdt);
        if (u.includes('Free-TV')) return mundo;
        if (u.includes('advancedsearch')) return JSON.stringify(arch);
        if (u.includes('archive.org/metadata')) return JSON.stringify(meta);
        if (u.includes('api.github.com')) return JSON.stringify(ver);
        if (u.startsWith('https://falso/')) { if (u.includes('mal')) throw new Error('HTTP 404'); return '#EXTM3U\n'; }
        return antes(u, c); };
      window.pedirSinNavegador.esperando = antes.esperando;
      window.__cuentas = {}; Nativo.guardarCuentaDe = (id, u, p) => { __cuentas[id] = { u, p }; return true; };
      const completar = Nativo.completar; Nativo.completar = t => completar(t).replace(/\{([UP]):(\w+)\}/g, (x, k, id) => __cuentas[id] ? __cuentas[id][k.toLowerCase()] : x);
      Nativo.tipoInstalacion = () => 'android'; Nativo.version = () => v; Nativo.actualizar = j => { window.__actualiza = JSON.parse(j); };
    }""", [TDT_JSON, MUNDO, ARCHIVE, METADATOS, VERSION, version])


@prueba
def sin_lista(nav, srv):
    print("Empezar sin lista: canales oficiales en abierto")
    for tele in (False, True):
        a = Aparato(nav, tele=tele); red_320(a)
        q = "tele" if tele else "móvil"
        a.js("Gratis.opciones = { paises: ['Spain', 'Argentina'], zona: 'Castilla y León' }")
        a.pag.click("#sin-lista"); a.esperar(1.5)
        a.crear_perfil() if a.js("!document.querySelector('.perfil[data-id]')") else a.pag.click(".perfil[data-id]"); a.esperar(1.5)
        R.comprobar(f"{q}: llega a Inicio sin lista", a.js("location.hash") == "#/inicio" and a.js("!Catalogo.principal"))
        n = a.js("Catalogo.items.map(i => i.n)")
        R.comprobar("nacionales, su zona y el otro país; nada de Galicia ni religiosos", sorted(n) == sorted(["La 1", "Trece", "Ten", "Canal Roto", "La 8 Burgos", "Canal 7", "Canal Tubo"]), n)
        R.comprobar("la dirección que no va se cambia por la que sí", a.js("Catalogo.items.find(i => i.n === 'La 1').u") == "https://falso/la1.m3u8")
        a.ir("#/s/TV", 1)
        t = a.js("[...document.querySelectorAll('#rejilla .titulo')].map(x => x.textContent)")
        R.comprobar("los que no funcionan se esconden", "Canal Roto" not in t and "La 1" in t, t)
        a.js("void reproducir(Catalogo.items.find(i => i.n === 'La 1').c)"); a.esperar(.5)
        r = a.js("window.__reproducido")
        R.comprobar("se ve sin gastar ninguna cuenta", r["gratis"] and r["urls"][0] == "https://falso/la1.m3u8" and not a.js("Conexion.viendoAqui"), r)
        a.js("window.__fuera = ''; abrirFuera = u => { __fuera = u; }; void reproducir(Catalogo.items.find(i => i.n === 'Ten').c)"); a.esperar(.3)
        R.comprobar("el que solo emite en YouTube se abre en YouTube", "youtube.com" in a.js("__fuera"))
        a.js("location.reload()"); a.esperar(1.5)
        R.comprobar("al volver a abrir la app siguen ahí", a.js("Catalogo.items.length") == 7)
        a.ir("#/ajustes"); a.ir("#/s/Guía"); a.ir("#/s/Deportes"); a.ir("#/cine"); a.ir("#/s/Favoritos")
        R.sin_errores(a, "sin lista " + q); a.cerrar(); srv.reiniciar_caja()


@prueba
def varias_listas(nav, srv):
    print("Varias listas a la vez, cada una con su cuenta")
    a = preparado(nav); red_320(a)
    antes = a.js("Catalogo.items.length")
    a.js(r"""window.__m3u = '#EXTM3U\n#EXTINF:-1 group-title="TDT",La 1\nhttp://otro:80/live/pepe/clave9/1.ts\n#EXTINF:-1 group-title="Cine",Peli X (2001)\nhttp://otro:80/movie/pepe/clave9/2.mkv\n#EXTINF:-1 group-title="Series",Mia S01 E01\nhttp://otro:80/series/pepe/clave9/3.mkv';
      Lista.leerDeUrl = async () => Lista.procesar(new Response(__m3u).body); void 0""")
    a.ir("#/fuentes"); a.pag.click("[data-anadir=url]"); a.esperar(.4)
    a.pag.fill("#fu-nombre", "Pueblo"); a.pag.fill("#fu-url", "http://otro:80/get.php?username=pepe&password=clave9&type=m3u"); a.pag.click(".dialogo [data-si]"); a.esperar(1.2)
    R.comprobar("se junta con la de siempre", a.js("Catalogo.items.length") == antes + 3, a.js("Catalogo.items.length"))
    todo = a.js("Promise.all([BD.leer('paquete:' + Fuentes.lista[0].id)]).then(x => JSON.stringify(x) + localStorage.getItem('fuentes'))")
    R.comprobar("su usuario y su contraseña no se quedan a la vista", "clave9" not in todo and "pepe" not in todo and "{P:" in todo)
    R.comprobar("y la cuenta de la principal no se toca", a.js("Object.values(__cuentas)[0].p") == "clave9" and a.js("(window.__cuenta || {}).p") != "clave9")
    c = a.js("Catalogo.items.find(i => i.fu && i.n === 'La 1').c")
    a.js(f"void reproducir({json.dumps(c)})"); a.esperar(.4)
    R.comprobar("al ver algo de la otra, no se cuenta como uso de la principal", not a.js("Conexion.viendoAqui") and "{P:" in a.js("__reproducido.urls[0]"))
    R.comprobar("al salir hacia el reproductor se pone la suya", "clave9" in a.js("Nativo.completar(__reproducido.urls[0])"))
    R.comprobar("sus series tienen capítulos", a.js("Catalogo.items.find(i => i.n === 'Mia').eps.length") == 1)
    a.js(f"Perfil.alternarFav({json.dumps(c)})")
    a.ir("#/fuentes"); a.pag.click("[data-alternar]"); a.esperar(.6)
    R.comprobar("apagarla la esconde", a.js("Catalogo.items.length") == antes)
    a.pag.click("[data-alternar]"); a.esperar(.6)
    R.comprobar("y encenderla la devuelve, con sus favoritos", a.js("Catalogo.items.length") == antes + 3 and a.js(f"Perfil.esFav({json.dumps(c)})"))
    a.pag.click("[data-quitar]"); a.esperar(.3); a.pag.click(".dialogo [data-si]"); a.esperar(.8)
    R.comprobar("quitarla la borra", a.js("Catalogo.items.length") == antes and a.js("Fuentes.lista.length") == 0)
    a.js("Gratis.opciones = { paises: ['Spain'], zona: '' }; void 0"); a.js("Gratis.actualizar()"); a.esperar(.6)
    R.comprobar("canales gratis con lista: no se repite La 1", a.js("Catalogo.items.filter(i => canonCanal(i.n) === 'la1').length") == 1 and a.js("Catalogo.items.some(i => i.n === 'Trece')"))
    R.sin_errores(a, "varias listas"); a.cerrar()


@prueba
def sin_cine_gratis(nav, srv):
    print("Al venir de la 3.20: el «cine gratis» se quita solo y lo demás sigue")
    a = preparado(nav); red_320(a)
    a.js("""(async () => { Fuentes.lista = [{ id: 'cine', tipo: 'cine', nombre: 'Cine gratis', activa: true }]; Fuentes.guardar();
      await BD.guardar('paquete:cine', { items: [['mov:cine~La prueba', 'P', 'La prueba', '', '1920', 'Cine gratis', 'g', '', 1, '', 0, '']], eps: {} });
      Perfil.F['mov:cine~La prueba'] = [1, Date.now()]; Perfil.guardar(); })()"""); a.esperar(.4)
    a.pag.reload(); a.esperar(2)
    R.comprobar("ya no está ni su contenido ni su apartado", a.js("Fuentes.lista.length") == 0 and not a.js("Catalogo.items.some(i => i.fu === 'cine')") and a.js("typeof CineGratis") == "undefined")
    a.ir("#/gratis", .8); R.comprobar("su dirección lleva a Inicio", a.js("!!document.querySelector('#contenido .fila')"))
    a.ir("#/s/Favoritos", .6); a.ir("#/mio", .6)
    R.sin_errores(a, "viniendo de la 3.20"); a.cerrar()


@prueba
def actualizar_app(nav, srv):
    print("Actualizar desde la app")
    a = preparado(nav); red_320(a)
    m = lambda x, y: a.js(f"Actualizar.mayor('{x}', '{y}')")
    R.comprobar("3.20 es más que 3.9 y que 3.19; 3.20.0 no es más que 3.20", m("3.20", "3.9") and m("v3.20", "3.19") and not m("3.20.0", "3.20") and m("4.0", "3.99"))
    a.js("avisarVersion()"); a.esperar(.8)
    t = a.js("document.querySelector('.dialogo')?.innerText || ''")
    R.comprobar("avisa con sus novedades (solo las de esa versión)", "9.1" in t and "Uno nuevo" in t and "Viejo" not in t, t)
    a.pag.click(".dialogo [data-si]"); a.esperar(.3); d = a.js("window.__actualiza")
    R.comprobar("descarga el archivo de este aparato, con su huella", d["url"].endswith("android.apk") and d["sha256"] == "a" * 64)
    a.js("alActualizar('bajando', '42')"); R.comprobar("enseña el progreso", "42" in a.pag.inner_text("#act-texto"))
    a.js("alActualizar('permiso', '')"); R.comprobar("explica el permiso de Android", "permiso" in a.pag.inner_text("#act-texto") and "sigue sola" in a.pag.inner_text(".dialogo"))
    a.js("alActualizar('error', 'Se ha cortado')"); R.comprobar("un fallo se dice y deja reintentar", "cortado" in a.pag.inner_text("#act-texto") and "Reintentar" in a.pag.inner_text(".dialogo"))
    a.js("cerrarDialogo()"); a.esperar(.4)
    R.comprobar("queda el aviso en Inicio", a.js("!!document.querySelector('[data-version]')"))
    a.js("avisarVersion()"); a.esperar(.5)
    R.comprobar("pero la ventanita no sale dos veces", not a.js("!!document.querySelector('.dialogo')"))
    R.comprobar("sin huella no se ofrece", a.pag.evaluate("v => Actualizar.leer(v, 'deb')", VERSION) is None)
    a.js("Nativo.version = () => '9.1'"); R.comprobar("con la última no se ofrece nada", a.js("Actualizar.nueva()") is None)
    a.js("Nativo.tipoInstalacion = () => ''"); R.comprobar("desde el código tampoco", not a.js("Actualizar.puede()"))
    R.sin_errores(a, "actualizar"); a.cerrar()


@prueba
def mis_videos_y_jellyfin(nav, srv):
    print("Tus vídeos y tu Jellyfin")
    a = preparado(nav); red_320(a)
    a.js("""Nativo.elegirCarpeta = () => setTimeout(() => alElegirCarpeta({ id: 'content://x', nombre: 'Pelis' }), 20);
      Nativo.videosDeCarpeta = id => setTimeout(() => alVideosDeCarpeta(id, [{ n: 'Mi.Peli.2019.1080p.mkv', r: '', u: 'content://1' }, { n: 'Rara S02E03.mkv', r: 'Series', u: 'content://2' },
        { n: '05 - Fin.mp4', r: 'Otra serie/Temporada 1', u: 'content://3' }, { n: 'Rara 2x01.mkv', r: 'Series', u: 'content://4' }]), 20)""")
    n = a.js("MisVideos.anadir()")
    x = a.js("Catalogo.items.filter(i => i.fu).map(i => [i.t, i.n, i.a, (i.eps || []).map(e => e.t)])")
    R.comprobar("la peli, con su año; los capítulos, en su serie y en orden", n == 4 and ["Películas", "Mi Peli", "2019", []] in x and ["Series", "Rara", "", ["S02 E01", "S02 E03"]] in x and ["Series", "Otra serie", "", ["S01 E05"]] in x, x)
    R.comprobar("direcciones de Jellyfin", a.js("['192.168.1.5', 'http://casa:9000/web/index.html', 'https://jf.es/', 'x y'].map(t => Jellyfin.direccion(t))")[:3] == ["http://192.168.1.5:8096", "http://casa:9000", "https://jf.es"])
    pide = []
    def jf(r):
        u = r.request.url; pide.append((r.request.method, u, r.request.headers.get("authorization", "")))
        c = ({"ProductName": "Jellyfin Server", "ServerName": "Casa"} if "/Public" in u else {"Code": "123456", "Secret": "sss"} if "Initiate" in u
             else {"Authenticated": sum("Connect?" in p[1] for p in pide) > 1} if "Connect?" in u else {"User": {"Id": "u1"}, "AccessToken": "tokensecreto"} if "AuthenticateWith" in u
             else {"Items": [{"Id": "m1", "Type": "Movie", "Name": "Peli JF", "ProductionYear": 2020, "ImageTags": {"Primary": "x"}, "MediaSources": [{"Id": "ms1", "Container": "mkv"}]}, {"Id": "s1", "Type": "Series", "Name": "Serie JF"}]} if "Movie" in u
             else {"Items": [{"Id": "e1", "SeriesId": "s1", "ParentIndexNumber": 1, "IndexNumber": 1, "Name": "El inicio", "MediaSources": [{"Id": "e1"}]}]})
        cab = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, authorization, content-type"}
        r.fulfill(status=200, headers=cab, content_type="application/json", body=json.dumps(c) if r.request.method != "OPTIONS" else "")
    a.ctx.route("http://192.168.1.9:8096/**", jf)
    a.ir("#/fuentes"); a.pag.click("[data-anadir=jellyfin]"); a.esperar(.3); a.pag.fill("#jf-url", "192.168.1.9"); a.pag.click(".dialogo [data-si]"); a.pag.wait_for_timeout(1200)       # (esperar así: si no, la red de mentira no contesta)
    R.comprobar("enseña el código", "123456" in a.pag.inner_text(".dialogo"), [a.pag.inner_text(".dialogo"), pide])
    a.pag.wait_for_timeout(8000)
    R.comprobar("al aceptarlo se añade solo", a.js("Catalogo.items.filter(i => i.cat === 'Casa').map(i => i.n)") == ["Peli JF", "Serie JF"], a.js("Fuentes.lista"))
    R.comprobar("el permiso no queda a la vista", "tokensecreto" not in a.js("BD.leer('paquete:' + Fuentes.lista.at(-1).id).then(x => JSON.stringify(x) + JSON.stringify(localStorage))"))
    a.ir("#/ficha/" + a.js("encodeURIComponent(Catalogo.items.find(i => i.n === 'Serie JF').c)"), 1)
    R.comprobar("los capítulos con su título", "El inicio" in a.pag.inner_text("#eps"))
    a.js("void reproducir(Catalogo.items.find(i => i.n === 'Peli JF').c)"); a.esperar(.3)
    R.comprobar("se ve directamente de tu servidor", a.js("Nativo.completar(__reproducido.urls[0])").startswith("http://192.168.1.9:8096/Videos/m1/stream.mkv?static=true") and "tokensecreto" in a.js("Nativo.completar(__reproducido.urls[0])"))
    R.sin_errores(a, "tus vídeos y Jellyfin"); a.cerrar()


@prueba
def interfaz_nueva(nav, srv):
    print("Menú de cinco, destacado y guía en móvil, tele y ordenador")
    for que in ("movil", "tele", "pc"):
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc")
        if que == "pc": a.pag.set_viewport_size({"width": 1366, "height": 820})
        a.js(GUIA_FALSA); a.js("Perfil.P[Catalogo.items.find(i => i.t === 'Películas').c] = [900, 6000, Date.now()]; Perfil.guardar()")
        zona = ".pestanas" if que == "movil" else ".lateral"
        R.comprobar(f"{que}: los mismos cinco apartados", a.js(f"[...document.querySelectorAll('{zona} [data-s]')].map(b => b.dataset.s)") == ["Inicio", "Directo", "Deportes", "Cine y series", "Buscar"] + ([] if que == "movil" else ["Lo mío"]))
        a.js("delete focoPorRuta['#/inicio']; document.activeElement?.blur()"); a.ir("#/inicio", 1)
        R.comprobar("el destacado sigue lo que dejaste a medias", "quedan 1 h 25 min" in a.pag.inner_text("#destacado").lower(), a.pag.inner_text("#destacado"))
        a.js("document.querySelector('#destacado [data-boton=\"0\"]').click()"); a.esperar(.4)
        R.comprobar("y su botón lo pone por donde iba", round(a.js("__reproducido.inicio")) == 900)
        a.js("document.querySelectorAll('#destacado [data-punto]')[1].click()"); a.esperar(.5)
        R.comprobar("se pasa a otro con los puntos", "directo" in a.pag.inner_text("#destacado .directo").lower())
        a.js(f"document.querySelector('{zona} [data-s=Directo]').click()"); a.esperar(.6)
        a.js("document.querySelector('[data-sub=\"Guía\"]').click()"); a.esperar(.6)
        R.comprobar("la Guía está dentro de Directo", a.js(f"document.querySelector('{zona} .activo').dataset.s") == "Directo" and a.js("!!document.querySelector('.guia2 ." + ("guia-tarjeta" if que == "movil" else "g-pista") + "')"))
        if que != "movil":
            r = a.js("[...document.querySelectorAll('.guia-fila')].slice(0, 6).every(f => { const b = [...f.querySelectorAll('.g-pista > *')], p = f.querySelector('.g-pista').getBoundingClientRect(); return b.every((x, i) => { const r = x.getBoundingClientRect(); return r.right <= p.right + 2 && (!i || r.left >= b[i-1].getBoundingClientRect().right - 1); }); })")
            R.comprobar("los programas no se pisan ni se salen", r)
            a.js("document.querySelector('[data-paso=\"1\"]').click()"); a.esperar(.5)
            R.comprobar("se avanza de hora", a.js("!!document.querySelector('.puesto [data-f=hora]')"))
        else:
            R.comprobar("caben 7 canales o más en la pantalla", (844 - 210) / (a.js("document.querySelector('.guia-fila').getBoundingClientRect().height") + 8) >= 7, a.js("document.querySelector('.guia-fila').getBoundingClientRect().height"))
        if que == "tele":
            a.js("sessionStorage.clear()"); a.ir("#/inicio", 1); a.js("document.querySelector('#contenido .tarjeta').focus()"); a.esperar(.2)
            antes = a.js("document.querySelector('#destacado').dataset.clave")
            for _ in range(3): a.pag.keyboard.press("ArrowRight"); a.esperar(.1)
            R.comprobar("al moverse deprisa el destacado no cambia", a.js("document.querySelector('#destacado').dataset.clave") == antes)
            a.esperar(1)
            R.comprobar("al pararse, enseña lo seleccionado", a.js("document.querySelector('#destacado').dataset.clave === document.activeElement.dataset.clave"))
            for _ in range(8):
                a.pag.keyboard.press("ArrowDown"); a.esperar(.12)
                tapado = a.js("(() => { const b = document.activeElement, r = b.getBoundingClientRect(), d = document.querySelector('.destacado').getBoundingClientRect(); return b.matches('.tarjeta') && (r.top < d.bottom - 6 || r.bottom > innerHeight + 2); })()")
                if tapado: break
            R.comprobar("lo seleccionado nunca queda tapado por el destacado", not tapado, a.js("document.activeElement.dataset.clave"))
            a.js("document.querySelector('.lateral .nav').focus()"); a.esperar(.2)
            R.comprobar("al entrar en el menú salen los nombres", a.js("document.querySelector('.lateral').getBoundingClientRect().width") > 200)
        ancho = a.js("[document.documentElement.scrollWidth, innerWidth]")
        R.comprobar("nada se sale por los lados", ancho[0] <= ancho[1], ancho)
        R.sin_errores(a, que); a.cerrar(); srv.reiniciar_caja()


@prueba
def repaso(nav, srv):
    print("Pantallas vacías, lo de esta noche, logos y favoritos por grupos")
    for tele in (False, True):
        a = preparado(nav, tele=tele); d = "tele" if tele else "móvil"
        a.js("Perfil.F = {}; Perfil.R = {}; Perfil.P = {}; Perfil.U = {}; Perfil.guardar()")
        for ruta, dice in (("#/s/Favoritos", "Aún no tienes favoritos"), ("#/s/Vistos", "Aún no has visto nada")):
            a.ir(ruta, .6); t = a.js("document.querySelector('.vacio')?.innerText || ''")
            R.comprobar(f"{d}: {ruta} vacío lo explica y ofrece qué hacer", dice in t and a.js("!!document.querySelector('.vacio [data-va]')"), t)
        if tele: R.comprobar("con el mando ya en su botón", a.js("document.activeElement?.matches('.vacio .boton')"), a.js("document.activeElement?.outerHTML.slice(0, 90)"))
        a.js("document.querySelector('.vacio [data-va]').click()"); a.esperar(.6)
        R.comprobar("y el botón lleva a los canales", a.js("decodeURIComponent(location.hash)") == "#/s/TV")
        a.js("[...['TV', 'Películas'].map(t => Catalogo.items.find(i => i.t === t))].forEach(i => Perfil.alternarFav(i.c))"); a.ir("#/s/Favoritos", .6)
        g = a.js("[...document.querySelectorAll('.grupos section')].map(s => [s.hidden, s.querySelector('h2').innerText, s.querySelectorAll('.tarjeta').length])")
        R.comprobar(f"{d}: favoritos, los canales y las pelis cada uno en su grupo", g == [[False, "Canales", 1], [False, "Películas y series", 1]], g)
        R.sin_errores(a, "vacíos"); a.cerrar()
    a = preparado(nav); a.js(GUIA_FALSA)
    # Esta noche: a las 15:00 de hoy, lo largo y con foto que empieza hacia las 22:00; uno por canal y sin repetir
    r = a.js("""(() => { const d = new Date(); d.setHours(15, 0, 0, 0); const n = new Date(d); n.setHours(22, 0, 0, 0); const base = Catalogo.epg.base, min = Math.round(n / 60000 - base / 60);
      const c = Catalogo.items.filter(i => i.t === 'TV').slice(0, 6); Catalogo.extra = {};
      c.forEach((i, k) => { Catalogo.epg.canales[i.c] = [[min - 60, min, 'Noticias'], [min, min + (k === 5 ? 10 : 100), 'Peli ' + (k === 4 ? 0 : k)], [min + 100, min + 160, 'Corto']];
        Catalogo.extra[i.c] = { [base + min * 60]: ['https://fotos.es/' + k + '.jpg', '', 'Cine'], [base + (min + 100) * 60]: ['', '', ''] }; });
      const l = estaNoche(16, d); const madrugada = new Date(d); madrugada.setHours(3); const tarde = new Date(d); tarde.setHours(23, 59);
      return [l.map(x => x.n), estaNoche(16, madrugada).length, estaNoche(16, tarde).length, l.length ? tarjeta(l[0]) : ''] })()""")
    R.comprobar("esta noche: una por canal, sin repetir ni programas cortos", r[0] == ["Peli 0", "Peli 1", "Peli 2", "Peli 3"], r[0])
    R.comprobar("de madrugada o ya acabándose la noche no sale", r[1] == 0 and r[2] == 0, r[1:3])
    R.comprobar("con su hora y su canal", ("22:00" in r[3] and "p-hora" in r[3]) or (__import__("time").localtime().tm_hour >= 22 and "En directo" in r[3]), r[3])
    # Logos: de un solo color que se pierde en su bloque → en blanco; con una letra dentro, se deja
    r = a.js("""(() => { const p = f => { const c = document.createElement('canvas'); c.width = c.height = 200; f(c.getContext('2d')); return Color.leer(c); };
      return [p(x => { x.fillStyle = '#e10000'; x.fillRect(20, 70, 160, 60); }), p(x => { x.fillStyle = '#ff4b98'; x.beginPath(); x.arc(100, 100, 90, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillRect(75, 50, 50, 100); }), p(x => { x.fillStyle = '#ffffff'; x.fillRect(20, 70, 160, 60); })]; })()""")
    R.comprobar("un logo rojo liso se pone en blanco; uno con letra dentro, no", r[0].endswith("*") and not r[1].endswith("*") and r[1] and r[2] == "", r)
    R.comprobar("canal sin logo ni programación: su nombre, una vez", a.js("(() => { const d = document.createElement('div'); d.className = 'canales'; d.innerHTML = tarjeta({ d: true, c: 'x', n: 'Mi canal' }); document.body.append(d); const v = [...d.querySelectorAll('.logo-c b, .c-pie')].filter(e => e.offsetParent).length; d.remove(); return v })()") == 1)
    # El capítulo siguiente: su nombre va al reproductor (tarjeta del final) y pedirlo antes de acabar lo pone
    r = a.js("""(async () => { const s = Catalogo.items.find(i => i.t === 'Series' && i.eps.length > 2), [e1, e2] = s.eps, S = () => window.__reproducido;
      e2.tit = 'La promesa'; await reproducir(e1.c, 0); const v = [S().clave === e1.c, S().sig, S().sub];
      Ajustes.valores.siguiente = false; alSalirDelReproductor(e1.c, 2800, 2820, true, {}); v.push(S().clave === e1.c);
      alSalirDelReproductor(e1.c, 900, 2820, false, { siguiente: true }); v.push(S().clave === e2.c, S().sub);
      Ajustes.valores.siguiente = true; rep.datos.siguiente = e1.c; alSalirDelReproductor(e2.c, 2800, 2820, true, {}); v.push(S().clave === e1.c); alSalirDelReproductor(e1.c, 0, 0, false, {});
      const u = s.eps.at(-1); await reproducir(u.c, 0); v.push(S().sig); alSalirDelReproductor(u.c, 0, 0, false, {}); return v })()""")
    R.comprobar("serie: el reproductor sabe cuál es el capítulo siguiente, con su nombre", r[0] and r[1].endswith(", La promesa") and r[1].startswith("T") and "," not in r[2], r)
    R.comprobar("con el automático quitado no se pone solo, pero si lo pides, sí", r[3] and r[4] and r[5].endswith("La promesa"), r)
    R.comprobar("con él puesto, sigue solo; y en el último no hay siguiente", r[6] and r[7] == "", r)
    R.sin_errores(a, "repaso"); a.cerrar()


@prueba
def buscar(nav, srv):
    print("Buscar: todo a la vez, por tipos, temas y el teclado de la tele")
    a = preparado(nav); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(.8)
    a.js("Catalogo.items.filter(i => i.t === 'Películas').forEach((i, k) => { i.gen = k < 30 ? [['Acción', 'Drama'][k % 2]] : []; }); FilasCine.version = null")
    a.js("document.querySelector('.pestanas [data-s=Buscar]').click()"); a.esperar(.6)
    R.comprobar("sin escribir, los temas", "Acción" in a.js("[...document.querySelectorAll('.tema')].map(b => b.innerText)"), a.js("document.querySelector('.b-res').innerText"))
    t = a.js("[...document.querySelectorAll('.b-res .fila-titulo')].map(e => e.firstChild.textContent)")
    R.comprobar("y debajo, algo que ver ya", "Ahora en directo" in t and a.js("document.querySelectorAll('.b-res .fila .tarjeta').length") > 3, t)
    a.js("[...document.querySelectorAll('.tema')].find(b => b.innerText === 'Acción').click()"); a.esperar(.6)
    R.comprobar("un tema lleva a su lista ya filtrada", "Películas" in a.js("decodeURIComponent(location.hash)") and a.js("estado.total") == 15, a.js("estado.total"))
    a.ir("#/buscar"); escribir(a, "barcelona")
    t = a.js("document.querySelector('.b-res').innerText")
    R.comprobar("un equipo: su ficha, su partido y sus programas", a.js("!!document.querySelector('#b-equipos .chip-equipo')") and a.js("!!document.querySelector('.b-res .partido')") and "En la programación" in t, t)
    R.comprobar("sin la marca de «DIRECTO» en los títulos", "Barcelona – Real Madrid" in t and "DIRECTO" not in t, t)
    filtrar(a, "tipo", "Programas")
    R.comprobar("y avisarme siempre de eso", "Avisarme siempre de «barcelona»" in a.js("document.querySelector('.b-res').innerText") and a.js("document.querySelectorAll('.resultado').length") == 2)
    a.js("document.querySelector('.resultado').click()"); a.esperar(.4)
    R.comprobar("tocar un programa que no ha empezado pregunta qué hacer", a.js("!!document.querySelector('.dlg-programa')")); a.js("cerrarDialogo()"); a.esperar(.4)
    escribir(a, "zzzzqq"); R.comprobar("si no hay nada, se dice", "Nada" in a.js("document.querySelector('.b-res').innerText"))
    a.js("alOirVoz('la 1')"); a.esperar(.6); R.comprobar("lo que se dice con la voz se busca", a.js("estado.q") == "la 1")
    a.ir("#/inicio"); a.js("alEscribirDesdeMando('pelicula 2')"); a.esperar(.8)
    R.comprobar("y lo que escribe el móvil como mando, desde cualquier pantalla", a.js("location.hash") == "#/buscar" and a.js("estado.q") == "pelicula 2")
    R.sin_errores(a, "buscar"); a.cerrar(); srv.reiniciar_caja()
    t = preparado(nav, tele=True); t.ir("#/buscar", .8)
    R.comprobar("tele: el foco empieza en el teclado", t.js("document.activeElement?.dataset.t") == "a", t.js("document.activeElement?.outerHTML.slice(0, 80)"))
    for k in ["p", "e", "l", "i"]: t.js(f"document.querySelector('[data-t=\"{k}\"]').focus()"); t.pag.keyboard.press("Enter")
    t.esperar(.7)
    R.comprobar("se escribe letra a letra y los resultados salen al lado", t.js("estado.q") == "peli" and t.js("document.querySelectorAll('.b-res .tarjeta').length") > 5 and t.js("document.activeElement?.dataset.t") == "i")
    for _ in range(8): t.pag.keyboard.press("ArrowRight"); t.esperar(.05)
    R.comprobar("con ▶ se pasa a los resultados", t.js("!!document.activeElement.closest('.b-res')"), t.js("document.activeElement?.className"))
    R.sin_errores(t, "buscar (tele)"); t.cerrar()


@prueba
def diseno(nav, srv):
    print("Telón: cartelera, imágenes al tamaño bueno, colores, ficha con capítulos en imagen y Lo mío")
    a = preparado(nav); a.js(GUIA_FALSA); a.esperar(.3)
    R.comprobar("el telón ya no está", not a.js("!!document.querySelector('#telon')"))
    u = "https://image.tmdb.org/t/p/"
    R.comprobar("las carátulas se piden grandes", a.js("Img.tmdb('" + u + "w300/x.jpg', 'w500')") == u + "w500/x.jpg" and a.js("Img.cartel('~x.jpg')").endswith("/x.jpg") and a.js("Img.cartel('http://otro/y.png')") == "http://otro/y.png")
    R.comprobar("color de un logo: se oscurece hasta que el blanco se lea", a.js("['#ffcc00', '#d50000', '#00ff00', '#0a0a50'].every(c => { const l = Color.luz(Color.bloque(c)); return l > .05 && l < .32; })"))
    R.comprobar("títulos de la guía, limpios", a.js("['DIRECTO Jornada 1: Betis - Sevilla · LaLiga', 'En estado puro T2026 E32', 'Los Serrano T3 E5'].map(tituloPrograma)") == ["Betis – Sevilla", "En estado puro", "Los Serrano T3 E5"])
    x = a.js("""Guia.extras('<sub-title lang="es">Cine, Comedia | 2021</sub-title><desc lang="es">[COLOR red]Una[/COLOR] historia de prueba.\\n· País: España</desc><icon src="https://www.movistarplus.es/recorte/n/dispficha/ABC"/>')""")
    R.comprobar("de cada programa, su foto, de qué va y qué es", x == ["m:ABC", "Una historia de prueba.", "Cine, Comedia, 2021"] or x[0] == "m:ABC" and x[1].startswith("Una historia") and "2021" in x[2], x)
    # Ficha: capítulos con foto y título (TMDB), reparto y parecidas
    a.js("""(() => { localStorage.setItem('tmdb', 'k'); const s = Catalogo.items.find(i => i.t === 'Series'); window.__s = s.c; Meta.datos.set(s.c, [77, '', '', '', '', '']);
      Tmdb.pedir = async u => u.includes('/season/') ? { episodes: [{ episode_number: 1, name: 'El regreso', overview: 'Vuelve.', still_path: '/s1.jpg', runtime: 50 }] }
        : { images: { logos: [{ file_path: '/logo.png', iso_639_1: 'es', vote_average: 5 }], backdrops: [{ file_path: '/f.jpg', iso_639_1: null }], posters: [{ file_path: '/p.jpg', iso_639_1: null }] }, credits: { cast: [{ name: 'Ana Actriz', character: 'Ella', profile_path: '/a.jpg' }], crew: [] }, recommendations: { results: [] } }; })()""")
    a.ir("#/ficha/" + a.js("encodeURIComponent(__s)"), 1.2)
    t = a.js("document.querySelector('.ficha').innerText")
    R.comprobar("ficha: capítulo con su título, duración y foto", "1. El regreso" in t and "50 min" in t and a.js("!!document.querySelector('.episodio img[src*=\"/s1.jpg\"]') || !!document.querySelector('.ep-foto.sin-imagen')"), t[:300])
    R.comprobar("y el reparto, que lleva a lo suyo", "Ana Actriz" in t and a.js("!!document.querySelector('#f-reparto [data-actor]')"))
    R.comprobar("el título dibujado se pide a TMDB (y si no carga, queda el escrito)", a.js("!!document.querySelector('.f-titulo h1')"))
    a.js("document.querySelector('[data-actor]').click()"); a.esperar(.6)
    R.comprobar("tocar un actor lo busca", a.js("estado.q") == "Ana Actriz")
    a.js("document.querySelector('#mio2').click()"); a.esperar(.6)
    R.comprobar("el avatar lleva a Lo mío", a.js("location.hash") == "#/mio" and all(x in a.js("document.querySelector('.accesos').innerText") for x in ["Avisos", "Mando", "Listas y contenido", "Ajustes"]))
    a.js("document.querySelector('#cambiar').click()"); a.esperar(.6)
    R.comprobar("y desde ahí se cambia de perfil", a.js("!!document.querySelector('.perfiles')"))
    R.sin_errores(a, "diseño"); a.cerrar()


@prueba
def mando_de_la_tele(nav, srv):
    print("Mando: se va y se vuelve por el mismo camino, el menú escondido y la conexión siempre en su sitio")
    a = preparado(nav, tele=True); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(.8)
    a.js("Perfil.P[Catalogo.items.find(i => i.t === 'Películas').c] = [900, 6000, Date.now()]; Perfil.guardar()")
    foco = lambda: a.js("(e => e.dataset.clave || e.id || e.innerText)(document.activeElement)")
    zona = lambda: a.js("(e => e.closest('.lateral') ? 'menu' : e.closest('.techo') ? 'techo' : e.closest('#destacado') ? 'cartel' : e.closest('#contenido') ? 'cuerpo' : 'nada')(document.activeElement)")
    TAPADO = """(() => { const e = document.activeElement, r = e.getBoundingClientRect(), p = document.elementFromPoint(Math.min(innerWidth - 2, Math.max(2, r.left + r.width / 2)), r.top + r.height / 2); return !(p && (p === e || e.contains(p) || p.contains(e))); })()"""
    def tecla(k): a.pag.keyboard.press(k); a.esperar(.08)
    for ruta in ("#/inicio", "#/s/Deportes", "#/cine", "#/s/Películas", "#/mio"):
        a.js("delete focoPorRuta[location.hash]"); a.ir(ruta, 1)
        if a.js("!document.activeElement.closest('#contenido')"): tecla("ArrowDown")
        ida, tapados = [], 0
        for _ in range(7):
            ida.append(foco()); tecla("ArrowDown"); a.esperar(.1); tapados += a.js(TAPADO)
            if foco() == ida[-1]: ida.pop(); break
        for _ in range(len(ida) + 3):
            if zona() == "techo": break
            tecla("ArrowUp"); a.esperar(.1); tapados += a.js(TAPADO)
        R.comprobar(f"{ruta}: se baja {len(ida)} veces y se vuelve arriba del todo, siempre a la vista", zona() == "techo" and len(ida) >= (1 if ruta == "#/mio" else 2) and not tapados, [zona(), ida, tapados])
    a.ir("#/inicio", 1)
    a.js("seleccionar(document.querySelectorAll('#contenido .fila .tarjeta')[1])"); primera = a.js("document.querySelectorAll('#contenido .fila .tarjeta')[0].dataset.clave"); tecla("ArrowLeft")
    R.comprobar("◀ va a la tarjeta de al lado, no al menú", foco() == primera, foco())
    ESCONDIDO = "(l => getComputedStyle(l).opacity === '0' && getComputedStyle(l).pointerEvents === 'none')(document.querySelector('.lateral'))"
    a.esperar(.3); R.comprobar("el menú está escondido", a.js(ESCONDIDO))
    tecla("ArrowLeft"); a.esperar(.4)
    R.comprobar("y desde la primera, ◀ lo abre", zona() == "menu" and a.js("document.querySelector('.lateral').getBoundingClientRect().left") >= 0, zona())
    tecla("ArrowRight"); a.esperar(.4)
    R.comprobar("▶ vuelve a donde estabas y se esconde otra vez", foco() == primera and a.js(ESCONDIDO), foco())
    a.js("window.scrollTo(0, 0); Destacado.mostrar(Destacado.lista[0], 0)"); a.esperar(.5); a.js("seleccionar([...document.querySelectorAll('#destacado [data-boton]')].at(-1))"); antes = a.js("document.querySelector('#destacado').dataset.clave"); tecla("ArrowRight"); a.esperar(.5)
    R.comprobar("la cartelera se pasa con ▶ desde su último botón", a.js("document.querySelector('#destacado').dataset.clave") != antes and zona() == "cartel")
    for _ in range(a.js("Destacado.lista.length") - 1): a.js("seleccionar([...document.querySelectorAll('#destacado [data-boton]')].at(-1))"); tecla("ArrowRight"); a.esperar(.3)
    R.comprobar("y de la última se vuelve a la primera", a.js("document.querySelector('#destacado').dataset.clave") == antes)
    # El menú, a la primera desde cualquier portada (también si se enseña otra cosa: lo elegido abajo)
    MENU = "(l => l.contains(document.activeElement) && l.classList.contains('abierto') && getComputedStyle(l).opacity === '1' && l.getBoundingClientRect().left >= 0)(document.querySelector('.lateral'))"
    fallos = []
    for prepara in ("Destacado.mostrar(Destacado.lista[0], 0)", "Destacado.pasar(1)", "document.querySelector('#destacado').dataset.clave = 'otra-cosa'"):
        a.js(f"{prepara}; void 0"); a.esperar(.3); a.js("seleccionar(document.querySelector('#destacado [data-boton]'))"); tecla("ArrowLeft"); a.esperar(.4)
        if not a.js(MENU): fallos.append(prepara)
        tecla("ArrowRight"); a.esperar(.3)
    R.comprobar("◀ desde la portada saca el menú a la primera, sea la que sea", not fallos, fallos)
    a.js("document.activeElement.blur()"); tecla("ArrowLeft"); a.esperar(.4)
    R.comprobar("y también si no había nada elegido", a.js(MENU))
    for seccion in ("Directo", "Deportes", "Cine y series", "Buscar", "Inicio", "Inicio"):
        if not a.js("document.querySelector('.lateral').contains(document.activeElement)"): a.js("Lateral.entrar()")
        a.js(f"seleccionar([...document.querySelectorAll('.lateral .nav')].find(b => b.innerText.trim() === '{seccion}'))"); tecla("Enter"); a.esperar(1)
        if a.js("(l => l.contains(document.activeElement) || l.classList.contains('abierto') || getComputedStyle(l).opacity !== '0')(document.querySelector('.lateral'))") or zona() == "nada": fallos.append(seccion)
        a.js("Lateral.entrar()"); a.esperar(.3)
        if not a.js(MENU): fallos.append(seccion + " (volver a sacarlo)")
    R.comprobar("al elegir una sección se esconde y se pasa a ella; y vuelve a salir", not fallos, fallos)
    R.comprobar("Atrás con el menú abierto solo lo cierra", a.js("alPulsarAtras()") is True and a.js("!document.querySelector('.lateral').contains(document.activeElement)") and a.js("alPulsarAtras()") is False)
    # Al volver a una pantalla (de una ficha o de ver algo) las flechas siguen respondiendo, también si la portada enseña lo mismo que está elegido
    mudas = []
    for ruta in ("#/inicio", "#/s/Deportes", "#/s/TV", "#/cine", "#/s/Películas", "#/mio"):
        a.ir(ruta, .9); a.js("(l => l.length && seleccionar(l[Math.min(1, l.length - 1)]))([...document.querySelectorAll('#contenido :is(.tarjeta, .partido)')])"); a.esperar(.9); era = foco()
        for como in ("a.ficha", "a.vídeo"):
            if como == "a.ficha": a.js("ir('#/ajustes')"); a.esperar(.5); a.js("history.back()"); a.esperar(.9)
            else: a.js("document.activeElement.blur(); alVolverALaApp && alVolverALaApp(); repintarSinMover(); void 0"); a.esperar(.9)
            if zona() == "nada": tecla("ArrowDown")
            if zona() == "nada" or (foco() != era and era): mudas.append([ruta, como, era, foco()])
        for _ in range(8):
            if zona() == "menu": break
            tecla("ArrowLeft"); a.esperar(.2)
        if not a.js(MENU): mudas.append([ruta, "sin menú", foco()])
        tecla("ArrowRight"); a.esperar(.3)
    R.comprobar("al volver a una pantalla, las flechas siguen vivas y en su sitio", not mudas, mudas)
    a.js("Ajustes.poner('menuOculto', false); Lateral.aplicar()"); a.esperar(.2)
    R.comprobar("en Ajustes se puede dejar fijo", a.js("document.querySelector('.lateral').getBoundingClientRect().right") > 60)
    R.sin_errores(a, "mando"); a.cerrar(); srv.reiniciar_caja()
    for que in ("movil", "tele", "pc"):
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc"); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(.6)
        if que == "pc": a.pag.set_viewport_size({"width": 1366, "height": 820})
        a.js("window.__pinta = () => { const e = document.querySelector('#estado-cuenta'); e.className = 'estado-cuenta libre'; e.hidden = false; e.innerHTML = '<i></i><span class=\"texto\" data-corto=\"Libre\">Conexión libre</span>'; }")
        sitios = []
        for ruta in ("#/inicio", "#/s/TV", "#/s/Guía", "#/s/Deportes", "#/cine", "#/s/Películas"):
            a.ir(ruta, .8); a.js("__pinta()"); a.esperar(.1)
            sitios.append(a.js("(r => [Math.round(r.right), Math.round(r.top + r.height / 2)])(document.querySelector('#estado-cuenta').getBoundingClientRect())"))
        R.comprobar(f"{que}: la conexión, en el mismo sitio en todas las secciones", len({tuple(s) for s in sitios}) == 1 and sitios[0][0] > 0, sitios)
        R.comprobar(f"{que}: " + ("en el móvil el menú sigue abajo" if que == "movil" else "menú escondido"), a.js("document.documentElement.classList.contains('menu-oculto')") == (que == "tele" or a.js("matchMedia('(hover: hover) and (pointer: fine)').matches") and que == "pc") if que != "movil" else a.js("document.querySelector('.pestanas').getBoundingClientRect().height") > 40)
        R.sin_errores(a, que); a.cerrar(); srv.reiniciar_caja()


@prueba
def mas_deportes(nav, srv):
    print("Escudos para todos los partidos, baloncesto español, tus equipos con campana y próximos días")
    a = preparado(nav); a.js(GUIA_FALSA)
    a.js("""(() => { const E = Catalogo.epg, dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes'), pon = (k, p) => { E.canales[dep[k].c] = p; };
      window.__nfl = E.base + 300 * 60; const dia = n => { const d = new Date(); d.setHours(20, 0, 0, 0); return Math.floor(d / 1000) + n * 86400; };
      window.__espn = { nfl: [[8801, __nfl, [34, 'Texans'], [21, 'Eagles']]], 'esp.1': [[8811, dia(2), [529, 'Barcelona'], [97, 'Osasuna']], [8812, dia(2) + 3600, [533, 'Villarreal'], [546, 'Getafe']]] };
      pon(1, [[0, 260, 'Algo'], [260, 380, 'DIRECTO Jornada 13: Unicaja - Baskonia T26/27 · Liga Endesa'], [380, 440, 'DIRECTO Carrera · Gran Premio de Abu Dabi']]);
      if (dep[2]) pon(2, [[0, 300, 'Nada'], [300, 480, 'DIRECTO Jornada 16: Philadelphia Eagles @ Houston Texans T26/27 · NFL']]);
      Catalogo.extra = { [dep[1].c]: { [E.base + 260 * 60]: ['', 'Partido de la Liga Endesa.', 'Deportes, Baloncesto'], [E.base + 380 * 60]: ['', '', 'Deportes, Fórmula 1'] } }; })()""")
    a.js("renovarDeportes()"); a.esperar(1)
    hay3 = a.js("Catalogo.items.filter(i => i.d && i.t === 'Deportes').length > 2")
    if hay3:
        R.comprobar("NFL: de serie no sale en los partidos de hoy (está en la agenda)", not a.js("partidosConDatos().some(p => p.m?.id === 8801)"))
        a.js("Deportes.alternarDeporte('futbol americano')"); a.esperar(.3)
    m = a.js("partidosConDatos().map(p => p.m && [p.m.local.n, p.m.visit.n, !!logoEquipo(p.m.local) && !!logoEquipo(p.m.visit), p.m.id])")
    if hay3:
        R.comprobar("al elegir el fútbol americano, sí, sin seguir la NFL: con sus escudos (los pone ESPN), y el local es el segundo de «A @ B»", ["Texans", "Eagles", True, 8801] in m, m)
        R.comprobar("pero no cuenta como competición tuya ni avisa", a.js("!Deportes.sigue('nfl') && !Deportes.partidos.some(p => p.id === 8801) && !Avisos.partidos().some(p => p.id === 8801)"))
        a.ir("#/partido/8801", .8); R.comprobar("y tiene su ficha", "Eagles" in a.js("document.querySelector('.ficha-partido')?.innerText || ''"))
    u = [x for x in m if x and x[0] == "Unicaja"]
    R.comprobar("Liga Endesa, sin su fuente: sacado de la guía, con su escudo de verdad", len(u) == 1 and u[0][1] == "Baskonia" and u[0][2] and a.js("logoEquipo(Clubes.de('Unicaja', 'baloncesto'))").startswith("https://thumb.wikimedia.org/"), m)
    a.ir(f"#/partido/{u[0][3]}", .8); t = a.js("document.querySelector('.ficha-partido')?.innerText || ''")
    R.comprobar("su ficha: la competición, el canal y de qué va, sin bloques vacíos", "Liga Endesa" in t and "Partido de la Liga Endesa." in t and "Alineaciones" not in t and a.js("!!document.querySelector('.fp-botones [data-ver]')"), t)
    a.ir("#/s/Deportes", 1.2)
    R.comprobar("ningún partido de equipos se queda sin escudos", a.js("!document.querySelector('.partido .sin-datos')"))
    R.comprobar("la carrera de motor, con los partidos y con su tarjeta", "Abu Dabi" in a.js("[...document.querySelectorAll('.prueba-hoy')].map(e => e.innerText).join()") and a.js("otrosDirectos().map(x => [x.que, x.t, x.sub])") == [["Motor", "Gran Premio de Abu Dabi", "Carrera"]], a.js("otrosDirectos()"))
    r = a.js("['Copa del mundo de esquí alpino M', 'Liga Endesa', 'Abierto de Escocia de snooker', 'Premier League', 'Copa del Rey Mapfre', 'ASOBAL', ''].map(t => deporteGuia(t))")
    R.comprobar("reconoce de qué deporte es cada competición", r == ["", "baloncesto", "", "futbol", "futbol", "balonmano", "otro"], r)
    r = a.js("['Leeds United', 'Real Ávila', 'Al Nasser', 'Unió Esportiva Santboiana', 'Teruel', 'AC'].map(siglas)")
    R.comprobar("siglas de un club que no está en ninguna parte", r == ["LEE", "AVI", "NAS", "UES", "TER", "AC"], r)
    r = a.js("['NFL', 'NBA', 'Premier League', 'LALIGA HYPERMOTION', 'LALIGA EA SPORTS', 'Liga Saudí', 'UEFA Conference League', 'Serie A Calcio', 'Liga Endesa', 'Copa del Rey de baloncesto', 'Liga francesa (F)'].map(t => ligaDeLaGuia(t))")
    R.comprobar("y qué competición es", r == ["nfl", "nba", "eng.1", "esp.2", "esp.1", "ksa.1", "uefa.europa.conf", "ita.1", "acb", "acb.copa", ""], r)
    # Los demás días, en la agenda (pruebas_agenda.py la mira a fondo)
    a.js("document.querySelector('[data-agenda]').click()"); a.esperar(1.2)
    R.comprobar("la agenda no mueve la pantalla", a.js("document.querySelector('#contenido').scrollTop") == 0, a.js("document.querySelector('#contenido').scrollTop"))
    a.js("document.querySelectorAll('.px-dias .chip')[2].click()"); a.esperar(.8)
    t = a.js("[...document.querySelectorAll('[data-px]')].map(b => b.innerText.replace(/\\s+/g, ' '))")
    R.comprobar("cada día, los suyos", len(t) == 2 and "Barcelona" in t[0] and "Villarreal" in t[1], t)
    a.js("document.querySelector('[data-px]').click()"); a.esperar(.8)
    R.comprobar("y su ficha se abre", a.js("location.hash") == "#/partido/8811" and not a.js("!!document.querySelector('.dialogo')") and "Osasuna" in a.js("document.querySelector('.ficha-partido')?.innerText || ''"))
    a.js("history.back()"); a.esperar(1); R.comprobar("y Atrás vuelve a Deportes", a.js("decodeURI(location.hash)") == "#/s/Deportes")
    # Tus equipos
    a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' }); Deportes.alternarFavorito(Clubes.lista().find(c => c.n === 'Unicaja'))"); a.ir("#/inicio", 1.2)
    t = a.js("[...document.querySelectorAll('.tj-equipo')].map(e => e.innerText.replace(/\\s+/g, ' '))")
    R.comprobar("cada equipo, con cuándo juega y contra quién", len(t) == 2 and any("Unicaja" in x and "contra Baskonia" in x for x in t) and any("Barcelona" in x and "contra " in x for x in t), t)
    a.js("Ajustes.poner('avisoPartido', false); Ajustes.poner('avisosGol', false); document.querySelector('[data-avisos=\"club:3\"]').click()"); a.esperar(.4)
    a.js("document.querySelector('[data-q=equipo]').click()"); a.esperar(.9)
    R.comprobar("su campana: se enciende ahí mismo, sin ir a Ajustes", a.js("Ajustes.valores.avisoPartido && document.querySelector('[data-q=equipo]').getAttribute('aria-checked') === 'true'"))
    R.comprobar("y avisa también de los de baloncesto", a.js("(window.__avisos || []).some(x => x.titulo.includes('Unicaja'))"), a.js("JSON.stringify(window.__avisos)"))
    a.js("document.querySelector('[data-listo]').click()"); a.esperar(.5)
    R.comprobar("la campana de la tarjeta queda encendida", a.js("document.querySelector('[data-avisos=\"club:3\"]').classList.contains('si')"))
    a.js("document.querySelector('[data-anadir-equipo]').click()"); a.esperar(.8); escribe = "(q => { q.value = 'joventut'; q.dispatchEvent(new Event('input')); })(document.querySelector('.buscar-equipo'))"; a.js(escribe); a.esperar(.2)
    R.comprobar("añadir otro, al lado, con los clubes de baloncesto", a.js("document.querySelectorAll('.equipo-fila').length") == 1, a.js("document.querySelector('.lista-equipos')?.innerText"))
    a.js("document.querySelector('.equipo-fila').click(); document.querySelector('.dialogo [data-no]').click()"); a.esperar(1)
    R.comprobar("y al cerrar ya está en la fila", "Joventut" in a.js("document.querySelector('.fila.equipos')?.innerText || ''"))
    a.ir("#/equipo/club:3", .8)
    R.comprobar("la ficha de un club: sus partidos de la guía", "Baskonia" in a.js("document.querySelector('.ficha-equipo')?.innerText || ''") and a.js("!!document.querySelector('#eq-avisar')"))
    R.comprobar("al vigilante de goles no se le pasan (no hay resultados)", a.js("(() => { let j = null; const v = Nativo.avisosGol; Nativo.avisosGol = x => { j = JSON.parse(x); }; Deportes.configurarAvisosGol(); Nativo.avisosGol = v; return !j || !j.favoritos.some(f => f.dep === 'club'); })()"))
    R.sin_errores(a, "más deportes"); a.cerrar(); srv.reiniciar_caja()


@prueba
def las_diez(nav, srv):
    print("Las diez de hoy: otras cada día y con notas que se puedan creer")
    a = preparado(nav)
    a.js("""(() => { const A = new Date().getFullYear(), p = Catalogo.items.filter(i => i.t === 'Películas');
      while (p.length < 90) { const k = p.length, i = { ...p[0], c: 'mov:extra' + k, n: 'Extra ' + k, b: 'extra ' + k }; Catalogo.items.push(i); Catalogo.porClave.set(i.c, i); p.push(i); }
      p.forEach((i, k) => { i.l = '/x' + k + '.jpg'; i.a = String(A - k % 5); i.r = k % 9 === 0 ? 9.8 : 6.9 + (k % 18) / 10; }); window.__p = p; localStorage.removeItem('tmdb'); window.claveTmdb0 = claveTmdb(); })()""")
    r = a.js("""(async () => { await Diez.cargar(); const d0 = Diez.dia(), dias = []; for (let k = 0; k < 4; k++) { Diez.dia = () => d0 + k; await Diez.preparar(); dias.push(Diez.items().map(i => i.c)); }
      const antes = Diez.items().map(i => i.c).join(); await Diez.preparar(); return { dias, igual: antes === Diez.items().map(i => i.c).join(), notas: dias.flat().map(c => Catalogo.porClave.get(c).r) }; })()""")
    R.comprobar("diez cada día, sin repetir las de los anteriores", all(len(set(d)) == 10 for d in r["dias"]) and len({c for d in r["dias"] for c in d}) == 40, r["dias"])
    R.comprobar("el mismo día no cambian", r["igual"])
    R.comprobar("nada de un 9,8 de cuatro votos", max(r["notas"]) <= 8.8 and min(r["notas"]) >= 6.8, [min(r["notas"]), max(r["notas"])])
    r = a.js("""(async () => { localStorage.setItem('tmdb', 'k'); __p.forEach((i, k) => Meta.datos.set(i.c, [5000 + k, '', '', 7, '', ''])); const d = Diez.dia(); Diez.dia = () => d + 20;
      Tmdb.pedir = async (u, p) => ({ results: u.startsWith('/trending') && p.page === 1 ? [[5003, 7.4, 900], [5007, 9.9, 3], [5011, 8, 5000], [1, 7, 900]].map(([id, vote_average, vote_count]) => ({ id, vote_average, vote_count, media_type: 'movie', title: 'x' }))
        : u === '/discover/movie' && p.page < 50 ? [5030, 5031, 5032].map(id => ({ id, vote_average: 7.9, vote_count: 8000, title: 'y' })) : [] });
      await Diez.preparar(); const c = Diez.items().map(i => i.c), k = n => __p[n].c; return [c.slice(0, 2).join() === [k(3), k(11)].join(), !c.slice(0, 5).includes(k(7)), [30, 31, 32].every(n => c.includes(k(n))), __p[3].r, c.length]; })()""")
    R.comprobar("con TMDB: primero lo más visto hoy de tu lista, y de las buenas de verdad", r[0] and r[1] and r[2] and r[4] == 10, r)
    R.comprobar("con su nota de verdad", r[3] == 7.4, r[3])
    a.ir("#/cine", 1); R.comprobar("salen en Cine y series, con su puesto", "Las diez de hoy" in a.js("document.querySelector('#contenido').innerText") and a.js("document.querySelectorAll('.diez .cartel').length") == 10)
    r = a.js("""(async () => { const d = Diez.dia(); Diez.dia = () => d + 30; Diez._intento = 0; let veces = 0; Tmdb.pedir = async () => { veces++; throw new Error('sin red'); };
      const uno = await Diez.preparar(), n = veces, otra = await Diez.preparar(); return [uno, Diez.items().length, otra, veces === n]; })()""")
    R.comprobar("sin TMDB a mano salen las de la lista, y no se insiste a cada momento (ni se repinta sin fin)", r == [True, 10, False, True], r)
    R.sin_errores(a, "las diez"); a.cerrar()


@prueba
def pelis_en_otro_servidor(nav, srv):
    print("Películas: la misma en los otros servidores de la cuenta, y no se esconden por un fallo del servidor")
    a = preparado(nav)
    a.js("""(() => { const p = Catalogo.items.find(i => i.t === 'Películas'), d = Catalogo.items.filter(i => i.d && i.u);
      d.forEach((i, k) => { i.u = (k % 5 ? 'http://uno.tv:8080' : 'http://dos.tv:8080') + '/{U}/{P}/' + (100 + k); });
      Catalogo.items.filter(i => !i.d && i.u).forEach((i, k) => { i.u = 'http://pelis.tv:8080/movie/{U}/{P}/' + k + '.mkv'; }); p.u = 'http://pelis.tv:8080/movie/{U}/{P}/77.mkv'; window.__p = p.c;
      Servidores.olvidar(); Servidores.buenos = {}; localStorage.removeItem('servidores_vod'); })()""")
    r = a.js("Servidores.para('http://pelis.tv:8080/movie/{U}/{P}/77.mkv')")
    R.comprobar("primero la suya; detrás, los demás servidores, del más usado al menos", r[:3] == [f"http://{h}.tv:8080/movie/{{U}}/{{P}}/77.mkv" for h in ("pelis", "uno", "dos")], r)
    R.comprobar("lo que no es de una cuenta (Jellyfin, un enlace suelto, otra lista), tal cual", a.js("['http://casa:8096/Videos/1/stream', 'http://x.tv/peli.mp4', 'http://x.tv/movie/{U:l1}/{P:l1}/3.mp4'].every(u => Servidores.para(u).join() === u)"))
    a.js("reproducirNativo(__p)"); a.esperar(.3)
    R.comprobar("al reproductor le llegan todas", a.js("window.__reproducido.urls.length") >= 3, a.js("window.__reproducido && window.__reproducido.urls"))
    a.js("alSalirDelReproductor(__p, 60, 6000, false, { bien: [__p], fallos: [], va: 1 })"); a.esperar(.3)
    R.comprobar("la que ha funcionado va la primera la próxima vez", a.js("Servidores.para(Catalogo.porClave.get(__p).u)[0]").startswith("http://uno.tv") and a.js("Servidores.para(Catalogo.porClave.get(__p).u)[1]").startswith("http://pelis.tv"))
    a.js("reproducirNativo(__p); for (let i = 0; i < 3; i++) alSalirDelReproductor(__p, 0, 0, false, { bien: [], fallos: [], va: -1 })")
    R.comprobar("si el servidor no contesta, el título no se da por caído", not a.js("Caidos.es(__p)"))
    a.js("for (let i = 0; i < 2; i++) alSalirDelReproductor(__p, 0, 0, false, { bien: [], fallos: [__p], va: -1 })")
    R.comprobar("y si ya no está, sí", a.js("Caidos.es(__p)"))
    a.js("window.__b = null; Nativo.descargar = j => { __b = JSON.parse(j); }; accionBajada({ clave: __p, titulo: 'x', url: Catalogo.porClave.get(__p).u })")
    r = a.js("__b"); R.comprobar("la descarga también lleva las otras", r["url"].startswith("http://uno.tv") and len(r["otras"]) >= 2, r)
    # Lo escondido por la versión anterior por culpa del servidor vuelve a salir; los canales caídos, no
    a.js("localStorage.setItem('caidos', JSON.stringify({ [__p]: [3, Date.now() / 1000], 'live:x|y': [3, Date.now() / 1000] })); localStorage.removeItem('caidos_323')"); a.pag.reload(); a.esperar(1.5)
    R.comprobar("las películas escondidas por error vuelven a salir", a.js("Object.keys(Caidos.lista).join()") == "live:x|y", a.js("Object.keys(Caidos.lista).join()"))
    R.sin_errores(a, "pelis en otro servidor"); a.cerrar()


# =====================================================================
if __name__ == "__main__":
    # Las demás están en pruebas_*.py, una por tema (usan lo de aquí: from pruebas import R, prueba, preparado)
    sys.modules["pruebas"] = sys.modules["__main__"]
    for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), "pruebas_*.py"))): importlib.import_module(os.path.basename(f)[:-3])
    elegidas = sys.argv[1:] or list(PRUEBAS)
    if os.environ.get("PARTE"):                    # "2/4": la segunda de cuatro partes (en GitHub se reparten entre varios equipos)
        k, n = map(int, os.environ["PARTE"].split("/")); elegidas = elegidas[k - 1::n]
    with Servidores() as srv, sync_playwright() as p:
        nav = p.chromium.launch()
        for n in elegidas:
            try:
                srv.reiniciar_caja()                # cada prueba con la caja vacía
                PRUEBAS[n](nav, srv)
            except Exception as e:
                R.comprobar(f"{n}: terminó sin fallar", False, repr(e)[:300])
        nav.close()
    print(f"\n{R.bien} bien · {R.mal} mal")
    sys.exit(1 if R.mal else 0)

"""
pruebas_mando.py — El mando de la tele, a fondo.

  mando_recorrido   en cada pantalla y en cada ventanita se prueban las cuatro flechas desde todo lo que se puede elegir:
                    se tiene que llegar a TODO lo que se puede pulsar, verse entero al elegirlo y poder salir (◀ hasta el menú)
  mando_sostenido   ▼ sostenido hasta el final de 3.000 canales, de las películas y de la guía, también en una tele muy lenta
  mando_volver      volver de una ficha, un partido, un equipo, un canal o el vídeo, y los repintados solos: lo elegido no cambia
"""
import json
import time

from pruebas import GUIA_FALSA, R, preparado, prueba

# Se usan las funciones de verdad (seleccionar, seleccionables y el «keydown» de teclado.js); aquí solo se anota a dónde se llega
RECORRIDO = r"""window.__M = {
  nombre: e => !e || e === document.body ? "NADA" : (e.closest(".lateral") ? "MENÚ " : "") + (e.dataset.clave || (e.id ? "#" + e.id : "") || Object.entries(e.dataset).map(x => x.join("=")).join(" ") || e.className) + " «" + (e.innerText || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 28) + "»",
  pulsar: k => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })),
  poner(e) { document.activeElement?.blur?.(); seleccionar(e); return document.activeElement === e; },
  sitio: () => [scrollY, ...[...document.querySelectorAll("pre.diag, .fp-tabla-caja, .historial-cuenta")].map(x => x.scrollTop)].join(),
  /** Desde lo elegido al entrar, las cuatro flechas en todo a lo que se va llegando. {} si todo va bien. */
  explorar(max = 400) {
    Resto.ya();
    const ini = document.activeElement, dlg = !!$(".dialogo-capa"), mal = { nadaElegido: [], noLlega: [], noSeDeja: [], seOculta: [], sinSalida: [], sePierde: [], noEsBoton: [] }, vistos = new Set(), cola = [], izq = new Map();
    const mete = e => { if (e && e !== document.body && !vistos.has(e) && vistos.size < max) { vistos.add(e); cola.push(e); } };
    if (!seleccionables().includes(ini)) mal.nadaElegido.push(this.nombre(ini));
    mete(ini === document.body ? seleccionables()[0] : ini);
    while (cola.length) {
      const e = cola.shift();
      for (const k of ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"]) {
        if (!e.isConnected) break;
        if (!this.poner(e)) { mal.noSeDeja.push(this.nombre(e)); break; }
        if (k === "ArrowDown" && !e.closest(".lateral, .techo")) { const m = this.oculto(e); if (m) mal.seOculta.push(this.nombre(e) + " " + m); }
        if (k === "ArrowRight" && e.closest("#destacado")) continue;                       // (pasa la cartelera: lo mira mando_de_la_tele)
        let r = e;
        for (let i = 0; i < 25; i++) { const y = this.sitio(); this.pulsar(k); r = document.activeElement; if (r !== e || !e.matches("section, pre, ul") || y === this.sitio()) break; }      // un bloque largo primero se recorre
        if (r === document.body || (dlg && !r.closest(".dialogo-capa"))) { mal.sePierde.push(this.nombre(e) + " " + k + " → " + this.nombre(r)); continue; }
        if (k === "ArrowLeft") izq.set(e, r);
        mete(r);
      }
    }
    for (const e of seleccionables()) if (!vistos.has(e) && !e.closest("#destacado")) mal.noLlega.push(this.nombre(e));
    if (!dlg && $(".lateral")) for (const e of vistos) { let x = e; for (let i = 0; x && !x.closest(".lateral") && i < 60; i++) { const s = izq.get(x); if (s === x) break; x = s; } if (e.isConnected && !x?.closest(".lateral")) mal.sinSalida.push(this.nombre(e)); }
    // lo que parece un botón (la mano del ratón) y con el mando no se puede elegir
    mal.noEsBoton = [...document.querySelectorAll(dlg ? ".dialogo *" : "#app *")].filter(e => getComputedStyle(e).cursor === "pointer" && seVe(e) && !e.closest("#abrir-menu") && (!e.closest(ENFOCABLES) || e.closest(ENFOCABLES).matches(SOLO_RATON)) && !e.querySelector(ENFOCABLES)).map(e => e.tagName + "." + e.className);
    const res = {}; for (const k in mal) if (mal[k].length) res[k] = [mal[k].length, ...mal[k].slice(0, 4)];
    if (ini.isConnected && ini !== document.body) this.poner(ini);
    return [vistos.size, res];
  },
  /** "" si se ve entero y sin nada encima; si no, qué le pasa. */
  oculto(e) {
    const r = e.getBoundingClientRect(), m = 3;
    if (r.height > innerHeight * .8 || e.matches("section, pre, ul")) return "";
    if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return "fuera " + [r.left, r.top, r.right, r.bottom].map(Math.round);
    const redondo = getComputedStyle(e).borderRadius === "50%", cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;                 // (las esquinas de un círculo no son suyas)
    const encima = (redondo ? [[cx, r.top + m], [r.left + m, cy], [cx, cy], [r.right - m, cy], [cx, r.bottom - m]] : [[r.left + m, r.top + m], [r.right - m, r.top + m], [(r.left + r.right) / 2, (r.top + r.bottom) / 2], [r.left + m, r.bottom - m], [r.right - m, r.bottom - m]]).map(p => document.elementFromPoint(...p)).filter(t => !t || !(e.contains(t) || t.contains(e) || t.matches(".con-cartel .cabecera")));      // (la cabecera de una ficha es transparente)
    return encima.length > 1 ? "tapado por " + (encima[0]?.className || "?") : "";
  },
}; 0"""

FOCO = "(e => e === document.body ? 'NADA' : e.dataset.clave || e.id || JSON.stringify(e.dataset))(document.activeElement)"
A_LA_VISTA = "(r => r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1)(document.activeElement.getBoundingClientRect())"


def tele(nav, **otros):
    a = preparado(nav, tele=True, **otros); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(.8); a.js(RECORRIDO)
    a.tecla = lambda k, s=.08: (a.pag.keyboard.press(k), a.esperar(s))
    a.foco = lambda: a.js(FOCO)
    return a


def con_cosas(a):
    """Equipos favoritos, algo empezado, canales y películas favoritos y vistos."""
    a.js("""(() => { let t = Date.now(); const de = k => Catalogo.items.filter(i => i.t === k), p = de('Películas'), s = de('Series'), c = Catalogo.items.filter(i => i.d);
      Perfil.P[p[0].c] = [900, 6000, t]; Perfil.P[s[0].eps[0].c] = [600, 2600, t - 9]; for (const i of [c[0], c[1], p[2], s[1]]) Perfil.F[i.c] = [1, t--]; for (const i of [c.at(-1), p[4]]) Perfil.R[i.c] = [1, t--];
      Perfil.D['e:529'] = [1, { n: 'Barcelona', l: '' }, t]; Perfil.D['e:club:3'] = [1, { n: 'Unicaja', l: 'club:3' }, t]; Perfil.guardar(); })()""")


def sin_cosas(a):
    a.js("Object.keys(Perfil.D).forEach(k => { Perfil.D[k] = [0, null, Date.now()]; }); Perfil.P = {}; Perfil.F = {}; Perfil.R = {}; Perfil.guardar()")


def muchos_canales(a, n=3000):
    a.js("""n => { const it = Catalogo.items.filter(i => !i.d).slice(0, 0); for (let i = 0; i < n; i++) it.push(['live:g|Canal ' + i, 'T', 'Canal ' + i, '', '', 'TDT', 'g', 'http://s/{U}/{P}/' + i + '.ts', i, '', 0, '']);
      for (let i = 0; i < 400; i++) it.push(['mov:g|Peli ' + i, 'P', 'Peli ' + i, '', '2020', 'Estrenos', 'g', 'http://s/movie/{U}/{P}/' + i + '.mkv', i, 'Drama', 7, '']);
      Catalogo.cargar({ items: it, eps: {}, epg: { base: 0, canales: {} } });
      const b = Math.floor(Date.now() / 3600e3) * 3600 - 3600; Catalogo.epg = { base: b, canales: {} }; for (const i of Catalogo.items.filter(i => i.d).slice(0, 200)) Catalogo.epg.canales[i.c] = [[0, 90, 'Uno de ' + i.n], [90, 200, 'Dos de ' + i.n], [200, 400, 'Tres de ' + i.n]]; }""".replace("n =>", "(n =>", 1) + f")({n})")


@prueba
def mando_recorrido(nav, srv):
    print("Mando: se llega a todo y se sale de todo, en todas las pantallas y ventanitas")
    a = tele(nav)

    def mirar(nombre):
        n, mal = a.js("__M.explorar()")
        R.comprobar(f"{nombre}: {n} cosas, se llega a todas", n and not mal, json.dumps(mal, ensure_ascii=False)[:700])

    def pantalla(ruta, nombre):
        a.js(f"delete focoPorRuta[{json.dumps(ruta)}]; document.activeElement?.blur()"); a.ir(ruta, 1.1); mirar(nombre)

    peli, serie = a.js("['Películas', 'Series'].map(t => '#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === t).c))")
    canal, vacio = a.js("(l => ['#/guia/' + encodeURIComponent(l[0].c), '#/guia/' + encodeURIComponent(l.at(-1).c)])(Catalogo.items.filter(i => i.d))")
    a.js(f"delete Catalogo.epg.canales[decodeURIComponent({json.dumps(vacio)}.slice(7))]")
    con_cosas(a); partido = "#/partido/1001"
    for ruta, nombre in (("#/inicio", "Inicio"), ("#/s/TV", "Canales"), ("#/s/Guía", "Guía"), ("#/s/Deportes", "Deportes"), ("#/cine", "Cine y series"), ("#/s/Películas", "Películas"), ("#/s/Series", "Series"),
                         ("#/buscar", "Buscar"), ("#/mio", "Lo mío"), ("#/s/Favoritos", "Favoritos"), ("#/s/Vistos", "Vistos"), ("#/ajustes", "Ajustes"), ("#/fuentes", "Listas"), ("#/lista", "Tu lista"),
                         (peli, "Ficha de una peli"), (serie, "Ficha de una serie"), (partido, "Ficha de un partido"), ("#/equipo/529", "Ficha de un equipo"), ("#/equipo/club:3", "Ficha de un club"),
                         (canal, "Un canal en la guía"), (vacio, "Un canal sin programación")):
        pantalla(ruta, nombre)
    a.ir("#/buscar", .6); a.js("buscarTexto('a')"); a.esperar(1.2); mirar("Buscar, con resultados"); a.js("history.back()"); a.esperar(.6)

    # Las ventanitas: al abrirlas hay algo elegido, se llega a todo y las flechas no se salen
    a.ir("#/s/Deportes", 1); a.js("Ajustes.poner('desarrollador', true)")
    for abre, nombre in (("elegirEquiposFavoritos()", "elegir equipos"), ("elegirCompeticiones()", "elegir competiciones"), ("Agenda.abrir()", "agenda"), ("elegirAjuste('tamano', 'Tamaño')", "un ajuste"),
                         ("abrirMenu(document.querySelector('#rejilla .tarjeta'))", "menú de un canal"), ("dialogoPrograma(Catalogo.items.find(i => i.d), Catalogo.epg.base + 12000, 'Algo', () => {})", "un programa"),
                         ("preguntarConexion('x')", "cuenta en uso"), ("pedirTexto('Nombre', 'Nombre', '', () => {})", "escribir"), ("elegirAvatar(Perfil.ficha)", "avatar"), ("Bienvenida.abrir()", "bienvenida"),
                         ("confirmar('Borrar', 'x', 'Borrar', () => {})", "confirmar"), ("pedirClaveTmdb()", "clave de TMDB"), ("ACCIONES_AJUSTES.diagnostico()", "diagnóstico"), ("detalleConexion()", "conexión")):
        a.js(f"{abre}; void 0"); a.esperar(.9)
        if a.js("!document.querySelector('.dialogo-capa')"): R.comprobar(f"{nombre}: se abre", False); continue
        mirar("Ventanita, " + nombre); a.js("cerrarDialogo(); void 0"); a.esperar(.35)
        R.comprobar(f"   al cerrarla las flechas siguen vivas", a.js("seleccionables().includes(document.activeElement)"), a.foco())

    # Los avatares se desplazan por dentro de su ventanita: ▼ pasa por todas las filas (también las que aún no se ven) antes que por los colores
    a.js("elegirAvatar(Perfil.ficha); void 0"); a.esperar(.9); a.js("seleccionar(document.querySelector('.av-op'))"); pasos = []
    for _ in range(12):
        a.tecla("ArrowDown"); pasos.append(a.js("(e => e.matches('.av-op') ? e.offsetTop : e.matches('.av-color') ? 'color' : 'listo')(document.activeElement)"))
        if pasos[-1] == "listo": break
    filas = a.js("[...new Set([...document.querySelectorAll('.av-op')].map(e => e.offsetTop))]")
    R.comprobar("avatares: ▼ recorre todas las filas, luego los colores y luego «Listo»", pasos == filas[1:] + ["color", "listo"], [pasos, filas]); a.js("cerrarDialogo(); void 0"); a.esperar(.35)

    # Sin nada tuyo
    sin_cosas(a)
    for ruta, nombre in (("#/inicio", "Inicio"), ("#/s/Deportes", "Deportes"), ("#/cine", "Cine y series"), ("#/mio", "Lo mío"), ("#/s/Favoritos", "Favoritos"), ("#/s/Vistos", "Vistos")): pantalla(ruta, nombre + " sin nada tuyo")

    # Y con pulsaciones de verdad, lo que decía el dueño: de los partidos de hoy a «tus equipos», y añadir uno
    for tuyos in (False, True):
        if tuyos: con_cosas(a)
        a.js("document.activeElement?.blur()"); a.ir("#/s/Deportes", 1)
        cuantos, mal = a.js("document.querySelectorAll('.partido').length"), []
        for i in range(cuantos):
            a.js(f"(l => seleccionar(l[{i}]))(document.querySelectorAll('.partido'))")
            for _ in range(3):
                a.tecla("ArrowDown")
                if a.js("!document.activeElement.matches('.partido')"): break
            if a.js("!document.activeElement.matches('.te-ficha, .te-mas, .invita')"): mal.append([i, a.foco()])
        R.comprobar(f"de cualquier partido, ▼ lleva a tus equipos ({'con' if tuyos else 'sin'} favoritos)", cuantos and not mal, mal)
    for _ in range(4): a.tecla("ArrowRight")
    R.comprobar("▶ hasta «Añadir equipo»", a.foco() == "equipo-mas", a.foco())
    a.tecla("Enter", 1); a.tecla("ArrowDown"); a.tecla("ArrowDown"); nuevo = a.js("document.activeElement.querySelector('span')?.firstChild.textContent"); a.tecla("Enter", .3)
    antes = a.js("Deportes.favoritos().map(e => e.n)"); a.js("cerrarDialogo(); void 0"); a.esperar(1)
    R.comprobar("con OK se añade, y al cerrar la ventanita se sigue en «Añadir equipo»", nuevo in antes and a.foco() == "equipo-mas" and nuevo in a.js("document.querySelector('.fila.equipos').innerText"), [nuevo, antes, a.foco()])
    # Un campo por el que se pasa no saca el teclado, y con OK se escribe (también si ya se había salido de él)
    a.js("elegirEquiposFavoritos(); void 0"); a.esperar(.8)
    for _ in range(2):
        for _ in range(4): a.tecla("ArrowUp")
        parado = a.js("[document.activeElement.tagName, document.activeElement.readOnly]"); a.tecla("Enter"); escribe = a.js("!document.activeElement.readOnly"); a.tecla("ArrowDown")
        R.comprobar("el buscador de equipos: se pasa por él, y con OK se escribe", parado == ["INPUT", True] and escribe, [parado, escribe])
    a.js("cerrarDialogo(); void 0"); a.esperar(.4)
    R.sin_errores(a, "recorrido con el mando"); a.cerrar()


# Una tele lenta: los avisos de «se acerca el final» llegan tarde y varios juntos (así dejaba de cargar canales y ▼ no hacía nada más)
VIGIA_LENTO = """(() => { const V = window.IntersectionObserver; window.IntersectionObserver = class extends V {
  constructor(f, o) { let cola = [], t = 0; super((e, v) => { cola.push(...e); t ||= setTimeout(() => { t = 0; const l = cola; cola = []; f(l, v); }, 350); }, o); } }; })()"""


@prueba
def mando_sostenido(nav, srv):
    print("Mando: ▼ sostenido hasta el final de las listas largas, también en una tele muy lenta")
    a = tele(nav); muchos_canales(a, 700)
    fila = "(e => [...document.querySelectorAll('#rejilla > *, .guia-fila')].indexOf(e.closest('.guia-fila') || e))(document.activeElement)"
    for lento in (False, True):
        if lento: a.js(VIGIA_LENTO)
        for ruta, total in (("#/s/TV", "estado.total"), ("#/s/Películas", "estado.total"), ("#/s/Guía", "canalesGuia('Todos', '').length")):
            a.js(f"delete focoPorRuta[{json.dumps(ruta)}]; document.activeElement?.blur()"); a.ir(ruta, .8); total = a.js(total)
            i, quieto, saltos, fuera, desde = a.js(fila), 0, [], [], time.time()
            columnas = a.js("(l => l[0]?.matches('.guia-fila') ? 1 : l.filter(e => Math.abs(e.getBoundingClientRect().top - l[0].getBoundingClientRect().top) < 5).length)([...document.querySelectorAll('#rejilla > *, .guia-fila')].slice(0, 20))")
            tope = time.time() + 120
            while time.time() < tope:                                                      # (por tiempo y no por pulsaciones: en un equipo rápido caben miles por segundo)
                a.pag.keyboard.down("ArrowDown"); j = a.js(fila)                     # (sin soltarla: el navegador la repite)
                quieto = quieto + 1 if j == i else 0
                if quieto > 25:                                                        # (con el equipo ocupado caben 25 en una décima, y nadie pulsa tan deprisa: que además pase un rato)
                    if time.time() - desde > 1.5: break
                    a.esperar(.05)
                if j != i: desde = time.time()
                if j != i and j - i > columnas: saltos.append((i, j))
                if j != i and j % 7 == 0 and not a.js(A_LA_VISTA): fuera.append(j)
                i = j
            a.pag.keyboard.up("ArrowDown")
            R.comprobar(f"{ruta}{' (tele lenta)' if lento else ''}: hasta el final, sin pararse ni saltarse filas y siempre a la vista", i >= total - columnas and not saltos and not fuera, [i, total, columnas, saltos[:4], fuera[:4]])
    # Rápido: una pulsación no depende de cuántos canales haya (aquí, 3.000 ya pintados)
    muchos_canales(a); a.ir("#/inicio", .5); a.ir("#/s/TV", .8)
    medir = """(n => { const t = performance.now(); for (let i = 0; i < n; i++) { __M.pulsar(i % 2 ? 'ArrowUp' : 'ArrowDown'); document.body.offsetHeight; } return (performance.now() - t) / n; })(30)"""
    a.js("seleccionar(document.querySelectorAll('#rejilla > *')[20])"); pocos = a.js(medir)
    a.js("(async () => { while (estado.items.length < estado.total) { const n = estado.items.length; await cargarItems(false); if (n === estado.items.length) break; } })()"); a.esperar(1)
    a.js("seleccionar(document.querySelectorAll('#rejilla > *')[1500])"); a.esperar(.3); muchos = a.js(medir)
    print(f"      (ms por pulsación: {pocos:.1f} con 42 canales, {muchos:.1f} con {a.js('estado.items.length')})")
    R.comprobar("con 3.000 canales pintados una pulsación sigue siendo inmediata", a.js("estado.items.length") == 3000 and muchos < 16, [pocos, muchos])
    R.sin_errores(a, "▼ sostenido"); a.cerrar()


@prueba
def mando_volver(nav, srv):
    print("Mando: al volver de cualquier sitio y al repintarse sola, lo elegido no cambia")
    a = tele(nav); con_cosas(a)
    a.js("Nativo.reproducir = j => { window.__reproducido = JSON.parse(j); }")
    mal = []

    def sigue(nombre, era):
        a.esperar(.9); es = a.foco()
        if es != era or not a.js(A_LA_VISTA): mal.append([nombre, era, es, a.js(A_LA_VISTA)])
        a.js("window.__era = document.activeElement, 0"); a.tecla("ArrowDown"); a.tecla("ArrowUp")
        if a.js("document.activeElement === __era && seleccionables().length > 9 && (__M.pulsar('ArrowRight'), __M.pulsar('ArrowLeft'), document.activeElement === document.body)"): mal.append([nombre, "flechas mudas"])
        a.js("seleccionar(__era)")

    def bajar(ruta, n=0, sel=""):
        a.js("document.activeElement?.blur()"); a.ir(ruta, 1)
        if sel: a.js(f"seleccionar([...document.querySelectorAll({json.dumps(sel)})].at(-1))")
        for _ in range(n): a.tecla("ArrowDown", .02)
        a.esperar(.3); return a.foco()

    # De una ficha, un partido, un equipo o la programación de un canal, también desde muy abajo
    for ruta, n, sel, a_donde in (("#/s/Películas", 14, "", "OK"), ("#/s/TV", 16, "", "#/guia/"), ("#/s/Guía", 25, "", "#/ajustes"), ("#/s/Deportes", 0, ".partido[data-clave*='1001']", "OK"), ("#/s/Deportes", 0, ".te-ficha", "OK"),
                                  ("#/inicio", 0, ".fila:nth-child(1) .tarjeta.cartel", "OK"), ("#/partido/1001", 0, ".fp-equipo", "OK"), ("#/ajustes", 6, "", "#/fuentes")):
        era = bajar(ruta, n, sel)
        if a_donde == "OK": a.tecla("Enter", .9)
        else: a.ir(a_donde + (a.js("encodeURIComponent(document.activeElement.dataset.clave)") if a_donde == "#/guia/" else ""), .9)
        fuera = a.js("decodeURI(location.hash)"); a.js("history.back()"); sigue(f"{ruta} → {fuera}", era)
    R.comprobar("al volver de otra pantalla, lo mismo elegido, a la vista y con las flechas vivas", not mal, mal)
    # Lo mismo en dos filas: se vuelve a la de la que se salió
    mal.clear(); a.js("document.activeElement?.blur()"); a.ir("#/inicio", 1)
    doble = a.js("(() => { Resto.ya(); const v = {}; for (const e of document.querySelectorAll('#contenido .fila .tarjeta')) (v[e.dataset.clave] ||= []).push(e); const d = Object.values(v).find(l => l.length > 1 && /^(mov|ser)/.test(l[0].dataset.clave)); if (!d) return null; seleccionar(d[1]); return true; })()")
    if doble:
        cual = "(e => [...document.querySelectorAll('.fila')].indexOf(e.closest('.fila')))(document.activeElement)"; era = a.js(cual); a.ir("#/ajustes", .6); a.js("history.back()"); a.esperar(.9)
        R.comprobar("una peli que está en dos filas: se vuelve a la fila de la que se salió", a.js(cual) == era, [era, a.js(cual)])
    # Del vídeo y al llegar datos nuevos (partidos, guía, lista), solos o a la vez
    for ruta, n, sel in (("#/s/TV", 16, ""), ("#/s/Guía", 25, ""), ("#/s/Deportes", 0, "#rejilla .tarjeta"), ("#/s/Deportes", 0, ".te-mas"), ("#/inicio", 0, ".fila .tarjeta.canal"), ("#/s/Favoritos", 0, ".tarjeta")):
        era = bajar(ruta, n, sel); y = a.js("scrollY")
        a.js("Eventos.lanzar('deportes'); Eventos.lanzar('guia'); Eventos.lanzar('catalogo', {}); Eventos.lanzar('sincronizado'); void 0"); sigue(ruta + " datos nuevos", era)
        a.js("(k => { alSalirDelReproductor(k, 0, 0, false, { bien: [k], fallos: [], va: 0 }); alVolverALaApp(); })(Catalogo.items.find(i => i.d).c); void 0"); sigue(ruta + " del vídeo", era)
        a.js("trasCambiar(); void 0"); sigue(ruta + " al cambiar algo", era)
    R.comprobar("al volver del vídeo o al llegar datos, igual", not mal, mal)
    # Lo elegido desaparece: se queda en lo que ha quedado en su sitio
    a.js("document.activeElement?.blur()"); a.ir("#/s/Favoritos", .8); a.js("seleccionar([...document.querySelectorAll('.tarjeta')].at(-1))"); k = a.foco()
    a.js(f"Perfil.alternarFav({json.dumps(k)}); trasCambiar(); void 0"); a.esperar(.6)
    R.comprobar("si lo elegido desaparece, se queda en lo de al lado", a.foco() not in ("NADA", k) and a.js("!!document.activeElement.closest('#contenido')"), a.foco())
    # En la pantalla de un canal sin programación no se va al menú; y ▲ ▼ cambian de canal aunque se entre desde ella
    c = a.js("Catalogo.items.filter(i => i.d && i.u)[1].c"); a.js(f"delete Catalogo.epg.canales[{json.dumps(c)}]"); a.js("document.activeElement?.blur()"); a.ir("#/guia/" + c.replace("|", "%7C").replace(" ", "%20"), .8)
    R.comprobar("un canal sin programación: elegido «Ver ahora», no el menú", a.foco() == "canal-ver", a.foco())
    a.tecla("Enter", .4)
    R.comprobar("y al verlo se puede seguir con ▲ ▼ por los de su grupo", a.js("window.__reproducido.clave") == c and a.js("window.__reproducido.canales.length") > 1, a.js("window.__reproducido && window.__reproducido.canales.length"))
    a.ir("#/s/TV", .8); a.js("seleccionar(document.querySelector('#rejilla .tarjeta'))"); a.tecla("Enter", .4)
    R.comprobar("y desde la rejilla, por todos, no solo por los que ya estaban pintados", a.js("window.__reproducido.canales.length") == a.js("Math.min(estado.lista.filter(i => i.u).length, 300)"), a.js("[window.__reproducido.canales.length, estado.items.length, estado.lista.length]"))
    R.sin_errores(a, "volver con el mando"); a.cerrar()

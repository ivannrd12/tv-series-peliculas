"""Los partidos que se están jugando: el resultado en las tarjetas, los goles y las tarjetas en su ficha, los datos del reproductor, lo que no
se enseña si no se quieren ver resultados, las repeticiones y los canales que no van. Con respuestas enteras de ESPN (directos.py)."""
import directos
from pruebas import GUIA_FALSA, R, preparado, prueba


def en_juego(a, minutos=67, **goles):
    """Un Barça–Madrid de fútbol y un Lakers–Celtics que empezaron hace un rato, cada uno en su canal."""
    a.js(GUIA_FALSA)
    a.pag.evaluate("""m => { const b = Catalogo.epg.base, x = Math.floor((Date.now() / 1000 - b) / 60) - m, dep = Catalogo.items.filter(i => i.d && i.t === 'Deportes');
      Catalogo.epg.canales[dep[0].c] = [[0, Math.max(1, x), 'Otro'], [x, x + 150, 'DIRECTO LaLiga EA Sports: Barcelona - Real Madrid · LaLiga EA Sports']];
      Catalogo.epg.canales[dep[1].c] = [[0, Math.max(1, x), 'Otro'], [x, x + 200, 'DIRECTO NBA: Los Angeles Lakers - Boston Celtics']];
      window.__iniPartido = window.__iniNba = b + x * 60; window.__dep = dep.map(i => i.c); }""", minutos)
    a.ini = a.js("window.__iniPartido")
    a.pag.evaluate("c => { window.__crudo = c; }", {**directos.futbol(a.ini, **goles), **directos.baloncesto(a.ini)})
    # (si la app ya había mirado cómo iban, con los datos de antes, esa respuesta vale unos segundos: fuera)
    a.js("renovarDeportes().then(() => { for (const k of Object.keys(Deportes._mem)) if (k.startsWith('vivo:')) delete Deportes._mem[k]; Marcadores._de.clear(); })"); a.esperar(1.2)


@prueba
def marcadores(nav, srv):
    print("El resultado de los partidos, antes de entrar: en Inicio, en Deportes y en la ficha, y se pone al día solo")
    a = preparado(nav); en_juego(a)
    marca = "[...document.querySelectorAll('.partido [data-marcador].con-marcador')].map(e => e.innerText.replace(/\\s+/g, ' ').replace(/ ?– ?/, '–').trim())"
    a.ir("#/s/Deportes", 1.5); t = a.js(marca)
    for _ in range(12):                                   # (en un equipo lento, cada competición llega cuando puede)
        if len(t) >= 2: break
        a.esperar(.5); t = a.js(marca)
    R.comprobar("la tarjeta dice cómo va y el minuto", any("2–1" in x and "67'" in x for x in t), t)
    R.comprobar("también en baloncesto, con el cuarto", any("88–91" in x and "3.er cuarto" in x for x in t), t)
    a.ir("#/", 1.5); R.comprobar("y en Inicio", any("2–1" in x for x in a.js(marca)), a.js(marca))
    n = a.js("__apiLlamadas"); a.js("Marcadores.alDia()"); a.js("Marcadores.alDia()"); a.esperar(.5)
    R.comprobar("mirarlo muchas veces seguidas no pide de más", a.js("__apiLlamadas") - n <= 2, a.js("__apiLlamadas") - n)
    a.pag.evaluate("c => { Object.assign(window.__crudo, c); }", directos.futbol(a.ini, goles=(3, 1), minuto=71))
    a.js("Object.keys(Deportes._mem).filter(k => k.startsWith('vivo:')).forEach(k => delete Deportes._mem[k])"); a.js("Marcadores.alDia()"); a.esperar(.5)
    R.comprobar("un gol cambia la tarjeta sin tocar nada, y se nota", any("3–1" in x for x in a.js(marca)) and a.js("!!document.querySelector('.con-marcador.cambia')"), a.js(marca))
    R.comprobar("los marcadores no se guardan (caducan en segundos)", a.js("!Object.keys(localStorage).some(k => k.startsWith('dep:vivo:'))"))
    # La ficha
    a.pag.evaluate("c => { Object.assign(window.__crudo, c); }", directos.futbol(a.ini)); a.js("Object.keys(Deportes._mem).filter(k => /^(vivo|res)/.test(k)).forEach(k => delete Deportes._mem[k]); Marcadores._de.clear()")
    a.ir("#/partido/1001", 2); f = a.js("document.querySelector('#contenido').innerText")
    R.comprobar("la ficha: el resultado y el minuto", "2" in f and "67'" in f, f[:200])
    R.comprobar("quién ha marcado, de penalti o con asistencia", all(x in f for x in ("Lamine Yamal", "Kylian Mbappé", "Raphinha", "de penalti", "asistencia de Pedri")), f[:900])
    R.comprobar("tarjetas y cambios", a.js("document.querySelectorAll('.mk-sucesos .amarilla').length") >= 1 and a.js("document.querySelectorAll('.mk-sucesos .cambio').length") == 2)
    R.comprobar("las estadísticas, enfrentadas", "Posesión" in f and "59 %" in f and "Tiros a puerta" in f)
    R.comprobar("los dos onces, sobre el campo", a.js("document.querySelectorAll('.mk-campo .mk-jug').length") == 22, a.js("document.querySelectorAll('.mk-campo .mk-jug').length"))
    R.comprobar("nada se sale de ancho en el móvil", a.js("document.querySelector('#contenido').scrollWidth <= innerWidth + 1"))
    a.ir("#/partido/2001", 2); f = a.js("document.querySelector('#contenido').innerText")
    R.comprobar("NBA: por cuartos, los mejores y los titulares", all(x in f for x in ("Por cuartos", "Luka Dončić", "Jaylen Brown", "Titulares")), f[:900])
    # Sin resultados
    a.js("Ajustes.poner('resultados', false)"); a.ir("#/s/Deportes", 1.5)
    R.comprobar("con «Resultados» apagado, ni en las tarjetas", a.js("!document.querySelector('.con-marcador')"))
    a.ir("#/partido/1001", 1.5); f = a.js("document.querySelector('#contenido').innerText")
    R.comprobar("ni en la ficha: ni goles ni quién los marcó", "Raphinha\nde penalti" not in f and a.js("!document.querySelector('.mk-sucesos li')"), f[:300])
    R.sin_errores(a, "marcadores"); a.cerrar()


@prueba
def datos_en_el_reproductor(nav, srv):
    print("Los datos del partido mientras se ve: con el aspecto de la app, por apartados")
    a = preparado(nav); en_juego(a); a.ir("#/s/Deportes", 1)
    a.js("reproducirNativo(__dep[0])"); a.esperar(1.2)
    R.comprobar("el título es el nombre del canal, sin el grupo de la lista", a.js("[__reproducido.titulo, __reproducido.sub]") == [a.js("Catalogo.porClave.get(__dep[0]).n"), ""], a.js("[__reproducido.titulo, __reproducido.sub]"))
    h = a.js("window.__panel && __panel.h")
    R.comprobar("al reproductor le llega la hoja del partido", bool(h) and "pn-" in h and "Lamine Yamal" in h, (h or "")[:200])
    R.comprobar("con Partido, Alineaciones y Tabla", all(x in h for x in ("Partido", "Alineaciones", "Tabla")))
    p = a.ctx.new_page(); p.goto(a.pag.url.split("/web/")[0] + "/web/panel.html"); p.evaluate("h => ponerPanel(h, true)", h); a.esperar(.4)
    R.comprobar("la hoja se pinta sola, sin la app", p.evaluate("document.body.innerText.includes('2') && !!document.querySelector('.panel')"))
    p.evaluate("teclaPanel('der')"); a.esperar(.3)
    R.comprobar("con ▶ se pasa de apartado", p.evaluate("document.querySelector('.pn-tab.activo, [aria-selected=true]')?.textContent") == "Alineaciones", p.evaluate("document.querySelector('.panel')?.innerHTML.slice(0, 500)"))
    p.evaluate("teclaPanel('izq')")
    R.comprobar("y con ◀ en el primero se sale", p.evaluate("teclaPanel('izq')") == "fuera")
    R.sin_errores(a, "datos en el reproductor"); a.cerrar()


@prueba
def partidos_con_canal(nav, srv):
    print("Partidos: solo con canales que van, y sin repeticiones")
    a = preparado(nav); en_juego(a)
    R.comprobar("el partido sale con su canal", a.js("partidosDeHoy().some(p => p.canales.some(c => c.c === __dep[0]))"))
    a.js("Funciona.apuntar(__dep[0], 'x'); deUnaVez.hecho.clear()")
    R.comprobar("si se ha visto que ese canal no va, el partido no se ofrece ahí", a.js("!partidosDeHoy().some(p => p.canales.some(c => c.c === __dep[0]))"))
    R.comprobar("en los canales sí sigue (por si vuelve)", a.js("canalesGuia('Deportes', '').some(c => c.c === __dep[0])"))
    a.js("Funciona.bien(__dep[0]); deUnaVez.hecho.clear()"); R.comprobar("y al ver que va, vuelve", a.js("partidosDeHoy().some(p => p.canales.some(c => c.c === __dep[0]))"))
    a.js("Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true })")       # (donde se prueba puede no haber red: sin ella no se le echa la culpa al canal)
    a.js("reproducirNativo(__dep[0])"); a.esperar(.3); a.js("alSalirDelReproductor(__dep[0], 0, 0, false, { bien: [], fallos: [__dep[0]], va: -1 })"); a.esperar(.6)
    R.comprobar("abrirlo y que no se vea también lo quita del partido", a.js("Funciona.caido(__dep[0])"))
    # A mano, desde Ajustes: de uno en uno, y mientras tanto en casa se sabe quién usa la cuenta (sola no abre nada nunca: pruebas_conexion.py)
    a.js("""window.__mirados = []; window.__quien = []; Funciona.RESPIRO = 30; window.__proveedor = { enUso: 0, maximo: 1, caduca: 0 }; Proveedor.olvidar();
      Nativo.mirarInicio = (id, u) => { __mirados.push(u); __quien.push(Conexion.queAqui); const mal = u === Catalogo.porClave.get(__dep[0]).u; setTimeout(() => alMirarInicio(id, mal ? { http: 404, saltos: [] } : { http: 200, b64: btoa('G' + 'x'.repeat(187) + 'G'), saltos: [] }), 40); }; 0""")
    a.ir("#/ajustes", 1); a.js("document.querySelector('[data-accion=\"canales-partidos\"]').click()"); a.esperar(3)
    t = a.js("document.querySelector('.dialogo')?.innerText || ''")
    R.comprobar("comprobarlos a mano: cada uno una vez, y dice cuál no va", len(a.js("__mirados")) == len(set(a.js("__mirados"))) >= 2 and "No va" in t and "(404)" in t and "Funciona" in t, t)
    R.comprobar("mientras tanto, en casa sale en uso; al acabar, no", a.js("__quien.every(q => q === 'Comprobando canales')") and not a.js("Conexion.viendoAqui"), a.js("__quien"))
    R.comprobar("y el que no va deja de salir", a.js("Funciona.caido(__dep[0]) && !Funciona.caido(__dep[1])"), a.js("Funciona._de"))
    R.sin_errores(a, "partidos con canal"); a.cerrar()

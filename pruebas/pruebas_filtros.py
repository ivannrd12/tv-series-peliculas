"""
pruebas_filtros.py — Los filtros (una sola línea y su selector), el botón «Directo» y buscar en la guía.
"""
from pruebas import GUIA_FALSA, R, abrir_filtro, filtrar, preparado, prueba

# Una lista IPTV de las grandes: sesenta grupos de canales, y películas por idioma y con sus géneros
MUCHOS = """(() => {
  for (let g = 0; g < 60; g++) for (let i = 0; i <= g % 4; i++) { const n = `Canal ${g}-${i}`, c = `live:x|${n}`;
    Catalogo.items.push({ c, t: 'TV', n, l: '', a: '', cat: g ? `Grupo número ${g}` : 'Un grupo con un nombre larguísimo que no cabe', g: '', u: 'http://srv/x/' + g + i, o: 1000 + g, gen: [], r: 0, sin: '', d: true, b: normalizar(n) }); }
  Catalogo.porClave = new Map(Catalogo.items.map(i => [i.c, i]));
  Catalogo.items.filter(i => i.t === 'Películas').forEach((i, k) => { i.cat = i.g = k % 3 ? 'Castellano' : 'Latino'; i.idi = undefined; i.gen = [['Terror'], ['Drama', 'Acción'], ['Comedia']][k % 4 % 3]; });
})()"""
TAMANOS = {"movil": (390, 844), "movil pequeño": (360, 740), "tumbado": (844, 390), "tele": (1280, 720), "pc": (1366, 820)}
UNA_LINEA = """(() => { const b = [...document.querySelectorAll('.filtros .filtro, .filtros .boton-icono')].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()), c = b.map(r => r.top + r.height / 2);
  return { n: b.length, alto: b.length ? Math.max(...c) - Math.min(...c) : 0, fuera: b.some(r => r.right > innerWidth + 1 || r.left < 0), chips: document.querySelectorAll('#contenido .chip').length, pisan: b.some((r, i) => i && r.left < b[i - 1].right - 1) }; })()"""


def opciones(a):
    return a.js("[...document.querySelectorAll('.selector [data-v]')].filter(b => !b.hidden).map(b => b.querySelector('.crece').textContent)")


@prueba
def directo_a_los_canales(nav, srv):
    print("«Directo» abre siempre los canales")
    for que in ("movil", "tele", "pc"):
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc"); a.pag.set_viewport_size(dict(zip(("width", "height"), TAMANOS[que])))
        a.js(GUIA_FALSA)
        zona, seccion = ".pestanas" if que == "movil" else ".lateral", lambda: a.js("estado.seccion")
        directo = lambda: (a.js(f"document.querySelector('{zona} [data-s=Directo]').click()"), a.esperar(.5))
        directo(); R.comprobar(f"{que}: Directo, los canales", seccion() == "TV")
        a.js("document.querySelector('[data-sub=\"Guía\"]').click()"); a.esperar(.5)
        R.comprobar("la guía, con su pestaña", seccion() == "Guía")
        a.ir("#/inicio"); directo()
        R.comprobar("después de haber visto la guía, Directo sigue abriendo los canales", seccion() == "TV", seccion())
        a.ir("#/inicio"); a.ir("#/s/Guía"); a.ir("#/s/Deportes"); directo()               # «Esta noche» → Ver todo
        R.comprobar("y si se llegó a la guía desde otro sitio, también", seccion() == "TV", seccion())
        a.js("document.querySelector('[data-sub=\"Guía\"]').click()"); a.esperar(.5); directo()
        R.comprobar("estando en la guía, Directo lleva a los canales", seccion() == "TV", seccion())
        a.js("history.back()"); a.esperar(.6)
        R.comprobar("y Atrás vuelve a la guía", seccion() == "Guía", seccion())
        a.pag.reload(); a.esperar(1.5); a.ir("#/inicio"); directo()
        R.comprobar("también al abrir la app otro día", seccion() == "TV", seccion())
        n = a.js("history.length"); a.ir("#/s/Películas"); a.ir("#/s/Películas"); a.ir("#/s/Películas")
        R.comprobar("pulsar otra vez donde ya se está no llena el historial", a.js("history.length") <= n + 1, [n, a.js("history.length")])
        R.sin_errores(a, "directo"); a.cerrar(); srv.reiniciar_caja()


@prueba
def filtros_en_una_linea(nav, srv):
    print("Los filtros: una sola línea en todas partes, y el contenido más arriba")
    for que, (w, h) in TAMANOS.items():
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc"); a.pag.set_viewport_size({"width": w, "height": h})
        a.js(GUIA_FALSA); a.js(MUCHOS)
        for ruta, sel, tope in (("#/s/TV", ".tarjeta", (106, 130)), ("#/s/Guía", "#g-previa, .guia-fila", (158, 134)), ("#/s/Películas", ".tarjeta", (150, 130)), ("#/s/Series", ".tarjeta", (150, 130)), ("#/s/Deportes", "", None), ("#/s/Favoritos", "", None)):
            a.ir(ruta, .6); u = a.js(UNA_LINEA)
            R.comprobar(f"{que} {ruta}: una línea, sin salirse ni pisarse", u["alto"] <= 3 and not u["fuera"] and not u["chips"] and not u["pisan"] and (u["n"] > 0 or "Favoritos" in ruta), u)
            if tope:
                y = a.js(f"document.querySelector('#contenido :is({sel})').getBoundingClientRect().top")
                R.comprobar(f"y el contenido empieza arriba ({round(y)} px)", y <= tope[w > 820 and h > 520] + (16 if que == "tele" else 0), y)      # (en la tele, hueco para el marco de lo elegido)
        # Con todo elegido y nombres largos sigue siendo una línea
        a.ir("#/s/TV"); filtrar(a, "cat", "Un grupo con un nombre larguísimo que no cabe"); filtrar(a, "orden", "Mejor calidad primero")
        u = a.js(UNA_LINEA); R.comprobar(f"{que}: con un nombre larguísimo elegido, también", u["alto"] <= 3 and not u["fuera"] and not u["pisan"], u)
        pest = a.js("(() => { const p = document.querySelector('#sub [data-sub=\"Guía\"]').getBoundingClientRect(), f = document.querySelector('.filtro').getBoundingClientRect(); return p.right <= f.left || p.bottom <= f.top; })()")
        R.comprobar("y no tapa las pestañas", pest)
        R.sin_errores(a, "una línea"); a.cerrar(); srv.reiniciar_caja()


@prueba
def selector_de_filtros(nav, srv):
    print("Elegir un filtro: el selector en móvil, ordenador y tele")
    a = preparado(nav); a.js(GUIA_FALSA); a.js(MUCHOS); a.ir("#/s/TV")
    total = a.js("estado.total")
    R.comprobar("sin elegir nada salen todos los canales, también los de deportes", total == a.js("Catalogo.items.filter(i => i.d).length") and a.js("document.querySelector('[data-f=cat]').innerText.trim()") == "Todos", total)
    o = abrir_filtro(a, "cat")
    R.comprobar("Deportes, arriba del todo", o[:3] == ["Todos los canales", "Deportes", "TV, sin deportes"], o[:4])
    R.comprobar("la hoja sube desde abajo y se ve entera", a.js("(r => Math.abs(r.bottom - innerHeight) < 2 && r.top > 0 && r.width === innerWidth)(document.querySelector('.dialogo').getBoundingClientRect())"))
    R.comprobar("la elegida, marcada y seleccionada", a.js("document.activeElement.matches('.activa') && document.activeElement.innerText.includes('Todos los canales')"))
    R.comprobar("cada una con cuántos tiene", a.js("[...document.querySelectorAll('.selector small')].map(s => +s.textContent.replace('.', '')).every(n => n > 0)"))
    a.js("(q => { q.value = 'numero 5'; q.dispatchEvent(new Event('input')); })(document.querySelector('.selector input'))"); a.esperar(.1)
    R.comprobar("con sesenta grupos se puede buscar en la lista", opciones(a) == ["Grupo número 5"] + [f"Grupo número {n}" for n in range(50, 60)], opciones(a))
    a.js("history.back()"); a.esperar(.4)
    R.comprobar("Atrás lo cierra y no se mueve de sitio", not a.js("!!document.querySelector('.dialogo')") and a.js("location.hash") == "#/s/TV" and a.js("document.activeElement.dataset.f") == "cat")
    filtrar(a, "cat", "Deportes")
    R.comprobar("elegir Deportes: solo esos, y el botón lo dice", a.js("estado.lista.every(i => i.t === 'Deportes')") and a.js("document.querySelector('.filtro.puesto [data-f=cat]').innerText.trim()") == "Deportes")
    a.js("document.querySelector('#rejilla .tarjeta').click(); alSalirDelReproductor('x', 0, 0, false, null)"); a.ir("#/inicio"); a.ir("#/s/TV")
    R.comprobar("se recuerda", a.js("estado.filtros.cat") == "Deportes" and a.js("!!document.querySelector('.puesto [data-f=cat]')"))
    a.js("document.querySelector('[data-quitar=cat]').click()"); a.esperar(.3)
    R.comprobar("y la ✕ lo quita", a.js("estado.total") == total and not a.js("!!document.querySelector('.puesto')"))
    alto = a.js("Math.min(...[...document.querySelectorAll('.f-boton, .f-quitar')].map(b => b.getBoundingClientRect().height - 2 * parseFloat(getComputedStyle(b, '::after').top)))")
    R.comprobar("para el dedo, 44 px o más de alto", alto >= 44, alto)
    # Películas: los que hay de verdad, y lo que cuenta uno tiene en cuenta el otro
    a.ir("#/s/Películas"); R.comprobar("películas: idioma, género y orden", a.js("[...document.querySelectorAll('.filtros [data-f]')].map(b => b.dataset.f)") == ["idioma", "genero", "orden"])
    filtrar(a, "idioma", "Latino"); n = a.js("estado.total"); R.comprobar("solo las latinas", n > 0 and a.js("estado.lista.every(i => i.cat === 'Latino')"), n)
    abrir_filtro(a, "genero"); cuentas = a.js("Object.fromEntries([...document.querySelectorAll('.selector [data-v]')].map(b => [b.querySelector('.crece').textContent, +(b.querySelector('small')?.textContent || 0)]))")
    R.comprobar("los números de género son de las latinas", cuentas["Todos los géneros"] == n, cuentas); a.js("cerrarDialogo()"); a.esperar(.3)
    filtrar(a, "genero", "Terror"); R.comprobar("y al elegir salen justo esas", a.js("estado.total") == cuentas["Terror"], [a.js("estado.total"), cuentas])
    a.js("document.querySelector('#rejilla .tarjeta').click()"); a.esperar(.6); a.js("history.back()"); a.esperar(.6)
    R.comprobar("al volver de una ficha siguen puestos los dos", a.js("document.querySelectorAll('.filtro.puesto').length") == 2 and a.js("estado.total") == cuentas["Terror"])
    a.js("Catalogo.items.filter(i => i.t === 'Series').forEach(i => { i.cat = i.g = 'Castellano'; i.gen = ['Drama']; i.idi = undefined; })"); a.ir("#/s/Series")
    R.comprobar("lo que no da a elegir no sale (series: todas en castellano y de un género)", a.js("[...document.querySelectorAll('.filtros [data-f]')].map(b => b.dataset.f)") == ["orden"])
    R.sin_errores(a, "selector"); a.cerrar(); srv.reiniciar_caja()

    p = preparado(nav, escritorio=True); p.pag.set_viewport_size({"width": 1366, "height": 820}); p.js(MUCHOS); p.ir("#/s/TV")
    p.pag.click("[data-f=cat]"); p.esperar(.4)
    R.comprobar("ordenador: una ventanita pegada al botón, dentro de la ventana", p.js("(() => { const d = document.querySelector('.dialogo').getBoundingClientRect(), b = document.querySelector('.filtro').getBoundingClientRect(); return d.top - b.bottom < 14 && d.top > b.bottom && d.right <= innerWidth && d.bottom <= innerHeight && d.left < b.right && d.right > b.left; })()"))
    p.pag.keyboard.type("mero 59"); p.esperar(.2); R.comprobar("escribiendo se busca", opciones(p) == ["Grupo número 59"], opciones(p)[:4])
    p.pag.keyboard.press("Enter"); p.esperar(.5); R.comprobar("y con Intro se elige", p.js("estado.filtros.cat") == "Grupo número 59")
    p.pag.click("[data-f=cat]"); p.esperar(.4); p.pag.mouse.click(300, 600); p.esperar(.4)
    R.comprobar("un clic fuera lo cierra, sin abrir lo de debajo", not p.js("!!document.querySelector('.dialogo')") and p.js("estado.filtros.cat") == "Grupo número 59" and not p.js("!!window.__reproducido"))
    p.pag.click("[data-f=orden]"); p.esperar(.4); p.pag.keyboard.press("Escape"); p.esperar(.4)
    R.comprobar("y Escape", not p.js("!!document.querySelector('.dialogo')") and p.js("location.hash") == "#/s/TV")
    R.sin_errores(p, "selector (ordenador)"); p.cerrar(); srv.reiniciar_caja()

    t = preparado(nav, tele=True); t.js(MUCHOS); t.ir("#/s/TV", .8)
    tecla = lambda *k: [(t.pag.keyboard.press(x), t.esperar(.12)) for x in k]
    foco = lambda: t.js("document.activeElement.dataset.f || document.activeElement.dataset.sub || document.activeElement.className")
    tecla("ArrowUp", "ArrowRight", "ArrowRight"); R.comprobar("tele: ▲ a las pestañas y ▶ hasta los filtros", foco() == "cat", foco())
    tecla("Enter"); t.esperar(.3)
    R.comprobar("el panel cabe en la pantalla, en columnas", t.js("(r => r.top >= 0 && r.bottom <= innerHeight && r.width > 900)(document.querySelector('.dialogo').getBoundingClientRect())"))
    tecla("ArrowRight"); R.comprobar("Deportes está al lado", "Deportes" in t.js("document.activeElement.innerText"), t.js("document.activeElement.innerText"))
    tecla(*["ArrowDown"] * 30); R.comprobar("se baja hasta el final y siempre se ve lo elegido", t.js("(r => r.top > 0 && r.bottom < innerHeight)(document.activeElement.getBoundingClientRect()) && document.querySelector('.dlg-opciones').scrollTop > 100"))
    t.js("history.back()"); t.esperar(.4); R.comprobar("Atrás: cierra y el foco vuelve al botón", foco() == "cat" and not t.js("!!document.querySelector('.dialogo')"), foco())
    tecla("Enter"); t.esperar(.3); tecla("ArrowRight", "Enter"); t.esperar(.5)
    R.comprobar("elegir con OK, y el foco sigue en el filtro", t.js("estado.filtros.cat") == "Deportes" and foco() == "cat", [t.js("estado.filtros.cat"), foco()])
    tecla("ArrowDown"); R.comprobar("▼ baja a los canales", "tarjeta" in foco(), foco())
    R.sin_errores(t, "selector (tele)"); t.cerrar(); srv.reiniciar_caja()


@prueba
def guia_con_filtros_y_busqueda(nav, srv):
    print("La guía: canales y hora en desplegables, y buscar en ella")
    for que in ("movil", "tele", "pc"):
        a = preparado(nav, tele=que == "tele", escritorio=que == "pc"); a.pag.set_viewport_size(dict(zip(("width", "height"), TAMANOS[que])))
        a.js(GUIA_FALSA); a.ir("#/s/TV"); a.ir("#/s/Guía", .8)
        filas = lambda: a.js("[...document.querySelectorAll('.guia-fila .guia-canal')].map(b => Catalogo.porClave.get(b.dataset.canal).t)")
        R.comprobar(f"{que}: a la vista, canales, hora y «Buscar en la guía»", all(a.js(f"(r => r.width > 30 && r.right <= innerWidth && r.bottom < innerHeight / 3)(document.querySelector('[data-f={f}]').getBoundingClientRect())") for f in ("cat", "hora", "buscar"))
                    and "Buscar en la guía" in a.js("document.querySelector('[data-f=buscar]').innerText"))
        abrir_filtro(a, "cat"); R.comprobar("Deportes, arriba en el desplegable", opciones(a)[:3] == ["Todos los canales", "Deportes", "TV, sin deportes"], opciones(a)); a.js("cerrarDialogo()"); a.esperar(.3)
        filtrar(a, "cat", "Deportes"); R.comprobar("solo los de deportes", set(filas()) == {"Deportes"}, set(filas()))
        filtrar(a, "cat", "TV, sin deportes"); R.comprobar("solo los de TV", set(filas()) == {"TV"}, set(filas()))
        abrir_filtro(a, "hora"); a.js("document.querySelectorAll('.selector [data-v]')[2].click()"); a.esperar(.5)
        R.comprobar("la hora elegida se ve en el botón, y los canales siguen", ":00" in a.js("document.querySelector('.puesto [data-f=hora]').innerText") and set(filas()) == {"TV"})
        # Buscar, sin salir de la guía
        a.js("document.querySelector('[data-f=buscar]').click()"); a.esperar(.6)
        R.comprobar("buscar se abre dentro de Directo", a.js("estado.seccion") == "Guía" and a.js("!!document.querySelector('.buscador:not(.oculto)')") and a.js("document.querySelector('[data-s=Directo]').matches('.activo')"))
        if que == "tele":
            R.comprobar("tele: con el teclado en pantalla", a.js("document.activeElement?.dataset.t") == "a", a.js("document.activeElement?.className"))
            for k in "pasa": a.js(f"document.querySelector('.t-teclas [data-t={k}]').focus()"); a.pag.keyboard.press("Enter")
        else:
            R.comprobar("y se puede escribir ya", a.js("document.activeElement.id") == "q", a.js("document.activeElement?.className")); a.pag.keyboard.type("pasa")
        a.esperar(.7); t = a.js("document.querySelector('#b-res').innerText")
        canal = a.js("Catalogo.items.find(i => i.t === 'TV').n")
        R.comprobar("un programa: cuál, en qué canal y cuándo", "Pasapalabra" in t and canal in t and ("Hoy" in t or "Mañana" in t), t)
        if que == "tele":
            for _ in range(7): a.pag.keyboard.press("ArrowRight"); a.esperar(.08)
            R.comprobar("▶ pasa a los resultados", a.js("document.activeElement.matches('.resultado')"), a.js("document.activeElement?.className")); a.pag.keyboard.press("Enter")
        else: a.pag.click(".resultado")
        a.esperar(.5); R.comprobar("al pulsarlo, lo mismo que en la guía", a.js("!!document.querySelector('.dlg-programa')")); a.js("cerrarDialogo()"); a.esperar(.4)
        a.js("Eventos.lanzar('guia')"); a.esperar(.4)
        R.comprobar("si llega guía nueva, la búsqueda sigue", a.js("estado.q") == "pasa" and "Pasapalabra" in a.js("document.querySelector('#b-res').innerText"))
        a.pag.evaluate("n => buscarTexto(n)", canal); a.esperar(.5)
        R.comprobar("y canales por su nombre (también con la voz), sin irse a Buscar", canal in a.js("document.querySelector('[data-canal] b').innerText") and "Gu" in a.js("location.hash"), a.js("location.hash"))
        a.js("document.querySelector('#b-res [data-canal]').click()"); a.esperar(.6); R.comprobar("el canal lleva a su programación", a.js("location.hash").startswith("#/guia/"))
        a.js("history.back()"); a.esperar(.7); R.comprobar("al volver, los resultados siguen ahí", a.js("estado.q") == canal and a.js("document.querySelectorAll('.resultado').length") > 0, a.js("estado.q"))
        a.js("buscarTexto('zzqqzz')"); a.esperar(.4); R.comprobar("si no hay nada, se dice", "Nada con" in a.js("document.querySelector('#b-res').innerText"))
        a.js("history.back()"); a.esperar(.6); R.comprobar("Atrás borra lo escrito", a.js("estado.q") == "" and a.js("esDeBuscar()"), a.js("location.hash"))
        a.js("history.back()"); a.esperar(.7)
        R.comprobar("y otra vez, a la guía como estaba", a.js("!!document.querySelector('#guia-filas')") and set(filas()) == {"TV"} and a.js("document.querySelectorAll('.filtro.puesto').length") == 2, a.js("location.hash"))
        if que == "tele": R.comprobar("con algo seleccionado", a.js("document.activeElement !== document.body"))
        R.sin_errores(a, "guía"); a.cerrar(); srv.reiniciar_caja()
    a = preparado(nav); a.js(GUIA_FALSA)
    a.js("(c => { Catalogo.epg.canales[c] = [[0, 100, 'Valencia - Jornada 17'], [100, 200, 'Esto es La 1']]; })(Catalogo.items.find(i => i.d).c)")
    R.comprobar("«la 1» no saca «Valencia… 17»", a.js("programasCon('la 1').map(p => p.titulo)") == ["Esto es La 1"], a.js("programasCon('la 1').map(p => p.titulo)"))
    a.cerrar()


@prueba
def filtro_en_buscar(nav, srv):
    print("Buscar: el tipo, en un desplegable, y «Ver todo» en cada fila")
    a = preparado(nav); a.js(GUIA_FALSA); a.ir("#/buscar"); a.js("buscarTexto('pelicula')"); a.esperar(.7)
    a.js("buscarTexto('a')"); a.esperar(.7); u = a.js(UNA_LINEA)
    R.comprobar("una línea con «Todo»", u["n"] == 1 and not u["chips"] and a.js("document.querySelector('[data-f=tipo]').innerText.trim()") == "Todo", u)
    o = abrir_filtro(a, "tipo"); a.js("cerrarDialogo()"); a.esperar(.3)
    R.comprobar("solo los tipos que tienen algo", o[0] == "Todo" and "Películas" in o and "Canales" in o, o)
    filtrar(a, "tipo", "Películas")
    R.comprobar("elegir uno enseña solo eso", a.js("estado.buscarTipo") == "Películas" and a.js("estado.lista.every(i => i.t === 'Películas')") and a.js("estado.q") == "a")
    a.js("document.querySelector('[data-quitar=tipo]').click()"); a.esperar(.5); R.comprobar("y la ✕ vuelve a todo", a.js("estado.buscarTipo") == "" and a.js("document.querySelectorAll('.b-res .fila').length") > 1)
    a.js("document.querySelector('.ver-todo[data-filtro=\"Películas\"]').click()"); a.esperar(.6)
    R.comprobar("«Ver todo» de una fila, también solo eso", a.js("estado.buscarTipo") == "Películas" and a.js("estado.q") == "a")
    abrir_filtro(a, "tipo"); a.js("history.back()"); a.esperar(.5)
    R.comprobar("con el selector abierto, Atrás solo lo cierra", not a.js("!!document.querySelector('.dialogo')") and a.js("estado.q") == "a" and a.js("estado.buscarTipo") == "Películas")
    a.js("history.back()"); a.esperar(.6); R.comprobar("y Atrás vuelve a todos los resultados", a.js("estado.buscarTipo") == "" and a.js("estado.q") == "a", [a.js("estado.buscarTipo"), a.js("estado.q")])
    R.sin_errores(a, "filtro en buscar"); a.cerrar()

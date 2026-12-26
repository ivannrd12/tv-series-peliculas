"""
pruebas_qa_tele.py — Lo que encontró un probador muy pesado usando la app en la tele, solo con el mando.

  tele_se_nota       lo elegido se nota a la vista (se comparan dos fotos), y no hay otra cosa que parezca elegida a la vez
  tele_primera_vez   sin lista, sin menú: se llega a todo con las flechas
  tele_se_lee        ni letras diminutas, ni títulos encima de los escudos
"""
import base64
import json

from arnes import Aparato
from pruebas import R, prueba
from pruebas_mando import A_LA_VISTA, con_cosas, muchos_canales, tele

DISTINTAS = """async ([a, b]) => { const de = async x => { const i = await createImageBitmap(await (await fetch("data:image/png;base64," + x)).blob()), c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
  const p = await de(a), q = await de(b); let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / p.length * 4 / 3; }"""


def se_nota(a, sel):
    """Cuánto cambia a la vista un elemento al elegirlo con el mando."""
    a.js(f"seleccionar({sel})"); a.esperar(.35)
    x, y, w, h = a.js(f"(r => [Math.max(0, r.left - 8), Math.max(0, r.top - 8), r.width + 16, r.height + 16].map(Math.round))(({sel}).getBoundingClientRect())")
    foto = lambda: base64.b64encode(a.pag.screenshot(clip={"x": x, "y": y, "width": w, "height": h})).decode()
    con = foto(); a.js("document.activeElement.blur()"); a.esperar(.35)
    return a.pag.evaluate(DISTINTAS, [con, foto()])


@prueba
def tele_se_nota(nav, srv):
    print("Tele: lo elegido se nota, y solo parece elegida una cosa")
    a = tele(nav); con_cosas(a)
    for ruta in ("#/inicio", "#/s/Deportes"):
        a.ir(ruta, 1); n = se_nota(a, "document.querySelector('.te-ficha')")
        R.comprobar(f"{ruta}: se ve que un equipo tuyo está elegido", n > 5, round(n, 1))
    a.js("elegirAvatar(Perfil.ficha)"); a.esperar(.6)
    for s in (".av-op.activo", ".av-color.activo"):
        n = se_nota(a, f"document.querySelector('{s}')"); R.comprobar(f"el avatar y el color que ya tienes puestos: se nota si estás encima ({s})", n > 5, round(n, 1))
    a.js("cerrarDialogo(); void 0"); a.esperar(.5)
    # Lo que es blanco con letras negras es lo elegido, y nada más
    blancos = "[...document.querySelectorAll((document.querySelector('.dialogo-capa') ? '.dialogo' : '#app') + ' button')].filter(e => seVe(e) && e !== document.activeElement && !e.closest('.oculto')).filter(e => { const c = getComputedStyle(e.closest('.filtro') || e).backgroundColor.match(/[\\d.]+/g).map(Number); return (c[3] ?? 1) > .6 && c[0] + c[1] + c[2] > 600; }).map(e => e.innerText.trim())"
    a.js("pedirTexto('Nombre', 'Nombre', 'x', () => {}); void 0"); a.esperar(.5); a.js("seleccionar(document.querySelector('.dialogo [data-no]'))"); a.esperar(.3)
    R.comprobar("en una ventanita, con «Cancelar» elegido el otro botón no parece elegido", a.js(blancos) == [], a.js(blancos))
    a.js("cerrarDialogo(); void 0"); a.esperar(.4); a.js("Agenda.abrir(); void 0"); a.esperar(1.2); a.tecla("ArrowRight", .3); a.tecla("ArrowRight", .4)
    R.comprobar("en la agenda, al pasar por otro día solo ese parece elegido", a.js(blancos) == [], a.js(blancos))
    a.js("cerrarDialogo(); void 0"); a.esperar(.4)
    a.js("seleccionar(document.querySelector('.a-agenda'))"); a.esperar(.3); R.comprobar("en Deportes, con «Agenda» elegido el botón de la portada no", a.js(blancos) == [], a.js(blancos))
    a.js("FILTROS.TV = { cat: SOLO_TV }"); a.ir("#/s/TV", 1); a.js("seleccionar(document.querySelector('[data-f=orden]'))"); a.esperar(.3)
    R.comprobar("un filtro puesto no parece elegido si estás en otro", a.js("!!document.querySelector('.filtro.puesto')") and a.js(blancos) == [], a.js(blancos))
    R.sin_errores(a, "lo elegido se nota"); a.cerrar()


@prueba
def tele_primera_vez(nav, srv):
    print("Tele: la primera vez, sin lista: con las flechas se llega a todo")
    a = Aparato(nav, tele=True); a.esperar(.6)
    todos = set(a.js("[...document.querySelectorAll('button, input')].filter(seVe).map(e => e.id)")); foco = lambda: a.js("document.activeElement.id")
    vistos, atascada = {foco()}, []
    for k in ["ArrowRight"] + ["ArrowDown"] * 6 + ["ArrowUp"] + ["ArrowRight", "ArrowLeft", "ArrowLeft"]: a.pag.keyboard.press(k); a.esperar(.08); vistos.add(foco())
    R.comprobar("▶ lleva a la dirección y ▼ al archivo", todos == vistos, [sorted(todos), sorted(vistos)])
    R.comprobar("◀ vuelve a «Empezar sin lista»", foco() == "sin-lista", foco())
    for k in ["ArrowDown"] * 4: a.pag.keyboard.press(k); a.esperar(.08)
    R.comprobar("y solo con ▼ también se llega al final", foco() == "elegir-archivo", foco())
    for k in ["ArrowUp"] * 5: a.pag.keyboard.press(k); a.esperar(.08)
    R.comprobar("y con ▲ se vuelve", foco() == "sin-lista", foco())
    R.sin_errores(a, "primera vez en la tele"); a.cerrar()


@prueba
def tele_filtros_arriba(nav, srv):
    print("Tele: de los canales a los filtros")
    a = tele(nav); a.ir("#/s/TV", 1)
    a.js("seleccionar(document.querySelector('[data-f=orden]'))"); a.tecla("ArrowDown"); abajo = a.foco(); a.tecla("ArrowUp")
    R.comprobar("▼ desde un filtro y ▲: otra vez en el filtro, que es lo que queda justo encima", a.js("document.activeElement.dataset.f") == "orden", [abajo, a.foco()])
    a.js("seleccionar(document.querySelector('#rejilla .tarjeta'))"); a.tecla("ArrowUp")
    R.comprobar("desde la izquierda, ▲ va a las pestañas", a.js("document.activeElement.dataset.sub") == "TV", a.foco())
    R.sin_errores(a, "filtros con ▲"); a.cerrar()


@prueba
def tele_se_lee(nav, srv):
    print("Tele: se lee desde el sofá")
    a = tele(nav); con_cosas(a)
    letra = """(min => { const v = {}, w = document.createTreeWalker(app, 4); while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (!n.nodeValue.trim() || !seVe(e)) continue;
      const f = parseFloat(getComputedStyle(e).fontSize); if (f < min) v[(e.className || e.parentElement.className + ' ' + e.tagName) + ' ' + f] = n.nodeValue.trim().slice(0, 20); } return v; })(13)"""
    peli = a.js("'#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Películas').c)")
    for ruta in ("#/inicio", "#/s/TV", "#/s/Deportes", "#/s/Guía", "#/s/Películas", "#/mio", peli):
        a.ir(ruta, .9); v = a.js(letra); R.comprobar(f"{ruta[:12]}: ninguna letra de menos de 13", not v, json.dumps(v, ensure_ascii=False)[:300])
    # Con «Grande» (960 de ancho) el título del partido caía encima del escudo
    choca = """(() => { const h = document.querySelector('.d-datos h2'), g = document.createRange(); g.selectNodeContents(h); const t = g.getBoundingClientRect();
      return [...document.querySelectorAll('.partido-d img, .partido-d .d-hora')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top; }).map(e => e.className); })()"""
    for w, h in ((1280, 720), (960, 540)):
        a.pag.set_viewport_size({"width": w, "height": h}); a.ir("#/s/Deportes", 1)
        R.comprobar(f"{w}×{h}: el título del partido no tapa los escudos", a.js("!!document.querySelector('.partido-d .e1')") and a.js(choca) == [], a.js("document.querySelector('.partido-d') ? 0 : 'no hay partido'") or a.js(choca))
    R.sin_errores(a, "se lee desde el sofá"); a.cerrar()


@prueba
def tele_perfiles_y_fichas(nav, srv):
    print("Tele: Atrás en los perfiles, y una ficha que se abre empieza por el principio")
    a = tele(nav); con_cosas(a); a.js("window.__fuera = 0; Nativo.salir = () => { __fuera++; }; 0"); a.ir("#/s/TV", .8); a.ir("#/mio", .8)
    a.js("seleccionar(document.querySelector('#cambiar'))"); a.tecla("Enter", 1)
    R.comprobar("«Cambiar de perfil» lleva a elegirlo", a.js("!!document.activeElement.closest('.perfiles')"), a.foco())
    hecho = a.js("alPulsarAtras()"); R.comprobar("ahí, Atrás sale de la app a la primera (antes no se veía nada)", hecho and a.js("__fuera") == 1, [hecho, a.js("__fuera")])
    n = a.js("history.length"); a.tecla("Enter", 1); R.comprobar("y al entrar con uno no queda detrás la pantalla de los perfiles", a.js("location.hash") == "#/inicio" and a.js("history.length") == n, [n, a.js("history.length")])
    ficha = a.js("'#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Series').c)")
    for ruta, bueno in ((ficha, "play"), ("#/partido/1001", None), ("#/equipo/529", None)):
        a.ir("#/ajustes", .6); a.ir(ruta, 1.2); era = a.foco()
        for _ in range(3): a.tecla("ArrowDown")
        abajo = a.foco(); a.ir("#/ajustes", .8); a.js("history.back()"); a.esperar(1.2); vuelve = a.foco(); a.ir("#/inicio", .8); a.ir(ruta, 1.2)
        R.comprobar(f"{ruta[:10]}: al volver atrás, donde se estaba; abierta otra vez, lo principal y arriba", vuelve == abajo != era and a.foco() == era and a.js("scrollY") < 5 and (not bueno or era == bueno), [era, abajo, vuelve, a.foco(), a.js("scrollY")])
    R.sin_errores(a, "perfiles y fichas"); a.cerrar()


@prueba
def tele_ficha_a_fondo(nav, srv):
    print("Tele: dentro de una ficha nada cae encima de nada, y del reparto se vuelve de una vez")
    a = tele(nav); con_cosas(a)
    tapa = """(() => { const l = document.querySelector('#abrir-menu').getBoundingClientRect(), m = document.querySelector('#mio2')?.getBoundingClientRect(), mal = [];
      const w = document.createTreeWalker(document.querySelector('#contenido'), 4), g = document.createRange(); while (w.nextNode()) { if (!w.currentNode.nodeValue.trim() || !seVe(w.currentNode.parentElement) || w.currentNode.parentElement.closest('.leido')) continue; g.selectNodeContents(w.currentNode); const r = g.getBoundingClientRect();
        for (const c of [l, m]) if (c && c.bottom > 0 && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top) mal.push(w.currentNode.nodeValue.trim().slice(0, 25)); } return mal; })()"""
    serie = a.js("'#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Series').c)")
    for w, h in ((1280, 720), (960, 540)):
        a.pag.set_viewport_size({"width": w, "height": h})
        for ruta in (serie, "#/partido/1001"):
            a.ir(ruta, 1.2); mal, encima = [], []
            for k in ["ArrowDown"] * 6 + ["ArrowUp"] * 7:
                a.tecla(k); t = a.js(tapa); mal += [t] if t else []; o = a.js("__M.oculto(document.activeElement)"); encima += [[a.foco(), o]] if o else []
            R.comprobar(f"{w}×{h} {ruta[:10]}: ni el logo ni el perfil caen encima del texto, ni tapan lo elegido", not mal and not encima, [mal[:3], encima[:3]])
    a.pag.set_viewport_size({"width": 1280, "height": 720})
    ficha = a.js("'#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Películas').c)"); a.ir(ficha, 1); era = a.foco()
    a.js("buscarTexto('a')"); a.esperar(1)
    R.comprobar("al pulsar un actor se queda elegido lo que ha salido, no el teclado", a.js("!!document.activeElement.closest('.b-res')"), a.foco())
    a.js("history.back()"); a.esperar(1); R.comprobar("y con un solo Atrás se vuelve a la ficha", a.js("location.hash").startswith("#/ficha") and a.foco() == era and a.js("estado.q") == "", [a.js("location.hash"), a.foco()])
    a.js("buscarTexto('a')"); a.esperar(1); a.js("document.querySelector('.t-mas button:last-child').click()"); a.esperar(.6)
    R.comprobar("si se borra lo escrito se sigue en Buscar", a.js("location.hash") == "#/buscar" and a.js("estado.q + document.querySelector('#q').value") == "" and a.js("!!document.querySelector('.teclado-tele')"), a.js("location.hash"))
    a.js("document.querySelector('.t-teclas [data-t=a]').click()"); a.esperar(.6); a.js("history.back()"); a.esperar(.7); uno = a.js("[location.hash, estado.q]"); a.js("history.back()"); a.esperar(1)
    R.comprobar("lo que se escribe después se quita con un Atrás, y con otro se vuelve a la ficha", uno == ["#/buscar", ""] and a.js("location.hash").startswith("#/ficha"), [uno, a.js("location.hash")])
    R.sin_errores(a, "fichas a fondo"); a.cerrar()


@prueba
def tele_temporadas(nav, srv):
    print("Tele: elegir temporada con el mando")
    a = tele(nav); ficha = a.js("'#/ficha/' + encodeURIComponent(Catalogo.items.find(i => i.t === 'Series' && new Set(i.eps.map(e => e.temp)).size > 1).c)"); a.ir(ficha, 1.2)
    a.js("seleccionar(document.querySelector('#temp'))"); a.tecla("Enter", .5)
    R.comprobar("OK abre un panel como el de los filtros, con la de ahora elegida", a.js("document.querySelector('.dialogo h3')?.textContent + '|' + document.activeElement.innerText.trim()") == "Temporada|Temporada 1", a.js("document.querySelector('.dialogo')?.innerText"))
    a.tecla("ArrowDown"); a.tecla("Enter", .8)
    R.comprobar("al elegir otra salen sus capítulos y se sigue en el botón", a.js("[document.querySelector('#temp').value, document.activeElement.id].join()") == "2,temp" and "|2|" in a.js("document.querySelector('.episodio').dataset.c"), a.foco())
    a.tecla("Enter", .4); a.js("history.back()"); a.esperar(.5); a.tecla("ArrowLeft", .3)
    R.comprobar("Atrás lo cierra sin salir de la ficha, y ◀ sigue llevando al menú", a.js("location.hash.startsWith('#/ficha') && !document.querySelector('.dialogo-capa') && !!document.activeElement.closest('.lateral')"), a.foco())
    a.ir("#/fuentes", .8); a.js("document.querySelector('[data-anadir=gratis]').click()"); a.esperar(.6); a.js("HTMLSelectElement.prototype.showPicker = function () { window.__pico = this.id; }; seleccionar(document.querySelector('#gr-zona'))"); a.tecla("Enter", .3)
    R.comprobar("una lista dentro de una ventanita no se lleva la ventanita", a.js("window.__pico === 'gr-zona' && !!document.querySelector('.dialogo #gr-zona')"), a.js("document.querySelector('.dialogo')?.innerText.slice(0, 80)"))
    R.sin_errores(a, "temporadas"); a.cerrar()


@prueba
def tele_volver_a_su_fila(nav, srv):
    print("Tele: al volver, lo elegido es lo mismo, en su misma fila y a la vista")
    a = tele(nav); muchos_canales(a, 60)
    a.js("""(() => { let t = Date.now(); for (const i of Catalogo.items.filter(i => i.t === 'Películas').slice(0, 30)) { Perfil.R[i.c] = [1, t--]; Perfil.F[i.c] = [1, t]; } for (const i of Catalogo.items.filter(i => i.d).slice(0, 14)) Perfil.F[i.c] = [1, t--]; Perfil.guardar(); })()""")
    donde = "(e => { const f = e.closest('.fila'); return [[...document.querySelectorAll('.fila')].indexOf(f), f && [...f.children].indexOf(e), scrollY]; })(document.activeElement)"
    for ruta in ("#/mio", "#/cine"):
        mal = []; a.ir(ruta, 1.2); filas = a.js("Resto.ya(), document.querySelectorAll('#contenido .fila').length")
        for n in range(filas):
            for cual in ("0", "-1"):
                a.ir("#/ajustes", .3); a.ir(ruta, .6); a.js(f"Resto.ya(); seleccionar([...document.querySelectorAll('#contenido .fila')[{n}].children].filter(e => e.matches('button') && seVe(e)).at({cual}))"); a.esperar(.15)
                era = a.js(donde); que = a.foco(); a.tecla("Enter", .5)
                if a.js("location.hash") == ruta: continue                               # (un canal: se ve, no lleva a otra pantalla)
                a.js("history.back()"); a.esperar(.9)
                if a.js(donde) != era or not a.js(A_LA_VISTA): mal.append([que, era, a.js(donde), a.js(A_LA_VISTA)])
        R.comprobar(f"{ruta}: de la primera y la última de sus {filas} filas se vuelve al mismo sitio", filas > 1 and not mal, mal[:4])
    R.sin_errores(a, "volver a su fila"); a.cerrar()

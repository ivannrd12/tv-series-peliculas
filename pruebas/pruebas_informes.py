"""Avisar de un fallo o una mejora desde la app: lo que se manda (sin nada privado), que no se pierda sin internet, y lo que hace GitHub al recogerlo."""
import importlib.util
import json
import os

from arnes import AQUI, DATOS
from pruebas import R, preparado, prueba

BUZON = """window.__buzon = []; window.__sinRed = false; Nativo.sistema = () => 'Xiaomi Mi A2, Android 10';
Nativo.mandarWeb = (id, url, t) => setTimeout(() => { if (!window.__sinRed) window.__buzon.push([url, t]); alRespuestaWeb(id, !window.__sinRed, window.__sinRed ? 'sin red' : 'HTTP 200'); }, 60); 0"""


def recogedor():
    s = importlib.util.spec_from_file_location("informes", os.path.join(AQUI, "..", "herramientas", "informes.py"))
    m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    return m


@prueba
def avisar_de_un_fallo(nav, srv):
    print("Avisar de un fallo o una mejora: se cuenta en Ajustes y sale sin nada privado")
    a = preparado(nav)
    R.comprobar("con una app anterior (sin la parte nativa) no se ofrece", not a.js("Informes.puede()"))
    a.js(BUZON)
    casos = json.load(open(os.path.join(DATOS, "informes.json"), encoding="utf-8")); py = recogedor()
    for entra, sale in casos:
        r = a.pag.evaluate("t => Informes.limpiar(t, [])", entra)
        R.comprobar(f"la app limpia «{entra[:34]}…»", r == sale, r)
        R.comprobar("y GitHub, igual", py.limpiar(entra) == sale, py.limpiar(entra))
    # La cuenta, la clave de TMDB y los nombres de casa
    a.js("""Nativo.guardarCuenta('pepito7', 'secreta9'); localStorage.setItem('tmdb', 'miclavedetmdb'); Nativo.nombre = () => 'Portátil de Marta'; Nativo.diagnostico = () => Array.from({ length: 200 }, (_, i) => '20:00:' + String(i % 60).padStart(2, '0') + '  Línea ' + i + ' pepito7 en Portátil de Marta').join('\\n');""")
    a.js("setTimeout(() => { throw new Error('se ha roto algo con secreta9'); }, 0)"); a.esperar(.3); a.ir("#/", .3); a.errores.clear()
    a.ir("#/ajustes", .6); a.js("document.querySelector('[data-accion=informar]').click()"); a.esperar(.3)
    R.comprobar("se abre desde Ajustes, en «Ayuda»", "Avisar de un fallo" in a.js("document.querySelector('.dialogo h3').innerText") and a.js("document.querySelector('[data-accion=informar]').closest('.aj-grupo').innerText").startswith("Ayuda"))
    R.comprobar("dice que es público", "lo puede leer cualquiera" in a.js("document.querySelector('.dialogo').innerText"))
    a.pag.click(".informar [data-si]"); a.esperar(.2)
    R.comprobar("vacío no se manda", a.js("__buzon.length === 0 && !!document.querySelector('.informar')"))
    a.pag.click("#if-zona [data-v=canales]"); a.pag.fill("#if-texto", "La 1 se corta con pepito7 y secreta9 en http://x.tv:80/a, @alguien <b>mira</b>")
    a.pag.click("[data-que]"); a.esperar(.3)
    t = a.js("document.querySelector('pre.diag').innerText")
    R.comprobar("enseña lo que sale, ya limpio", all(x not in t for x in ("pepito7", "secreta9", "x.tv", "Marta", "miclave")) and "«cuenta»" in t and "«aparato»" in t and "Línea 199" in t and "se ha roto algo" in t, t[:600])
    a.pag.click(".dialogo [data-no]"); a.esperar(.3)
    R.comprobar("al volver sigue lo escrito y lo elegido", a.js("[document.querySelector('#if-texto').value.startsWith('La 1 se corta'), document.querySelector('#if-zona .activo').dataset.v]") == [True, "canales"])
    a.pag.click(".informar [data-si]"); a.esperar(.5)
    R.comprobar("dice que se ha enviado", "Enviado" in a.js("document.querySelector('.dialogo h3').innerText"))
    url, cuerpo = a.js("__buzon[0]"); r = json.loads(cuerpo)
    R.comprobar("cabe en el buzón", len(cuerpo.encode()) <= 4096 and url.startswith("https://ntfy.sh/telon-informes-"), len(cuerpo.encode()))
    R.comprobar("con la versión, el aparato y lo último del reproductor", r["version"] == "pruebas" and "Xiaomi Mi A2" in r["aparato"] and r["datos"].endswith("Línea 199 «cuenta» en «aparato»"), r["datos"][-90:])
    R.comprobar("y nada privado", all(x not in cuerpo for x in ("pepito7", "secreta9", "x.tv", "Marta", "miclave", "Iván")), cuerpo[:400])
    # Lo que hace GitHub con ello
    titulo, texto, et = py.issue({"id": "aB3", "time": 1798650000, "message": cuerpo})
    R.comprobar("el aviso en GitHub: título corto, sin menciones, y su etiqueta", titulo.startswith("[Fallo] La 1 se corta") and "@" not in titulo and len(titulo) <= 80 and et == ["desde la app", "bug"], titulo)
    R.comprobar("lo que ha escrito, dentro de un bloque (ni menciones ni HTML)", texto.index("~~~~text") < texto.index("@alguien") < texto.index("\n~~~~\n") and "informe:aB3" in texto, texto[:300])
    malo = py.issue({"id": "z", "time": 0, "message": json.dumps({"v": 1, "tipo": "fallo", "zona": "<x>", "texto": "~~~~~\n@todos ![](http://a.b/c.png)", "version": "`3`@x", "aparato": "<img src=x>"})})
    R.comprobar("quien intente salirse del bloque no puede", malo[1].startswith("~~~~~~text") and "<img" not in malo[1] and "Otra cosa" in malo[1] and "3 x" in malo[1], malo[1])
    R.comprobar("lo que no es de la app se tira", not any(py.issue({"id": "q", "message": m}) for m in ("hola", "[]", "{}", json.dumps({"v": 1, "tipo": "x", "texto": "un texto largo"}), json.dumps({"v": 1, "tipo": "fallo", "texto": "corto"}))))
    a.pag.click(".dialogo [data-no]"); a.esperar(.3)
    # Sin internet
    a.js("__sinRed = true; __buzon = []; document.querySelector('[data-accion=informar]').click()"); a.esperar(.3)
    a.pag.click("#if-tipo [data-v=mejora]"); a.pag.fill("#if-texto", "Que se pueda ordenar la guía"); a.pag.click("#if-tecnico"); a.pag.click(".informar [data-si]"); a.esperar(.5)
    R.comprobar("sin internet se guarda y lo dice", "Guardado" in a.js("document.querySelector('.dialogo h3').innerText") and a.js("Informes.pendientes().length") == 1)
    a.pag.click(".dialogo [data-no]"); a.js("mostrarAjustes()"); a.esperar(.3)
    R.comprobar("Ajustes dice que espera", "1 aviso espera" in a.js("document.querySelector('[data-accion=informar]').innerText"))
    a.js("__sinRed = false; void Informes.mandarPendientes()"); a.esperar(.4); r = a.js("[__buzon.map(b => JSON.parse(b[1])), Informes.pendientes().length]")
    R.comprobar("y sale solo cuando la hay, sin datos técnicos si se quitaron", r[1] == 0 and len(r[0]) == 1 and r[0][0]["tipo"] == "mejora" and "datos" not in r[0][0], r)
    a.js("Informes._mandados = Array(6).fill(Date.now())"); R.comprobar("seis en una hora, como mucho", a.js("Informes.muchos()"))
    # Escribir varias líneas con el teclado: las flechas son del texto
    a.js("document.querySelector('[data-accion=informar]').click()"); a.esperar(.3); a.pag.fill("#if-texto", "uno\ndos"); a.pag.focus("#if-texto")
    a.pag.keyboard.press("ArrowUp"); R.comprobar("▲ dentro del texto sube de línea", a.js("document.activeElement.id === 'if-texto' && document.activeElement.selectionStart <= 3"))
    a.pag.keyboard.press("Home"); a.pag.keyboard.press("ArrowUp"); a.esperar(.2); R.comprobar("y al principio sale del campo", a.js("!!document.activeElement.closest('.if-chips')"))
    a.pag.screenshot(path="/tmp/fot/informar-movil.png") if os.path.isdir("/tmp/fot") else None
    R.sin_errores(a, "avisar"); a.cerrar()
    # En la tele, con el mando
    a = preparado(nav, tele=True); a.js(BUZON); a.ir("#/ajustes", .6); a.js("document.querySelector('[data-accion=informar]').focus(); document.activeElement.click()"); a.esperar(.4)
    a.pag.keyboard.press("ArrowRight"); a.esperar(.15); a.pag.keyboard.press("Enter"); a.esperar(.1); a.pag.keyboard.press("ArrowDown"); a.esperar(.15); a.pag.keyboard.press("Enter"); a.esperar(.1)
    a.pag.keyboard.press("ArrowDown"); a.esperar(.15)
    if not a.js("document.activeElement.id === 'if-texto'"): a.pag.keyboard.press("ArrowDown"); a.esperar(.15)
    R.comprobar("tele: con las flechas se llega al texto", a.js("document.activeElement.id") == "if-texto" and a.js("document.activeElement.readOnly"), a.js("document.activeElement.outerHTML"))
    a.js("alEscribirDesdeMando('Con el mando no llego a un botón')"); a.esperar(.1)
    R.comprobar("y se puede escribir desde el móvil", a.js("Informar.x.texto") == "Con el mando no llego a un botón")
    a.pag.screenshot(path="/tmp/fot/informar-tele.png") if os.path.isdir("/tmp/fot") else None
    for _ in range(3): a.pag.keyboard.press("ArrowDown"); a.esperar(.12)
    a.pag.keyboard.press("ArrowRight"); a.pag.keyboard.press("ArrowRight"); a.esperar(.1); a.pag.keyboard.press("Enter"); a.esperar(.5)
    R.comprobar("se manda con el mando", a.js("__buzon.length === 1 && JSON.parse(__buzon[0][1]).tipo === 'mejora'"), a.js("[document.activeElement.outerHTML, __buzon]"))
    R.sin_errores(a, "avisar en la tele"); a.cerrar()

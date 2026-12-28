"""La conexión de la cuenta: que lo que dice la app sea verdad. Nada la abre sin que lo pida alguien, lo que se acaba de cerrar no sale
«en uso» en los demás, y cada canal se abre directamente por la dirección que funciona."""
import json

from pruebas import R, preparado, prueba
from pruebas_directos import en_juego

LINEA = "document.querySelector('#estado-cuenta')?.textContent || ''"
PONER = """([aparato, que]) => fetch('http://127.0.0.1:8738/viendo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aparato, que }) }).then(() => 1)"""


def viendo(a, quien="Mi iPhone"):
    """Lo que dice la caja que está viendo ese aparato (puede haber quedado algo de otras pruebas)."""
    return [v for v in json.loads(a.pag.evaluate("fetch('http://127.0.0.1:8738/viendo').then(r => r.text())")) if v["que"] and v["aparato"] == quien]


def libre(a, en_uso=0):
    a.js("window.__proveedor = { enUso: %d, maximo: 1, caduca: 0 }; Proveedor.olvidar(); Conexion.ultimoMio = 0; Conexion.refrescar()" % en_uso); a.esperar(.4)


@prueba
def nadie_abre_solo(nav, srv):
    print("La cuenta no se toca sola: mirar la app no abre ninguna conexión")
    a = preparado(nav)
    a.js("window.__abiertas = []; Nativo.mirarInicio = (id, u) => { __abiertas.push(u); setTimeout(() => alMirarInicio(id, { http: 403, saltos: [] }), 50); }; 0")
    libre(a); en_juego(a)
    a.js("if (window.Funciona) { Funciona.QUIETO = 0; Funciona.RESPIRO = 50; }")
    for r in ("#/", "#/s/Deportes", "#/s/TV", "#/"):
        a.ir(r, 1); a.js("Eventos.lanzar('conexion', Conexion.yaSabido()); Eventos.lanzar('deportes')"); a.esperar(6)
    R.comprobar("pasear por Inicio, Deportes y Canales no le pide nada a la cuenta", a.js("__abiertas") == [], a.js("__abiertas"))
    R.sin_errores(a, "nadie abre solo"); a.cerrar()


@prueba
def sin_fantasmas(nav, srv):
    print("Lo que otro aparato acaba de cerrar no sale «en uso»")
    # Un ordenador que no sabe nada de los demás (no hay tele encendida, o el móvil no la encuentra)
    b = preparado(nav, nombre="Ordenador"); b.js("window.__viejas = Teles.app; Teles.app = []; Teles.buscar = () => {}")
    libre(b, 1)
    R.comprobar("una conexión que nadie explica no sale «en uso»", "En uso" not in b.js(LINEA), b.js(LINEA))
    R.comprobar("ni «libre», que tampoco se sabe", b.js(LINEA) == "", b.js(LINEA))
    b.js("Conexion.sinExplicarDesde = Date.now() - 60000; Conexion.refrescar()"); b.esperar(.3)
    R.comprobar("tampoco al minuto", "En uso" not in b.js(LINEA), b.js(LINEA))
    b.js("window.__reproducido = null; void reproducir(Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c, 0)"); b.esperar(.5)
    R.comprobar("y se puede ver un canal sin preguntas", b.js("!!window.__reproducido && !document.querySelector('.dialogo')")); b.js("alSalirDelReproductor('x', 0, 0, false, null)")
    # Lo que tarda el proveedor en soltar una conexión se aprende de las propias
    b.js("Conexion.tardanzas = [8, 10, 9]"); R.comprobar("con un proveedor rápido basta un rato corto", b.js("Conexion.esperaFantasma()") <= 60_000, b.js("Conexion.esperaFantasma()"))
    b.js("Conexion.tardanzas = [900, 900, 700]"); R.comprobar("a uno que tarda muchísimo no se le hace caso", b.js("Conexion.esperaFantasma()") == float("inf") or b.js("Conexion.esperaFantasma() > 1e9"), b.js("String(Conexion.esperaFantasma())"))
    b.js("Conexion.tardanzas = []; Conexion.ultimoMio = 0; Conexion.misAperturas = []; Conexion.sinExplicarDesde = Date.now() - 600000; Conexion.refrescar()"); b.esperar(.3)
    R.comprobar("si dura de verdad, sí: alguien la usa", "En uso" in b.js(LINEA), b.js(LINEA))
    # Se mide lo que tarda al cerrar aquí
    b.js("Conexion.ultimoCero = 0; Conexion.sinExplicarDesde = 0; Conexion.avisarViendo('DAZN 1'); Conexion._desde = Date.now() - 60000; Conexion.avisarViendo('')"); b.js("Conexion._suelta.t -= 12000; window.__proveedor.enUso = 0; Conexion.refrescar()"); b.esperar(.4)
    R.comprobar("al cerrar aquí se apunta lo que ha tardado el proveedor", b.js("Conexion.tardanzas.length") == 1 and 11 <= b.js("Conexion.tardanzas[0]") <= 14, b.js("Conexion.tardanzas"))
    R.sin_errores(b, "sin fantasmas"); b.cerrar()


@prueba
def lo_justo_al_proveedor(nav, srv):
    print("Al proveedor se le pregunta lo justo, y el reproductor sabe si se acaba de cerrar algo")
    a = preparado(nav, nombre="Mi iPhone", iphone=True); libre(a)
    R.comprobar("con todo tranquilo, una vez por minuto como mucho", 50 <= a.js("Conexion.ritmo()") <= 60, a.js("Conexion.ritmo()"))
    a.js("window.__canal = Catalogo.items.find(i => i.t === 'TV' && !Abierto.urlDe(i.c)).c; window.__reproducido = null; void reproducir(__canal, 0)"); a.esperar(.5)
    R.comprobar("si no se ha cerrado nada, el reproductor no espera por nadie", a.js("__reproducido.soltado") < a.js("Date.now()") - 60_000, a.js("__reproducido.soltado"))
    a.js("window.__pedido = 0; const v = Proveedor.pedir.bind(Proveedor); Proveedor.pedir = (...x) => { __pedido++; return v(...x); }; 0")
    for _ in range(3): a.js("Conexion.refrescar()"); a.esperar(.2)
    R.comprobar("mientras se ve algo aquí, al proveedor no se le pregunta nada", a.js("__pedido") == 0, a.js("__pedido"))
    a.js("alSalirDelReproductor(__canal, 0, 0, false, null)"); a.esperar(.2); a.js("Conexion.refrescar()"); a.esperar(.3)
    R.comprobar("al cerrar, más a menudo un rato", a.js("Conexion.ritmo()") < 20 and a.js("__pedido") >= 1, [a.js("Conexion.ritmo()"), a.js("__pedido")])
    a.js("rep.abierto = -1e9; window.__reproducido = null; void reproducir(__canal, 0)"); a.esperar(.5)
    R.comprobar("y si se abre otra cosa enseguida, el reproductor sabe cuándo se cerró la anterior", abs(a.js("Date.now()") - a.js("__reproducido.soltado")) < 5000, a.js("[Date.now(), __reproducido.soltado]"))
    a.js("alSalirDelReproductor(__canal, 0, 0, false, null)"); R.sin_errores(a, "lo justo al proveedor"); a.cerrar()


@prueba
def por_donde_se_ve(nav, srv):
    print("Cada canal, directamente por la dirección que funciona")
    a = preparado(nav, nombre="Mi iPhone", iphone=True); libre(a)
    a.js("window.__la1 = Catalogo.items.find(i => i.d && Abierto.urlDe(i.c)).c; window.__otro = Catalogo.items.find(i => i.d && !i.fu && !Abierto.urlDe(i.c)).c")
    a.js("reproducirNativo(__la1)"); a.esperar(.3); r = a.js("__reproducido")
    n = len(r["urls"])
    R.comprobar("la primera vez, la de la lista; la emisión gratuita, la última", r["gi"] == n - 1 and "rtve" in r["urls"][-1] and not r["gratis"], r["urls"])
    R.comprobar("y como mucho tres en total", n <= 3, r["urls"])
    R.comprobar("mientras se prueba, en casa sale que se usa la cuenta", len(viendo(a)) == 1, viendo(a))
    a.js("alVerseCanal(__la1, __reproducido.gi)"); a.esperar(.4)
    R.comprobar("se ve por la gratuita: ya no ocupa la cuenta", viendo(a) == [] and not a.js("Conexion.viendoAqui"), viendo(a))
    a.js("alSalirDelReproductor(__la1, 0, 0, false, { bien: [__la1], fallos: [], va: -1 })"); a.esperar(1.3)
    a.js("reproducirNativo(__la1)"); a.esperar(.3); r = a.js("__reproducido")
    R.comprobar("la próxima vez va directo a ella, sin tocar la cuenta", r["gratis"] and "rtve" in r["urls"][0] and r["gi"] == 0 and viendo(a) == [], [r["urls"], r["gratis"]])
    R.comprobar("también al pasar canales con ▲ ▼", a.js("(c => c.g && c.u[0].includes('rtve') && c.gi === 0)(__reproducido.canales.find(c => c.c === __la1))"))
    a.js("alSalirDelReproductor(__la1, 0, 0, false, { bien: [__la1], fallos: [], va: -1 })"); a.esperar(1.3)
    # La cuenta la recupera si la gratuita deja de ir
    a.js("reproducirNativo(__la1)"); a.esperar(.2); a.js("alVerseCanal(__la1, 1)"); a.esperar(.4)
    R.comprobar("si un día la gratuita no va y la de la cuenta sí, se apunta como uso", len(viendo(a)) == 1, viendo(a))
    a.js("alSalirDelReproductor(__la1, 0, 0, false, { bien: [__la1], fallos: [], va: -1 })"); a.esperar(1.3)
    a.js("reproducirNativo(__la1)"); a.esperar(.3); R.comprobar("y la próxima vez, por ahí", "rtve" not in a.js("__reproducido.urls[0]"), a.js("__reproducido.urls")); a.js("alSalirDelReproductor(__la1, 0, 0, false, null)"); a.esperar(1.3)
    # En HLS no se puede retroceder ni grabar: una vez suelta no basta para dejar la de siempre
    a.js("Funciona.seVe(__otro, 'h')"); r1 = a.js("Abierto.urlsCanal(__otro, Catalogo.porClave.get(__otro).u).urls"); a.js("Funciona.seVe(__otro, 'h')"); r2 = a.js("Abierto.urlsCanal(__otro, Catalogo.porClave.get(__otro).u).urls")
    R.comprobar("la misma en HLS va la primera solo si la otra falla dos veces seguidas", "m3u8" not in r1[0] and "m3u8" in r2[0] and len(r1) == len(r2) == 2, [r1, r2])
    a.js("Funciona._de[__otro][1] -= 13 * 3600e3"); R.comprobar("y a las doce horas se vuelve a probar", a.js("Funciona.via(__otro)") == "")
    # Lo que un aparato aprende lo saben los demás de casa
    a.js("Funciona.apuntar(__otro, 'x')"); a.js("Sync.fallidos.clear(); Sync.ahora()"); a.esperar(.8)
    b = preparado(nav, tele=True, nombre="Tele salón"); b.js("Sync.ahora()"); b.esperar(1)
    otro = a.js("__otro"); R.comprobar("un canal que no va en el móvil tampoco sale en la tele", b.pag.evaluate("c => Funciona.caido(c)", otro), b.js("Funciona._de"))
    b.pag.evaluate("c => Funciona.bien(c)", otro); b.js("Sync.ahora()"); b.esperar(.6); a.js("Sync.ahora()"); a.esperar(.8)
    R.comprobar("y si en la tele va, vuelve a salir en el móvil", not a.pag.evaluate("c => Funciona.caido(c)", otro), a.js("Funciona._de"))
    R.sin_errores(a, "por dónde se ve"); R.sin_errores(b, "por dónde se ve (tele)"); a.cerrar(); b.cerrar()


@prueba
def solo_lo_que_admite(nav, srv):
    print("Si el proveedor dice en qué formatos da los canales, no se prueban los otros")
    a = preparado(nav); libre(a)
    c = "Catalogo.items.find(i => i.d && /\\/\\d+(\\.ts)?$/.test(i.u) && !i.fu)"
    if not a.js(f"!!{c}"): a.js("(i => { i.u = 'http://srv:8080/live/{U}/{P}/77.ts'; })(Catalogo.items.find(i => i.d))")
    a.js(f"window.__c = {c}.c; window.__u = {c}.u")
    a.js("Proveedor._estado = { ...Proveedor._estado, formatos: ['m3u8', 'ts'] }"); R.comprobar("los dos: primero el directo de siempre (se suelta al momento) y luego el otro", a.js("urlsDe(__u, true).map(u => /m3u8/.test(u))") == [False, True], a.js("urlsDe(__u, true)"))
    a.js("Proveedor._estado.formatos = ['m3u8']"); R.comprobar("solo HLS: directamente ese", a.js("urlsDe(__u, true).map(u => /m3u8/.test(u))") == [True], a.js("urlsDe(__u, true)"))
    a.js("Proveedor._estado.formatos = ['ts']"); R.comprobar("solo ts: ese y nada más", a.js("urlsDe(__u, true).map(u => /m3u8/.test(u))") == [False], a.js("urlsDe(__u, true)"))
    R.sin_errores(a, "formatos"); a.cerrar()

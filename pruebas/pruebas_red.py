"""La red de casa: los aparatos se conectan una vez, con un número, y nadie cambia la lista sin preguntar. (Lo que va cifrado, y el ordenador y Java hablando de verdad: HogarTest.java)
Y lo que se guarda en el aparato: aunque esté dañado, la app arranca."""
import json

from pruebas import R, preparado, prueba

CAJA = "http://127.0.0.1:8738"
PONER = "x => fetch('" + CAJA + "/permiso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ como: x }) }).then(() => 1)"


def poner(a, como):
    a.pag.evaluate(PONER, como)


def pedidos(a):
    return json.loads(a.pag.evaluate(f"fetch('{CAJA}/permiso').then(r => r.text())"))["pedidos"]


def recibido(a):
    return json.loads(a.pag.evaluate(f"fetch('{CAJA}/mando').then(r => r.text())"))


def dice(a, paso, **mas):
    """Lo que contaría la parte nativa mientras se conectan."""
    a.pag.evaluate("o => alEnlazar(o)", {"base": CAJA, "paso": paso, **mas}); a.esperar(.35)


@prueba
def conectar_con_un_numero(nav, srv):
    print("Conectar con la tele: sale allí un número, se escribe aquí y ya no hace falta más")
    srv.reiniciar_caja()
    a = preparado(nav); a.esperar(.5)
    dlg = lambda: a.js("document.querySelector('.dialogo')?.innerText || ''")
    # El mando: la tele aún no conoce este móvil
    poner(a, "no"); a.ir("#/mando"); a.js("document.querySelector('[data-o=arriba]').click()"); a.esperar(1)
    R.comprobar("al pulsar una tecla del mando, se ofrece conectarlos", "Conectar con «Caja»" in dlg() and a.js("__enlazar") == [CAJA], dlg())
    dice(a, "numero", nombre="Caja")
    R.comprobar("pide el número que sale en la tele, y dice con qué nombre se verá este", "sale en la tele" in dlg() and "«Móvil»" in dlg(), dlg())
    a.pag.type(".cn-numero", "12345"); R.comprobar("con cinco cifras aún no manda nada", a.js("(window.__numeros || []).length") == 0)
    a.pag.type(".cn-numero", "6"); a.esperar(.2); R.comprobar("con la sexta, sí", a.js("__numeros") == ["123456"] and a.js("document.querySelector('.cn-numero').value") == "123 456")
    dice(a, "mal"); R.comprobar("si no era ese, vuelve a pedirlo solo", a.js("__enlazar.length") == 2)
    dice(a, "numero", nombre="Caja"); R.comprobar("y lo explica", "Ese no era" in dlg(), dlg())
    a.pag.type(".cn-numero", "654321"); poner(a, "si"); dice(a, "hecho", nombre="Caja", id="caja"); a.esperar(1)
    R.comprobar("conectados: se cierra y la orden de antes llega sola", dlg() == "" and {"o": "arriba"} in recibido(a), [dlg(), recibido(a)])
    # Cancelar, no contesta, versión vieja
    poner(a, "no"); a.js("document.querySelector('[data-o=ok]').click()"); a.esperar(.8); a.js("window.__dejado = 0; Nativo.enlazarDejar = () => { __dejado++; }; 0"); a.pag.click(".dialogo [data-no]"); a.esperar(.5)
    R.comprobar("cancelar: el mando dice qué falta", a.js("__dejado") == 1 and "Falta conectar" in a.js("document.querySelector('.mando').innerText"), a.js("document.querySelector('.mando').innerText"))
    a.js("document.querySelector('[data-o=ok]').click()"); a.esperar(.8); dice(a, "no"); R.comprobar("si no contesta, qué mirar y otra vez", "No contesta" in dlg() and "Probar otra vez" in dlg(), dlg())
    n = a.js("__enlazar.length"); a.pag.click(".dialogo [data-otra]"); a.esperar(.3); R.comprobar("y vuelve a llamar", a.js("__enlazar.length") == n + 1 and "Llamando" in dlg())
    dice(a, "vieja"); R.comprobar("con una versión anterior allí, lo dice", "versión anterior" in dlg(), dlg()); a.pag.click(".dialogo [data-no]"); a.esperar(.5)
    # Transmitir, y mandar la lista
    a.ir("#/inicio"); a.js("window.__c = Catalogo.items.find(i => i.t === 'Películas').c; void enviarATele(__c, 0, Teles.app[0]); 0"); a.esperar(.8); dice(a, "numero", nombre="Caja"); poner(a, "si"); dice(a, "hecho", nombre="Caja", id="caja"); a.esperar(1)
    R.comprobar("transmitir: se conectan y se abre allí", any(x.get("clave") == a.js("__c") for x in recibido(a)), recibido(a))
    poner(a, "no"); a.js("mandarListaATele()"); a.esperar(.5); a.js("document.querySelector('.dialogo [data-k]').click()"); a.esperar(.8); dice(a, "numero", nombre="Caja"); poner(a, "si"); dice(a, "hecho", nombre="Caja", id="caja"); a.esperar(1.2)
    R.comprobar("mandar la lista: lo mismo", any("lista" in x for x in recibido(a)), recibido(a))
    # Los perfiles no preguntan nada solos
    poner(a, "no"); a.js("Sync.fallidos.clear(); Sync.ultima = 0; void Sync.ahora(); 0"); a.esperar(1)
    R.comprobar("sincronizar no abre ninguna ventana: lo dice en Ajustes", dlg() == "" and "conectarlo otra vez" in a.js("textoSync()"), [dlg(), a.js("textoSync()")])
    poner(a, "si"); a.js("Sync.fallidos.clear(); void Sync.ahora(); 0"); a.esperar(1); R.comprobar("y con ellos conectados, al día", a.js("textoSync()").startswith("Al día"), a.js("textoSync()"))
    R.sin_errores(a, "conectar"); a.cerrar(); srv.reiniciar_caja()


@prueba
def aparatos_conectados(nav, srv):
    print("Encontrar una tele, los aparatos conectados y sus nombres; y nadie cambia la lista sin preguntar")
    a = preparado(nav, iphone=True, nombre="iPhone"); a.esperar(.5); dlg = lambda: a.js("document.querySelector('.dialogo')?.innerText || ''")
    a.js("window.__enlazados = []; Teles.enlazadosDe = null; localStorage.removeItem('ofrecidos'); alEncontrarTeles([{ nombre: 'Tele del salón', ip: '127.0.0.1', puerto: 8738, id: 'caja' }, { nombre: 'Portátil', ip: '127.0.0.2', puerto: 8738, id: 'pc', pc: true }])"); a.esperar(2)
    R.comprobar("al encontrar la tele, se ofrece conectarla (antes que el ordenador)", "He encontrado «Tele del salón»" in dlg(), dlg())
    R.comprobar("sin conectar no se le cuenta nada", a.js("Conexion.puntos().length + Sync.destinos().length") == 0, a.js("[Conexion.puntos(), Sync.destinos()]"))
    a.pag.click(".dialogo [data-si]"); a.esperar(.4); R.comprobar("el iPhone se pone un nombre que se distingue", a.js("Nativo.nombre()") == "iPhone de Iván", a.js("Nativo.nombre()"))
    dice(a, "numero", nombre="Tele del salón"); a.js("__enlazados = [{ id: 'caja', nombre: 'Tele del salón', papel: 'tele', por: '' }, { id: 'pc', nombre: 'Portátil', papel: 'pc', por: 'Tele del salón' }]"); dice(a, "hecho", nombre="Tele del salón", id="caja"); a.esperar(2)
    R.comprobar("el ordenador, que ya conoce la tele, no se pregunta", dlg() == "" and a.js("Teles.app.every(t => Teles.conectada(t))"), dlg())
    a.js("Eventos.lanzar('teles')"); a.esperar(1.8); R.comprobar("y no se vuelve a ofrecer", dlg() == "")
    a.ir("#/ajustes", .6); R.comprobar("en Ajustes, cómo se llama y con quién está conectado", "iPhone de Iván" in a.js("document.querySelector('[data-accion=nombre]').innerText") and "Portátil" in a.js("document.querySelector('[data-accion=conectados]').innerText"))
    a.pag.click("[data-accion=nombre]"); a.esperar(.3); a.pag.fill(".dlg-texto", "El de Iván"); a.pag.keyboard.press("Enter"); a.esperar(.5); R.comprobar("el nombre se cambia", "El de Iván" in a.js("document.querySelector('[data-accion=nombre]').innerText"))
    a.pag.click("[data-accion=conectados]"); a.esperar(.3); R.comprobar("la lista dice cómo se conoció cada uno", "Conectado con un número" in dlg() and "Por «Tele del salón»" in dlg(), dlg())
    a.pag.click(".dialogo [data-i='1']"); a.esperar(.4); a.pag.click(".dialogo [data-si]"); a.esperar(.5); R.comprobar("y se puede quitar", a.js("Teles.enlazados().map(x => x.id)") == ["caja"], a.js("Teles.enlazados()"))
    R.sin_errores(a, "aparatos conectados"); a.cerrar()
    t = preparado(nav, tele=True, nombre="Salón")
    # Una lista que llega de otro aparato habiendo ya una
    antes = t.js("Lista.fuente.url || Lista.fuente.nombre")
    t.js("window.__l = JSON.stringify({ tipo: 'url', url: 'http://otro/get.php', deQuien: 'Mi móvil' }); Nativo.listaPendiente = () => { const l = __l; __l = ''; return l; }; void revisarPendiente(); 0"); t.esperar(.5)
    R.comprobar("si ya hay una lista, pregunta y dice de quién viene", "¿Cambiar la lista?" in t.js("document.querySelector('.dialogo')?.innerText || ''") and "Mi móvil" in t.js("document.querySelector('.dialogo').innerText"), t.js("document.querySelector('.dialogo')?.innerText"))
    R.comprobar("con el foco en dejar la que hay", t.js("document.activeElement.hasAttribute('data-no') || document.querySelector('.dialogo .sel')?.hasAttribute('data-no')") is True)
    t.js("document.querySelector('.dialogo [data-no]').click()"); t.esperar(1)
    R.comprobar("«Dejar la que hay»: no cambia nada", t.js("Lista.fuente.url || Lista.fuente.nombre") == antes)
    t.js("__l = JSON.stringify({ tipo: 'url', url: 'http://otro/get.php', deQuien: 'Mi móvil' }); void revisarPendiente(); 0"); t.esperar(.5); t.js("document.querySelector('.dialogo [data-si]').click()"); t.esperar(2.5)
    R.comprobar("«Cambiarla»: se carga la nueva", "otro" in (t.js("Lista.fuente.url") or ""), t.js("JSON.stringify(Lista.fuente)"))
    t.js("__l = JSON.stringify({ tipo: 'url', url: 'http://tercera/get.php', deQuien: '' }); void revisarPendiente(); 0"); t.esperar(2.5)
    R.comprobar("con el código QR no hace falta preguntar", "tercera" in (t.js("Lista.fuente.url") or ""), t.js("JSON.stringify(Lista.fuente)"))
    R.sin_errores(t, "la lista de otro aparato"); t.cerrar()


@prueba
def guardado_danado(nav, srv):
    print("Aunque lo guardado esté dañado, la app arranca")
    a = preparado(nav)
    claves = a.js("Object.keys(localStorage).filter(k => /^[[{]/.test(localStorage.getItem(k) || ''))")
    todas = sorted(set(claves) | {"ajustes", "teles", "teles_dlna", "teles_ocultas", "caidos", "servidores_vod", "desfases", "actualizar", "mando-tele", "fuentes", "gratis", "recientes"})
    a.pag.add_init_script("if (!sessionStorage.__roto) { sessionStorage.__roto = 1; for (const k of " + json.dumps(todas) + ") localStorage.setItem(k, '{\"a\": [1, 2'); }")
    a.pag.reload(); a.esperar(3)
    R.comprobar("con todo lo guardado a medias, sale la app", a.js("!!document.querySelector('.perfil[data-id], .tarjeta, .portada')"), a.js("document.body.innerText.slice(0, 200)"))
    a.js("document.querySelector('.perfil[data-id]')?.click()"); a.esperar(1.5)
    for r in ("#/inicio", "#/s/Películas", "#/s/Deportes", "#/ajustes"):
        a.ir(r, .8); R.comprobar(f"{r} se abre", len(a.js("document.querySelector('#app').innerText")) > 40)
    R.sin_errores(a, "guardado dañado"); a.cerrar()


@prueba
def cambio_de_hora(nav, srv):
    print("Los días que cambia la hora, «hoy» y «mañana» siguen siendo hoy y mañana")
    # 25 de octubre de 2026 (España): un día de 25 horas · 28 de marzo de 2027: de 23
    for hora, nombre in ((1792878600, "la noche antes de atrasar el reloj"), (1792947600, "el día que se atrasa"), (1806188400, "el día antes de adelantarlo"), (1806274800, "el día que se adelanta")):
        a = preparado(nav, zona="Europe/Madrid", hora=hora)
        r = a.js("""(() => { const d = n => { const x = new Date(); x.setDate(x.getDate() + n); x.setHours(12, 0, 0, 0); return x; };
          return [diasHasta(d(0)), diasHasta(d(1)), diasHasta(d(-1)), diasHasta(d(2)), nombreDia(d(0)), nombreDia(d(1))].map(String); })()""")
        R.comprobar(nombre, r[:4] == ["0", "1", "-1", "2"] and r[4].lower() == "hoy" and r[5].lower() == "mañana", r)
        a.cerrar()


@prueba
def dos_reproductores(nav, srv):
    print("Abrir otra cosa con el vídeo en la ventanita: al cerrarse el de antes, el nuevo sigue en marcha")
    a = preparado(nav, nombre="Mi iPhone")
    a.js("window.__pelis = Catalogo.items.filter(i => i.t === 'Películas').slice(0, 2).map(i => i.c); void reproducirNativo(__pelis[0], 0); 0"); a.esperar(.6)
    v1 = a.js("__reproducido.vez"); a.js("rep.abierto = -1e9; void reproducirNativo(__pelis[1], 0); 0"); a.esperar(.6); v2 = a.js("__reproducido.vez")
    R.comprobar("cada vídeo tiene su número", v2 > v1, (v1, v2))
    a.js(f"alSalirDelReproductor(__pelis[0], 600, 6000, false, {{ vez: {v1} }})"); a.esperar(.4)
    R.comprobar("la cuenta sigue en uso por el nuevo", a.js("!!Conexion.viendoAqui"))
    R.comprobar("y del de antes se guarda por dónde iba", a.js("Perfil.progreso(__pelis[0]).pos") == 600, a.js("JSON.stringify(Perfil.prog)"))
    a.js(f"alSalirDelReproductor(__pelis[1], 10, 6000, false, {{ vez: {v2} }})"); a.esperar(.4)
    R.comprobar("al cerrar el nuevo, ya no", not a.js("!!Conexion.viendoAqui"))
    c = a.js("__reproducido.casa"); R.comprobar("el reproductor sabe a quién decirle que la cuenta sigue en uso", c["puntos"] == [CAJA], c)
    a.js("alAjustarSonido(__pelis[0], -0.25)"); a.js("void reproducirNativo(__pelis[0], 0); 0"); a.esperar(.5)
    R.comprobar("el sonido ajustado se recuerda para esa película", a.js("__reproducido.desfase") == -0.25, a.js("__reproducido.desfase"))
    a.js("alSalirDelReproductor(__pelis[0], 5, 6000, false, null); alAjustarSonido(__pelis[0], 0); void reproducirNativo(__pelis[0], 0); 0"); a.esperar(.5)
    R.comprobar("y se quita al volver a cero", a.js("__reproducido.desfase") == 0 and a.js("localStorage.getItem('desfases')") == "{}")
    R.sin_errores(a, "dos reproductores"); a.cerrar()


@prueba
def lo_que_se_ve_en_casa(nav, srv):
    print("Lo que se ve aquí llega a las cajas de casa en su orden, y si se pierde se repite")
    a = preparado(nav)
    a.js("""(() => { window.__l = []; window.__falla = 0; window.__a_la_vez = 0; window.__max = 0; Conexion.cajas = () => ['http://caja:1']; Teles.app = []; Conexion._envios.clear();
      Teles.pedir = async (u, r, d) => { if (!d || u + r !== 'http://caja:1/viendo') throw new Error('otra cosa'); __max = Math.max(__max, ++__a_la_vez); await new Promise(ok => setTimeout(ok, d.que ? 300 : 10)); __a_la_vez--; if (__falla-- > 0) throw new Error('se pierde'); __l.push(d.que); }; })()""")
    a.js("Conexion.avisarViendo('La 1'); Conexion.avisarViendo('La 2'); Conexion.avisarViendo('')"); a.esperar(.8)
    R.comprobar("abrir y cerrar deprisa: lo último que llega es que no se ve nada", a.js("__l.at(-1)") == "" and a.js("__max") == 1, a.js("[JSON.stringify(__l), __max].join()"))
    a.js("Conexion.avisarViendo('La 1')"); a.esperar(.5); a.js("__falla = 2; Conexion.avisarViendo('')"); a.esperar(3.6)
    R.comprobar("si se pierden dos avisos, llega el tercero", a.js("__l.at(-1)") == "" and a.js("Conexion._envios.size") == 0, a.js("JSON.stringify(__l)"))
    a.js("__falla = 9; Conexion.avisarViendo('La 2')"); a.esperar(4.5)
    R.comprobar("y si la caja está apagada, no insiste para siempre", a.js("__falla") == 6 and a.js("Conexion._envios.size") == 0, a.js("__falla"))
    a.js("clearInterval(Conexion._latido)"); R.sin_errores(a, "lo que se ve"); a.cerrar()

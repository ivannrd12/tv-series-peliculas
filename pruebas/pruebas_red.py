"""La red de casa: cada aparato lleva su firma, la tele y el ordenador lo aceptan una vez, y nadie cambia la lista sin preguntar.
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


@prueba
def permiso_en_casa(nav, srv):
    print("La tele pregunta una vez antes de dejarse usar")
    srv.reiniciar_caja()
    a = preparado(nav); a.esperar(.5)
    f = a.js("Teles.firma()")
    R.comprobar("cada aparato lleva una clave suya y su nombre", len(f.split("&")[0]) == 34 and f.endswith("n=" + a.js("encodeURIComponent(Conexion.miNombre())")) and f == a.js("Teles.firma()"), f)
    # El mando: la tele aún no lo conoce
    poner(a, "preguntando"); a.ir("#/mando"); a.js("document.querySelector('[data-o=arriba]').click()"); a.esperar(1)
    R.comprobar("el mando dice que hay que aceptarlo en la tele", "Acéptalo en" in a.js("document.querySelector('.mando').innerText"), a.js("document.querySelector('.mando').innerText"))
    R.comprobar("con su firma en la petición", any(p.startswith("/mando?t=" + f[2:34]) for p in pedidos(a)), pedidos(a))
    poner(a, "si"); a.esperar(2.2)
    R.comprobar("al aceptarlo, la orden llega sola", {"o": "arriba"} in recibido(a), recibido(a))
    poner(a, "no"); a.js("document.querySelector('[data-o=ok]').click()"); a.esperar(1)
    R.comprobar("si en la tele dicen que no, lo cuenta", "no lo han aceptado" in a.js("document.querySelector('.mando').innerText"), a.js("document.querySelector('.mando').innerText"))
    # Transmitir
    poner(a, "preguntando"); a.ir("#/inicio")
    a.js("window.__c = Catalogo.items.find(i => i.t === 'Películas').c; void enviarATele(__c, 0, Teles.app[0]); 0"); a.esperar(1)
    R.comprobar("transmitir: lo mismo", "Acéptalo en" in (a.js("document.querySelector('.nota')?.textContent") or ""), a.js("document.querySelector('.nota')?.textContent"))
    poner(a, "si"); a.esperar(2.2)
    R.comprobar("y se abre allí en cuanto se acepta", any(x.get("clave") == a.js("__c") for x in recibido(a)), recibido(a))
    # Sincronizar los perfiles: sin nadie pulsando nada, se espera y se vuelve a probar
    poner(a, "preguntando"); a.js("Sync.fallidos.clear(); Sync._esperas = 0; Sync.ultima = 0; void Sync.ahora(); 0"); a.esperar(1.5)
    R.comprobar("los perfiles: dice que falta aceptarlo", "falta aceptar" in a.js("textoSync()"), a.js("textoSync()"))
    poner(a, "si"); a.esperar(7.5)
    R.comprobar("y se ponen al día solos", a.js("textoSync()").startswith("Al día"), a.js("textoSync()"))
    # Mandar la lista
    poner(a, "preguntando"); a.js("mandarListaATele()"); a.esperar(.5); a.js("document.querySelector('.dialogo [data-ip]').click()"); a.esperar(1)
    R.comprobar("mandar la lista: también se acepta allí", "Acéptalo en" in a.js("document.querySelector('.dialogo').innerText"), a.js("document.querySelector('.dialogo').innerText"))
    poner(a, "si"); a.esperar(2.2)
    R.comprobar("y se manda", any("lista" in x for x in recibido(a)), recibido(a))
    R.sin_errores(a, "permiso en casa"); a.cerrar(); srv.reiniciar_caja()


@prueba
def aparatos_con_permiso(nav, srv):
    print("Ajustes → Aparatos con permiso, y nadie cambia la lista sin preguntar")
    t = preparado(nav, tele=True, nombre="Salón")
    t.js("""window.__permisos = [{ k: 'a', n: 'Mi móvil', si: true }, { k: 'b', n: 'Vecino', si: false }];
      Nativo.permisos = () => JSON.stringify(__permisos); Nativo.ponerPermiso = (k, n, si) => { __permisos.find(x => x.k === k).si = si; }; Nativo.quitarPermiso = k => { __permisos = __permisos.filter(x => x.k !== k); }; 0""")
    t.ir("#/ajustes")
    R.comprobar("en Ajustes dice cuántos hay", "1 aparato de casa puede usar esta tele" in t.js("document.querySelector('[data-accion=permisos]').innerText"), t.js("document.querySelector('[data-accion=permisos]')?.innerText"))
    t.js("document.querySelector('[data-accion=permisos]').click()"); t.esperar(.4)
    R.comprobar("la lista, con los que pueden primero", [x.strip() for x in t.js("[...document.querySelectorAll('.dialogo [data-i]')].map(b => b.innerText)")] == ["Mi móvil · con permiso", "Vecino · sin permiso"], t.js("document.querySelector('.dialogo').innerText"))
    t.js("document.querySelector('.dialogo [data-i=\"0\"]').click()"); t.esperar(.3); t.js("document.querySelector('.dialogo [data-cambiar]').click()"); t.esperar(.4)
    R.comprobar("se le puede quitar", t.js("__permisos[0].si") is False)
    t.js("document.querySelector('.dialogo [data-i=\"1\"]').click()"); t.esperar(.3); t.js("document.querySelector('.dialogo [data-olvidar]').click()"); t.esperar(.4)
    R.comprobar("u olvidarlo", t.js("__permisos.length") == 1)
    t.js("document.querySelector('.dialogo [data-no]').click()"); t.esperar(.4)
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
    R.sin_errores(t, "aparatos con permiso"); t.cerrar()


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
    c = a.js("__reproducido.casa"); R.comprobar("el reproductor sabe a quién decirle que la cuenta sigue en uso", c["puntos"] and c["aparato"] == "Mi iPhone" and c["firma"].startswith("t="), c)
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
      pedir = async (u, d) => { if (!d || !u.includes('caja:1/viendo')) throw new Error('otra cosa'); __max = Math.max(__max, ++__a_la_vez); await new Promise(ok => setTimeout(ok, d.que ? 300 : 10)); __a_la_vez--; if (__falla-- > 0) throw new Error('se pierde'); __l.push(d.que); }; })()""")
    a.js("Conexion.avisarViendo('La 1'); Conexion.avisarViendo('La 2'); Conexion.avisarViendo('')"); a.esperar(.8)
    R.comprobar("abrir y cerrar deprisa: lo último que llega es que no se ve nada", a.js("__l.at(-1)") == "" and a.js("__max") == 1, a.js("[JSON.stringify(__l), __max].join()"))
    a.js("Conexion.avisarViendo('La 1')"); a.esperar(.5); a.js("__falla = 2; Conexion.avisarViendo('')"); a.esperar(3.6)
    R.comprobar("si se pierden dos avisos, llega el tercero", a.js("__l.at(-1)") == "" and a.js("Conexion._envios.size") == 0, a.js("JSON.stringify(__l)"))
    a.js("__falla = 9; Conexion.avisarViendo('La 2')"); a.esperar(4.5)
    R.comprobar("y si la caja está apagada, no insiste para siempre", a.js("__falla") == 6 and a.js("Conexion._envios.size") == 0, a.js("__falla"))
    a.js("clearInterval(Conexion._latido)"); R.sin_errores(a, "lo que se ve"); a.cerrar()

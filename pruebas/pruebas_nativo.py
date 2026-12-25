"""
pruebas_nativo.py — Lo que hace la app de verdad (Android y ordenador) visto desde la web:
descargas y grabaciones («Guardado») y actualizar la app desde la propia app.
"""
import json

from pruebas import R, prueba, preparado, red_320

# Descargas en todos los estados, como las cuenta Android (Descargas.java) y el ordenador (nativo/descargas.js)
BAJADAS = """(() => {
  const ps = Catalogo.items.filter(i => i.t === 'Películas' && i.u).slice(0, 5), s = Catalogo.items.find(i => i.t === 'Series' && i.eps?.length > 2), eps = s.eps.slice(0, 3);
  window.__ps = ps.map(p => p.c); window.__serie = s.c; window.__eps = eps.map(e => e.c); window.__hechas = []; window.__borradas = []; window.__paradas = [];
  const t = Date.now(), d = (clave, titulo, sub, estado, mas = {}) => ({ clave, titulo, sub, estado, progreso: estado === 'lista' ? 1 : 0, mb: 900, t, ...mas });
  window.__baj = [d(ps[0].c, ps[0].n, '1999', 'lista', { mb: 1843, dur: 6900 }), d(ps[1].c, ps[1].n, '', 'bajando', { progreso: .42 }), d(ps[2].c, ps[2].n, '', 'pausada', { progreso: .17, motivo: 'wifi' }),
    d(ps[3].c, ps[3].n, '', 'error', { motivo: 'No queda sitio en el móvil' }), d(ps[4].c, ps[4].n, '', 'pausada', { motivo: 'cola' }),
    ...eps.map((e, i) => d(e.c, s.n, e.t, 'lista', { mb: 600 + i, t: t - i })), d('mov:x|Ya no está', 'Ya no está', '2019', 'lista')];
  Object.assign(Nativo, { descargas: () => JSON.stringify(__baj), descargada: c => __baj.some(x => x.clave === c && x.estado === 'lista') ? 'file:///m/' + encodeURIComponent(c) + '.mp4' : '',
    descargar: j => { const x = JSON.parse(j); __hechas.push(x); const y = __baj.find(z => z.clave === x.clave); if (y) Object.assign(y, { estado: 'pausada', motivo: 'cola' }); },
    pausarDescarga: (c, si) => { __paradas.push([c, si]); const y = __baj.find(z => z.clave === c); Object.assign(y, si ? { estado: 'pausada', motivo: 'mano' } : { estado: 'bajando', motivo: '' }); },
    borrarDescarga: c => { __borradas.push(c); __baj = __baj.filter(x => x.clave !== c); } });
  window.__grabaciones = [{ id: 'g1', titulo: 'Partido', canal: 'La 1', clave: Catalogo.items.find(i => i.d).c, ini: t - 9e6, fin: t - 5e6, estado: 'lista', bytes: 2e9, archivo: '/m/g1.ts' },
    { id: 'g2', titulo: 'Concurso', canal: 'La 1', ini: t + 9e6, fin: t + 12e6, estado: 'programada', bytes: 0, archivo: '/m/g2.ts' },
    { id: 'g3', titulo: 'Informe', canal: 'La 1', ini: t - 1e6, fin: t + 2e6, estado: 'grabando', bytes: 5e8, archivo: '/m/g3.ts' },
    { id: 'g4', titulo: 'Fallida', canal: 'La 1', ini: t - 99e6, fin: t - 95e6, estado: 'fallo', motivo: 'El móvil estaba apagado', bytes: 0, archivo: '/m/g4.ts' }];
})()"""


def tocar(a, texto):
    """Tocar con el dedo en mitad de la fila que lleva ese título (lo que haya ahí, sea lo que sea). Devuelve dónde ha tocado."""
    x = a.js(f"""(t => {{ const b = [...document.querySelectorAll('#contenido b')].find(e => e.textContent.trim().startsWith(t)); if (!b) return null;
      b.scrollIntoView({{ block: 'center' }}); const r = b.getBoundingClientRect(); return [Math.min(r.left + 12, innerWidth - 4), r.top + r.height / 2]; }})({json.dumps(texto)})""")
    if x:
        a.esperar(.2); a.pag.mouse.click(*x); a.esperar(.5)
    return x


@prueba
def guardado_se_ve(nav, srv):
    print("Guardado: lo bajado se ve de un toque, sin texto raro")
    a = preparado(nav); a.js(BAJADAS); a.ir("#/s/Guardado", .8)
    t = a.js("document.querySelector('#contenido').innerText")
    R.comprobar("no sale código en la pantalla", "<svg" not in t and "viewBox" not in t, t[:200])
    R.comprobar("nada se sale por la derecha", a.js("[...document.querySelectorAll('#contenido button, #contenido small, #contenido b')].every(e => !e.offsetWidth || e.closest('.chips') || e.getBoundingClientRect().right <= innerWidth + 1)"))
    peli = a.js("Catalogo.porClave.get(__ps[0]).n")
    R.comprobar("la peli bajada está", tocar(a, peli) is not None)
    r = a.js("window.__reproducido")
    R.comprobar("tocar la fila la reproduce, desde el archivo", bool(r) and r["urls"][0].startswith("file:///m/"), r and r["urls"])
    if not a.js("!!document.querySelector('.guardada')"): return a.cerrar()                      # (la pantalla de antes)
    R.comprobar("sin gastar la cuenta ni salir «en uso» en los demás", r["gratis"] and r["libre"] and not a.js("Conexion.viendoAqui"))
    # Se deja a medias: al volver, por donde iba, y se nota en la fila
    a.js("alSalirDelReproductor(__ps[0], 2460, 6900, false, { bien: [__ps[0]], fallos: [], va: 0 })"); a.esperar(.6)
    fila = lambda c: a.js(f"[...document.querySelectorAll('.guardada')].find(b => b.dataset.clave === {c}).innerText")
    R.comprobar("la fila dice lo que queda y lo que ocupa", "Quedan 1 h 14 min · 1,9 GB" in fila("__ps[0]"), fila("__ps[0]"))
    a.js("window.__reproducido = null"); tocar(a, peli)
    R.comprobar("y al tocarla otra vez sigue por ahí", a.js("window.__reproducido?.inicio") == 2460, a.js("window.__reproducido?.inicio"))
    a.js("alSalirDelReproductor(__ps[0], 2460, 6900, false, null)"); a.esperar(.4)
    # Lo que ya no está en la lista del proveedor también se ve, y también se reanuda
    a.js("window.__reproducido = null"); tocar(a, "Ya no está"); r = a.js("window.__reproducido")
    R.comprobar("lo que ya no está en la lista se ve igual", bool(r) and "Ya%20no" in r["urls"][0], r and r["urls"])
    a.js("alSalirDelReproductor('mov:x|Ya no está', 600, 5000, false, null); window.__reproducido = null"); a.esperar(.5); tocar(a, "Ya no está")
    R.comprobar("y se reanuda", a.js("window.__reproducido?.inicio") == 600, a.js("window.__reproducido?.inicio"))
    a.js("alSalirDelReproductor('mov:x|Ya no está', 600, 5000, false, null); window.__reproducido = null"); a.esperar(.4)
    # Grabaciones: igual
    tocar(a, "Partido"); a.js("alSalirDelReproductor('g1', 700, 4000, false, null); window.__reproducido = null"); a.esperar(.5); tocar(a, "Partido"); r = a.js("window.__reproducido")
    R.comprobar("una grabación se ve al tocarla y también se reanuda", bool(r) and r["urls"][0] == "/m/g1.ts" and r["inicio"] == 700, r and [r["urls"], r["inicio"]])
    a.js("alSalirDelReproductor('g1', 700, 4000, false, null); window.__reproducido = null"); a.esperar(.4)
    # Cada estado, con su frase corta
    R.comprobar("cada una dice cómo va", all(x in a.js("document.querySelector('.guardado').innerText") for x in ["Descargando, 42 % de", "Esperando la Wi‑Fi, 17 %", "En cola", "No queda sitio en el móvil", "Se grabará", "Grabando hasta", "El móvil estaba apagado"]), a.js("document.querySelector('.guardado').innerText"))
    R.comprobar("una línea por fila", a.js("[...document.querySelectorAll('.gd-linea')].every(e => e.offsetHeight < 24)"))
    R.comprobar("los capítulos, juntos y en orden", a.js("[...document.querySelectorAll('.gd-serie .guardada')].map(b => b.dataset.clave).join()") == a.js("__eps.join()"))
    R.comprobar("botones de 44 px", a.js("[...document.querySelectorAll('.gd-mas')].every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44)"))
    # Mientras baja: cambia el texto y la barra, pero la fila es la misma (un toque no se pierde)
    a.js("window.__fila = [...document.querySelectorAll('.guardada')].find(b => b.dataset.clave === __ps[1]); __baj[1].progreso = .55"); a.esperar(2.6)
    R.comprobar("el progreso se pone al día sin repintar la fila", "55 %" in fila("__ps[1]") and a.js("document.contains(window.__fila)"), fila("__ps[1]"))
    # El menú de los tres puntos
    menu = lambda c: a.js(f"(async () => {{ [...document.querySelectorAll('.gd-mas')].find(b => b.dataset.mas === {c}).click(); await new Promise(r => setTimeout(r, 300)); return [...document.querySelectorAll('.dialogo .dlg-opcion')].map(b => b.innerText); }})()")
    elegir = lambda t: (a.js(f"[...document.querySelectorAll('.dialogo .dlg-opcion')].find(b => b.innerText.includes({json.dumps(t)})).click()"), a.esperar(.6))
    m = menu("__ps[1]"); R.comprobar("bajándose: pausar o cancelar", "Pausar" in m and "Cancelar la descarga" in m, m)
    elegir("Pausar"); R.comprobar("se pausa", a.js("__paradas.at(-1).join()") == a.js("__ps[1] + ',true'") and "En pausa, 55 %" in fila("__ps[1]"), fila("__ps[1]"))
    m = menu("__ps[1]"); elegir("Seguir descargando"); R.comprobar("y sigue", "Descargando" in fila("__ps[1]"), [m, fila("__ps[1]")])
    tocar(a, a.js("Catalogo.porClave.get(__ps[3]).n")); a.esperar(.3)
    R.comprobar("tocar una que falló la vuelve a bajar", a.js("__hechas.at(-1)?.clave === __ps[3]") and "En cola" in fila("__ps[3]"), fila("__ps[3]"))
    R.comprobar("con las direcciones de ahora, sin la contraseña", "{U}/{P}" in a.js("__hechas.at(-1).url"), a.js("__hechas.at(-1).url"))
    menu("__ps[0]"); elegir("Borrar la descarga"); a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(1)
    R.comprobar("borrar pregunta, la borra y desaparece de la pantalla", a.js("__borradas.includes(__ps[0]) && ![...document.querySelectorAll('.guardada')].some(b => b.dataset.clave === __ps[0])"))
    a.js("document.querySelector('.gd-serie .gd-mas').click()"); a.esperar(.4); elegir("Borrar los que hay bajados"); a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(1)
    R.comprobar("una serie entera se borra de una vez", a.js("__eps.every(e => __borradas.includes(e)) && !document.querySelector('.gd-serie')"))
    # Dejar el dedo puesto abre el mismo menú y no la reproduce al soltar
    a.js("window.__reproducido = null; { const b = [...document.querySelectorAll('.guardada')].find(b => b.dataset.clave.includes('Ya no')); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(), t = new Touch({ identifier: 1, target: b, clientX: r.left + 20, clientY: r.top + 20 }); b.dispatchEvent(new TouchEvent('touchstart', { touches: [t], bubbles: true })); window.__b = b; }"); a.esperar(.9)
    a.js("__b.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true })); __b.click()"); a.esperar(.3)
    R.comprobar("dejar el dedo puesto abre el menú y no la reproduce", a.js("!!document.querySelector('.dialogo .dlg-opcion') && !window.__reproducido"))
    a.js("cerrarDialogo()"); a.esperar(.4)
    a.ir("#/mio", .6); R.comprobar("en «Lo mío» se cuentan solo los que ya se pueden ver", "2 vídeos" in a.js("document.querySelector('[data-ir=\"#/s/Guardado\"]').innerText"), a.js("document.querySelector('[data-ir=\"#/s/Guardado\"]').innerText"))
    R.sin_errores(a, "guardado"); a.cerrar()


@prueba
def descargada_desde_todas_partes(nav, srv):
    print("Una peli descargada, desde su ficha y desde «Seguir viendo»: el archivo, sin preguntar por la cuenta")
    a = preparado(nav); a.js(BAJADAS)
    a.js("window.__proveedor = { enUso: 1, maximo: 1, caduca: Date.now() / 1000 + 9e6 }; Conexion.yaSabido = () => ({ libre: false, quien: 'Tele salón', enUso: 1, maximo: 1 })")
    a.ir("#/ficha/" + a.js("encodeURIComponent(__ps[0])"), .8); a.pag.click("#play"); a.esperar(.6)
    R.comprobar("desde la ficha, con la cuenta ocupada: se ve sin preguntar", a.js("window.__reproducido?.urls[0] || ''").startswith("file:") and not a.js("!!document.querySelector('.dialogo')"), a.js("document.querySelector('.dialogo')?.innerText"))
    a.js("alSalirDelReproductor(__ps[0], 1200, 6900, false, { bien: [__ps[0]], fallos: [], va: 0 }); window.__reproducido = null"); a.esperar(.6)
    R.comprobar("la ficha ofrece seguir", "20:00" in a.pag.inner_text("#play"), a.pag.inner_text("#play"))
    a.pag.click("#play"); a.esperar(.4); R.comprobar("y sigue por ahí, del archivo", a.js("window.__reproducido?.inicio") == 1200 and a.js("window.__reproducido.urls.length") == 1)
    a.js("alSalirDelReproductor(__ps[0], 1200, 6900, false, null); window.__reproducido = null")
    R.comprobar("no se apunta como si viniera de un servidor", a.js("Object.keys(Servidores.buenos).length") == 0)
    # Un capítulo a medias, desde Inicio
    a.js("Perfil.guardarProgreso(__eps[0], 300, 2400)"); a.ir("#/inicio", 1)
    a.js("[...document.querySelectorAll('.tarjeta.ancha')].find(b => b.dataset.clave === __eps[0]).click()"); a.esperar(.6)
    R.comprobar("desde «Seguir viendo», igual", a.js("window.__reproducido?.urls[0] || ''").startswith("file:") and a.js("window.__reproducido.inicio") == 300, a.js("document.querySelector('.dialogo')?.innerText"))
    # Acaba: el siguiente también está bajado
    a.js("window.__reproducido = null; alSalirDelReproductor(__eps[0], 2400, 2400, true, { bien: [], fallos: [], va: 0 })"); a.esperar(.6)
    R.comprobar("al acabar sigue con el siguiente bajado", a.js("window.__reproducido?.clave") == a.js("__eps[1]") and a.js("window.__reproducido.urls[0]").startswith("file:"), a.js("window.__reproducido?.clave"))
    # Y si el siguiente no está bajado y no hay internet, no se intenta
    a.ctx.set_offline(True); a.js("alSalirDelReproductor(__eps[1], 100, 2400, false, null); window.__reproducido = null; __baj = __baj.filter(x => x.clave !== __eps[1]); reproducirNativo(__eps[0], 0)"); a.esperar(.3)
    R.comprobar("sin internet no ofrece un siguiente que no está bajado", a.js("window.__reproducido.sig") == "" and a.js("rep.datos.siguiente") is None, a.js("window.__reproducido.sig"))
    a.js("alSalirDelReproductor(__eps[0], 100, 2400, false, null)"); a.ctx.set_offline(False)
    R.sin_errores(a, "descargada desde todas partes"); a.cerrar()


@prueba
def actualizar_de_un_toque(nav, srv):
    print("Actualizar: se pulsa una vez; lo de Google y el permiso no son errores")
    a = preparado(nav); red_320(a)
    a.js("""window.__pedidas = []; window.__sigue = 0; window.__cancelada = 0; window.__marcha = '';
      Object.assign(Nativo, { actualizar: j => __pedidas.push(JSON.parse(j)), actualizando: () => __marcha, seguirActualizando: () => __sigue++, cancelarActualizar: () => __cancelada++ })""")
    texto = lambda: a.js("document.querySelector('.dialogo')?.innerText || ''"); botones = lambda: a.js("[...document.querySelectorAll('.dialogo .dlg-botones button')].map(b => b.innerText)")
    paso = lambda e, v="": (a.js(f"alActualizar({json.dumps(e)}, {json.dumps(v)})"), a.esperar(.15))
    a.js("avisarVersion()"); a.esperar(.8); a.pag.click(".dialogo [data-si]"); a.esperar(.3)
    R.comprobar("pide la versión con su huella", a.js("__pedidas.length") == 1 and a.js("__pedidas[0].version") == "9.1", a.js("__pedidas"))
    paso("permiso"); R.comprobar("el permiso: qué activar y que sigue sola", "Telón" in texto() and "sigue sola" in texto() and "Abrir esa pantalla" in botones(), texto())
    a.pag.click(".dialogo [data-b=permiso]"); R.comprobar("y se puede volver a abrir esa pantalla", a.js("__sigue") == 1)
    paso("bajando", "42"); R.comprobar("dado el permiso, descarga sin pulsar nada", "42 %" in texto() and a.js("__pedidas.length") == 1)
    paso("instalando"); paso("google", "23"); t = texto()
    R.comprobar("si Google la para, no es un error", "Google está comprobando la app" in t and "sola" in t and "error" not in t.lower() and "Reintentar" not in botones() and not a.js("!!document.querySelector('#act-texto.error')"), t)
    a.esperar(2.3); n = int(a.js("document.querySelector('[data-cuenta]').textContent")); R.comprobar("con su cuenta atrás", n in (20, 21, 22), n)
    paso("preguntando"); R.comprobar("con el aviso de Android delante no se dice que ha fallado", "Actualizar" in texto() and "No se ha" not in texto(), texto())
    paso("preguntando", "otra"); a.pag.click(".dialogo [data-b=aviso]"); R.comprobar("si se cerró sin contestar, se vuelve a abrir", a.js("__sigue") == 2)
    paso("cancelada"); R.comprobar("decir que no tampoco es un error", "cuando quieras" in texto() and not a.js("!!document.querySelector('#act-texto.error')") and "Actualizar" in botones(), texto())
    a.pag.click(".dialogo [data-b=actualizar]"); a.esperar(.3); R.comprobar("y se puede volver a pedir", a.js("__pedidas.length") == 2)
    paso("error", "Google Play Protect no ha dejado instalarla. <b>x</b>"); R.comprobar("un fallo de verdad: qué hacer, reintentar o a mano", "<b>x</b>" in texto() and botones() == ["Descargar a mano", "Reintentar"], [texto(), botones()])
    a.pag.click(".dialogo [data-b=otra]"); a.esperar(.3); R.comprobar("reintentar la pide otra vez", a.js("__pedidas.length") == 3)
    paso("repite", "9"); a.pag.click(".dialogo [data-b=dejar]"); a.esperar(.4); R.comprobar("se puede dejar para luego", a.js("__cancelada") == 1 and not a.js("!!document.querySelector('.dialogo')"))
    # Android cierra la app al dar el permiso (o por memoria): al volver se ve por dónde va
    a.js("__marcha = JSON.stringify({ estado: 'google', valor: '12', version: '9.1' }); alVolverALaApp()"); a.esperar(.4)
    R.comprobar("al volver a la app se ve por dónde va, sin volver a pedirla", "Google está" in texto() and "9.1" in texto() and a.js("__pedidas.length") == 3, texto())
    a.js("cerrarDialogo()"); a.esperar(.4); a.js("__marcha = JSON.stringify({ estado: 'bajando', valor: '12', version: '9.1' }); alVolverALaApp()"); a.esperar(.3)
    R.comprobar("pero si solo está bajando no molesta", not a.js("!!document.querySelector('.dialogo')"))
    a.js("dialogoActualizar()"); a.esperar(.3); R.comprobar("tocar el aviso de Inicio enseña el progreso, no la pide otra vez", "12 %" in texto() and a.js("__pedidas.length") == 3, texto())
    a.js("cerrarDialogo()"); a.esperar(.4)
    # Ya instalada: se dice una vez
    a.js("__marcha = ''; Nativo.version = () => '9.1'; avisarVersion()"); a.esperar(.5)
    R.comprobar("al abrirse ya actualizada, lo dice", "se ha actualizado a la 9.1" in a.js("document.querySelector('.nota')?.textContent || ''"), a.js("document.querySelector('.nota')?.textContent"))
    R.comprobar("y solo una vez", a.js("Actualizar.reciente()") == "")
    R.sin_errores(a, "actualizar de un toque"); a.cerrar()
    # En la tele, con el mando
    t = preparado(nav, tele=True); red_320(t); t.js("window.__n = 0; Nativo.actualizar = () => __n++; Nativo.seguirActualizando = () => { window.__s = 1; }; avisarVersion()"); t.esperar(.8)
    t.pag.keyboard.press("Enter"); t.esperar(.4); t.js("alActualizar('permiso', '')"); t.esperar(.2)
    R.comprobar("tele: OK en «Actualizar» y el botón que toca queda elegido", t.js("__n") == 1 and t.js("document.activeElement.dataset.b") == "permiso", t.js("document.activeElement.outerHTML"))
    t.pag.keyboard.press("Enter"); t.js("alActualizar('google', '5')"); t.esperar(.2); R.comprobar("y nunca se queda sin nada elegido", t.js("window.__s") == 1 and t.js("document.activeElement.dataset.b") == "dejar")
    R.sin_errores(t, "actualizar (tele)"); t.cerrar()

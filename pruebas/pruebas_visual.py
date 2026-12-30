"""Cosas que se ven mal: avatares encimados, filas que se mueven solas al entrar, la pantalla que se amplía con dos toques. Y el paso de la
clave de TMDB en la bienvenida. (Las filas solo vibraban en el motor del iPhone: aquí se mira que no se pueda repetir la causa.)"""
from pruebas import R, preparado, prueba

ENCIMA = """(() => { const l = [...document.querySelectorAll('.av-op')].map(b => b.getBoundingClientRect()); let n = 0;
  for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length; k++) { const x = l[i], y = l[k]; if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) n++; }
  return [l.length, n, Math.round(l[0].width - l[0].height)]; })()"""


def responda(a):
    """TMDB lo simula Python, y solo contesta mientras se le pregunta algo a la página."""
    for _ in range(12): a.js("1"); a.esperar(.1)


@prueba
def avatares_en_su_sitio(nav, srv):
    print("Los avatares para elegir, cada uno en su sitio en cualquier pantalla")
    a = preparado(nav)
    a.js("elegirAvatar({ ...Perfil.ficha, sugerido: 'x_zoe' }, () => {})"); a.esperar(.5)
    for w, h in ((390, 844), (390, 660), (360, 640), (844, 390), (1024, 600), (1280, 720), (1366, 650), (1920, 1080)):
        a.pag.set_viewport_size({"width": w, "height": h}); a.esperar(.25); n, mal, torcido = a.js(ENCIMA)
        R.comprobar(f"a {w}×{h}, ninguno encima de otro y redondos", n > 20 and mal == 0 and torcido == 0, [n, mal, torcido])
        R.comprobar(f"a {w}×{h}, se llega a «Listo» sin salirse", a.js("(b => b.bottom <= innerHeight && b.top > 0)(document.querySelector('.dialogo [data-si]').getBoundingClientRect())"))
    R.sin_errores(a, "avatares"); a.cerrar()


@prueba
def quieto(nav, srv):
    print("Al cambiar de sección las filas no se mueven solas, y dos toques no amplían ni repintan")
    a = preparado(nav, iphone=True)
    R.comprobar("la pantalla no se puede ampliar", "user-scalable=no" in a.js("document.querySelector('meta[name=viewport]').content"))
    # El iPhone ajusta la fila a sus tarjetas contando lo que se mueven: ninguna tarjeta puede entrar moviéndose ella
    a.ir("#/cine", 0); a.js("new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)))")
    m = a.js("[...document.querySelectorAll('.fila > *')].filter(e => e.getAnimations().length).length"); d = a.js("document.getAnimations().filter(x => x.animationName === 'llega').length")
    R.comprobar("lo que se anima es lo de dentro, no la tarjeta", m == 0 and d > 0, [m, d]); a.esperar(1)
    a.ir("#/s/Deportes", 1); a.js("window.__c = document.querySelector('#contenido')")
    a.js("[...document.querySelectorAll('.pestanas [data-s]')].find(b => b.dataset.s === 'Deportes').click()"); a.esperar(.4)
    R.comprobar("pulsar otra vez Deportes no lo pinta todo de nuevo", a.js("document.querySelector('#contenido') === window.__c"))
    R.sin_errores(a, "quieto"); a.cerrar()


@prueba
def bienvenida_tmdb(nav, srv):
    print("La bienvenida: para qué es la clave de TMDB, y ponerla allí")
    a = preparado(nav); a.js("localStorage.removeItem('tmdb'); Bienvenida.abrir()"); a.esperar(.5)
    hoja = "[...document.querySelectorAll('.bv-hoja')].find(h => h.querySelector('.tm-da'))"
    t = a.js(f"{hoja}?.innerText || ''")
    R.comprobar("explica qué da: carátulas, sinopsis, géneros, actores y plataformas", all(x in t for x in ("Carátulas", "Sinopsis", "Géneros", "actor", "plataformas")), t[:300])
    R.comprobar("y cómo se consigue, gratis", "themoviedb.org" in t and "gratis" in t, t[-400:])
    a.js(f"(h => {{ h.querySelector('input').value = 'mala'; h.querySelector('[data-guardar]').click(); }})({hoja})"); responda(a)
    R.comprobar("una clave mala no se guarda, y lo dice", "no es válida" in a.js(f"{hoja}.innerText") and not a.js("localStorage.getItem('tmdb')"), [a.js(f"{hoja}.innerText.slice(-300)"), a.js("localStorage.getItem('tmdb')")])
    a.js(f"(h => {{ h.querySelector('input').value = 'a'.repeat(32); h.querySelector('[data-guardar]').click(); }})({hoja})"); responda(a)
    R.comprobar("una buena, sí, y se nota", a.js("localStorage.getItem('tmdb')") == "a" * 32 and "Ya tienes puesta la clave" in a.js(f"{hoja}.innerText"))
    n = a.js(f"+{hoja}.dataset.n"); a.js("cerrarDialogo()"); a.esperar(.5); a.js(f"Bienvenida.abrir({n})"); a.esperar(.6)
    R.comprobar("abrirla por un paso enseña ese paso", a.js(f"Math.abs({hoja}.getBoundingClientRect().left - document.querySelector('.bv-pista').getBoundingClientRect().left) < 2"))
    R.sin_errores(a, "bienvenida TMDB"); a.cerrar()


@prueba
def encontrar_aparatos(nav, srv):
    print("iPhone: encontrar la tele y el ordenador")
    a = preparado(nav, iphone=True); a.js("Nativo.telePorIp = undefined; Nativo.emitir = undefined; Teles.app = []; Teles.dlna = []; localStorage.removeItem('teles'); Nativo.buscarTeles = () => setTimeout(() => { alFaltarRedLocal(true); alEncontrarTeles([]); }, 100)")
    a.js("menuDestino()"); a.esperar(.5); t = a.js("document.querySelector('.menu-destino').innerText")
    R.comprobar("si iOS no deja mirar la Wi‑Fi, dice dónde se arregla", "Red local" in t and "reinicia" in t and a.js("!!document.querySelector('[data-permiso]')"), t)
    a.js("document.querySelector('[data-permiso]').click()"); R.comprobar("con un botón que lleva allí", a.js("window.__ajustes") is True)
    a.pag.fill("#ip-tele", "127.0.0.1"); a.js("pedir = (u => (x, ...r) => x.endsWith('/hola') ? Promise.resolve({ nombre: 'Tele salón' }) : u(x, ...r))(pedir); 0"); a.pag.click("#anadir-tele"); a.esperar(.5)
    R.comprobar("y se puede poner su dirección a mano", a.js("Teles.app.length === 1 && Teles.elegida()?.nombre === 'Tele salón'"), a.js("Teles.app"))
    R.sin_errores(a, "encontrar aparatos"); a.cerrar()
    p = preparado(nav, escritorio=True); p.js("window.__cf = []; Nativo.cortafuegos = x => { __cf.push(!!x); setTimeout(() => alCortafuegos(x ? 'bien' : 'cerrado', !!x), 50); }; localStorage.removeItem('aviso-cortafuegos'); Cortafuegos.mirar()"); p.esperar(.5)
    R.comprobar("ordenador: si Windows no deja llegar a los móviles, lo ofrece una vez", "encuentre este ordenador" in p.js("document.querySelector('.dialogo')?.innerText || ''"))
    p.js("document.querySelector('.dialogo [data-si]').click()"); p.esperar(.6); R.comprobar("y al permitirlo, listo", p.js("__cf") == [False, True] and p.js("Cortafuegos.estado") == "bien", p.js("__cf"))
    p.js("Cortafuegos.mirar()"); p.esperar(.3); p.ir("#/ajustes", 1); R.comprobar("no vuelve a preguntar, pero queda en Ajustes", p.js("!document.querySelector('.dialogo') && !!document.querySelector('[data-accion=cortafuegos]')"))
    R.sin_errores(p, "cortafuegos"); p.cerrar()


@prueba
def al_dia_en_el_iphone(nav, srv):
    print("iPhone: ponerse al día desde la app")
    a = preparado(nav, iphone=True); h = "sha256:" + "a" * 64
    a.js("Nativo.version = () => '3.27'; Nativo.versionInstalada = () => '3.27'; Nativo.tipoInstalacion = () => 'iphone'; window.__pedido = null; Nativo.actualizar = j => { window.__pedido = JSON.parse(j); setTimeout(() => alActualizar('bajando', '40'), 50); }; 0")
    r = {"tag_name": "v3.28", "body": "## 3.28\n- **Una mejora**", "assets": [{"name": "TVSP-3.28-iphone.ipa", "digest": h, "size": 30e6, "browser_download_url": "ipa"}, {"name": "TVSP-3.28-interfaz-3.27.bin", "digest": h, "size": 1e6, "browser_download_url": "bin"}]}
    v = a.pag.evaluate("r => Actualizar.leer(r)", r); R.comprobar("si basta con la interfaz, se baja solo eso", v and v["url"] == "bin" and v["interfaz"], v)
    r["assets"][1]["name"] = "TVSP-3.28-interfaz-3.28.bin"; w = a.pag.evaluate("r => Actualizar.leer(r)", r); R.comprobar("si necesita la app nueva, hay que instalarla", w and w["url"] == "ipa" and not w.get("interfaz"), w)
    a.pag.evaluate("v => dialogoActualizar(v)", v); a.esperar(.5); t = a.js("document.querySelector('.dialogo').innerText")
    R.comprobar("se ofrece como en los demás, sin cables", "sin cables" in t and "Actualizar" in t and "iloader" not in t, t)
    a.js("document.querySelector('.dialogo [data-si]').click()"); a.esperar(.6)
    R.comprobar("y al pulsar se pone", a.js("__pedido?.version") == "3.28" and "40" in a.js("document.querySelector('#act-texto').innerText"), a.js("__pedido"))
    R.sin_errores(a, "al día en el iPhone"); a.cerrar()

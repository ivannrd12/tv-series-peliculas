"""Lo de cada uno: el idioma, los géneros y los deportes que se eligen, lo que se recomienda con ello, la bienvenida que se pasa con el dedo,
los avatares, los canales en su sitio y las filas que no se mueven de arriba abajo."""
from arnes import Aparato
from pruebas import GUIA_FALSA, R, preparado, prueba

# 60 películas en castellano (las 20 primeras, también en latino) y 40 solo en latino, con géneros como los mandan los proveedores
CINE = """(() => { const m = (k, n, idi, gen) => ['mov:' + idi + '|' + n, 'P', n, 'http://img/' + n.replace(/ /g, '') + '.jpg', String(1990 + k % 36), idi === 'es' ? 'Castellano' : 'Latino', idi === 'es' ? '[ES] CINE' : 'CINE LATINO', 'http://s/movie/{U}/{P}/' + idi + k + '.mkv', k, gen, 6 + k % 30 / 10, 'Sinopsis'];
  const G = ['Action & Adventure', 'Comedia, Romance', 'Terror,Thriller', 'Sci-Fi & Fantasy', 'Crimen / Drama', 'Боевик,动作'], it = [];
  for (let k = 0; k < 60; k++) { it.push(m(k, 'Peli ' + k, 'es', G[k % 6])); if (k < 20) it.push(m(k + 500, 'Peli ' + k, 'lat', G[k % 6])); }
  for (let k = 0; k < 40; k++) it.push(m(k + 900, 'Solo latino ' + k, 'lat', G[k % 5]));
  const dep = Catalogo.items.filter(i => i.d).map(i => [i.c, i.t === 'TV' ? 'T' : 'D', i.n, i.l, '', i.cat, i.g, i.u, i.o, '', 0, '']);
  Catalogo.cargar({ items: [...dep, ...it], eps: {}, epg: { base: 0, canales: {} } }); })()"""


@prueba
def idioma_preferido(nav, srv):
    print("El idioma se elige una vez: las listas salen en el tuyo, y dentro de la ficha se cambia")
    a = preparado(nav); a.js(CINE); a.esperar(.4)
    nombres = lambda: a.js("estado.items.map(i => i.n)")
    a.ir("#/s/Películas", 1)
    R.comprobar("de serie, castellano: 60 películas, ninguna solo en latino", a.js("estado.total") == 60 and not any("latino" in n for n in nombres()), [a.js("estado.total"), nombres()[:5]])
    a.js("Gustos.ponerIdioma('Latino')"); a.ir("#/", .5); a.ir("#/s/Películas", 1)
    R.comprobar("con latino, las 60 que lo están (20 de ellas, en los dos)", a.js("estado.total") == 60 and any("Solo latino" in n for n in nombres()), a.js("estado.total"))
    a.js("Gustos.ponerIdioma('Castellano')"); a.ir("#/ficha/" + a.js("encodeURIComponent(Catalogo.items.find(i => i.n === 'Peli 3' && /es\\|/.test(i.c)).c)"), 1)
    t = a.js("document.querySelector('.ficha').innerText"); R.comprobar("la ficha de una que está en los dos deja cambiar", "Castellano" in t and "Latino" in t, t[:300])
    a.ir("#/buscar", .6); a.pag.evaluate("t => { const q = document.querySelector('#q'); q.readOnly = false; q.value = t; q.dispatchEvent(new Event('input')); }", "solo latino 7"); a.esperar(1)
    R.comprobar("al buscar sale todo, y dice en qué idioma está", "Solo latino 7" in a.js("document.querySelector('.b-res').innerText") and "Latino" in a.js("document.querySelector('.b-res').innerText"), a.js("document.querySelector('.b-res').innerText.slice(0, 300)"))
    R.comprobar("y va con el perfil a los demás aparatos", a.js("Perfil.D['i:idioma'][1].v") == "Castellano")
    # Géneros: en español, sin repetir y sin alfabetos raros
    g = a.js("Catalogo.generos('Películas').sort()")
    R.comprobar("los géneros, en español y sin mezclar idiomas", g == sorted(["Acción", "Aventura", "Comedia", "Romance", "Terror", "Suspense", "Ciencia ficción", "Fantasía", "Crimen", "Drama"]), g)
    r = a.js("[['War & Politics'], ['Боевик'], ['Kids'], ['Documentary', 'Documental'], ['Animación', 'Animation'], ['TV Movie']].map(l => generosDe(l).join())")
    R.comprobar("se reconocen vengan como vengan", r[0] == "Bélica" and r[1] == "" and r[3] == "Documental" and r[4] == "Animación", r)
    R.sin_errores(a, "idioma"); a.cerrar()


@prueba
def recomendaciones(nav, srv):
    print("Recomendaciones: con lo que has elegido y lo que ves, sin repetir ni sacar lo ya visto")
    a = preparado(nav); a.js(CINE); a.esperar(.4)
    a.js("Gustos.alternarGenero('Terror'); const v = Catalogo.items.find(i => i.n === 'Peli 7'); Perfil.visto(v.c)"); a.esperar(.3)
    f = a.js("Recomendar.filas().map(f => ({ t: f.titulo, n: f.items.map(i => i.n), g: f.items.map(i => i.gen.join()), idi: f.items.map(i => Catalogo.idioma(i)) }))")
    R.comprobar("«Para ti», lo primero", bool(f) and f[0]["t"] == "Para ti", [x["t"] for x in f])
    R.comprobar("con tu género", sum("Terror" in g for g in f[0]["g"]) >= 4, f[0]["g"])
    todas = [n for x in f for n in x["n"]]
    R.comprobar("ninguna dos veces, ni la que ya has visto", len(todas) == len(set(todas)) and "Peli 7" not in todas, todas)
    R.comprobar("todas en tu idioma", all(i in ("Castellano", "") for x in f for i in x["idi"]), f)
    a.ir("#/", 1.2); R.comprobar("salen en Inicio", "Para ti" in a.js("document.querySelector('#contenido').innerText"))
    a.ir("#/cine", 1.2); R.comprobar("y en Cine y series", "Para ti" in a.js("document.querySelector('#contenido').innerText"))
    R.comprobar("ninguna fila se mueve de arriba abajo: el dedo solo la lleva a los lados", a.js("[...document.querySelectorAll('.fila')].every(f => { f.scrollTop = 40; return f.scrollTop === 0 && getComputedStyle(f).overflowY === 'hidden'; })"))
    R.comprobar("también «Las diez de hoy»", a.js("(f => !f || (f.scrollTop = 40, f.scrollTop === 0))(document.querySelector('.fila.diez, .diez .fila'))"))
    R.sin_errores(a, "recomendaciones"); a.cerrar()


@prueba
def bienvenida_a_tu_gusto(nav, srv):
    print("La primera vez: se eligen el idioma, los géneros y los equipos ahí mismo, y se pasa con el dedo")
    a = Aparato(nav, bienvenida=True); a.cargar_lista(); a.esperar(.5); a.js(CINE); a.crear_perfil(); a.esperar(1.2)
    R.comprobar("sale sola", a.js("!!document.querySelector('.bienvenida')"))
    en = lambda: a.js("[...document.querySelectorAll('.bv-paso i')].findIndex(i => i.classList.contains('activo'))"); total = a.js("document.querySelectorAll('.bv-hoja').length")
    a.js("(p => { p.style.scrollBehavior = 'auto'; p.scrollTo({ left: p.clientWidth, behavior: 'instant' }); })(document.querySelector('.bv-pista'))"); a.esperar(.6)
    R.comprobar("arrastrando se pasa de hoja, y los puntos lo siguen", en() == 1 and total >= 8, [en(), total])
    R.comprobar("la hoja se queda encajada", a.js("getComputedStyle(document.querySelector('.bv-pista')).scrollSnapType").startswith("x"))
    a.js("document.querySelector('.bienvenida [data-idioma=Latino]').click()"); R.comprobar("el idioma, ahí mismo", a.js("Gustos.idioma()") == "Latino" and a.js("document.querySelector('[data-idioma=Latino]').getAttribute('aria-checked')") == "true")
    a.js("document.querySelector('.bienvenida [data-genero=Terror]').click()"); R.comprobar("los géneros", a.js("Gustos.generos()") == ["Terror"])
    a.js("[...document.querySelectorAll('.bienvenida .gu-equipo')].find(b => /Burgos|Barcelona/.test(b.innerText)).click()"); R.comprobar("y los equipos", a.js("Deportes.favoritos().length") == 1, a.js("Deportes.favoritos()"))
    a.js("document.querySelector('.bienvenida [data-antes]').click()"); a.esperar(.7); R.comprobar("con «Atrás» se vuelve", en() == 0, en())
    for _ in range(total - 1): a.js("document.querySelector('.bienvenida [data-sigue]').click()"); a.esperar(.12)
    a.js("document.querySelector('.bienvenida [data-sigue]').click()"); a.esperar(.6)
    R.comprobar("y se acaba", a.js("!document.querySelector('.bienvenida')"))
    R.sin_errores(a, "bienvenida"); a.cerrar()


@prueba
def avatares(nav, srv):
    print("Avatares: dibujos además de iconos, que llegan a los demás aparatos")
    a = Aparato(nav, nombre="Móvil A"); a.cargar_lista(); a.esperar(.5); a.crear_perfil("Iván", avatar="x_zorro"); a.esperar(.5)
    R.comprobar("se elige al crear el perfil", a.js("Perfil.ficha.avatar") == "x_zorro" and a.js("!!document.querySelector('#mio2 .av-dibujo')"))
    n = a.js("Avatares.claves.length"); R.comprobar("hay más de veinte dibujos, y todos se pintan", n >= 24 and a.js("Avatares.claves.every(k => { const d = document.createElement('div'); d.innerHTML = Avatares.svg(k); const s = d.firstChild; return s.children.length > 3 && !/undefined|NaN/.test(d.innerHTML); })"), n)
    R.comprobar("los de antes siguen valiendo", a.js("avatarHTML({ nombre: 'Ana', avatar: 'balon' }).includes('viewBox=\"0 0 256 256\"')"))
    R.comprobar("y uno que no se conoce (de una versión más nueva) deja la inicial", a.js("(d => (d.innerHTML = avatarHTML({ nombre: 'Ana', avatar: 'x_constructor' }), d.innerText.trim()))(document.body.appendChild(document.createElement('div')))") == "A")
    a.js("Sync.ahora()"); a.esperar(1.5)
    b = preparado(nav, nombre="Móvil B"); b.esperar(1); R.comprobar("en otro aparato de casa sale el mismo", b.js("Perfil.ficha.avatar") == "x_zorro", b.js("Perfil.ficha"))
    R.comprobar("para el siguiente perfil se propone uno distinto", a.js("avatarLibre([{ avatar: 'x_zorro' }])") not in ("", "x_zorro"))
    R.sin_errores(a, "avatares"); a.cerrar(); b.cerrar()


@prueba
def canales_en_su_sitio(nav, srv):
    print("Cada canal en su filtro: LaLiga no es Hypermotion, y los grupos «4K» mezclan de todo")
    a = preparado(nav)
    r = a.js("""[["DAZN LaLiga", "[ES] LIGA HYPERMOTION"], ["DAZN LaLiga 2", "[ES] LIGA HYPERMOTION"], ["M+ LaLiga TV 2", "[ES] LIGA"], ["LaLiga Hypermotion 3", "[ES] SPORT"], ["DAZN F1", "[ES] SPORT"], ["DAZN 1", "[ES] SPORT"], ["M+ Liga de Campeones", "[ES] SPORT"],
      ["Eurosport 1", "[ES] SPORT"], ["La 1", "[ES] SPORT"], ["DAZN 1 4K", "4K"], ["Cuatro", "4K"]].map(([n, g]) => { const t = clasificar(n, g, 'http://s/u/p/1'); return n + ': ' + t + ' ' + categoriaDe(t, n, g); })""")
    R.comprobar("cada uno en el suyo", r == ["DAZN LaLiga: D LaLiga", "DAZN LaLiga 2: D LaLiga", "M+ LaLiga TV 2: D LaLiga", "LaLiga Hypermotion 3: D Hypermotion", "DAZN F1: D Motor", "DAZN 1: D DAZN", "M+ Liga de Campeones: D Champions",
                                             "Eurosport 1: D Multideporte", "La 1: T TDT", "DAZN 1 4K: D DAZN", "Cuatro: T 4K"], r)
    a.cerrar()


@prueba
def en_el_iphone(nav, srv):
    print("iPhone: el teclado no tapa lo que se escribe, y el mando dice qué falta")
    a = preparado(nav, iphone=True); a.js(GUIA_FALSA)
    a.js("pedirTexto('Nombre', 'Escribe algo', '', () => {})"); a.esperar(.4)
    a.js("(() => { Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - 336 }); visualViewport.dispatchEvent(new Event('resize')); })()"); a.esperar(.5)
    R.comprobar("con el teclado abierto, la ventanita queda encima", a.js("document.querySelector('.dialogo').getBoundingClientRect().bottom <= innerHeight - 336 + 1") and a.js("document.documentElement.classList.contains('con-teclado')"), a.js("[document.querySelector('.dialogo').getBoundingClientRect().bottom, innerHeight]"))
    a.js("(() => { delete visualViewport.height; visualViewport.dispatchEvent(new Event('resize')); cerrarDialogo(); })()"); a.esperar(.5)
    R.comprobar("y al cerrarlo, todo en su sitio", not a.js("document.documentElement.classList.contains('con-teclado')"))
    a.js("Teles.app = []; Teles.dlna = []; localStorage.removeItem('teles'); Nativo.buscarTeles = () => setTimeout(() => alEncontrarTeles([]), 50); alFaltarRedLocal(true)"); a.ir("#/mando", .8)
    t = a.js("document.querySelector('#contenido').innerText"); R.comprobar("sin permiso para la red de casa, lo dice y lleva a los Ajustes", "Red local" in t and "Abrir Ajustes" in t, t)
    a.js("document.querySelector('#m-permiso').click()"); R.comprobar("el botón los abre", a.js("window.__ajustes") is True)
    r = a.js("Teles.conDireccion('127.0.0.1').then(t => t.ip)"); R.comprobar("y si no se encuentra solo, se escribe su dirección", r == "127.0.0.1" and a.js("Teles.app.length") == 1, r)
    e = a.js("Teles.conDireccion('hola').catch(e => e.message)"); R.comprobar("una que no lo es, se explica", "192.168.1.20" in e, e)
    R.sin_errores(a, "iPhone"); a.cerrar()

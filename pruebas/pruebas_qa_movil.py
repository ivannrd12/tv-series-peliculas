"""pruebas_qa_movil.py — Lo que encontró un repaso con el dedo en un móvil: toques seguidos, zonas de toque, Atrás y textos."""
from pruebas import R, prueba, preparado, GUIA_FALSA


class Tactil:
    """El navegador, pero con pantalla táctil: los toques son de verdad."""
    def __init__(self, nav): self.nav = nav
    def new_context(self, **k): return self.nav.new_context(**{**k, "has_touch": True, "is_mobile": True})


def toca(a, sel, veces=1, n=0, s=0.7):
    """Tocar en el centro de algo, una o dos veces seguidas."""
    e = a.pag.locator(sel).nth(n); e.scroll_into_view_if_needed(); a.esperar(0.15); b = e.bounding_box()
    for _ in range(veces): a.pag.touchscreen.tap(b["x"] + b["width"] / 2, b["y"] + min(b["height"] / 2, 60))
    a.esperar(s)


ventanita = "!!document.querySelector('.dialogo-capa')"
RUTA = "decodeURIComponent(location.hash)"
# Cuántos píxeles responden al dedo alrededor del centro de cada cosa (hasta 23 a cada lado): lo que importa no es lo que se ve, sino lo que se toca
ZONAS = """sels => sels.flatMap(sel => [...document.querySelectorAll(sel)].slice(0, 6).map(e => {
  const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; if (!r.width || x < 0 || x > innerWidth || y < 60 && !e.closest('.cabecera') || y > innerHeight - 80) return null;
  const suyo = (a, b) => { const q = document.elementFromPoint(a, b); return !!q && (q === e || e.contains(q)); }, va = (dx, dy) => { let k = 0; while (k < 23 && suyo(x + dx * (k + 1), y + dy * (k + 1))) k++; return k; };
  return [sel, va(-1, 0) + va(1, 0) + 1, va(0, -1) + va(0, 1) + 1]; }).filter(Boolean))"""


@prueba
def dos_toques_seguidos(nav, srv):
    print("\n=== Móvil: dos toques seguidos no hacen dos cosas ===")
    a = preparado(Tactil(nav)); a.js(GUIA_FALSA)
    a.ir("#/s/TV", 1.0); toca(a, "[data-f=cat]", 2)
    R.comprobar("en un filtro: el desplegable se queda abierto", a.js(ventanita))
    a.js("history.back()"); a.esperar(0.5)
    a.js("window.__veces = 0; const o = Nativo.reproducir; Nativo.reproducir = j => { __veces++; o(j); }; void 0")
    toca(a, "#rejilla .tarjeta", 2)
    R.comprobar("en un canal: se abre un solo reproductor", a.js("__veces") == 1, a.js("__veces"))
    a.js("alSalirDelReproductor(__reproducido.clave, 0, 0, false, { bien: [], fallos: [], va: -1 })"); a.esperar(0.3); toca(a, "#rejilla .tarjeta")
    R.comprobar("al salir se puede volver a abrir enseguida", a.js("__veces") == 2, a.js("__veces"))
    a.js("alSalirDelReproductor(__reproducido.clave, 0, 0, false, { bien: [], fallos: [], va: -1 })")
    a.ir("#/buscar", 1.0); toca(a, ".tema", 2, s=1.0)
    R.comprobar("en un tema de Buscar: no se abre lo que sale debajo", not a.js(RUTA).startswith("#/ficha"), a.js(RUTA))
    a.ir("#/inicio"); a.ir("#/s/Películas"); a.ir("#/ficha/" + a.js("Catalogo.items.find(i => i.t === 'Películas').c"), 1.0); toca(a, "#atras", 2)
    R.comprobar("en la flecha de volver: se vuelve una vez", a.js(RUTA) == "#/s/Películas", a.js(RUTA))
    # Las pestañas de abajo, en cambio, van tan rápido como el dedo
    for i in (1, 2, 3): b = a.pag.locator(".pestanas .nav").nth(i).bounding_box(); a.pag.touchscreen.tap(b["x"] + 30, b["y"] + 20)
    a.esperar(1.0); R.comprobar("cambiar de pestaña deprisa, sí", a.js("document.querySelector('.pestanas .activo')?.innerText") == "Cine y series", a.js(RUTA))
    R.sin_errores(a, "dos toques seguidos"); a.cerrar()


@prueba
def zonas_de_toque(nav, srv):
    print("\n=== Móvil: todo se acierta con el dedo ===")
    a = preparado(Tactil(nav)); a.js(GUIA_FALSA)
    def mirar(donde, *sels):
        r = a.pag.evaluate(ZONAS, list(sels)); mal = [x for x in r if x[2] < 42]
        R.comprobar(f"{donde}: 42 px de alto o más", r and not mal, mal or "no hay nada que medir")
    a.ir("#/inicio", 1.0); mirar("Inicio", "#abrir-menu", ".d-puntos button")
    a.ir("#/s/TV", 1.0); mirar("Directo", "#sub button", "[data-f]")
    a.ir("#/s/Películas", 1.0); mirar("Películas", "#sub button", "[data-f]")
    serie = a.js("Catalogo.items.find(i => i.t === 'Series').c"); a.ir("#/ficha/" + serie, 1.0); a.js("document.querySelector('#temp')?.scrollIntoView({ block: 'center' })"); a.esperar(0.3); mirar("Serie", "#temp")
    a.js("Avisos.anadirRegla('Pasapalabra', 'todo')"); a.ir("#/avisos/programas", 1.0); a.js("document.querySelector('.quitar').scrollIntoView({ block: 'center' })"); a.esperar(0.3); mirar("Avisos de programas", ".quitar", ".aviso-form .chip, .chip[data-d]")
    a.js("Deportes.alternarFavorito({ id: 529, n: 'Barcelona', dep: 'soccer' })"); a.ir("#/avisos", 1.0); mirar("Avisos de equipos", ".av-equipo", ".aj-fila")
    for abre, sel in (("elegirIdioma()", ".gu-idioma"), ("elegirGeneros()", ".gu-genero"), ("elegirDeportes()", ".gu-deportes .aj-fila"), ("elegirAvatar(Perfil.ficha, () => {})", ".av-op")):
        a.js(abre); a.esperar(0.5); a.js("(r => { if (r) r.scrollTop = 0; })(document.querySelector('.av-rejilla'))"); mirar(abre, sel); a.js("cerrarDialogo()"); a.esperar(0.5)
    a.ir("#/s/Deportes", 1.0); a.js("elegirEquiposFavoritos()"); a.esperar(0.6); mirar("Añadir equipo", ".dialogo .chip")
    R.sin_errores(a, "zonas de toque"); a.cerrar()


@prueba
def volver_sin_cambiar_de_perfil(nav, srv):
    print("\n=== Móvil: Atrás en «¿Quién está viendo?» ===")
    a = preparado(Tactil(nav)); quien = a.js("estado.perfil")
    a.ir("#/mio", 0.8); toca(a, "#cambiar")
    R.comprobar("sale la pantalla de perfiles", a.js("!!document.querySelector('.perfiles')"))
    a.js("history.back()"); a.esperar(1.0)
    R.comprobar("Atrás vuelve a donde estaba, con el mismo perfil", a.js(RUTA) == "#/mio" and a.js("!!document.querySelector('#cambiar')") and a.js("estado.perfil") == quien and a.js("localStorage.perfil") == quien, [a.js(RUTA), a.js("estado.perfil")])
    toca(a, "#cambiar"); toca(a, ".perfil[data-id]", s=1.2)
    R.comprobar("al elegir uno se entra en Inicio", a.js(RUTA) == "#/inicio" and a.js("!!document.querySelector('.destacado, #contenido')"), a.js(RUTA))
    a.js("history.back()"); a.esperar(0.8)
    R.comprobar("y el Atrás siguiente no repite Inicio ni los perfiles", a.js(RUTA) == "#/mio" and not a.js("!!document.querySelector('.perfiles')"), a.js(RUTA))
    # Borrado (aquí o en otro aparato): no hay a quién volver
    a.js("salirDelPerfil()"); a.esperar(0.6); a.js("history.back()"); a.esperar(0.8)
    R.comprobar("sin perfil al que volver, siguen los perfiles", a.js("!!document.querySelector('.perfiles')"))
    R.sin_errores(a, "volver sin cambiar de perfil"); a.cerrar()


@prueba
def textos_que_no_engañan(nav, srv):
    print("\n=== Móvil: los sitios que se nombran existen, y nada se corta ===")
    a = preparado(Tactil(nav), clave_aviso=True); a.pag.set_viewport_size({"width": 360, "height": 780}); a.ir("#/inicio", 1.5)
    a.js("localStorage.removeItem('tmdbAviso'); avisoClaveTmdb()"); a.esperar(0.6)
    grupo = a.js("(document.querySelector('.dialogo')?.innerText.match(/Ajustes → ([^.]+)/) || [])[1] || ''").strip()
    if a.js(ventanita): a.js("history.back()"); a.esperar(0.5)
    a.ir("#/ajustes", 0.8); R.comprobar("el aviso de TMDB nombra un apartado que está en Ajustes", grupo and grupo in a.js("[...document.querySelectorAll('.aj-grupo h2')].map(e => e.innerText)"), grupo)
    a.js("Nativo.descargar = () => {}; Nativo.descargada = () => ''; Nativo.descargas = () => JSON.stringify([{ clave: 'x', titulo: 'Ceniza', sub: '', estado: 'bajando', progreso: .5, mb: 839 }])")
    a.ir("#/s/Guardado", 0.8)
    R.comprobar("«Descargando, 50 % de 880 MB» se lee entero", a.js("(e => e.scrollWidth <= e.clientWidth && e.innerText)(document.querySelector('.gd-linea'))"), a.js("document.querySelector('.gd-linea').innerText"))
    R.sin_errores(a, "textos"); a.cerrar()


@prueba
def portada_de_partido_sin_choques(nav, srv):
    print("\n=== Móvil: en la portada de un partido, ni la hora ni «VS» tapan los nombres ===")
    a = preparado(Tactil(nav)); a.js("Destacado.elegir = () => [{ tipo: 'partido', clave: 'z', titulo: 'x – y', vivo: true, hora: '21:00', meta: 'en DAZN 1', botones: [['play', 'Ver el partido'], ['info', 'Ficha']], m: { local: { id: 1, n: 'x' }, visit: { id: 2, n: 'y' }, deporte: 'soccer' } }]")
    choques = []
    for w, h in ((390, 844), (360, 780), (360, 640), (412, 915), (844, 390)):
        a.pag.set_viewport_size({"width": w, "height": h}); a.ir("#/inicio", 0.6)
        for titulo in ("Barcelona – Atlético", "Real Sociedad – Athletic Club", "Borussia Mönchengladbach – Bayer 04 Leverkusen"):
            for vivo in ("true", "false"):
                a.pag.evaluate(f"t => Destacado.mostrar({{ ...Destacado.elegir({{}})[0], clave: t + {vivo}, titulo: t, vivo: {vivo} }})", titulo); a.esperar(0.65)
                x = a.js("""(() => { const h = document.querySelector('.d-fondos > :last-child .d-hora').getBoundingClientRect(), t = document.querySelector('.d-datos > *').getBoundingClientRect(), n = document.querySelector('.d-datos h2').getBoundingClientRect();
                  return [Math.round(h.bottom - t.top), h.right > n.left && h.left < n.right, Math.round(h.top)]; })()""")
                if (x[0] > 0 and x[1]) or x[2] < 50: choques.append([w, h, titulo[:14], vivo, x])
    R.comprobar("con nombres cortos y largos, en cinco pantallas", not choques, choques)
    R.sin_errores(a, "portada de partido"); a.cerrar()


@prueba
def canales_con_logo_y_sin_guia(nav, srv):
    print("\n=== Móvil: canales con logo y sin guía: se lee su nombre ===")
    a = preparado(Tactil(nav)); a.pag.set_viewport_size({"width": 360, "height": 780})
    a.ctx.route("http://logo/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 40"><rect width="90" height="40" fill="#fff"/></svg>', headers={"Access-Control-Allow-Origin": "*"}))
    a.js("Catalogo.items.filter(i => i.d).forEach((i, k) => { i.l = 'http://logo/' + k + '.png'; }); void 0"); a.ir("#/s/TV", 1.2)
    mal = a.js("[...document.querySelectorAll('#rejilla .c-pie .titulo')].filter(e => e.offsetWidth && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3)).map(e => e.innerText)")
    R.comprobar("ningún nombre cortado («Ante…»)", a.js("!!document.querySelector('.apretada .c-pie .titulo')?.offsetWidth") and not mal, mal)
    R.sin_errores(a, "canales con logo"); a.cerrar()


@prueba
def tras_una_pulsacion_larga(nav, srv):
    print("\n=== Móvil: después de dejar el dedo puesto, el primer toque cuenta ===")
    a = preparado(Tactil(nav)); a.js(GUIA_FALSA); a.ir("#/s/TV", 1.0)
    # En Android, al levantar el dedo después de una pulsación larga no llega ningún clic
    a.js("""(async () => { const b = document.querySelector('#rejilla .tarjeta'), r = b.getBoundingClientRect(), t = new Touch({ identifier: 1, target: b, clientX: r.x + 20, clientY: r.y + 20 });
      b.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t], changedTouches: [t] })); await new Promise(o => setTimeout(o, 800));
      b.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t] })); })()"""); a.esperar(0.6)
    R.comprobar("sale el menú", a.js(ventanita)); antes = a.js("Perfil.fav.length")
    e = a.pag.locator(".dialogo button", has_text="Añadir a favoritos").bounding_box(); a.pag.touchscreen.tap(e["x"] + 60, e["y"] + 20); a.esperar(0.7)
    R.comprobar("la opción se elige al primer toque", a.js("Perfil.fav.length") == antes + 1 and not a.js(ventanita), [antes, a.js("Perfil.fav.length")])
    R.sin_errores(a, "pulsación larga"); a.cerrar()


@prueba
def partido_grabar_y_en_juego(nav, srv):
    print("\n=== Móvil: la ficha de un partido: grabar de una vez, y nada que no cuadre si ya se juega ===")
    a = preparado(Tactil(nav)); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(1.0); a.ir("#/partido/1001", 1.0)
    toca(a, "[data-grabar]")
    R.comprobar("«Grabar» pregunta directamente, sin otro menú por medio", a.js("document.querySelector('.dialogo h3')?.innerText").startswith("Grabar «"), a.js("document.querySelector('.dialogo')?.innerText"))
    toca(a, ".dialogo [data-si]", s=1.2)
    R.comprobar("queda programado y el botón lo dice", a.js("window.__grabaciones.length") == 1 and "Se va a grabar" in a.js("document.querySelector('.fp-botones').innerText"), a.js("document.querySelector('.fp-botones').innerText"))
    a.js("Catalogo.epg.canales = {}; Deportes._emparejados.clear(); Deportes._porCanal = null"); a.ir("#/s/TV"); a.ir("#/partido/1001", 0.8)
    R.comprobar("sin saber cuándo acaba, no se ofrece grabar", not a.js("!!document.querySelector('[data-grabar]')"))
    a.js("window.__iniPartido = Math.floor(Date.now() / 1000) - 900; renovarDeportes()"); a.esperar(1.2); a.ir("#/s/TV"); a.ir("#/partido/1001", 1.0)
    t = a.js("document.querySelector('#contenido').innerText")
    R.comprobar("empezado: no dice que las alineaciones salen «antes del partido»", "En directo" in t and "antes del partido" not in t, t[:300])
    R.comprobar("con prórroga, el equipo sigue «En directo»", a.js("""(() => { const p = { ...Deportes.partidos[0], id: 5, ini: Date.now() / 1000 - 9000, estado: 'in', local: { id: 777, n: 'Uno' } };
      Deportes._siguiente.set(Deportes.claveEquipo(777, 'soccer'), [p]); return Deportes.siguienteDe({ id: 777, dep: 'soccer' })?.id === 5; })()"""))
    R.sin_errores(a, "ficha de partido"); a.cerrar()


@prueba
def atras_a_donde_se_estaba(nav, srv):
    print("\n=== Móvil: Atrás desde un partido de la agenda y desde un actor ===")
    a = preparado(Tactil(nav)); a.js(GUIA_FALSA); a.js("renovarDeportes()"); a.esperar(1.0); a.ir("#/s/Deportes", 1.0)
    a.js("document.querySelector('[data-agenda]').click()"); a.esperar(1.2); dia = a.js("document.querySelector('.px-dias .activo').dataset.dia")
    toca(a, ".dialogo [data-px]", s=1.0)
    R.comprobar("de la agenda se entra en el partido", a.js(RUTA).startswith("#/partido/") and not a.js(ventanita), a.js(RUTA))
    a.js("history.back()"); a.esperar(1.2)
    R.comprobar("y Atrás vuelve a la agenda, en su día", a.js(RUTA) == "#/s/Deportes" and a.js("document.querySelector('.dialogo h3')?.innerText") == "Agenda" and a.js("document.querySelector('.px-dias .activo').dataset.dia") == dia, a.js(RUTA))
    a.js("history.back()"); a.esperar(0.8); R.comprobar("otro Atrás la cierra", a.js(RUTA) == "#/s/Deportes" and not a.js(ventanita))
    a.ir("#/s/TV"); a.js("history.back()"); a.esperar(1.0); R.comprobar("y ya no vuelve a salir sola", a.js(RUTA) == "#/s/Deportes" and not a.js(ventanita))
    ficha = "#/ficha/" + a.js("Catalogo.items.find(i => i.t === 'Películas').c"); a.ir(ficha, 0.8); a.js("buscarTexto('Película 5')"); a.esperar(0.8)
    R.comprobar("un actor de la ficha: se busca", a.js(RUTA) == "#/buscar" and a.js("document.querySelectorAll('#b-res .tarjeta').length") > 0)
    a.js("history.back()"); a.esperar(0.8); R.comprobar("con un solo Atrás se está otra vez en la ficha", a.js(RUTA) == ficha, a.js(RUTA))
    a.ir("#/buscar"); a.pag.locator("#q").fill("película"); a.esperar(0.8); a.js("history.back()"); a.esperar(0.7)
    R.comprobar("lo que se escribe a mano se sigue quitando antes", a.js(RUTA) == "#/buscar" and a.js("document.querySelector('#q').value") == "", a.js(RUTA))
    R.sin_errores(a, "atrás a donde se estaba"); a.cerrar()


@prueba
def movil_al_girar(nav, srv):
    print("Móvil: al girarlo, la raya sigue bajo su pestaña; el título de Cine entero con la conexión a la vista")
    a = preparado(nav); a.pag.set_viewport_size({"width": 393, "height": 852})
    RAYA = "(() => { const b = document.querySelector('#sub .activo').getBoundingClientRect(), r = document.querySelector('#sub .raya').getBoundingClientRect(); return [Math.round(b.left - r.left), Math.round(b.width - r.width)]; })()"
    a.ir("#/mio", .8); R.comprobar("de pie", max(map(abs, a.js(RAYA))) < 3, a.js(RAYA))
    a.pag.set_viewport_size({"width": 852, "height": 393}); a.esperar(.7); R.comprobar("tumbado", max(map(abs, a.js(RAYA))) < 3, a.js(RAYA))
    a.pag.set_viewport_size({"width": 393, "height": 852}); a.esperar(.7); R.comprobar("y otra vez de pie", max(map(abs, a.js(RAYA))) < 3, a.js(RAYA))
    a.ir("#/s/Películas", .8); a.js("Proveedor.disponible = true; pintarEstadoCuenta({ libre: true, maximo: 1, enUso: 0 })"); a.esperar(.2)
    R.comprobar("«Cine y series» se lee entero", a.js("(h => h.scrollWidth <= h.clientWidth + 1)(document.querySelector('#titulo'))"), a.js("(h => [h.scrollWidth, h.clientWidth])(document.querySelector('#titulo'))"))
    R.sin_errores(a, "al girar"); a.cerrar()

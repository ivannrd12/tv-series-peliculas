"""Películas y series: la imagen de arriba nunca ampliada, los dos idiomas y qué se hace cuando una no se abre."""
import json
import re
import time

from pruebas import R, prueba, preparado

CORS = {"Access-Control-Allow-Origin": "*"}
ANCHOS = {"w92": 92, "w185": 185, "w300": 300, "w342": 342, "w500": 500, "w780": 780, "w1280": 1280, "w1920_and_h1080_bestv2": 1920, "original": 2400}

# En cada fotograma: cuántos píxeles de pantalla ocupa cada píxel de la imagen (1 = a su tamaño), si se mueven los botones y si hay hueco
MEDIR = """(() => {
  const op = e => { let o = 1; for (; e && e !== document; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return 0; o *= +s.opacity; } return o; };
  window.medir = ms => { const m = window.__m = { peor: 0, cual: '', salto: 0, hueco: 0, fin: false }, t0 = performance.now(); let y = null, huecos = 0;
    const f = () => { let hay = false;
      for (const i of document.querySelectorAll('.f-escena img, .vuela, .d-fondo img')) {
        const o = op(i); if (!i.naturalWidth || !i.offsetWidth || o < .04) continue;
        const a = i.offsetWidth / i.naturalWidth, b = i.offsetHeight / i.naturalHeight, k = (getComputedStyle(i).objectFit === 'contain' ? Math.min(a, b) : Math.max(a, b)) * i.getBoundingClientRect().width / i.offsetWidth * devicePixelRatio;
        if (o > .5) hay = true; if (k > m.peor) { m.peor = k; m.cual = i.className + ' ' + i.src.split('/').slice(-2).join('/'); } }
      if (document.querySelector('.f-escena .marca, .f-escena, .d-fondo')) { huecos = hay || document.querySelector('.f-escena .marca') ? 0 : huecos + 1; m.hueco = Math.max(m.hueco, huecos); }
      const b = document.querySelector('.f-datos .botones'); if (b && !b.getAnimations().length) { const n = b.getBoundingClientRect().top; if (y !== null) m.salto = Math.max(m.salto, Math.abs(n - y)); y = n; }
      if (performance.now() - t0 < ms) requestAnimationFrame(f); else m.fin = true; }; f(); }; })(); void 0"""


class Lento:
    """TMDB e imágenes que tardan (sin parar la página): dibujos del tamaño que se pide, del color de lo que son."""
    def __init__(self, a, api=.5, imagen=.25, limpia=True, fondo=True, falla=""):
        self.a, self.api, self.imagen, self.cola, self.falla, self.pedidas = a, api, imagen, [], falla, []
        self.hechas = set()                                 # (Playwright apaga la caché del navegador, y desde Chrome 161 eso hace que lo que ya se ve se pida otra vez: aquí llega al momento, como con la caché puesta)
        self.limpia, self.fondo = limpia, fondo
        a.ctx.route("https://image.tmdb.org/**", lambda r: self.dibujo(r) if r.request.url in self.hechas else self.cola.append((time.time() + self.imagen, self.dibujo, r)))
        a.ctx.route("https://api.themoviedb.org/**", lambda r: self.cola.append((time.time() + self.api, self.datos, r)))

    def dibujo(self, r):
        u = r.request.url; self.pedidas.append(u); self.hechas.add(u)
        tam, que = re.search(r"/t/p/([^/]+)/(\w+)\.", u).groups()
        if self.falla and re.search(self.falla, u): return r.fulfill(status=404, headers=CORS)
        w = ANCHOS[tam]; h = w * 9 // 16 if que.startswith("fondo") else w // 4 if que.startswith("logo") else w * 3 // 2
        color = {"fondo": "#2a6", "limpia": "#26a", "logo": "#fff"}.get(re.match(r"[a-z]+", que).group(0), "#a62")
        r.fulfill(status=200, content_type="image/svg+xml", headers=CORS, body=f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}"><rect width="100%" height="100%" fill="{color}"/></svg>')

    def datos(self, r):
        u = r.request.url
        if "append_to_response" in u:
            im = lambda f, i=None: [{"file_path": f, "iso_639_1": i, "vote_average": 5, "vote_count": 9, "width": 2000}]
            c = {"runtime": 118, "backdrop_path": "/fondo1.jpg" if self.fondo else None, "credits": {"cast": [], "crew": [{"job": "Director", "name": "Ana Ruiz"}]}, "recommendations": {"results": []},
                 "images": {"logos": im("/logo1.png", "es"), "backdrops": im("/fondo1.jpg") if self.fondo else [], "posters": im("/limpia1.jpg") if self.limpia else []}}
        elif "/search/" in u: c = {"results": [{"id": 603, "release_date": "1999-03-31", "genre_ids": [28], "vote_average": 8.2, "vote_count": 900, "overview": "Una sinopsis de prueba que ocupa un par de líneas para que se note si algo se mueve al llegar.", "poster_path": "/cartel9.jpg"}]}
        elif "/genre/" in u: c = {"genres": [{"id": 28, "name": "Acción"}]}
        else: c = {"results": {} if "providers" in u else []}
        r.fulfill(status=200, content_type="application/json", headers=CORS, body=json.dumps(c))

    def pasar(self, s):
        fin = time.time() + s
        while time.time() < fin:
            for x in [x for x in self.cola if x[0] <= time.time()]:
                self.cola.remove(x)
                try: x[1](x[2])
                except Exception: pass                      # (la página ya no la quería)
            self.a.pag.wait_for_timeout(15)


class ConPuntos:
    """Un navegador con la densidad de pantalla de cada aparato."""
    def __init__(self, nav, dpr): self.nav, self.dpr = nav, dpr
    def new_context(self, **k): return self.nav.new_context(**{**k, "device_scale_factor": self.dpr})


APARATOS = {"móvil": (2.75, {}, None), "tele": (1.5, {"tele": True}, None), "ordenador": (1, {"escritorio": True}, {"width": 1440, "height": 860}), "monitor grande": (1, {"escritorio": True}, {"width": 1920, "height": 1040})}


def con_carteles(a, sin_datos=False, clave=True):
    """Los títulos de la lista, con carteles de TMDB; sin_datos: nunca buscados. clave: con la clave de TMDB puesta."""
    a.js("""([sin, clave]) => { localStorage.tmdb = clave ? 'prueba' : ''; Ajustes.valores.caratulas = false; Meta.empezar = async () => {}; Detalle.cache.clear(); Diez.preparar = async () => false; Diez.luego = () => {};
      Catalogo.items.filter(i => !i.d).forEach((i, k) => { i.l = 'https://image.tmdb.org/t/p/w342/cartel' + k + '.jpg'; i.gen = sin ? [] : ['Acción']; if (sin) Meta.datos.delete(i.c); else { Meta.datos.set(i.c, [600 + k, 'Acción', '2020', 7, 'Sinopsis', '', 100]); i.sin = 'Sinopsis'; i.a = '2020'; i.r = 7; } });
      Catalogo.pares = null; FilasCine.version = null; } """.replace("([sin, clave]) =>", "(([sin, clave]) =>") + f")({json.dumps([sin_datos, clave])})")
    a.js(MEDIR)


@prueba
def portada_sin_ampliar(nav, srv):
    print("La imagen de arriba (ficha y cartelera): nunca más grande de lo que es, sin huecos y sin que se mueva nada al llegar")
    for que, (dpr, como, tam) in APARATOS.items():
        a = preparado(ConPuntos(nav, dpr), **como)
        if tam: a.pag.set_viewport_size(tam)
        lento = Lento(a, .01, .01); con_carteles(a)
        a.js("ir('#/s/Películas'); void 0"); lento.pasar(1.2)
        lento.api, lento.imagen = .5, .3
        for caso, antes, sel in (("peli, la primera vez", "", "Películas"), ("sin haberla buscado nunca en TMDB", "Meta.datos.delete(Catalogo.items.filter(i => i.t === 'Películas')[3]?.c)", "Películas"), ("serie", "", "Series"), ("sin clave de TMDB", "localStorage.tmdb = ''", "Películas")):
            a.js(f"ir('#/s/{sel}'); void 0"); lento.pasar(.8); a.js(f"Detalle.cache.clear(); {antes}; void 0")
            a.js("medir(1900); document.querySelectorAll('#rejilla .tarjeta')[1].click(); void 0"); lento.pasar(2.1); m = a.js("__m")
            R.comprobar(f"{que}, {caso}: a su tamaño ({m['peor']:.2f}), sin huecos y sin saltos", 0 < m["peor"] <= 1.1 and m["hueco"] <= 4 and m["salto"] < 1, m)
            if caso.startswith("sin clave"): R.comprobar(f"{que}, sin clave: el cartel, enmarcado", a.js("(e => e.offsetWidth < innerWidth * .6 && getComputedStyle(e).opacity === '1')(document.querySelector('.f-poster'))"))
            elif sel == "Películas" and caso.startswith("peli"): R.comprobar(f"{que}: al final, la imagen grande", a.js("!!document.querySelector('.con-fondo .f-imagen.ok')") and ("limpia" if que == "móvil" else "fondo") in a.js("document.querySelector('.f-imagen').src"))
        a.js("localStorage.tmdb = 'prueba'; Detalle.cache.clear(); void 0")
        for ruta in ("#/cine", "#/inicio"):
            a.js(f"medir(2600); ir('{ruta}'); void 0"); lento.pasar(2.8); m = a.js("__m")
            R.comprobar(f"{que}, la portada de {ruta[2:]}: a su tamaño ({m['peor']:.2f})", m["peor"] <= 1.1 and (m["hueco"] <= 45 or ruta == "#/inicio"), m)          # (en Inicio puede salir un canal, que no lleva foto)
        R.sin_errores(a, "portada " + que); a.cerrar(); srv.reiniciar_caja()

    # De pie sin cartel sin letras: el cartel enmarcado, no el fondo de lado estirado. Un cartel pequeño de otra lista: a su tamaño. Y si la grande no carga, se queda el cartel
    a = preparado(ConPuntos(nav, 2)); lento = Lento(a, .1, .1, limpia=False); con_carteles(a)
    a.js("ir('#/s/Películas'); void 0"); lento.pasar(.8); a.js("medir(1200); document.querySelectorAll('#rejilla .tarjeta')[1].click(); void 0"); lento.pasar(1.4)
    R.comprobar("móvil, TMDB sin cartel limpio: se queda el cartel enmarcado", a.js("__m.peor <= 1.1 && !document.querySelector('.f-imagen') && document.querySelector('.f-poster').offsetWidth < 250"), a.js("__m"))
    a.pag.set_viewport_size({"width": 844, "height": 390}); lento.pasar(1)
    R.comprobar("al tumbar el móvil, el fondo apaisado", "fondo1" in a.js("document.querySelector('.con-fondo .f-imagen')?.src || ''"))
    a.pag.set_viewport_size({"width": 390, "height": 844}); lento.pasar(.8)
    R.comprobar("y al ponerlo de pie otra vez, el cartel", a.js("!document.querySelector('.f-imagen') && getComputedStyle(document.querySelector('.f-poster')).opacity === '1'"))
    lento.limpia, lento.falla = True, "limpia"
    a.js("history.back()"); lento.pasar(.6); a.js("Detalle.cache.clear(); document.querySelectorAll('#rejilla .tarjeta')[2].click(); void 0"); lento.pasar(1.2)
    R.comprobar("si la imagen grande no carga, se queda el cartel", a.js("!document.querySelector('.con-fondo') && getComputedStyle(document.querySelector('.f-poster')).opacity === '1'"))
    a.ctx.route("http://pequenas/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"><rect width="100%" height="100%" fill="#a62"/></svg>'))
    a.js("(i => { i.l = 'http://pequenas/1.jpg'; Meta.datos.set(i.c, 0); Detalle.cache.delete(i.c); ir('#/ficha/' + encodeURIComponent(i.c)); })(Catalogo.items.find(i => i.t === 'Películas')); void 0"); lento.pasar(1)
    R.comprobar("un cartel pequeño de otra lista no se estira", a.js("document.querySelector('.f-poster').offsetWidth <= 100"), a.js("document.querySelector('.f-poster').offsetWidth"))
    R.sin_errores(a, "portada"); a.cerrar()


# El proveedor de mentira: qué películas tiene ahora (número, extensión y nombre) y, para «Comprobar», qué contesta cada dirección
PROVEEDOR = """(() => { window.__api = []; window.__tiene = {}; window.__miradas = [];
  const antes = window.__antes ||= Nativo.pedirWeb;
  Nativo.pedirWeb = (id, url) => { const q = new URL(url).searchParams, a = q.get('action') || ''; if (!url.includes('player_api') || !/vod|series_info/.test(a)) return antes(id, url);
    __api.push(new URL(url).host + ' ' + a + ' ' + (q.get('vod_id') || q.get('category_id') || q.get('series_id') || '')); let r = [];
    if (window.__sinApi) return setTimeout(() => alRespuestaWeb(id, false, 'HTTP 404'), 30);
    const t = Object.entries(__tiene).map(([n, [e, nombre, g]]) => ({ stream_id: +n, name: nombre, container_extension: e, g }));
    if (a === 'get_vod_info') { const p = t.find(x => x.stream_id === +q.get('vod_id')); r = p ? { info: { video: { codec_name: 'h264' } }, movie_data: p } : { info: [], movie_data: [] }; }
    if (a === 'get_vod_categories') r = [...new Set(t.map(x => x.g))].map(g => ({ category_id: 'c' + g, category_name: g }));
    if (a === 'get_vod_streams') r = t.filter(x => 'c' + x.g === q.get('category_id'));
    if (a === 'get_series_info') r = { episodes: { 1: window.__capitulos || [] } };
    setTimeout(() => alRespuestaWeb(id, true, JSON.stringify(r)), 40); };
  Nativo.mirarInicio = (id, url, n) => { __miradas.push(url); setTimeout(() => alMirarInicio(id, window.__contesta(url)), 30); };
  Comprobar.espera = ms => { (window.__esperas ||= []).push(ms); return new Promise(ok => setTimeout(ok, 5)); };
  // La lista: diez en castellano y diez latinas en el servidor de las películas; tres están en los dos idiomas
  const p = { items: [], eps: { 'ser:Serie Dos': [[1, 1, 'http://pelis.tv:8080/series/{U}/{P}/900.mkv'], [1, 2, 'http://pelis.tv:8080/series/{U}/{P}/901.mkv']], 'ser:Serie Dos|Latino': [[1, 1, 'http://pelis.tv:8080/series/{U}/{P}/950.mp4']] }, epg: { base: 0, canales: {} }, entradas: 22 };
  for (let i = 0; i < 20; i++) { const lat = i >= 10, g = lat ? 'CIMA Latino' : 'CIMA ES', n = (lat && i < 13 ? 'Película ' + (i - 10) : 'Película ' + i) + ' (2020)', id = lat ? 151000 + i : 4000 + i;
    p.items.push(['mov:' + g + '|' + n, 'P', n.replace(' (2020)', ''), '', '2020', lat ? 'Latino' : 'Castellano', g, `http://pelis.tv:8080/movie/{U}/{P}/${id}.mp4`, id, '', 0, '']); __tiene[id] = ['mp4', n, g]; }
  p.items.push(['ser:Serie Dos', 'S', 'Serie Dos', '', '', 'Castellano', 'SRS-ESP', '', 901, '', 0, ''], ['ser:Serie Dos|Latino', 'S', 'Serie Dos', '', '', 'Latino', 'SRS-LAT', '', 950, '', 0, '']);
  for (let i = 0; i < 6; i++) p.items.push(['live:g|C' + i, 'T', 'Canal ' + i, '', '', 'TDT', 'g', `http://canales.tv:8080/{U}/{P}/${i}.ts`, i, '', 0, '']);
  window.__cuenta = { u: 'usuariosecreto', p: 'clavesecreta' }; Lista.fuente = { tipo: 'archivo', nombre: 'l', fecha: Date.now(), entradas: 26 };
  Catalogo.version = 'v1'; Catalogo.cargar(p); Servidores.olvidar(); Proveedor.olvidar(); Eventos.lanzar('catalogo', { nuevas: [] }); ir('#/inicio'); })(); void 0"""
FALLO = "alSalirDelReproductor(%s, 0, 0, false, { bien: [], fallos: [], va: -1, fallo: { causa: '%s', http: %d, texto: '%s', archivo: false } }); void 0"
LAT = "mov:CIMA Latino|Película %d (2020)"
ES = "mov:CIMA ES|Película %d (2020)"


def con_proveedor(nav, **k):
    a = preparado(nav, **k); a.js(PROVEEDOR); a.esperar(.5)
    return a


def falla(a, clave, causa="no_esta", http=404, texto="Tu proveedor ya no tiene este título (error 404)."):
    a.js(f"window.__reproducido = null; reproducirNativo({json.dumps(clave)}); window.__reproducido = null; void 0"); a.js(FALLO % (json.dumps(clave), causa, http, texto)); a.esperar(.25)


@prueba
def peli_que_no_se_abre(nav, srv):
    print("Una película que no se abre: por qué, la otra copia del proveedor y el otro idioma")
    a = con_proveedor(nav)
    dlg = lambda: a.js("document.querySelector('.dialogo')?.innerText || ''")
    # El proveedor la tiene con otra extensión: se corrige y se abre sola
    c = LAT % 15; a.js("__tiene[151015][0] = 'mkv'; void 0")
    falla(a, c); R.comprobar("se dice por qué y se pregunta al proveedor", "error 404" in dlg() and re.search("otro sitio|cambiado de sitio", dlg()), dlg())
    a.esperar(1.6)
    R.comprobar("tenía otra extensión: se abre sola por la buena", a.js("window.__reproducido?.urls[0]") == "http://pelis.tv:8080/movie/{U}/{P}/151015.mkv" and not dlg(), [a.js("window.__reproducido?.urls"), dlg()])
    R.comprobar("con una sola pregunta, al servidor de las películas", a.js("__api") == ["pelis.tv:8080 get_vod_info 151015"], a.js("__api"))
    R.comprobar("y queda guardada", a.js("BD.leer('paquete').then(g => g.datos.items.find(f => f[0].endsWith('Latino|Película 15 (2020)'))[7])").endswith("151015.mkv"))
    falla(a, c); a.esperar(.4)
    R.comprobar("si tampoco, no se insiste", "otro sitio" not in dlg() and a.js("__api.length") == 1, dlg()); a.js("cerrarDialogo()"); a.esperar(.4)
    # Todas las latinas han cambiado de número (y una ya no está): se arregla el grupo entero
    a.js("for (let i = 10; i < 20; i++) { const x = __tiene[151000 + i]; delete __tiene[151000 + i]; if (i !== 19) __tiene[700000 + i] = x; } __tiene[151016] = ['mp4', 'Otra cosa (1999)', 'CIMA ES']; __api = []; void 0")
    falla(a, LAT % 16); a.esperar(1.8)
    R.comprobar("cambió de número: se busca por su nombre y se abre", (a.js("window.__reproducido?.urls[0]") or "").endswith("/700016.mp4"), a.js("[window.__reproducido?.urls, __api]"))
    r = a.js("Catalogo.items.filter(i => i.g === 'CIMA Latino').map(i => /(\\d+)\\.\\w+$/.exec(i.u)[1])")
    R.comprobar("y de paso, todas las de su grupo", sum(x.startswith("7000") for x in r) == 9 and a.js("Catalogo.items.filter(i => i.g === 'CIMA ES').every(i => /\\/40\\d\\d\\.mp4$/.test(i.u))"), r)
    R.comprobar("con tres preguntas en total", a.js("__api.length") == 3, a.js("__api"))
    falla(a, LAT % 19); a.esperar(.5)
    R.comprobar("la que ya no está, se dice", "ya no la tiene" in dlg(), dlg())
    # Una lista vieja que se vuelve a leer trae otra vez los números de antes: se corrigen solos
    a.js("""(async () => { const p = structuredClone(Catalogo.principal); p.items.filter(f => f[6] === 'CIMA Latino').forEach((f, k) => { f[7] = f[7].replace(/\\d+\\.\\w+$/, (151010 + k) + '.mp4'); }); __api = [];
      const poner = setTimeout; window.setTimeout = (f, ms, ...x) => poner(f, ms === 25000 ? 50 : ms, ...x); await Lista.usar(p, { tipo: 'archivo', nombre: 'l' }); window.setTimeout = poner; })()"""); a.esperar(1)
    R.comprobar("al volver a leer una lista vieja, se corrige sola", a.js("Catalogo.items.filter(i => i.g === 'CIMA Latino' && /7000/.test(i.u)).length") == 9, a.js("__api"))
    a.js("cerrarDialogo()"); a.esperar(.4)
    # El proveedor dice que la tiene igual: es su servidor. Y como está en castellano, se ofrece
    falla(a, LAT % 1, "servidor", 502, "El servidor de las películas está fallando (error 502)."); a.esperar(.5)
    R.comprobar("está igual en su catálogo: el fallo es de su servidor", "fallo está en su servidor" in dlg(), dlg())
    R.comprobar("y se ofrece verla en castellano", "Verla en castellano" in dlg())
    a.js("window.__reproducido = null; document.querySelector('[data-otra]').click(); void 0"); a.esperar(.8)
    R.comprobar("se abre la castellana", (a.js("window.__reproducido?.clave") or "") == ES % 1, a.js("window.__reproducido?.clave"))
    # Un servidor que no contesta: no hay nada que preguntarle
    a.js("__api = []; void 0"); falla(a, LAT % 14, "red", 0, "El servidor de las películas no contesta."); a.esperar(.4)
    R.comprobar("si no contesta, no se le pregunta nada", a.js("__api.length") == 0 and "otro sitio" not in dlg() and "Verla en" not in dlg(), dlg()); a.js("cerrarDialogo()"); a.esperar(.4)
    # Un proveedor sin esa información
    a.js("window.__sinApi = true; NoSeVe._abiertas.clear(); void 0"); falla(a, LAT % 13); a.esperar(.6)
    R.comprobar("sin información del proveedor, queda el motivo y ya está", "404" in dlg() and "girando" not in a.js("document.querySelector('.dialogo').innerHTML"), dlg()); a.js("cerrarDialogo(); window.__sinApi = false; void 0"); a.esperar(.4)
    # Un capítulo: otro número en el proveedor; y el mismo en el otro idioma
    a.js("Proveedor.idSerieDe = async () => 55; window.__capitulos = [{ id: '8800', episode_num: 1, season: 1, container_extension: 'mp4' }, { id: '8801', episode_num: 2, season: 1, container_extension: 'mp4' }]; void 0")
    falla(a, "ep:Serie Dos|1|1")
    R.comprobar("un capítulo: se ofrece el mismo en latino", "Serie Dos, T1 E1" in dlg() and "Verla en latino" in dlg(), dlg()); a.esperar(1.6)
    R.comprobar("y si ha cambiado de número, se abre el bueno", (a.js("window.__reproducido?.urls[0]") or "").endswith("/series/{U}/{P}/8800.mp4") and a.js("Catalogo.episodios.get('ep:Serie Dos|1|2').ep.u").endswith("8801.mp4"), a.js("window.__reproducido?.urls"))
    a.js("alSalirDelReproductor('ep:Serie Dos|1|1', 60, 3000, false, { bien: ['ep:Serie Dos|1|1'], fallos: [], va: 0, fallo: null }); void 0"); a.esperar(.4)
    R.comprobar("si se ha visto, no sale nada", not dlg())
    R.sin_errores(a, "peli que no se abre"); a.cerrar()


@prueba
def dos_idiomas(nav, srv):
    print("Una película en los dos idiomas: una ficha con selector y sin carteles repetidos en la portada")
    for que in ("móvil", "tele"):
        a = con_proveedor(nav, tele=que == "tele")
        R.comprobar("se emparejan por título y año", a.js("Catalogo.otroIdioma(Catalogo.porClave.get('mov:CIMA ES|Película 0 (2020)'))?.c") == LAT % 0 and a.js("Catalogo.otroIdioma(Catalogo.porClave.get('mov:CIMA ES|Película 5 (2020)'))") is None)
        a.js("ir('#/cine'); void 0"); a.esperar(.8); a.js("ir('#/ficha/' + encodeURIComponent('mov:CIMA ES|Película 0 (2020)')); void 0"); a.esperar(.6)
        R.comprobar(f"{que}: en la ficha, Castellano y Latino", a.js("[...document.querySelectorAll('.f-idiomas button')].map(b => b.textContent + (b.classList.contains('activo') ? '*' : ''))") == ["Castellano*", "Latino"])
        if que == "tele":
            for k in ("ArrowDown", "ArrowRight", "Enter"): a.pag.keyboard.press(k); a.esperar(.3)
        else: a.js("document.querySelector('[data-idi=Latino]').click(); void 0")
        a.esperar(.6)
        R.comprobar(f"{que}: al elegir Latino, su ficha", a.js("decodeURIComponent(location.hash)") == "#/ficha/" + LAT % 0 and a.js("document.querySelector('.f-idiomas .activo').textContent") == "Latino", a.js("decodeURIComponent(location.hash)"))
        if que == "tele": R.comprobar("con el mando, el foco sigue en el selector", a.js("document.activeElement?.dataset.idi") == "Latino", a.js("document.activeElement?.outerHTML.slice(0, 90)"))
        a.js("window.__reproducido = null; document.querySelector('#play').click(); void 0"); a.esperar(.3)
        R.comprobar(f"{que}: y se ve la latina", (a.js("window.__reproducido?.urls[0]") or "").endswith("/151010.mp4"), a.js("window.__reproducido?.urls"))
        a.js("alSalirDelReproductor('x', 0, 0, false, null); history.back()"); a.esperar(.8)
        R.comprobar(f"{que}: Atrás vuelve a donde se estaba, no a la otra ficha", a.js("location.hash") == "#/cine", a.js("location.hash"))
        R.comprobar("la que solo está en un idioma no lleva selector", a.js("(async () => { await ir('#/ficha/' + encodeURIComponent('mov:CIMA ES|Película 7 (2020)')); return !document.querySelector('.f-idiomas') })()"))
        rec = a.js("FilasCine.version = null, filasCine().find(f => f.titulo.startsWith('Películas')).items.map(i => i.c)")
        R.comprobar("en la portada, cada película una vez y en tu idioma", len(rec) == 10 and all(k.startswith("mov:CIMA ES|") for k in rec), rec)
        rec = a.js("Gustos.ponerIdioma('todos'), FilasCine.version = null, filasCine().find(f => f.titulo.startsWith('Películas')).items.map(i => i.c)")
        R.comprobar("(y con los dos idiomas, las que solo están en latino también)", len(rec) == 17 and LAT % 0 not in rec and ES % 0 in rec, len(rec)); a.js("Gustos.ponerIdioma('Castellano')")
        R.comprobar("si la castellana está caída, sale la latina", a.js("(() => { const c = 'mov:CIMA ES|Película 0 (2020)'; Caidos.fallo(c); Caidos.fallo(c); const l = Catalogo.sinRepetir(Catalogo.items.filter(i => i.t === 'Películas')).map(i => i.c); Caidos.bien(c); return l.includes('mov:CIMA Latino|Película 0 (2020)') && !l.includes(c) })()"))
        R.comprobar("en Películas están todas (y con el filtro, las de su idioma)", a.js("[Catalogo.filtrar('Películas').length, Catalogo.filtrar('Películas', '', '', '', 'Latino').length]") == [20, 10])
        R.sin_errores(a, "dos idiomas"); a.cerrar(); srv.reiniciar_caja()


@prueba
def comprobar_por_que(nav, srv):
    print("«Comprobar por qué no se ve»: qué contesta el servidor, en claro y sin nada privado")
    MP4 = "btoa('\\0\\0\\0\\x18ftypisom' + '\\0'.repeat(40) + 'moov....avc1....mp4a')"
    for que in ("móvil", "tele", "ordenador"):
        a = con_proveedor(nav, tele=que == "tele", escritorio=que == "ordenador")
        # Las latinas las manda otro servidor, que no contesta; las de castellano, otro que va bien
        a.js(f"""window.__contesta = u => {{ const n = +/(\\d+)\\.\\w+$/.exec(u)[1], a = 'http://pelis.tv:8080'; return u.includes('canales.tv') ? {{ http: 404, saltos: [{{ http: 404, a: 'http://canales.tv:8080' }}], ms: 90, b64: btoa('Not found') }}
          : n > 100000 ? {{ error: 'tiempo', saltos: [{{ http: 302, a }}, {{ http: 0, a: 'http://otro-secreto.example:25461' }}], ms: 8200 }} : {{ http: 206, tipo: 'video/mp4', largo: 9e8, rango: true, ms: 400, saltos: [{{ http: 302, a }}, {{ http: 206, a: 'http://bueno-secreto.example:80' }}], b64: {MP4} }}; }}; __proveedor = null; void 0""")
        falla(a, LAT % 1, "red", 0, "El servidor de las películas no contesta.")
        a.js("document.querySelector('[data-por]').click(); void 0"); a.esperar(2.2)
        t = a.js("document.querySelector('.dialogo')?.innerText || ''")
        R.comprobar(f"{que}: la conclusión, en una frase", "Fallan las latinas, y las de castellano van bien" in t and "otro servidor" in t and "no contesta" in t, t[:300])
        R.comprobar("de una en una, latinas y castellanas alternas, y la que falla en todos los servidores", a.js("__miradas.length") == 8 + a.js("Servidores.para(Catalogo.porClave.get('mov:CIMA Latino|Película 1 (2020)').u).length") - 2, a.js("__miradas.length"))
        inf = a.js("Comprobar.informe(window.__r = { filas: [], lista: {}, cuando: Date.now(), conclusion: 'x' })")
        a.js("window.__copiado = ''; window.copiarTexto = async t => { __copiado = t; return true; }; void 0")
        if que == "tele":
            a.js("document.querySelector('[data-qr]').click(); void 0"); a.esperar(1)
            R.comprobar("tele: el informe, en un QR para el móvil", a.js("!!document.querySelector('.nv-qr svg')"))
        else:
            a.js("document.querySelector('[data-copiar]').click(); void 0"); a.esperar(.3); inf = a.js("__copiado")
            R.comprobar(f"{que}: el informe dice los servidores con letras", "servidor A → B" in inf and "La que falla (Latino)" in inf and "H.264 + AAC" in inf, inf)
            R.comprobar("y no lleva usuario, contraseña ni direcciones", not re.search(r"secret|pelis\.tv|canales\.tv|https?:|\{U\}|8080|25461", inf), inf)
        a.js("cerrarDialogo()"); a.esperar(.5)
        # Desde Ajustes, con la lista vieja: se dice y se arregla
        if que == "móvil":
            a.js("for (let i = 10; i < 20; i++) { const x = __tiene[151000 + i]; delete __tiene[151000 + i]; __tiene[700000 + i] = x; } Proveedor._pelis = {}; window.__contesta = u => (/\\/151\\d+/.test(u) ? { http: 404, saltos: [{ http: 404, a: 'http://pelis.tv:8080' }], ms: 50, b64: '' } : { http: 200, saltos: [{ http: 200, a: 'http://pelis.tv:8080' }], ms: 50, tipo: 'video/mp4', b64: " + MP4 + " }); void 0")
            a.js("ir('#/ajustes'); void 0"); a.esperar(.8); a.js("document.querySelector('[data-accion=comprobar]').click(); void 0"); a.esperar(2.5)
            t = a.js("document.querySelector('.dialogo')?.innerText || ''")
            R.comprobar("desde Ajustes: la lista estaba vieja, y queda corregida", "estaba vieja" in t and "Verla ahora" in t and a.js("Catalogo.items.filter(i => /\\/7000\\d\\d/.test(i.u || '')).length") == 10, t[:300])
            a.js("cerrarDialogo()"); a.esperar(.4)
            # Con la cuenta ocupada no se prueba nada
            a.js("__miradas.length = 0; Conexion.ahora = async () => ({ libre: false, quien: 'Tele salón · DAZN 1' }); NoSeVe.comprobar(); void 0"); a.esperar(.5)
            t = a.js("document.querySelector('.dialogo')?.innerText || ''")
            R.comprobar("con la cuenta en uso, se avisa y no se prueba", "Tele salón · DAZN 1" in t and a.js("__miradas.length") == 0, t)
            a.js("cerrarDialogo(); Conexion.ahora = async () => null; void 0"); a.esperar(.4)
            # Cerrar a mitad: no se sigue preguntando
            a.js("Comprobar.espera = ms => new Promise(ok => setTimeout(ok, 300)); NoSeVe.comprobar(); void 0"); a.esperar(.5); a.js("cerrarDialogo()"); a.esperar(.5); n = a.js("__miradas.length"); a.esperar(1)
            R.comprobar("al cerrar, se deja de preguntar", 0 < n < 7 and a.js("__miradas.length") == n, [n, a.js("__miradas.length")])
        R.sin_errores(a, "comprobar " + que); a.cerrar(); srv.reiniciar_caja()

    a = con_proveedor(nav)
    casos = a.js("""(() => { const u16 = n => String.fromCharCode(n & 255, n >> 8), leer = t => Comprobar.leer(btoa(t)), x = {};
      x.mp4 = leer('\\0\\0\\0\\x18ftypisom' + 'moov hvcC' + '\\x01\\x02 hvc1 ec-3'); x.fin = leer('\\0\\0\\0\\x18ftypisom' + 'mdat' + 'z'.repeat(99)); x.mkv = leer('\\x1a\\x45\\xdf\\xa3 V_MPEGH/ISO/HEVC\\x63\\xa2\\x40\\x70\\x01\\x01 A_DTS');
      x.avi = leer('RIFF1234AVI LISTvidsXVID....strfauds....strf' + '\\0\\0\\0\\0' + u16(0x2000)); x.ts = leer('G' + 'x'.repeat(187) + 'G'); x.hls = leer('#EXTM3U\\n#EXT'); x.web = leer('<!DOCTYPE html><html><head><title>Bloqueado 10.20.30.40</title>'); x.texto = leer('{"error":"User usuariosecreto max connections 123456"}'); x.nada = leer(''); return x; })()""")
    R.comprobar("se entiende lo que llega: mp4, mkv, avi…", casos["mp4"]["video"] == "HEVC de 10 bits" and casos["mp4"]["audio"] == "Dolby Digital+" and casos["fin"]["alFinal"] and casos["mkv"] == {"es": "mkv", "video": "HEVC", "audio": "DTS"} and casos["avi"] == {"es": "avi", "video": "MPEG-4 (DivX/XviD)", "audio": "Dolby Digital"}, casos)
    R.comprobar("…y lo que no es un vídeo, sin nada privado", [casos[k]["es"] for k in ("ts", "hls", "web", "texto", "nada")] == ["ts", "hls", "web", "texto", "nada"] and not re.search("secreto|123456|10\\.20", json.dumps(casos)), casos)
    fr = a.js("""(() => { const s = (a, x) => ({ saltos: [{ http: 302, a: 'A' }, { http: 1, a }], ...x }), f = (g, a, como, x = {}) => ({ grupo: g, it: { u: '/1.mp4', n: 'x' }, otros: [], x: s(a, { como, es: 'mp4', ...x }) }), c = l => Comprobar.concluir({ filas: l, lista: {} });
      const bien = (g, k = 'M') => [1, 2, 3].map(() => f(g, k, 'bien')), mal = (g, como, k = 'N') => [1, 2, 3].map(() => f(g, k, como));
      return { todas: c([...bien('Latino'), ...bien('Castellano')]), ninguna: c([...mal('Latino', 'no_deja'), ...mal('Castellano', 'no_deja')]), una: c([f('esta', 'N', 'no_esta'), ...bien('Latino'), ...bien('Castellano')]), hevc: c([f('esta', 'M', 'bien', { video: 'HEVC de 10 bits' }), ...bien('Latino'), ...bien('Castellano')]),
        mismo: c([...mal('Latino', 'no_esta', 'M'), ...bien('Castellano')]), mezcla: c([f('esta', 'N', 'falla'), ...bien('Latino').slice(1), f('Latino', 'N', 'falla'), ...bien('Castellano')]) }; })()""")
    R.comprobar("cada caso, su frase", "todas contestan bien" in fr["todas"] and "ninguna película" in fr["ninguna"] and "solo esta película" in fr["una"] and "HEVC de 10 bits" in fr["hevc"] and "Su servidor dice que no las tiene" in fr["mismo"] and "Fallan esta y 1 de las otras 6" in fr["mezcla"], fr)
    a.cerrar()

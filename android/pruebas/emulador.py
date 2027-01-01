"""La app de Android de verdad en un aparato simulado (móvil o tele), usada como una persona contra un proveedor de mentira que cuenta las
conexiones (iphone/pruebas/servidor.py, el mismo que el del iPhone) y con otro aparato de casa que habla de verdad (pruebas/casa_de_prueba.js, hace falta node).

  pip install websocket-client; hace falta ffmpeg, adb y un emulador encendido
  python3 emulador.py APK movil|tele [CARPETA_DE_FOTOS]

La interfaz se maneja por dentro (depuración de WebView: por eso el APK tiene que ser el de depuración) y el reproductor, como se hace
de verdad: con toques en la pantalla y con las teclas del mando."""
import base64, glob, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request

import websocket

AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.path.join(AQUI, "..", "..")
APK, QUE, FOTOS = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "fotos"
TELE, APP, PUERTO, bien, mal = QUE == "tele", "es.ivan.tvsp", 9566, 0, 0
sys.path.insert(0, os.path.join(RAIZ, "pruebas"))
import directos
os.makedirs(FOTOS, exist_ok=True)


def adb(*a, bruto=False, espera=60):
    try: r = subprocess.run(["adb", *a], capture_output=True, timeout=espera).stdout
    except subprocess.TimeoutExpired: r = b""; print("   adb no contesta:", *a[:4], flush=True)
    return r if bruto else r.decode("utf8", "replace")


def mira(nombre, ok, detalle=""):
    global bien, mal
    if ok: bien += 1
    else: mal += 1
    print(f"PRUEBA {'✓' if ok else '✗'} {nombre}{'' if ok else '  → ' + str(detalle)[:700]}", flush=True)
    return ok


def foto(n):
    print("   foto", n, flush=True)
    with open(os.path.join(FOTOS, f"{QUE}-{n}.png"), "wb") as f: f.write(adb("exec-out", "screencap", "-p", bruto=True))


def tecla(*k, s=.5):
    for x in k: adb("shell", "input", "keyevent", x if x.isdigit() else "KEYCODE_" + x)
    time.sleep(s)


def pantalla():
    """Lo que hay en la pantalla ahora: [(texto, x, y)], como lo ve Android."""
    for _ in range(3):
        adb("shell", "uiautomator", "dump", "/sdcard/v.xml"); t = adb("shell", "cat", "/sdcard/v.xml")
        l = [((m[1] or m[2]), (int(m[3]) + int(m[5])) // 2, (int(m[4]) + int(m[6])) // 2) for m in re.finditer(r'<node[^>]*? text="([^"]*)"[^>]*? content-desc="([^"]*)"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', t)]
        if l: return [x for x in l if x[0]]
        time.sleep(1)
    return []


def toca(texto):
    x = next((p for p in pantalla() if p[0] == texto), None)
    if x: adb("shell", "input", "tap", str(x[1]), str(x[2]))
    return bool(x)


class Pagina:
    """Una de las páginas de la app (la interfaz o la hoja del partido), por dentro."""
    n = 0
    def __init__(self, trozo):
        self.ws = None
        for _ in range(60):
            pid = adb("shell", "pidof", APP).strip()
            if pid:
                adb("forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid}")
                try:
                    l = json.load(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=5)); p = next((x for x in l if trozo in x["url"]), None)
                    if p: self.ws = websocket.create_connection(p["webSocketDebuggerUrl"], timeout=60, suppress_origin=True); return
                except OSError: pass
            time.sleep(1)
        raise RuntimeError("no se llega a la página " + trozo)

    def js(self, c):
        Pagina.n += 1
        self.ws.send(json.dumps({"id": Pagina.n, "method": "Runtime.evaluate", "params": {"expression": f"(async () => {{ {c} }})()", "awaitPromise": True, "returnByValue": True}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == Pagina.n:
                x = r.get("result", {}).get("exceptionDetails")
                if x: print("   js:", str(x.get("exception", {}).get("description"))[:300], flush=True)
                return r.get("result", {}).get("result", {}).get("value")

    def hasta(self, c, s=20):
        fin = time.time() + s
        while time.time() < fin:
            if self.js("return !!(" + c + ")"): return True
            time.sleep(.5)
        return False


conexiones = lambda: json.load(urllib.request.urlopen(f"http://127.0.0.1:{PUERTO}/conexiones", timeout=5))
delante = lambda: "ReproductorActivity" in adb("shell", "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'")
caidas = lambda: re.findall(r"FATAL EXCEPTION.*(?:\n.*){0,14}", adb("logcat", "-d", "-s", "AndroidRuntime:E"))


def hasta(f, s=20):
    fin = time.time() + s
    while time.time() < fin:
        if f(): return True
        time.sleep(.5)
    return False


def a_una_tele(w):
    """Transmitir a teles sin Telón (pruebas/tele_ajena.js: una con Google Cast y otra con DLNA): el móvil hace de puente con una sola conexión, también con la pantalla
    apagada, y el sonido Dolby o DTS llega convertido a AAC (los trozos se abren con ffmpeg)."""
    B, T = "http://127.0.0.1:9567", "http://127.0.0.1:19197"; G = os.path.join(V, "tele"); pide = lambda r, de=B: urllib.request.urlopen(de + r, timeout=5).read(); informe = lambda: json.loads(pide("/informe")); que = lambda q="cast": json.loads(pide("/_que", T))[q]
    tele = subprocess.Popen(["node", os.path.join(RAIZ, "pruebas", "tele_ajena.js"), "18009", "19197"], env={**os.environ, "ADB": "1", "GUARDAR": G}); time.sleep(3); adb("reverse", "tcp:9567", "tcp:9567")
    est = lambda: w.js("return JSON.stringify(Transmitir.estado || {})"); w.js("localStorage.setItem('aviso-bateria', '1'); window.__fin = null; window.__rec ||= Transmitir.recibir.bind(Transmitir); Transmitir.recibir = e => { if (!e.activa) window.__fin = e; __rec(e); }")
    def pon(nombre, url, directo, inicio=0, cast=True):
        t = {"nombre": "Tele de prueba", "ip": "10.0.2.2", **({"cast": 18009} if cast else {"dlna": "http://10.0.2.2:19197/control", "sonido": "http://10.0.2.2:19197/sonido"})}; pide("/_modo?cero=1", T)
        d = {"tele": t, "clave": "x", "titulo": nombre, "sub": "", "imagen": "", "urls": [url], "gi": -1, "libre": False, "directo": directo, "inicio": inicio, "idioma": "es", "soltado": 0, "casa": []}; t0 = time.time()
        w.js("window.__fin = null; Transmitir.estado = null; Nativo.emitir(JSON.stringify(" + json.dumps(d) + "))"); ok = w.hasta("Transmitir.estado?.que === 'viendo' || __fin", 60) and "viendo" in est()
        mira(f"transmitir, {nombre}: se ve a los {time.time() - t0:.0f} s", ok, [est(), w.js("return JSON.stringify(window.__fin)"), que("cast" if cast else "dlna"), w.js("return Nativo.diagnostico().split('\\n').slice(-14).join(' | ')")]); return ok
    def suena(nombre):
        """El último trozo que ha pedido la tele: ¿lleva imagen y un sonido AAC que se oye?"""
        l = sorted(glob.glob(G + "/*"), key=os.path.getmtime); f = l[-1] if l else ""
        p = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,channels,sample_rate", "-of", "csv=p=0", f], capture_output=True, text=True); v = subprocess.run(["ffmpeg", "-hide_banner", "-i", f, "-map", "0:a", "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr; m = re.search(r"mean_volume: (-?[\d.]+)", v)
        mira(f"{nombre}: el sonido llega en AAC y se oye ({m and m[1]} dB)", "h264" in p.stdout and "aac" in p.stdout and m and -45 < float(m[1]) < -3, [f, p.stdout, p.stderr[-300:], v[-400:]])
    canal = lambda n: f"{B}/live/ivan/secreta/{n}.ts"; peli = lambda n, x: f"{B}/movie/ivan/secreta/{n}.{x}"
    hasta(lambda: "1 received" in adb("shell", "ping", "-c", "1", "-W", "2", "10.0.2.2"), 60)                     # (el emulador se queda a veces un rato sin red)
    pide("/cero?suelta=1")
    if pon("canal", canal(1001), True):
        foto("60-transmitiendo"); suena("canal")
        adb("shell", "input", "keyevent", "KEYCODE_SLEEP"); n = len(que()["pedido"]); time.sleep(45); q = que(); mira(f"con la pantalla apagada sigue (cargando {q.get('parada', 0):.1f} s)", q["estado"] in ("PLAYING", "BUFFERING") and q.get("parada", 0) < 3 and len(q["pedido"]) > n + 12 and "fallo" not in q, {**q, "pedido": q["pedido"][-12:]}); mira("y con una sola conexión", informe()["max"] == 1 and informe()["vivas"] == 1, informe())
        adb("shell", "input", "keyevent", "KEYCODE_WAKEUP"); adb("shell", "wm", "dismiss-keyguard"); time.sleep(2)
        adb("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(1.5); foto("61-transmitir-aviso"); l = pantalla(); yo = next((x for x in l if "en Tele de prueba" in x[0]), None)
        for _ in range(3):                                                                                      # (debajo de otros avisos sale plegado: se abre con su flecha)
            if not yo or any("dejar de transmitir" in x[0].lower() for x in l): break
            fl = min((x for x in l if x[0] == "Expand"), key=lambda x: abs(x[2] - yo[2]), default=None)
            if fl: adb("shell", "input", "tap", str(fl[1]), str(fl[2])); time.sleep(1.5); l = pantalla(); yo = next((x for x in l if "en Tele de prueba" in x[0]), None); foto("61b-transmitir-aviso")
        t = [x[0] for x in l]; mira("el aviso dice qué se ve y dónde, y se puede parar", any(x.startswith(("Viéndose en Tele", "Cargando en Tele")) for x in t) and any("Dejar de transmitir" in x or "DEJAR DE TRANSMITIR" in x for x in t), t); adb("shell", "cmd", "statusbar", "collapse"); time.sleep(1)
    if pon("canal con Dolby 5.1", canal(1012), True): time.sleep(6); suena("Dolby 5.1")
    if pon("película con DTS, empezada", peli(2012, "mkv"), False, 30):
        mira("empieza por donde iba", w.hasta("Transmitir.estado?.pos > 30 && Transmitir.estado.pos < 45", 10), est()); suena("DTS 5.1")
        w.js("Transmitir.orden('ir', 70)"); mira("y salta", w.hasta("Transmitir.estado?.pos > 70.5 && Transmitir.estado.que === 'viendo'", 25), [est(), que()]); suena("tras saltar")
        w.js("Transmitir.orden('pausa')"); mira("se para", w.hasta("Transmitir.estado?.que === 'pausa'", 8), est())
    i = informe(); mira("cambiando de una cosa a otra, nunca dos conexiones", i["max"] <= 1, i); w.js("Transmitir.orden('parar')"); mira("al dejarlo, la cuenta queda libre", hasta(lambda: informe()["vivas"] == 0, 8) and w.hasta("__fin", 5), [informe(), est()])
    if pon("canal por DLNA", canal(1001), True, cast=False): time.sleep(5); q = que("dlna"); mira("llega tal cual", q.get("empieza") == 0x47 and q["bytes"] > 1_500_000, q); w.js("Transmitir.orden('parar')"); hasta(lambda: informe()["vivas"] == 0, 8)
    if pon("película por DLNA", peli(2003, "mkv"), False, 60, cast=False): mira("empieza por donde iba", w.hasta("Transmitir.estado?.pos > 60", 25), [est(), que("dlna")])
    # se pone algo en el propio móvil: se deja de transmitir y no hay dos conexiones
    w.js("window.__sal = null; Nativo.reproducir(JSON.stringify(" + json.dumps({"clave": "x", "titulo": "en el móvil", "directo": True, "urls": [canal(1002)], "gi": -1, "inicio": 0, "canales": [], "ajustes": {}}) + "))"); hasta(delante, 10); time.sleep(6); i = informe(); mira("al ver algo en el móvil se deja de transmitir", i["max"] <= 1 and i["vivas"] == 1 and que("dlna")["estado"] == "STOPPED", [i, que("dlna")["estado"], est()])
    tecla("BACK", s=1.5)
    if delante(): tecla("BACK", s=1.5)
    # una tele que no existe: se dice
    d = {"tele": {"nombre": "Tele apagada", "ip": "10.0.2.2", "cast": 18999}, "clave": "x", "titulo": "Canal", "urls": [canal(1001)], "directo": True}; w.js("window.__fin = null; Nativo.emitir(JSON.stringify(" + json.dumps(d) + "))"); mira("si la tele no contesta, lo dice", w.hasta("__fin?.texto?.includes('no responde')", 40), w.js("return JSON.stringify(window.__fin)")); mira("y suelta la cuenta", hasta(lambda: informe()["vivas"] == 0, 6), informe())
    tele.kill()


def con_uno_estricto(w):
    """Con un proveedor de una sola conexión que tarda un segundo en soltarla (pruebas/proveedor.py): que no se abran de más, que nunca haya
    dos a la vez, que al salir no quede ninguna y que las películas avancen sin pararse, también las que el reproductor lee a saltos."""
    B = "http://127.0.0.1:9567"; pide = lambda r: urllib.request.urlopen(B + r, timeout=5).read()
    adb("reverse", "tcp:9567", "tcp:9567"); informe = lambda: json.loads(pide("/informe"))
    peli = lambda n, x: f"{B}/movie/ivan/secreta/{n}.{x}"; canal = lambda n, x="ts": f"{B}/live/ivan/secreta/{n}.{x}"
    w.js("window.__alSalir ||= alSalirDelReproductor; window.alSalirDelReproductor = (...a) => { window.__sal = a; Conexion.avisarViendo(''); rep.abierto = -1e9; }; NoSeVe.tras = () => {}")
    def caso(nombre, urls, abiertas, negadas, s=20, llega=None, fallo=None, suelta=1, directo=False, **mas):
        pide(f"/cero?suelta={suelta}"); mas = {"clave": "x", "titulo": nombre, "directo": directo, "urls": urls, "gi": -1, "inicio": 0, "canales": [], "ajustes": {}, **mas}; w.js("window.__sal = null; Nativo.reproducir(JSON.stringify(" + json.dumps(mas) + "))"); hasta(delante, 10); viva = 1
        if fallo: w.hasta("window.__sal", s)
        else:
            time.sleep(s); viva = int(not directo or hasta(lambda: informe()["vivas"] == 1, 4)); tecla("BACK", s=.6)          # (si justo está volviendo a conectar, se le deja)
            if delante(): tecla("BACK", s=.6)
        w.hasta("window.__sal", 5); sal = w.js("return window.__sal") or [None, -1, 0, False, {}]; hasta(lambda: informe()["vivas"] == 0, 2); i = informe(); f = (sal[4] or {}).get("fallo") or {}
        ok = i["max"] <= 1 and i["vivas"] == 0 and i["abiertas"] <= abiertas and i["negadas"] <= negadas and (fallo is None or fallo in f.get("texto", "")) and (llega is None or sal[1] >= llega) and (not directo or viva == 1 or "gi" in mas and mas["gi"] >= 0)
        mira(f"conexiones, {nombre}: abiertas {i['abiertas']}, negadas {i['negadas']}, a la vez {i['max']}, vivas {i['vivas']}{'' if directo or fallo else f', va por el segundo {sal[1]:.0f} de {s}'}", ok, [f, i["sucesos"][-25:], w.js("return Nativo.diagnostico().split('\\n').slice(-14).join(' | ')")])
        return i
    caso("película", [peli(2001, "mp4")], 2, 3, llega=12); foto("40-estricto")
    caso("con el índice al final", [peli(2002, "mp4")], 4, 6, llega=9)
    caso(".mkv", [peli(2003, "mkv")], 4, 7, llega=9); caso(".avi", [peli(2004, "avi")], 5, 8, llega=8)
    caso("con el sonido aparte", [peli(2005, "mp4")], 9, 12, s=30, llega=13)
    caso("empezando a la mitad", [peli(2003, "mkv")], 4, 7, llega=128, inicio=120)
    caso("que redirige", [peli(2011, "mkv")], 3, 6, llega=10); caso("que corta cada 2 MB", [peli(2006, "mkv")], 40, 5, suelta=0, llega=9)
    caso("incompleta", [peli(2007, "mkv")], 5, 5, s=50, fallo="incompleto", inicio=62)
    caso("que ya no está", [peli(2008, "mp4")], 0, 0, s=15, fallo="ya no tiene"); i = caso("rechazada", [peli(2009, "mp4")], 0, 6, s=15, fallo="no deja verlo")
    i = caso("que falla", [peli(2010, "mp4")], 0, 0, s=20, fallo="está fallando"); mira("y solo se insiste una vez", i["por"].get("2010", 0) == 2, i["por"])
    caso("canal", [canal(1001)], 1, 0, s=10, directo=True); caso("canal que corta cada 5 s", [canal(1003)], 5, 5, s=20, suelta=.2, directo=True); caso("canal que se queda mudo", [canal(1011)], 2, 0, s=32, suelta=.2, directo=True)
    caso("canal que redirige", [canal(1007)], 1, 0, s=8, directo=True); caso("canal que no contesta, y por otra dirección sí", [canal(1005), canal(1001)], 1, 0, s=16, directo=True)
    caso("canal que no da, con emisión gratuita", [canal(1004), canal(1004, "m3u8"), B + "/libre/cadena.m3u8"], 0, 3, s=8, directo=True, gi=2)
    pide("/cero?suelta=4"); x = urllib.request.urlopen(canal(1001), timeout=5); x.read(1000); x.close(); time.sleep(.2); hora = w.js("return Date.now()")
    w.js("window.__sal = null; Nativo.reproducir(JSON.stringify(" + json.dumps({"clave": "x", "titulo": "otro", "directo": True, "urls": [canal(1002)], "gi": -1, "canales": [], "ajustes": {}, "soltado": hora}) + "))")
    ok = hasta(lambda: informe()["vivas"] == 1, 12); i = informe(); mira(f"otro aparato acaba de cerrar: se espera y entra, con {i['negadas']} negadas", ok and i["negadas"] <= 6, i["sucesos"]); foto("41-otro"); tecla("BACK", s=1)
    if delante(): tecla("BACK", s=1)
    mira("y se suelta", hasta(lambda: informe()["vivas"] == 0, 3), informe())
    w.js("window.alSalirDelReproductor = window.__alSalir")


class Ya(Exception): """SOLO=transmitir: solo esa parte."""


# ------------------------------------------------------------------- el proveedor
V = tempfile.mkdtemp()
def x(*a): subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *a], check=True)
x(*"-f lavfi -i testsrc2=size=1280x720:rate=25 -f lavfi -i sine=frequency=440 -t 60 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 2M -g 25 -c:a aac -ac 2 -f mpegts".split(), V + "/canal1.ts")
x(*"-f lavfi -i smptebars=size=1280x720:rate=25 -f lavfi -i sine=frequency=660 -t 60 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 2M -g 25 -c:a aac -ac 2 -f mpegts".split(), V + "/canal2.ts")
x(*"-f lavfi -i testsrc=size=1280x536:rate=24 -f lavfi -i sine=frequency=330 -t 400 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 500k -g 48 -c:a aac -ac 2".split(), V + "/peli.mkv")
x("-i", V + "/peli.mkv", "-c", "copy", V + "/final.mp4"); x("-i", V + "/canal1.ts", "-c", "copy", "-f", "hls", "-hls_time", "4", "-hls_list_size", "0", "-hls_segment_filename", V + "/trozo%d.ts", V + "/trozos.m3u8")
servidor = subprocess.Popen([sys.executable, os.path.join(RAIZ, "iphone", "pruebas", "servidor.py"), str(PUERTO), V])
CASA = os.path.join(RAIZ, "pruebas", "casa_de_prueba.js"); tele_de_casa = subprocess.Popen(["node", CASA, "8738", "tele", "Tele salón"], stdout=subprocess.DEVNULL)
E = os.path.join(RAIZ, "pruebas", "proveedor.py"); subprocess.run([sys.executable, E, "--videos", V + "/e"], check=True); estricto = subprocess.Popen([sys.executable, E, "9567", V + "/e"])
try:
    adb("reverse", f"tcp:{PUERTO}", f"tcp:{PUERTO}"); print(adb("install", "-r", "-g", APK, espera=300).strip()[-200:], flush=True)
    adb("shell", "appops", "set", APP, "SYSTEM_ALERT_WINDOW", "allow"); adb("logcat", "-c"); adb("shell", "settings", "put", "global", "hide_error_dialogs", "1"); adb("shell", "am", "broadcast", "-a", "android.intent.action.CLOSE_SYSTEM_DIALOGS"); adb("shell", "settings", "put", "secure", "immersive_mode_confirmations", "confirmed")          # (el aviso de Android de «pantalla completa»)
    adb("shell", "monkey", "-p", APP, "-c", "android.intent.category." + ("LEANBACK_LAUNCHER" if TELE else "LAUNCHER"), "1")
    w = Pagina("/web/index.html")
    mira("la app se abre y la web carga", w.hasta("document.querySelector('#url-lista')", 40), w.js("return document.body.innerText.slice(0, 200)"))
    mira("sabe dónde está", w.js("return ES_TELE") is TELE); foto("01-primera-vez")
    w.js(f"localStorage.setItem('bienvenida', '1'); localStorage.setItem('tmdbAviso', '1'); const u = document.querySelector('#url-lista'); u.readOnly = false; u.value = 'http://127.0.0.1:{PUERTO}/lista.m3u'; u.dispatchEvent(new Event('input')); document.querySelector('#cargar-url').click()")
    mira("la lista se descarga y se lee", w.hasta("Catalogo.items.length > 40", 40), w.js("return document.body.innerText.slice(0, 300)")); time.sleep(1)
    w.js("document.querySelector('#nuevo')?.click(); await new Promise(r => setTimeout(r, 500)); const t = document.querySelector('.dlg-texto'); if (t) { t.value = 'Iván'; t.dispatchEvent(new Event('input')); [...document.querySelectorAll('.dialogo .boton')].at(-1).click(); }"); time.sleep(1); foto("02-avatar")
    w.js("document.querySelector('.dialogo [data-si]')?.click()"); mira("perfil abierto", w.hasta("Perfil.id && document.querySelector('.marco')"))
    if os.environ.get("SOLO") == "transmitir": a_una_tele(w); raise Ya
    # Un partido en juego en M+ LaLiga TV, con lo que manda ESPN
    # (la guía de verdad, si llega a descargarse, pisaba la de la prueba: a partir de aquí ya no se puede cambiar)
    w.js("const b = Math.floor(Date.now() / 1000 / 3600) * 3600 - 7200; Guia.actualizar = async () => {}; let g = Catalogo.epg; Object.defineProperty(Catalogo, 'epg', { configurable: true, get: () => g, set: x => { if (x?.deLaPrueba) g = x; } }); Catalogo.epg = { deLaPrueba: 1, base: b, canales: {} }; for (const i of Catalogo.items.filter(i => i.d)) Catalogo.epg.canales[i.c] = [[0, 180, 'Programa de ' + i.n], [180, 400, 'Cine: Una tarde cualquiera']];")
    ini = w.js("const L = Catalogo.items.find(i => i.n.includes('LaLiga')), x = Math.floor((Date.now() / 1000 - Catalogo.epg.base) / 60) - 67; Catalogo.epg.canales[L.c] = [[0, x, 'Previa'], [x, x + 150, 'DIRECTO LaLiga EA Sports: Barcelona - Real Madrid · LaLiga EA Sports']]; return Catalogo.epg.base + x * 60")
    w.js("window.__crudo = " + json.dumps(directos.futbol(ini)) + "; Deportes.pedirJson = async r => { const k = Object.keys(__crudo).find(x => r.includes(x)); return k ? __crudo[k] : { events: [] }; }; await Promise.allSettled(Object.values(Deportes._pidiendo || {})); Conexion.cajas = () => []; Deportes._mem = {}; Object.keys(localStorage).filter(k => k.startsWith('dep:')).forEach(k => localStorage.removeItem(k)); await Deportes.actualizar()"); time.sleep(1)
    for r, n in (("#/inicio", "03-inicio"), ("#/s/Deportes", "04-deportes"), ("#/partido/1001", "05-partido"), ("#/cine", "06-cine"), ("#/mio", "07-mio"), ("#/ajustes", "08-ajustes")):
        w.js(f"ir('{r}')"); time.sleep(1.8); foto(n)
    w.js("ir('#/s/Deportes')"); time.sleep(1.2); mira("la tarjeta dice cómo va", w.js("return document.querySelector('.con-marcador')?.innerText.replace(/\\s+/g, '')") == "2–167'", w.js("return document.querySelector('.con-marcador')?.innerText"))

    # --- Un canal con partido
    w.js("reproducir(Catalogo.items.find(i => i.n.includes('LaLiga')).c)")
    mira("el canal se abre", hasta(delante)); mira("y pide el vídeo", hasta(lambda: conexiones()["vivas"] == 1), conexiones()); time.sleep(6); foto("10-canal")
    mira("la web prepara la hoja del partido", w.hasta("Vivo.f && Vivo.m && htmlPanelPartido().includes('Lamine Yamal')", 30), w.js("return [Vivo.f?.id, !!Vivo.m, Vivo.clave].join()"))
    ancho, alto = sorted(map(int, re.search(r"(\d+)x(\d+)", adb("shell", "wm", "size")).groups()), reverse=True)
    if TELE:
        adb("shell", "input", "keyevent", "--longpress", "KEYCODE_DPAD_CENTER"); time.sleep(1.5); foto("11-menu"); mira("OK mantenido saca el menú, con «Datos del partido»", any("Datos del partido" in p[0] for p in pantalla()), [p[0] for p in pantalla()])
        tecla("DPAD_CENTER", s=2.5)
    else:
        # (con el vídeo en marcha, Android no sabe decir qué hay en la pantalla: se toca donde está el botón, abajo a la izquierda)
        medio = ("shell", "input", "tap", str(ancho // 2), str(alto // 2)); adb(*medio); time.sleep(1.8); foto("11-controles"); time.sleep(6)       # (se van solos)
        adb(*medio); time.sleep(1); adb("shell", "input", "tap", str(int(ancho * .24)), str(int(alto * .9))); time.sleep(2.5)
    h = Pagina("/web/panel.html")
    mira("se abre la hoja, con sus datos", h.hasta("document.querySelector('.pn')?.innerText.includes('Lamine Yamal')", 10), h.js("return document.body.innerText.slice(0, 300)")); foto("12-hoja")
    mira("con las letras de la app", h.js("await document.fonts.ready; return getComputedStyle(document.querySelector('.mk-goles')).fontFamily + document.fonts.size") not in (None, ""), "")
    mira("y los escudos", h.js("await new Promise(r => setTimeout(r, 1500)); return [...document.querySelectorAll('.pn-eq img')].filter(i => i.naturalWidth > 0).length") == 2)
    if TELE:
        tecla("DPAD_RIGHT", s=1); mira("▶ pasa a las alineaciones", h.js("return document.querySelector('.pn-tabs [aria-selected=true]')?.textContent") == "Alineaciones", h.js("return document.querySelector('.pn-tabs')?.outerHTML")); foto("13-alineaciones")
        tecla("DPAD_DOWN", "DPAD_DOWN", s=1); mira("▼ la recorre, sin cambiar de canal", h.js("return document.scrollingElement.scrollTop + [...document.querySelectorAll('*')].reduce((s, e) => s + e.scrollTop, 0)") > 0)
        tecla("DPAD_LEFT", "DPAD_LEFT", s=1.5)
    else:
        h.js("[...document.querySelectorAll('.pn-tabs button')].find(b => b.textContent === 'Alineaciones').click()"); time.sleep(.8); foto("13-alineaciones")
        adb("shell", "input", "tap", str(ancho // 5), str(alto // 2)); time.sleep(1.5)
    foto("14-cerrada"); mira("y se cierra sin parar el vídeo", delante() and conexiones()["vivas"] == 1, conexiones())
    # --- Pasar canales y salir
    for _ in range(8):
        if TELE: tecla("DPAD_UP", s=.35)
        else: adb("shell", "input", "swipe", str(ancho // 2), str(int(alto * .7)), str(ancho // 2), str(int(alto * .25)), "120"); time.sleep(.35)
    time.sleep(6); foto("15-otro-canal"); c = conexiones(); mira("tras pasar ocho canales, una sola conexión", c["vivas"] <= 1, c)
    tecla("BACK", s=1.5)
    if delante(): tecla("BACK", s=1.5)
    mira("Atrás sale", not delante()); mira("y la conexión se suelta enseguida", hasta(lambda: conexiones()["vivas"] == 0, 4), conexiones()); foto("16-tras-salir")
    mira("la app no la da por ocupada", w.hasta("!Conexion.viendoAqui", 5))
    # --- Un canal que el proveedor no da (403): enseguida la emisión gratuita, y la próxima vez directamente ella
    w.js(f"Abierto.canales = {{ [canonCanal('Cadena negada')]: 'http://127.0.0.1:{PUERTO}/abierto/directo.m3u8' }}; Abierto._porClave.clear(); window.__neg = Catalogo.items.find(i => i.n === 'Cadena negada').c")
    t0 = time.time(); w.js("reproducir(__neg)"); hasta(delante)
    mira("si el proveedor no lo da, la emisión gratuita, sin esperas", w.hasta("Funciona.via(__neg) === 'g'", 20), w.js("return [JSON.stringify(Funciona._de), Nativo.diagnostico().slice(-900)].join('\\n')")); print("   ", round(time.time() - t0, 1), "s"); time.sleep(3); foto("17-gratuita")
    mira("sin ocupar la cuenta", conexiones()["vivas"] == 0 and w.js("return !Conexion.viendoAqui") is True, conexiones()); tecla("BACK", s=1.5)
    if delante(): tecla("BACK", s=1.5)
    pedidas = conexiones()["pedidas"]; w.js("reproducir(__neg)"); hasta(delante); time.sleep(6)
    mira("la próxima vez, sin pedirle nada a la cuenta", conexiones()["pedidas"] == pedidas, [pedidas, conexiones()]); tecla("BACK", s=1.5)
    if delante(): tecla("BACK", s=1.5)
    # --- Una película
    w.js("reproducir(Catalogo.items.find(i => i.n.startsWith('Peli buena')).c, 120)"); mira("una película se abre", hasta(delante) and hasta(lambda: conexiones()["vivas"] >= 1), conexiones()); time.sleep(6); foto("20-peli")
    tecla("BACK", s=1.5)
    if delante(): tecla("BACK", s=1.5)
    mira("y al salir se guarda por dónde ibas", w.hasta("Perfil.progreso(Catalogo.items.find(i => i.n.startsWith('Peli buena')).c)?.pos > 100", 5), w.js("return JSON.stringify(Perfil.P)"))
    if not TELE:
        # --- Conectarse con una tele de casa: sale un número allí y se escribe aquí
        casa = lambda que="_visto": json.load(urllib.request.urlopen("http://127.0.0.1:8738/" + que, timeout=5)); dicho = lambda: [json.loads(p["cuerpo"]).get("que", "") for p in casa()["pedido"] if p["ruta"] == "/viendo" and p["metodo"] == "POST"]
        w.js("Teles.app = [{ nombre: 'Tele salón', ip: '10.0.2.2', puerto: 8738, id: " + json.dumps(casa()["id"]) + " }]; Conectar.con(Teles.app[0])"); w.hasta("document.querySelector('.cn-numero')", 10); num = casa("_num").get("numero", "")
        otro = f"{(int(num or 0) + 1) % 10**6:06d}"; w.js(f"const c = document.querySelector('.cn-numero'); c.value = '{otro}'; c.dispatchEvent(new Event('input'))"); mira("con otro número no se conectan, y sale uno nuevo", hasta(lambda: casa("_num").get("numero", num) != num, 8), [num, casa("_num")])
        w.hasta("document.querySelector('.cn-numero:not(:disabled)') && document.querySelector('.dialogo .error')", 8); foto("20b-numero"); w.js(f"const c = document.querySelector('.cn-numero'); c.value = '{casa('_num').get('numero')}'; c.dispatchEvent(new Event('input'))")
        mira("con el suyo, sí", w.hasta("Teles.conectada(Teles.app[0])", 10), w.js("return JSON.stringify([Teles.enlazados(), document.querySelector('.dialogo')?.innerText])"))
        # --- En casa se sabe que la cuenta está en uso todo el rato (con el vídeo delante, Android duerme la web: lo repite la propia app)
        w.js("reproducir(Catalogo.items.find(i => i.n === 'Antena 3').c)"); hasta(delante); hasta(lambda: conexiones()["vivas"] == 1); time.sleep(4); foto("21-se-ve")
        mira("en casa se sabe qué se ve en el móvil", hasta(lambda: "Antena 3" in (dicho() or [""])[-1], 5), dicho()); n = len(dicho())
        mira("y se repite mientras se ve", hasta(lambda: len(dicho()) > n, 65), dicho()); claro = json.dumps(casa()["claro"]); mira("y nada de eso va a la vista", "Antena 3" not in claro and "viendo" not in claro and "/c?s=" in claro, claro[-600:])
        # --- En una ventanita, y se abre otra cosa: la de antes se cierra, y su conexión
        adb("shell", "input", "keyevent", "KEYCODE_HOME"); time.sleep(3); foto("22-ventanita"); mira("al salir sigue en una ventanita, con la misma conexión", conexiones()["vivas"] == 1 and "PINNED" in adb("shell", "dumpsys activity activities | grep -iE 'windowingMode=pinned|mode=pinned'").upper(), conexiones())
        adb("shell", "monkey", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1"); time.sleep(3); foto("23-app-y-ventanita"); mira("y se puede usar la app debajo", w.js("ir('#/s/Películas'); return true") is True and conexiones()["vivas"] == 1, conexiones()); time.sleep(1.5); foto("24-otra-seccion")
        w.js("reproducir(Catalogo.items.find(i => i.n.includes('LaLiga')).c)"); time.sleep(6); foto("25-otro-desde-la-ventanita"); mira("se abre otro canal: a pantalla completa y con una sola conexión", delante() and conexiones()["vivas"] == 1 and conexiones()["maximo"] <= 1, conexiones())
        tecla("BACK", s=1.5)
        if delante(): tecla("BACK", s=1.5)
        mira("al salir no queda nada abierto, tampoco en pequeño", hasta(lambda: conexiones()["vivas"] == 0, 5) and "PINNED" not in adb("shell", "dumpsys activity activities | grep -iE 'windowingMode=pinned|mode=pinned'").upper(), conexiones())
        mira("y en casa se sabe", hasta(lambda: (dicho() or ["?"])[-1] == "", 12), [dicho()[-6:], w.js("return [Conexion.viendoAqui, Conexion.queAqui, rep.vez].join()")])
    else:
        # --- Otro aparato de casa se conecta con esta tele: aquí sale el número y allí se escribe
        adb("forward", "tcp:18738", "tcp:8738"); B = "http://127.0.0.1:18738"
        def http(ruta, d=None):
            try: return urllib.request.urlopen(B + ruta, d, timeout=5).status
            except urllib.error.HTTPError as e: return e.code
        mira("sin conectar, la tele solo dice cómo se llama", [http("/hola"), http("/sync"), http("/mando", b"{}"), http("/c?s=1", b"x")] == [200, 404, 404, 440], [http("/hola"), http("/sync"), http("/mando", b"{}"), http("/c?s=1", b"x")])
        c = subprocess.Popen(["node", CASA, "cliente", B], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True); l = c.stdout.readline().strip(); time.sleep(2); foto("21-numero")
        num = next((re.sub(r"\D", "", x[0]) for x in pantalla() if re.fullmatch(r"(Número )?\d[\d ]+", x[0]) and len(re.sub(r"\D", "", x[0])) == 6), ""); mira("sale el número, bien grande", l == "numero?" and num, [l, pantalla()])
        c.stdin.write(num + "\n"); c.stdin.flush(); r = c.communicate(timeout=30)[0]; mira("escrito allí, quedan conectados y se hablan", r.startswith("hecho\n200 ") and "Canal ñ" in r, r); time.sleep(1); foto("22-conectado"); mira("y el número se quita", not any("Conectar «" in x[0] for x in pantalla()))
        w.js("ir('#/ajustes')"); time.sleep(1); mira("y sale en Ajustes", w.js("return document.querySelector('[data-accion=conectados]').innerText.includes('Portátil')") is True, w.js("return document.querySelector('[data-accion=conectados]')?.innerText"))
    # --- Avisos: cada clase con su canal de notificación
    if not TELE:
        w.js("const t = Date.now() + 4000; Nativo.programarAvisos(JSON.stringify([{ id: 'a1', t, titulo: 'Barcelona – Real Madrid', texto: 'Empieza a las 21:00', clave: '', partido: 1001 }, { id: 'a2', t, titulo: 'Pasapalabra', texto: 'En Antena 3', clave: '' }]))")
        mira("suenan los dos avisos", hasta(lambda: all(k in adb("shell", "dumpsys notification --noredact | grep -E 'channel=|android.title'") for k in ("avisos-partidos", "avisos-programas")), 45), adb("shell", "dumpsys notification --noredact | grep -E 'avisos|android.title'")[:400])
        adb("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(1.5); foto("30-avisos"); adb("shell", "cmd", "statusbar", "collapse")
    mira("nunca dos conexiones a la vez", conexiones()["maximo"] <= 1, conexiones())
    con_uno_estricto(w)
    if not TELE:
        a_una_tele(w)
        # --- Con la letra del móvil al máximo, los botones de abajo caben
        adb("shell", "settings", "put", "system", "font_scale", "1.3"); time.sleep(4); w = Pagina("/web/index.html"); w.hasta("Catalogo.items?.length > 40 && Perfil.id", 20)
        w.js("reproducir(Catalogo.items.find(i => i.n === 'Antena 3').c)"); hasta(delante); time.sleep(6); adb(*medio); time.sleep(1.8); foto("50-letra-grande"); tecla("BACK", s=1.5)
        if delante(): tecla("BACK", s=1.5)
        w.js("reproducir(Catalogo.items.find(i => i.n.startsWith('Peli buena')).c, 30)"); hasta(delante); time.sleep(6); adb(*medio); time.sleep(1.8); foto("51-letra-grande-peli"); tecla("BACK", s=1.5)
        if delante(): tecla("BACK", s=1.5)
        adb("shell", "settings", "put", "system", "font_scale", "1.0"); time.sleep(2); w = Pagina("/web/index.html")
    e = w.js("return Registro?.errores?.join?.(' · ') || ''") if w.js("return typeof Registro !== 'undefined'") else ""
    mira("sin errores en la web", not e, e)
except Ya: pass
except Exception as e:
    mira("la prueba llega al final", False, repr(e)); foto("99-fallo"); print(adb("logcat", "-d", "-t", "200")[-6000:])
finally:
    vivo = "device" in adb("get-state", espera=10); mira("el emulador sigue en pie", vivo); c = caidas() if vivo else []; mira("la app no se ha cerrado sola ninguna vez", not c, "\n".join(c)[:3000])
    servidor.kill(); estricto.kill(); tele_de_casa.kill()
if os.environ.get("FOTOS_EN_REGISTRO"):
    for f in sorted(glob.glob(FOTOS + "/*.png")):
        r = subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f, "-vf", "scale='if(gt(iw,ih),900,430)':-2", "-q:v", "6", V + "/mini.jpg"])
        if not r.returncode: print("FOTO64", os.path.basename(f)[:-4], base64.b64encode(open(V + "/mini.jpg", "rb").read()).decode())
print(f"PRUEBA FIN {mal}  ({bien} bien)")
sys.exit(1 if mal else 0)

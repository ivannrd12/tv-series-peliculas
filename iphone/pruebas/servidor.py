"""Un proveedor de mentira para probar la app de iPhone: su lista, canales en directo, pelis y capítulos.
Como los de verdad, cuenta las conexiones de la cuenta: GET /conexiones dice cuántas ha habido como mucho a la vez.
Y además hace de tele de casa en el puerto 8738 (/hola, /viendo), sin anunciarse: hay que encontrarla llamando a la puerta.
Uso: python3 servidor.py PUERTO CARPETA_DE_VÍDEOS"""
import hashlib, http.server, json, os, re, select, socket, sys, threading, time

PUERTO, DIR = int(sys.argv[1]), sys.argv[2]
B = f"http://127.0.0.1:{PUERTO}"
CANALES = [("La 1 HD", "[ES] TDT", 1001), ("La 2", "[ES] TDT", 1002), ("Antena 3", "[ES] TDT", 1003), ("Cuatro", "[ES] TDT", 1004), ("M+ LaLiga TV", "[ES] SPORT", 1005), ("DAZN 1", "[ES] SPORT", 1006), ("Canal caído", "[ES] TDT", 1009), ("Canal a trozos", "[ES] TDT", 1008),
           ("Cadena negada", "[ES] TDT", 1403), ("Canal lento", "[ES] TDT", 1410)]          # el proveedor no lo da en ningún formato · en .ts no contesta, en HLS sí
PELIS = [("Peli buena (2020)", 2001, "mkv"), ("Peli con índice al final (2021)", 2002, "mp4"), ("Peli que ya no está (2019)", 2404, "mp4"), ("Peli rechazada (2018)", 2551, "mp4"), ("Peli de cuenta estricta (2017)", 2003, "mp4"), ("Peli que se corta (2016)", 2004, "mkv"),
         # VLC va y viene por el archivo, y el proveedor tarda dos segundos en soltar cada conexión · un archivo a medio subir
         ("Peli que va a saltos (2015)", 2005, "avi"), ("Peli incompleta (2014)", 2006, "mkv")] + [(f"Película {i} ({1990 + i % 30})", 2100 + i, "mp4") for i in range(40)]
T0 = time.time()
abiertas = {}                       # conexiones con un vídeo a medias: enchufe → dirección
candado, maximo, registro, dobles = threading.Lock(), 0, [], []
dadas, libre = {}, 0.0              # cuántas conexiones se han dado de cada peli · cuándo acaba de soltarse la última de la 2005
origenes, firmas, latidos = set(), set(), []          # de qué página dice el iPhone que salen sus peticiones, quién dice ser y lo que repite mientras se ve algo
casa, ordenes = {}, []              # lo que ha dicho cada aparato que ve, y todo lo que ha ido diciendo


def lista():
    l = ["#EXTM3U"]
    for n, g, i in CANALES: l += [f'#EXTINF:-1 tvg-id="" tvg-name="{n}" tvg-logo="" group-title="{g}",{n}', f"{B}/ivan/secreta/{i}"]
    for n, i, x in PELIS: l += [f'#EXTINF:-1 tvg-name="{n}" tvg-logo="" group-title="CINE ACCION",{n}', f"{B}/movie/ivan/secreta/{i}.{x}"]
    for e in range(1, 4): l += [f'#EXTINF:-1 tvg-name="Serie de prueba S01 E0{e}" tvg-logo="" group-title="SRS-ESP",Serie de prueba S01 E0{e}', f"{B}/series/ivan/secreta/300{e}.mkv"]
    return "\n".join(l).encode()


def quedan():
    """Las que siguen abiertas de verdad: si la app ya ha colgado, no cuenta aunque aquí aún se esté enviando."""
    n = 0
    for s in list(abiertas):
        try:
            if not (select.select([s], [], [], 0)[0] and s.recv(1, socket.MSG_PEEK) == b""): n += 1
        except (OSError, ValueError): pass
    return n


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def corto(self, codigo, cuerpo=b"", tipo="text/plain; charset=utf-8"):
        self.send_response(codigo); self.send_header("Content-Type", tipo); self.send_header("Content-Length", str(len(cuerpo))); self.send_header("Access-Control-Allow-Origin", "*"); self.end_headers(); self.wfile.write(cuerpo)

    def do_OPTIONS(self):                                 # (como el receptor de la tele y del ordenador: lo pregunta la web antes de mandar JSON)
        self.send_response(204)
        for k, v in (("Origin", "*"), ("Methods", "GET, POST, OPTIONS"), ("Headers", "Content-Type, X-Nombre")): self.send_header("Access-Control-Allow-" + k, v)
        self.send_header("Content-Length", "0"); self.end_headers()
    def do_POST(self):
        c = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        origenes.add(self.headers.get("Origin") or "(app)"); firmas.add(self.path.partition("?")[2])
        if self.path.startswith("/viendo"): d = json.loads(c); latidos.extend([d.get("que")] if d.get("latido") else []); casa[d.get("aparato")] = d.get("que", ""); ordenes.append(d.get("que", ""))
        self.corto(200, b'{"ok":true}', "application/json")

    def do_GET(self):
        global maximo, libre
        r = self.path.split("?")[0]
        if r == "/hola": return self.corto(200, json.dumps({"nombre": "Tele salón"}).encode(), "application/json")
        if r == "/viendo": return self.corto(200, json.dumps([{"aparato": a, "que": q, "edad": 0} for a, q in casa.items() if q]).encode(), "application/json")
        if r == "/casa": return self.corto(200, json.dumps({"origenes": sorted(origenes), "firmas": sorted(firmas), "latidos": latidos[-40:]}).encode(), "application/json")
        if r == "/ordenes": return self.corto(200, json.dumps(ordenes).encode(), "application/json")
        m = re.fullmatch(r"/interfaz/([\w.-]+?)(\.sha)?", r)           # la interfaz nueva (iphone/interfaz.py) y su huella
        if m:
            d = open(os.path.join(DIR, m[1]), "rb").read(); return self.corto(200, hashlib.sha256(d).hexdigest().encode() if m[2] else d)
        if r == "/lista.m3u": return self.corto(200, lista())
        if r == "/conexiones": return self.corto(200, json.dumps({"maximo": maximo, "vivas": quedan(), "dobles": dobles[:20], "pedidas": len(registro), "dadas": dadas}).encode(), "application/json")
        if r == "/player_api.php": return self.corto(200, json.dumps({"user_info": {"auth": 1, "status": "Active", "active_cons": str(quedan()), "max_connections": "1", "username": "ivan", "password": "secreta"}, "server_info": {"url": "127.0.0.1", "port": str(PUERTO)}}).encode(), "application/json")
        if r == "/ivan/secreta/1008" or r == "/live/ivan/secreta/1410.m3u8" or re.fullmatch(r"(/live)?/ivan/secreta/trozo\d+\.ts", r):          # HLS, aunque la dirección no lo diga
            t = r.endswith(".ts"); return self.corto(200, open(os.path.join(DIR, os.path.basename(r) if t else "trozos.m3u8"), "rb").read(), "video/mp2t" if t else "application/vnd.apple.mpegurl")
        if r == "/abierto/directo.m3u8":                # la emisión gratuita de una cadena: HLS en directo, con un minuto hacia atrás
            k = int((time.time() - T0) / 4) + 16
            l = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:5", f"#EXT-X-MEDIA-SEQUENCE:{k - 15}", f"#EXT-X-DISCONTINUITY-SEQUENCE:{(k - 16) // 14}"]
            for j in range(k - 15, k + 1): l += (["#EXT-X-DISCONTINUITY"] if j % 14 == 0 else []) + ["#EXTINF:4.0,", f"trozo{j % 14}.ts"]
            return self.corto(200, "\n".join(l).encode(), "application/vnd.apple.mpegurl")
        if re.fullmatch(r"/abierto/trozo\d+\.ts", r): return self.corto(200, open(os.path.join(DIR, os.path.basename(r)), "rb").read(), "video/mp2t")
        m = re.fullmatch(r"/(?:(live|movie|series)/)?ivan/secreta/(\d+)(?:\.(\w+))?", r)
        if not m: return self.corto(404)
        clase, n, ext = m[1], int(m[2]), m[3]
        with candado: registro.append(r)
        if n == 1403: return self.corto(403)
        if n == 1410: time.sleep(40); return
        if n in (1009, 2404) or ext == "m3u8": return self.corto(404)
        if n == 2551: return self.corto(551)
        if n == 2003 and quedan(): dobles.append(r + " (rechazada)"); return self.corto(403)              # una cuenta estricta: la segunda conexión, no
        if n == 2005 and (quedan() or time.time() < libre): return self.corto(403)
        dadas[n] = dadas.get(n, 0) + 1
        f = os.path.join(DIR, f"canal{n % 2 + 1}.ts" if n < 2000 else {2005: "saltos.avi", 2006: "corta.mkv"}[n] if n in (2005, 2006) else "final.mp4" if n in (2002, 2003) else "peli.mkv")
        with candado:
            v = quedan() + 1; maximo = max(maximo, v); abiertas[self.connection] = r
            if v > 1: dobles.append(f"{r} {self.headers.get('Range')} con {[x for s, x in abiertas.items() if s is not self.connection]}")
        try: self.directo(f) if n < 2000 else self.archivo(f, 700_000 if n == 2004 else 0, 1_500_000 if n == 2005 else 0)
        except OSError: pass
        finally:
            with candado: abiertas.pop(self.connection, None); libre = time.time() + 2 if n == 2005 else libre
            self.close_connection = True

    def directo(self, f):
        """Un canal: no se acaba nunca y va llegando a su ritmo."""
        d = open(f, "rb").read(); seg = 60; trozo = 188 * 40
        self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.send_header("Connection", "close"); self.end_headers()
        t0, enviado = time.time(), 0
        while time.time() - t0 < 600:
            if enviado > (time.time() - t0 + 3) * len(d) / seg: time.sleep(.03); continue
            i = enviado % len(d); x = d[i:i + trozo]; self.wfile.write(x); enviado += len(x)

    def archivo(self, f, corta=0, ritmo=0):
        """Un archivo, desde donde se pida. corta: se cierra la conexión cada tantos bytes, como hacen algunos servidores."""
        largo = os.path.getsize(f); m = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or ""); a = int(m[1]) if m else 0; b = int(m[2]) if m and m[2] else largo - 1
        if a >= largo: return self.corto(416)
        b = min(b, largo - 1); self.send_response(206 if m else 200); self.send_header("Content-Type", "video/mp4"); self.send_header("Accept-Ranges", "bytes"); self.send_header("ETag", f'"{largo}"')
        if m: self.send_header("Content-Range", f"bytes {a}-{b}/{largo}")
        self.send_header("Content-Length", str(b - a + 1)); self.end_headers()
        with open(f, "rb") as h:
            h.seek(a); queda = todo = min(b - a + 1, corta or 1 << 60); t0 = time.time()          # (ritmo: bytes por segundo, por el reloj: en un Mac, sleep duerme de más)
            while queda > 0:
                x = h.read(min(65536, queda))
                if not x: break
                self.wfile.write(x); queda -= len(x); time.sleep(max(.004, (todo - queda) / ritmo - (time.time() - t0)) if ritmo else .004)


http.server.ThreadingHTTPServer.daemon_threads = True
http.server.ThreadingHTTPServer.handle_error = lambda *a: None          # (que la app cuelgue a medias es lo normal)
try: threading.Thread(target=http.server.ThreadingHTTPServer(("", 8738), H).serve_forever, daemon=True).start()
except OSError: print("El 8738 está ocupado: sin tele de casa")
http.server.ThreadingHTTPServer(("", PUERTO), H).serve_forever()

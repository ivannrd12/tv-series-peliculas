"""
caja_falsa.py — Imita el "punto de encuentro" de la caja Xiaomi (ReceptorService /sync y /mando)
para probar la sincronización y el mando sin aparatos de verdad.

    python3 caja_falsa.py [puerto]      (8738 por defecto, el mismo que la caja)

La de verdad solo habla cifrado y con aparatos conectados (Puerta.java). Aquí va a la vista, para poder mirarlo desde las pruebas: quién lo pide viene en
?de=… (lo pone el Nativo de mentira de arnes.py), o en «aparato» si lo manda la propia prueba.
"""
import http.server
import json
import sys
import time

estado = {"v": 0, "datos": {}}
mando = []          # órdenes recibidas (para comprobarlas desde las pruebas: GET /mando)
viendo = {}         # aparato -> {aparato, que}
deportes = {}       # nombre -> {k, t, datos}
partidos = {}       # aparato -> id del partido que ve
soltados = {}       # aparato -> cuándo dejó de ver algo (como ReceptorService)
permiso = {"como": "si", "pedidos": []}      # «si» o «no» (aún no están conectados: 401): lo pone cada prueba con POST /permiso. pedidos: rutas que se han quedado sin entrar


class Caja(http.server.BaseHTTPRequestHandler):
    def cabeceras(self, codigo):
        self.send_response(codigo)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Nombre")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Type", "application/json")
        self.end_headers()

    def do_OPTIONS(self):
        self.cabeceras(204)

    def do_GET(self):
        if self.path.startswith("/permiso"):
            self.cabeceras(200)
            self.wfile.write(json.dumps(permiso).encode())
            return
        if self.headers.get("x-prueba") is None and not self.path.startswith("/mando") and self.sin_permiso():
            return
        if self.path.startswith("/deportes"):
            from urllib.parse import unquote
            k = unquote(self.path.split("k=", 1)[-1].split("&de=")[0])
            self.cabeceras(200 if k in deportes else 404)
            self.wfile.write(json.dumps(deportes.get(k, {})).encode())
            return
        self.cabeceras(200)
        if self.path.startswith("/viendo"):
            l = [dict(v, edad=int((time.time() - v["t"]) * 1000), **({"partido": partidos[a]} if a in partidos else {})) for a, v in viendo.items()]
            l += [{"aparato": a, "que": "", "partido": p} for a, p in partidos.items() if a not in viendo]
            ahora = time.time()
            l += [{"aparato": a, "que": "", "hace": int((ahora - t) * 1000)} for a, t in soltados.items()
                  if ahora - t < 300 and a not in partidos]
            self.wfile.write(json.dumps([dict(v, id=v["aparato"]) for v in l]).encode())
            return
        self.wfile.write(json.dumps(mando if self.path.startswith("/mando") else estado).encode())

    def sin_permiso(self):
        ruta = self.path.split("?")[0]
        if permiso["como"] == "si" or ruta not in ("/sync", "/mando", "/ver", "/lista"):
            return False
        permiso["pedidos"].append(self.path)
        self.cabeceras(401)
        self.wfile.write(b"{}")
        return True

    def do_POST(self):
        crudo = self.rfile.read(int(self.headers["content-length"]))
        if self.path.startswith("/permiso"):
            permiso.update(json.loads(crudo), pedidos=[])
            self.cabeceras(200)
            self.wfile.write(b'{"ok":true}')
            return
        if self.sin_permiso():
            return
        if self.path.startswith("/lista"):
            mando.append({"lista": crudo.decode()[:200]})
            self.cabeceras(200)
            self.wfile.write(b'{"ok":true}')
            return
        cuerpo = json.loads(crudo)
        if self.path.startswith("/viendo"):
            from urllib.parse import parse_qs, urlparse
            cuerpo.setdefault("aparato", (parse_qs(urlparse(self.path).query).get("de") or ["?"])[0])
            if cuerpo.get("que"):
                viendo[cuerpo["aparato"]] = {"aparato": cuerpo["aparato"], "que": cuerpo["que"], "latido": bool(cuerpo.get("latido")), "t": time.time()}
                soltados.pop(cuerpo["aparato"], None)
            elif viendo.pop(cuerpo.get("aparato"), None):
                soltados[cuerpo["aparato"]] = time.time()
            if "partido" in cuerpo:
                if cuerpo["partido"]:
                    partidos[cuerpo["aparato"]] = cuerpo["partido"]
                else:
                    partidos.pop(cuerpo["aparato"], None)
            self.cabeceras(200)
            self.wfile.write(b'{"ok":true}')
            return
        if self.path.startswith("/deportes"):
            deportes[cuerpo["k"]] = cuerpo
            self.cabeceras(200)
            self.wfile.write(b'{"ok":true}')
            return
        if self.path.startswith(("/mando", "/ver")):
            mando.append(cuerpo)
            self.cabeceras(200)
            self.wfile.write(b'{"ok":true}')
            return
        if cuerpo["base"] != estado["v"]:           # otro aparato escribió antes: repetir
            self.cabeceras(409)
            self.wfile.write(b'{"conflicto":true}')
            return
        estado["v"] += 1
        estado["datos"] = cuerpo["datos"]
        self.cabeceras(200)
        self.wfile.write(json.dumps({"v": estado["v"]}).encode())

    def log_message(self, *a):
        pass


puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 8738
http.server.ThreadingHTTPServer(("127.0.0.1", puerto), Caja).serve_forever()

#!/usr/bin/env python3
"""Un proveedor IPTV de mentira, tan estricto como los peores: UNA conexión por cuenta, y tarda un momento en soltar la que se cierra.
Apunta cada conexión que se le abre, cuántas ha habido a la vez y cuáles siguen vivas. Con él se comprueba en todas las versiones que la
app no abre conexiones de más, no deja ninguna sin cerrar y no insiste cuando le dicen que no.

Uso: proveedor.py PUERTO CARPETA            (los vídeos los prepara: proveedor.py --videos CARPETA, con ffmpeg)

  http://…/live/ivan/secreta/ID.ts · /movie/ivan/secreta/ID.ext        lo que hace cada ID está en CANALES y PELIS
  /player_api.php    la cuenta                  /informe     lo apuntado (JSON)
  /libre/cadena.m3u8 la emisión gratuita de una cadena (no gasta la cuenta)
  /cero?suelta=1&maximo=1&mbps=16               empezar a contar de cero (suelta: segundos que tarda en soltar)"""
import json, os, re, select, socket, struct, subprocess, sys, threading, time
from urllib.parse import parse_qs, urlparse

CANALES = {1001: "canal1.ts", 1002: "canal2.ts", 1003: "corta cada 5 s", 1004: "403", 1005: "no contesta", 1006: "500", 1007: "redirige", 1008: "es HLS sin decirlo", 1009: "404", 1010: "solo en HLS", 1011: "a los 4 s se queda mudo", 1012: "dolby.ts"}
PELIS = {2001: "rapida.mp4", 2002: "final.mp4", 2003: "peli.mkv", 2004: "saltos.avi", 2005: "plana.mp4", 2006: "peli.mkv, y corta cada 2 MB", 2007: "corta.mkv", 2008: "404", 2009: "403", 2010: "500", 2011: "redirige", 2012: "dts.mkv"}


def aplanar(entra, sale):
    """Un .mp4 con todo el vídeo primero y todo el sonido detrás (mal montado, como muchos que circulan): los reproductores van y vienen."""
    d = bytearray(open(entra, "rb").read())
    def cajas(a, z):
        while a + 8 <= z:
            n, t = struct.unpack(">I4s", d[a:a + 8]); h = 8
            if n == 1: n = struct.unpack(">Q", d[a + 8:a + 16])[0]; h = 16
            yield t.decode("latin1"), a, a + h, a + n
            a += n
    def busca(a, z, *ruta):
        for t, i, c, f in cajas(a, z):
            if t == ruta[0]: return (i, c, f) if len(ruta) == 1 else busca(c, f, *ruta[1:])
    _, m0, m1 = busca(0, len(d), "moov"); pistas = []
    for t, i, c, f in cajas(m0, m1):
        if t != "trak": continue
        tipo = bytes(d[busca(c, f, "mdia", "hdlr")[1] + 8:][:4]); s = busca(c, f, "mdia", "minf", "stbl"); e = lambda n: busca(s[1], s[2], n)
        x = e("stsz")[1]; fijo, n = struct.unpack(">II", d[x + 4:x + 12]); tam = [fijo] * n if fijo else list(struct.unpack(f">{n}I", d[x + 12:x + 12 + 4 * n]))
        x = e("stsc")[1]; n = struct.unpack(">I", d[x + 4:x + 8])[0]; sc = [struct.unpack(">III", d[x + 8 + 12 * k:x + 20 + 12 * k]) for k in range(n)]
        co = e("stco") or e("co64"); ancho = 4 if e("stco") else 8; x = co[1]; n = struct.unpack(">I", d[x + 4:x + 8])[0]
        por = []; [por.extend([sc[k][1]] * ((sc[k + 1][0] if k + 1 < len(sc) else n + 1) - sc[k][0])) for k in range(len(sc))]
        j = 0; trozos = []
        for k in range(n):
            off = int.from_bytes(d[x + 8 + ancho * k:x + 8 + ancho * (k + 1)], "big"); largo = sum(tam[j:j + por[k]]); j += por[k]; trozos.append((off, largo))
        pistas.append((tipo != b"vide", x + 8, ancho, trozos))
    inicio = b"".join(bytes(d[i:f]) for t, i, c, f in cajas(0, len(d)) if t == "ftyp"); datos = bytearray(); base = len(inicio) + 16
    for _, x, ancho, trozos in sorted(pistas, key=lambda p: p[0]):
        for k, (off, largo) in enumerate(trozos):
            d[x + ancho * k:x + ancho * (k + 1)] = (base + len(datos)).to_bytes(ancho, "big"); datos += open_(entra)[off:off + largo]
    mi = busca(0, len(d), "moov")
    with open(sale, "wb") as h: h.write(inicio + struct.pack(">I4sQ", 1, b"mdat", len(datos) + 16) + datos + bytes(d[mi[0]:mi[2]]))
_leidos = {}
def open_(f):
    if f not in _leidos: _leidos[f] = open(f, "rb").read()
    return _leidos[f]


def videos(c):
    os.makedirs(c, exist_ok=True); r = lambda n: os.path.join(c, n)
    def x(*a, sale):
        if not os.path.exists(r(sale)): subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *a, r(sale)], check=True)
    dibujo = lambda f, t, s=440: ("-f", "lavfi", "-i", f"{f}=size=640x360:rate=25", "-f", "lavfi", "-i", f"sine=frequency={s}", "-t", str(t))
    h264 = lambda k: ("-c:v", "libx264", "-preset", "ultrafast", "-b:v", k, "-maxrate", k, "-bufsize", k, "-x264-params", "nal-hrd=cbr", "-g", "25", "-pix_fmt", "yuv420p", "-ac", "2")
    x(*dibujo("testsrc2", 150), *h264("1500k"), "-c:a", "aac", "-f", "mpegts", sale="canal1.ts")
    x(*dibujo("smptebars", 150, 660), *h264("1500k"), "-c:a", "aac", "-f", "mpegts", sale="canal2.ts")
    x(*dibujo("testsrc2", 240, 330), *h264("2500k"), "-c:a", "aac", "-metadata:s:a:0", "language=spa", sale="peli.mkv")
    x("-i", r("peli.mkv"), "-c", "copy", sale="final.mp4"); x("-i", r("peli.mkv"), "-c", "copy", "-movflags", "+faststart", sale="rapida.mp4")
    x("-i", r("peli.mkv"), "-c:v", "copy", "-bsf:v", "h264_mp4toannexb", "-c:a", "libmp3lame", sale="saltos.avi")
    cinco = ("-filter_complex", "[1:a]pan=5.1|FL=0.5*c0|FR=0.5*c0|FC=c0|LFE=0*c0|BL=0.3*c0|BR=0.3*c0[a]", "-map", "0:v", "-map", "[a]"); eq = tuple(k for k in h264("1500k") if k not in ("-ac", "2"))      # (el sonido de los canales y de las películas de cine: Dolby y DTS 5.1)
    x(*dibujo("testsrc2", 90), *cinco, *eq, "-c:a", "ac3", "-b:a", "384k", "-f", "mpegts", sale="dolby.ts")
    x(*dibujo("testsrc2", 90, 550), *cinco, *eq, "-c:a", "dca", "-strict", "-2", "-b:a", "768k", sale="dts.mkv")
    if not os.path.exists(r("plana.mp4")): aplanar(r("final.mp4"), r("plana.mp4"))
    if not os.path.exists(r("corta.mkv")): open(r("corta.mkv"), "wb").write(open_(r("peli.mkv"))[:os.path.getsize(r("peli.mkv")) * 3 // 10])
    x("-i", r("canal1.ts"), "-c", "copy", "-f", "hls", "-hls_time", "4", "-hls_list_size", "0", "-hls_segment_filename", r("trozo%d.ts"), sale="trozos.m3u8")


class Proveedor:
    def __init__(s, puerto, carpeta):
        s.dir = carpeta; s.puerto = puerto; s.t0 = time.time(); s.c = threading.RLock(); s.cero({})
        s.o = socket.socket(); s.o.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.o.bind(("0.0.0.0", puerto)); s.o.listen(200)
    def cero(s, q):
        with s.c:
            v = lambda n, d: float(q.get(n, [d])[0])
            s.suelta, s.maximo, s.mbps = v("suelta", 0), int(v("maximo", 1)), v("mbps", 16); s.desde = time.time(); s.libre = 0.0
            s.vivas = {}; s.abiertas = s.negadas = s.max = s.dobles = 0; s.por = {}; s.sucesos = []
    def di(s, *a): s.sucesos.append(f"{time.time() - s.desde:6.2f} " + " ".join(map(str, a)))
    def siguen(s):
        """Las que siguen abiertas de verdad: si la app ha colgado, no cuentan aunque aquí aún se esté enviando."""
        with s.c:
            for x in list(s.vivas):
                try: ido = bool(select.select([x], [], [], 0)[0]) and x.recv(1, socket.MSG_PEEK) == b""
                except (OSError, ValueError): ido = True
                if ido: s.fin(x)
            return len(s.vivas)
    def fin(s, x):
        with s.c:
            v = s.vivas.pop(x, None)
            if v: s.libre = time.time() + s.suelta; s.di(f"cierra {v[0]} ({time.time() - v[1]:.1f} s)")
    def servir(s):
        def ronda():
            while True: time.sleep(.05); s.siguen()
        threading.Thread(target=ronda, daemon=True).start()
        while True: threading.Thread(target=s.atender, args=(s.o.accept()[0],), daemon=True).start()
    def atender(s, x):
        try:
            d = b""; x.settimeout(20)
            while b"\r\n\r\n" not in d:
                t = x.recv(8192)
                if not t: return
                d += t
            cab = d.decode("latin1"); u = urlparse(cab.split(" ")[1]); m = re.search(r"^range:\s*bytes=(\d+)-(\d*)", cab, re.I | re.M)
            s.contestar(x, u, parse_qs(u.query), (int(m[1]), int(m[2]) if m[2] else None) if m else None, cab)
        except OSError: pass
        finally:
            s.fin(x)
            try: x.close()
            except OSError: pass
    def corto(s, x, codigo, cuerpo=b"", tipo="text/plain", mas=""):
        x.sendall(f"HTTP/1.1 {codigo} X\r\nContent-Type: {tipo}\r\nContent-Length: {len(cuerpo)}\r\nAccess-Control-Allow-Origin: *\r\n{mas}Connection: close\r\n\r\n".encode() + cuerpo)
    def contestar(s, x, u, q, rango, cab):
        r = u.path
        if r == "/cero": s.cero(q); return s.corto(x, 200, b"ok")
        if r == "/informe":
            n = s.siguen()
            with s.c: return s.corto(x, 200, json.dumps({"abiertas": s.abiertas, "negadas": s.negadas, "vivas": n, "max": s.max, "por": s.por, "sucesos": s.sucesos[-200:]}).encode(), "application/json")
        if r == "/player_api.php":
            n = s.siguen() + (time.time() < s.libre)
            return s.corto(x, 200, json.dumps({"user_info": {"auth": 1, "status": "Active", "active_cons": str(n), "max_connections": str(s.maximo), "username": "ivan"}, "server_info": {"url": "127.0.0.1", "port": str(s.puerto)}}).encode(), "application/json")
        if re.fullmatch(r"(/live/ivan/secreta|/libre)?/trozo\d+\.ts", r): return s.corto(x, 200, open_(os.path.join(s.dir, os.path.basename(r))), "video/mp2t")
        if r == "/libre/cadena.m3u8": return s.corto(x, 200, open_(os.path.join(s.dir, "trozos.m3u8")), "application/vnd.apple.mpegurl")          # la emisión gratuita de una cadena: no gasta la cuenta
        m = re.fullmatch(r"(/cdn)?/(?:(?:live|movie|series)/)?ivan/secreta/(\d+)(?:\.(\w+))?", r)
        if not m: return s.corto(x, 404)
        cdn, n, ext = m[1], int(m[2]), m[3]
        with s.c: s.por[str(n)] = s.por.get(str(n), 0) + 1
        if ext == "m3u8" and n == 1010 or n == 1008: return s.corto(x, 200, open_(os.path.join(s.dir, "trozos.m3u8")), "application/vnd.apple.mpegurl")
        if ext == "m3u8" and n != 1004: return s.corto(x, 404)
        if n in (1009, 1010, 2008): s.di(f"404 a {n}"); return s.corto(x, 404)
        if n in (1006, 2010): s.di(f"500 a {n}"); return s.corto(x, 500)
        if n == 1005: s.di("1005: no contesta"); time.sleep(40); return
        if n in (1007, 2011) and not cdn: return s.corto(x, 302, mas=f"Location: /cdn/ivan/secreta/{n}.{ext or 'ts'}?token={time.time():.0f}\r\n")
        with s.c:
            vivas = s.siguen(); no = n in (1004, 2009) or vivas >= s.maximo or time.time() < s.libre
            if no: s.negadas += 1; s.di(f"403 a {n}" + ("" if n in (1004, 2009) else " (ya hay una)" if vivas >= s.maximo else " (aún cuenta la anterior)") + (f" desde {rango[0]}" if rango else ""))
            else: s.vivas[x] = (n, time.time()); s.abiertas += 1; s.max = max(s.max, vivas + 1); s.di(f"abre {n}" + (f" desde {rango[0]}" if rango else ""))
        if no: return s.corto(x, 403)
        s.canal(x, n) if n < 2000 else s.peli(x, n, rango)
    def canal(s, x, n):
        d = open_(os.path.join(s.dir, {1002: "canal2.ts", 1012: "dolby.ts"}.get(n, "canal1.ts"))); dura = 90 if n == 1012 else 150; vel = len(d) / dura; t0 = time.time(); pos = int((t0 - s.t0) % (dura - 10) * vel) // 188 * 188; env = 0
        x.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nConnection: close\r\n\r\n")
        while True:
            t = time.time() - t0
            if n == 1003 and t > 5: return
            if n == 1011 and t > 4: time.sleep(.2); s.siguen(); 
            elif env < (t + (0.3 if n == 1013 else 2)) * vel: b = d[(pos + env) % len(d):][:188 * 60]; x.sendall(b); env += len(b)
            else: time.sleep(.02)
            if x not in s.vivas: return
    def peli(s, x, n, rango):
        f = {2006: "peli.mkv", 2011: "peli.mkv"}.get(n) or PELIS[n]; d = open_(os.path.join(s.dir, f)); a = rango[0] if rango else 0; z = min(len(d), rango[1] + 1 if rango and rango[1] else len(d))
        if a >= len(d): return s.corto(x, 416)
        x.sendall((f"HTTP/1.1 {'206 Partial Content' if rango else '200 OK'}\r\nContent-Type: video/{'x-matroska' if f.endswith('mkv') else 'mp4'}\r\nAccept-Ranges: bytes\r\n" + (f"Content-Range: bytes {a}-{z - 1}/{len(d)}\r\n" if rango else "") + f"Content-Length: {z - a}\r\nConnection: close\r\n\r\n").encode())
        t0 = time.time(); p = a
        while p < z and x in s.vivas:
            if n == 2006 and p - a > 2_000_000: return
            b = d[p:min(z, p + 32768)]; x.sendall(b); p += len(b); falta = (p - a) / (s.mbps * 125_000) - (time.time() - t0)
            if falta > 0: time.sleep(falta)


if __name__ == "__main__":
    if sys.argv[1] == "--videos": videos(sys.argv[2])
    else: Proveedor(int(sys.argv[1]), sys.argv[2]).servir()

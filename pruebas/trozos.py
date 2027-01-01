"""Transmitir a teles con Google Cast: ¿está en los trozos (RemontadorTest.java) lo mismo que en el vídeo original, y a su hora?

  1 · los vídeos:    python3 pruebas/trozos.py --videos CARPETA
  2 · los trozos:    TVSP_TRANSMITIR=CARPETA TVSP_TROZOS=SALIDA gradle testReleaseUnitTest --tests "*Remontador*"
  3 · compararlos:   python3 pruebas/trozos.py CARPETA SALIDA
Cada imagen se compara por su huella (framemd5) y por cuándo sale; el sonido, por sus pedazos. Lo que se mueva la imagen se tiene que mover el sonido.
"""
import subprocess, sys, os, statistics

V = lambda t, s, f: ["-f", "lavfi", "-i", f"testsrc2=size={t}:rate={f}:duration={s}"]
A = lambda s, hz=440: ["-f", "lavfi", "-i", f"sine=frequency={hz}:sample_rate=48000:beep_factor=4:duration={s}"]
X = ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p"]

def videos(c):
    os.makedirs(c, exist_ok=True)
    def f(*x): subprocess.run(["ffmpeg", "-y", "-v", "error", *x[:-1], os.path.join(c, x[-1])], check=True)
    f(*V("1280x720", 60, 50), *A(60), *X, "-b:v", "3M", "-g", "100", "-bf", "3", "-x264-params", "b-pyramid=normal:scenecut=0", "-c:a", "aac", "canal_b.ts")
    f(*V("1280x720", 60, 50), *A(60), *X, "-b:v", "3M", "-bf", "2", "-x264-params", "open-gop=1:scenecut=0:keyint=60:min-keyint=1", "-c:a", "aac", "abierto0.ts")
    f("-i", os.path.join(c, "abierto0.ts"), "-c", "copy", "abierto.mkv")
    ab = lambda mas: ("-x264-params", "open-gop=1:scenecut=0:keyint=60:min-keyint=1" + mas, "-c:a", "aac")
    f(*V("1280x720", 40, 50), *A(40), *X, "-b:v", "3M", "-bf", "2", *ab(":cabac=0"), "abierto_cavlc0.ts"); f(*V("1920x1080", 40, 25), *A(40), *X, "-b:v", "5M", "-bf", "2", "-flags", "+ildct+ilme", *ab(":tff=1:keyint=40"), "abierto_entrelazado0.ts")
    for x in ("abierto", "abierto_cavlc", "abierto_entrelazado"):                                      # sin el principio: así no queda ninguna imagen IDR
        b = open(os.path.join(c, x + "0.ts"), "rb").read(); n = len(b) // 188; open(os.path.join(c, x + ".ts"), "wb").write(b[n // 12 * 188:]); os.remove(os.path.join(c, x + "0.ts"))
    # el reloj del canal salta dos veces sin que se corte: media hora hacia delante y vuelta a empezar
    f("-i", os.path.join(c, "canal_b.ts"), "-t", "30", "-c", "copy", "r1.ts"); f("-i", os.path.join(c, "canal_b.ts"), "-t", "60", "-c", "copy", "-output_ts_offset", "1800", "r2.ts")
    with open(os.path.join(c, "relojes.ts"), "wb") as g:
        for x in ("r1.ts", "r2.ts", "r1.ts"): g.write(open(os.path.join(c, x), "rb").read())
    os.remove(os.path.join(c, "r1.ts")); os.remove(os.path.join(c, "r2.ts"))
    f(*V("1920x1080", 30, 25), *A(30), *X, "-b:v", "5M", "-g", "50", "-bf", "2", "-flags", "+ildct+ilme", "-x264-params", "tff=1:scenecut=0", "-c:a", "aac", "entrelazado.ts")
    f(*V("1280x720", 60, "24000/1001"), *A(60), "-c:v", "libx265", "-preset", "ultrafast", "-b:v", "2M", "-x265-params", "keyint=96:log-level=none", "-pix_fmt", "yuv420p10le", "-c:a", "aac", "hevc.mkv")
    f(*V("1280x534", 90, "24000/1001"), *A(90), *A(90, 880), "-map", "0:v", "-map", "1:a", "-map", "2:a", "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=spa", *X, "-b:v", "2M", "-bf", "3", "-g", "250", "-c:a", "aac", "multi.mkv")
    m = ["-i", os.path.join(c, "multi.mkv"), "-map", "0:v", "-map", "0:a:0", "-c", "copy"]
    f(*m, "-movflags", "+faststart", "multi.mp4"); f(*m, "-live", "1", "sincues.mkv")
    f(*V("720x576", 30, 25), *A(30), "-vf", "setsar=16/11", *X, "-b:v", "2M", "-g", "50", "-bf", "2", "-c:a", "ac3", "sd_ac3.ts")
    f(*V("720x576", 20, 25), *A(20), "-c:v", "mpeg2video", "-b:v", "3M", "-c:a", "mp2", "mpeg2.ts")

def huellas(que, mapa, codec):
    """[(cuándo, huella)]"""
    r = subprocess.run(["ffmpeg", "-v", "error", "-copyts", "-i", que, "-map", mapa, *codec, "-fps_mode", "passthrough", "-f", "framemd5", "-"], capture_output=True, text=True)
    base, l = 1.0, []
    for x in r.stdout.splitlines():
        if x.startswith("#tb"): a, b = x.split(":")[1].split("/"); base = int(a) / int(b)
        elif not x.startswith("#"): p = [y.strip() for y in x.split(",")]; l.append((int(p[2]) * base, p[5]))
    return l, r.stderr.strip()

def en_orden(nombre, lista, falla):
    """Cada trozo empieza donde dice la lista, y dentro y entre trozos el orden de llegada siempre avanza (si no, hay teles que tiran imágenes)"""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "packet=dts_time", "-of", "csv=p=0", lista], capture_output=True, text=True)
    d = [float(x.split(",")[0]) for x in r.stdout.split() if x.split(",")[0] not in ("", "N/A")]
    mal = sum(1 for a, b in zip(d, d[1:]) if b <= a)
    if mal: falla(f"{nombre}: {mal} imágenes llegan a la misma hora que la anterior o antes")
    if nombre.endswith("_ts"): return
    c = os.path.dirname(lista); lin = open(lista).read().splitlines(); dura = [(lin[i + 1], float(x[8:].split(",")[0])) for i, x in enumerate(lin) if x.startswith("#EXTINF:")]; t, base = 0.0, None
    for i, s in dura:
        b = open(os.path.join(c, i), "rb").read(); k = b.find(b"tfdt"); v = b[k + 4]; h = int.from_bytes(b[k + 8:k + (16 if v else 12)], "big") / 90000
        if base is None: base = h - t
        if abs(h - t - base) > 0.0009: falla(f"{nombre}: el trozo {i} empieza en {h:.4f} y la lista dice {t + base:.4f}"); break
        t += s

def compara(nombre, original, trozos, audio, falla):
    en_orden(nombre, os.path.join(trozos, "index.m3u8"), falla)
    sale = {}
    for que, codec, mo, mt in (("imagen", [], "0:v:0", "0:v:0"), ("sonido", ["-c", "copy"], audio, "0:a:0")):
        if not mo: continue
        # (el AAC de un .ts lleva una cabecera por pedazo; en los demás no: se compara sin ella)
        a, _ = huellas(original, mo, codec if que == "imagen" else codec + (["-bsf:a", "aac_adtstoasc"] if original.endswith(".ts") else []))
        b, err = huellas(os.path.join(trozos, "index.m3u8"), mt, codec if que == "imagen" else codec + (["-bsf:a", "aac_adtstoasc"] if nombre.endswith("_ts") else []))
        if err and "abierto" not in nombre: falla(f"{nombre}: ffmpeg se queja: {err.splitlines()[0]}")
        donde = {}
        for i, (t, h) in enumerate(a): donde.setdefault(h, []).append(i)
        pares, k = [], 0
        for t, h in b:
            j = next((i for i in donde.get(h, []) if i >= k), None)
            if j is not None: pares.append((t - a[j][0], j, t)); k = j + 1
        if len(pares) < 0.95 * len(b) or len(pares) < 0.75 * len(a) and "medias" not in nombre: falla(f"{nombre}: {que}: {len(a)} en el original, {len(b)} en los trozos, {len(pares)} iguales")
        saltos = sum(1 for x, y in zip(pares, pares[1:]) if y[1] != x[1] + 1)
        mov = [p[0] for p in pares]; sale[que] = (mov, saltos, len(a), len(b), [p[2] for p in pares])
    img, son = sale["imagen"], sale.get("sonido")
    t = f"{nombre}: {img[3]} imágenes de {img[2]} ({img[1]} huecos), se mueven {statistics.median(img[0])*1000:.0f} ms (±{(max(img[0])-min(img[0]))*500:.0f})"
    if son:
        # cada pedazo de sonido, con la imagen que sale a la vez: ¿se han movido lo mismo?
        d, k = [], 0
        for m, cuando in zip(son[0], son[4]):
            while k + 1 < len(img[4]) and img[4][k + 1] <= cuando: k += 1
            d.append(m - img[0][k])
        # (el .mkv dice además cuánto silencio lleva el AAC al empezar, 21 ms, y los reproductores de Android no lo miran: igual que verlo en el móvil. Donde se cortó, un pedazo suelto da igual)
        d.sort(); q = len(d) // (20 if nombre == "cortado" else 50 if nombre == "relojes" else 200); lejos = max(abs(d[q]), abs(d[-1 - q]))
        t += f"; sonido {son[3]} de {son[2]} ({son[1]} huecos), respecto a la imagen {statistics.median(d)*1000:+.0f} ms (como mucho {lejos*1000:.0f})"
        if lejos > 0.045: falla(f"{nombre}: el sonido se separa {lejos*1000:.0f} ms de la imagen")
    print("  ·", t)
    if nombre not in ("cortado", "relojes") and (max(img[0]) - min(img[0]) > 0.004 or img[1] > 1): falla(f"{nombre}: la imagen no va seguida")

def main():
    if sys.argv[1] == "--videos": return videos(sys.argv[2])
    c, s = sys.argv[1:3]; malas = []
    falla = lambda m: (malas.append(m), print("  ✗", m))
    for nombre, original, audio in (("canal", "canal_b.ts", "0:a:0"), ("canal_ts", "canal_b.ts", "0:a:0"), ("abierto", "abierto.ts", "0:a:0"), ("abierto_ts", "abierto.ts", "0:a:0"), ("abierto_cavlc", "abierto_cavlc.ts", "0:a:0"), ("abierto_entrelazado", "abierto_entrelazado.ts", "0:a:0"), ("abierto_a_medias", "abierto.ts", "0:a:0"),
                                   ("peliabierta", "abierto.mkv", "0:a:0"), ("peliabierta_a_medias", "abierto.mkv", "0:a:0"), ("entrelazado", "entrelazado.ts", "0:a:0"), ("sd", "sd_ac3.ts", None), ("cortado", "canal_b.ts", "0:a:0"), ("relojes", "relojes.ts", "0:a:0"),
                                   ("hevc", "hevc.mkv", "0:a:0"), ("mkv", "multi.mkv", "0:a:1"), ("mp4", "multi.mp4", "0:a:0"), ("sinindice", "sincues.mkv", "0:a:0")):
        compara(nombre, os.path.join(c, original), os.path.join(s, nombre), audio, falla)
    print("FALLOS:" if malas else "TODO BIEN", len(malas) or ""); sys.exit(1 if malas else 0)

if __name__ == "__main__": main()

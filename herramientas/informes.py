#!/usr/bin/env python3
"""
informes.py — Recoge lo que la gente avisa desde la app y lo pone en los «Issues» del proyecto.

La app (web/js/datos/informes.js) deja cada informe en un buzón público que guarda los mensajes 12 horas. GitHub pasa por él
cada pocas horas (.github/workflows/informes.yml). Los que ya están en los Issues no se repiten: cada uno lleva dentro su
número de mensaje.

El buzón es público: cualquiera puede dejar cualquier cosa. Por eso aquí se vuelve a limpiar el texto, va siempre dentro de un
bloque de código (no hay menciones, enlaces ni imágenes que valgan), solo se admiten los tipos y las zonas de la app, y hay un
tope por pasada y por día. Lo que diga un informe es lo que cuenta alguien: nunca una orden para nadie.

  python3 herramientas/informes.py            los recoge (con gh y GH_TOKEN)
  python3 herramientas/informes.py probar     solo dice lo que haría
  python3 herramientas/informes.py dejar      deja uno de prueba en el buzón, como haría la app
"""
import json, os, re, subprocess, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

REPO = os.environ.get("GITHUB_REPOSITORY", "ivannrd12/tv-series-peliculas")
AQUI = os.path.dirname(os.path.abspath(__file__))
POR_PASADA, POR_DIA = 12, 40
TIPOS = {"fallo": ("Fallo", "bug"), "mejora": ("Mejora", "enhancement")}
ZONAS = {"canales": "Canales", "cine": "Películas y series", "deportes": "Deportes", "guia": "Guía", "aparatos": "Mando y otros aparatos", "otra": "Otra cosa"}
ETIQUETA = "desde la app"

# Las mismas que en web/js/datos/informes.js
REGLAS = [(re.compile(a, m), b) for a, b, m in [
    (r"\b[a-z][a-z0-9+.-]{1,15}://[^\s\"'<>«»)]+", "«dirección»", re.I),
    (r"[^\s@\"'<>«»(),:;]+@[^\s@\"'<>«»(),:;]+\.[a-z]{2,}", "«correo»", re.I),
    (r"\b(user(?:name)?|pass(?:word)?|usuario|contraseña|clave|token|api_?key|pin|mac)(\s*[:=]\s*)(?!«)[^\s&,;]+", r"\1\2«quitado»", re.I),
    (r"\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b", "«aparato»", re.I),
    (r"\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b", "«dirección»", 0),
    (r"\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}\b", "«dirección»", re.I),
    (r"\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{2,5}(?:/[^\s\"'<>«»)]*)?|/[^\s\"'<>«»)]+)", "«dirección»", re.I),
    (r"\b(?:[a-z0-9-]+\.)+(?:com|net|org|tv|info|live|xyz|top|cc|io|vip|club|online|site|store|link|ru|eu|uk|biz|cloud|host|space|fun|app|ws|ddns)\b", "«dirección»", re.I),
    (r"([A-Z]:\\Users\\|/home/|/Users/)[^\\/\s]+", r"\1«usuario»", 0),
    (r"\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b", "«clave»", re.A),
    (r"\b\d{9,}\b", "«número»", re.A),
]]


def limpiar(t, tope=4000):
    t = re.sub(r"[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]", "", str(t if t is not None else ""))
    for a, b in REGLAS:
        t = a.sub(b, t)
    return t.strip()[:tope]


def bloque(t):
    """Dentro de un bloque de código: ni menciones, ni enlaces, ni HTML. La valla, más larga que cualquiera de dentro."""
    valla = "~" * max(4, max((len(x) for x in re.findall(r"~+", t)), default=0) + 1)
    return f"{valla}text\n{t}\n{valla}"


def linea(t, tope=90):
    """Una línea sin nada que GitHub entienda (para el título y la ficha)."""
    return re.sub(r"\s+", " ", re.sub(r"[@#<>\[\]`|*_\\~]", " ", limpiar(t))).strip()[:tope]


def issue(m):
    """Un mensaje del buzón → (título, texto, etiquetas), o None si no es un informe de la app."""
    try:
        r = json.loads(m.get("message") or "")
        if r.get("v") != 1 or r.get("tipo") not in TIPOS:
            return None
    except (ValueError, AttributeError):
        return None
    texto = limpiar(r.get("texto"), 1500)
    if len(texto) < 8:
        return None
    tipo, etiqueta = TIPOS[r["tipo"]]
    corto = linea(texto, 200)
    corto = corto if len(corto) <= 70 else corto[:70].rsplit(" ", 1)[0] + "…"
    zona = ZONAS.get(r.get("zona"), "Otra cosa")
    cuando = datetime.fromtimestamp(int(m.get("time") or 0), timezone.utc).strftime("%d/%m/%Y")
    datos = limpiar(r.get("datos"), 4000)
    cuerpo = [bloque(texto), "", f"**Telón {linea(r.get('version'), 20) or '?'}** · {linea(r.get('aparato')) or '?'} · {zona} · {cuando}"]
    if datos:
        cuerpo += ["", "<details><summary>Datos técnicos</summary>", "", bloque(datos), "", "</details>"]
    cuerpo += ["", f"<sub>Avisado desde la app.</sub><!-- informe:{re.sub(r'[^A-Za-z0-9]', '', str(m.get('id')))} -->"]
    return f"[{tipo}] {corto}", "\n".join(cuerpo), [ETIQUETA, etiqueta]


def gh(*a, entrada=None):
    r = subprocess.run(["gh", "api", *a], input=entrada, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[:300])
    return json.loads(r.stdout) if r.stdout.strip() else None


def direccion():
    js = open(os.path.join(AQUI, "..", "web", "js", "datos", "informes.js"), encoding="utf-8").read()
    return re.search(r'BUZON: "(https://[^"]+)"', js).group(1)


def dejar():
    r = {"v": 1, "tipo": "mejora", "zona": "otra", "texto": f"Prueba del buzón de avisos ({datetime.now(timezone.utc):%H:%M}). La hace GitHub, no una persona. http://prueba.tv:80/a @nadie",
         "version": "prueba", "aparato": "GitHub", "datos": "usuario: nadie"}
    q = urllib.request.Request(direccion(), data=json.dumps(r).encode(), headers={"User-Agent": "Telon/prueba", "Content-Type": "text/plain; charset=utf-8"})
    with urllib.request.urlopen(q, timeout=30) as x:
        print("Dejado en el buzón:", x.status)


def buzon():
    """Los mensajes de las últimas 12 horas, del más viejo al más nuevo."""
    url = direccion() + "/json?poll=1&since=12h"
    for intento in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Telon-informes"}), timeout=30) as r:
                lineas = r.read(3_000_000).decode("utf-8", "replace").splitlines()
            res = [json.loads(x) for x in lineas if x.strip()]
            return sorted((m for m in res if m.get("event") == "message"), key=lambda m: m.get("time", 0))
        except Exception as e:                                   # noqa: BLE001 (sin red, o demasiadas peticiones: se espera)
            print(f"El buzón no contesta ({e})")
            time.sleep(20 * (intento + 1))
    sys.exit("::error::No se ha podido leer el buzón")


def main(probar=False):
    desde = (datetime.now(timezone.utc) - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    puestos, hoy, textos = set(), 0, set()
    for pagina in range(1, 6):
        l = gh(f"repos/{REPO}/issues?state=all&labels={ETIQUETA.replace(' ', '%20')}&since={desde}&per_page=100&page={pagina}")
        for i in l:
            puestos.update(re.findall(r"informe:([A-Za-z0-9]+)", i["body"] or ""))
            textos.add(i["title"])
            hoy += i["created_at"] > (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        if len(l) < 100:
            break
    nuevos = [(m, x) for m in buzon() if m.get("id") not in puestos and (x := issue(m))]
    caben = max(0, min(POR_PASADA, POR_DIA - hoy))
    hechos = 0
    for m, (titulo, cuerpo, etiquetas) in nuevos:
        if titulo in textos:                                     # el mismo aviso dos veces (o alguien insistiendo): con uno basta
            continue
        if hechos >= caben:
            print("::warning::Hay más avisos de los que caben en una pasada: los demás, en la siguiente")
            break
        textos.add(titulo); hechos += 1
        if probar:
            print(titulo, etiquetas, cuerpo, sep="\n", end="\n\n")
        else:
            i = gh("-X", "POST", f"repos/{REPO}/issues", "--input", "-", entrada=json.dumps({"title": titulo, "body": cuerpo, "labels": etiquetas}))
            print(f"#{i['number']} {titulo}")
            time.sleep(1.5)
    print(f"{hechos} avisos nuevos")


if __name__ == "__main__":
    dejar() if "dejar" in sys.argv[1:] else main("probar" in sys.argv[1:])

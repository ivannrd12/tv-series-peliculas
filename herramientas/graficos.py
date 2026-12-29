#!/usr/bin/env python3
"""
Lleva la letra y los iconos de la web a los reproductores, que no son web:
  · web/fuentes/titulos.ttf y texto.ttf   Archivo en dos cortes fijos (Android y mpv no usan bien las variables)
  · android/app/src/main/res/drawable/ic_*.xml   los iconos del reproductor del móvil y la tele
  · escritorio/mpv-config/controles-iconos.lua       los mismos, como dibujos para mpv
Solo hace falta al cambiar la letra o un icono (web/js/nucleo/iconos.js). Necesita: pip install fonttools brotli
"""
import os, re
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.svgLib.path import parse_path
from fontTools.pens.recordingPen import DecomposingRecordingPen, RecordingPen

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
ruta = lambda *p: os.path.join(RAIZ, *p)

for archivo, familia, ejes in [("titulos", "Telon Titulos", {"wght": 820, "wdth": 66}), ("texto", "Telon Texto", {"wght": 580, "wdth": 100})]:
    f = instancer.instantiateVariableFont(TTFont(ruta("web/fuentes/archivo.woff2")), ejes)
    f.flavor = None
    for n in f["name"].names:
        if n.nameID in (1, 4, 16): n.string = familia
        elif n.nameID in (2, 17): n.string = "Regular"
        elif n.nameID == 6: n.string = familia.replace(" ", "")
    f["OS/2"].usWeightClass = 400; f["OS/2"].fsSelection = 0x40; f["head"].macStyle = 0
    f.save(ruta("web/fuentes", archivo + ".ttf"))
    os.makedirs(ruta("escritorio/mpv-config/fonts"), exist_ok=True); f.save(ruta("escritorio/mpv-config/fonts", archivo + ".ttf"))      # (mpv busca ahí las suyas)

ICONOS = dict(re.findall(r'"([a-z_0-9]+)":"([^"]+)"', open(ruta("web/js/nucleo/iconos.js"), encoding="utf-8").read()))
ANDROID = dict(atras="volver", tele="tv", transmitir="transmitir", desfase="desfase", audio="volumen", subtitulos="subtitulos", imagen="completa", pip="mini", candado="candado", candado_abierto="candado_abierto",
    diagnostico="ficha", balon="deportes", anterior="anterior", play="play", pausa="pausa", menos10="atras10", mas10="adelante10", siguiente="siguiente", ajustes="ajustes")
for nombre, de in ANDROID.items():
    open(ruta("android/app/src/main/res/drawable", f"ic_{nombre}.xml"), "w").write(
        f'''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="256" android:viewportHeight="256">
    <path android:fillColor="#FFFFFFFF" android:pathData="{ICONOS[de]}" />
</vector>
''')

def ass(d):
    """Un trazo SVG como dibujo de ASS: m (mover), l (línea), b (curva)."""
    p = RecordingPen(); parse_path(d, p); s, u = [], (0, 0); n = lambda *q: " ".join(f"{a:.0f} {b:.0f}" for a, b in q)
    for op, a in p.value:
        if op == "moveTo": s.append("m " + n(*a)); u = a[0]
        elif op == "lineTo": s.append("l " + n(*a)); u = a[0]
        elif op == "curveTo": s.append("b " + n(*a)); u = a[-1]
        elif op == "qCurveTo":
            q, fin = a[0], a[-1]
            s.append("b " + n((u[0] + 2 / 3 * (q[0] - u[0]), u[1] + 2 / 3 * (q[1] - u[1])), (fin[0] + 2 / 3 * (q[0] - fin[0]), fin[1] + 2 / 3 * (q[1] - fin[1])), fin)); u = fin
    return " ".join(s)
MPV = ["play", "pausa", "atras10", "adelante10", "siguiente", "volumen", "silencio", "subtitulos", "completa", "salir_completa", "volver", "audio", "desfase", "deportes", "flecha_arriba", "flecha_abajo", "anterior", "mini", "ampliar", "cerrar"]
if os.path.isdir(ruta("escritorio/mpv-config")):
    open(ruta("escritorio/mpv-config/controles-iconos.lua"), "w").write("-- Hecho por herramientas/graficos.py con los iconos de la web (Phosphor, MIT): no editar.\nreturn {\n"
        + "".join(f'  {k} = "{ass(ICONOS[k])}",\n' for k in MPV) + "}\n")
print("letra e iconos de los reproductores, hechos")

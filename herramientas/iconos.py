#!/usr/bin/env python3
"""Dibuja el icono de Telón y lo saca en todos los tamaños (Android, tele, ordenador y web).

    python3 herramientas/iconos.py      (necesita playwright con Chromium)

La idea: dos cortinas que se abren; el hueco de luz que dejan es una T.
"""
import os
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TONOS = ["#5E0A14", "#8E1220", "#B71B2B", "#D8293A"]      # pliegues, de fuera hacia la luz
ARRIBA, ABAJO, MEDIO, ABRE = 118, 208, 46, 92             # barra de la T, media anchura del pie y cuánto se abre


def borde(t):
    return 256 - MEDIO - ABRE * (t ** 2.1)


def cortina(hasta=1.0, fuera=0):
    """Media cortina izquierda. hasta: 1 = suelo del icono (más, para el icono adaptable); fuera: cuánto sigue a la izquierda."""
    n, y, r = len(TONOS), 304, ""
    ts = [i / 18 * hasta for i in range(19)]
    x = lambda k, t: max(-fuera, borde(t)) * (k ** .86) if k else -fuera
    for i, c in enumerate(TONOS):
        a = [(x(i / n, t), ABAJO + y * t) for t in ts]
        b = [(x((i + 1) / n, t) + (.7 if i < n - 1 else 0), ABAJO + y * t) for t in reversed(ts)]
        r += f'<path fill="{c}" d="M' + "L".join(f"{p:.1f} {q:.1f}" for p, q in a + b) + 'Z"/>'
    return r


DEFS = """<linearGradient id="l" x1="256" y1="110" x2="256" y2="512" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#FFF1DD"/><stop offset="1" stop-color="#FFB869"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="118" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3D050C"/><stop offset="1" stop-color="#8E1220"/></linearGradient>
<linearGradient id="d" x1="0" y1="208" x2="0" y2="330" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1A0205" stop-opacity=".6"/><stop offset="1" stop-color="#1A0205" stop-opacity="0"/></linearGradient>"""


def telon(hasta=1.0, f=0):
    """Las cortinas y lo de arriba (sin la luz). f: cuánto se sale del cuadrado."""
    p = cortina(hasta, f)
    return (f'{p}<g transform="translate(512 0) scale(-1 1)">{p}</g>'
            f'<path fill="url(#d)" d="M{-f} {ABAJO}H{256 - MEDIO}Q205 270 199 330H{-f}zM{512 + f} {ABAJO}H{256 + MEDIO}Q307 270 313 330H{512 + f}z"/>'
            f'<rect x="{-f}" y="{-f}" width="{512 + 2 * f}" height="{ARRIBA + f}" fill="url(#s)"/>'
            f'<path fill="#6E0D18" d="M{-f} {ARRIBA - .5}H84v{ABAJO - ARRIBA + 1}H{-f}zM{512 + f} {ARRIBA - .5}H428v{ABAJO - ARRIBA + 1}H{512 + f}z"/>')


def icono(radio=116):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>{DEFS}<clipPath id="c"><rect width="512" height="512" rx="{radio}"/></clipPath></defs>'
            f'<g clip-path="url(#c)"><rect width="512" height="512" fill="url(#l)"/>{telon()}</g></svg>')


def adaptable():
    """108 dp con 72 visibles: el dibujo sigue más allá del borde, para el movimiento de los launchers."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-128 -128 768 768"><defs>{DEFS}</defs><rect x="-128" y="-128" width="768" height="768" fill="url(#l)"/>{telon(1.45, 128)}</svg>')


# La T sola (un color): notificaciones e icono monocromo
T = "M84 118H428V208H302C302 330 346 410 392 470H120C166 410 210 330 210 208H84Z"


def silueta(vb="0 0 512 512"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><path fill="#fff" d="{T}"/></svg>'


def cartel():
    """El cartel de la tele (320×180, aquí al doble): la T de luz y el resto del nombre."""
    import base64
    f = base64.b64encode(open(os.path.join(RAIZ, "web/fuentes/archivo.woff2"), "rb").read()).decode()
    p = "".join(f'<rect x="{i * 40}" width="41" height="360" fill="{TONOS[(i % 4) if i < 8 else 3 - (i % 4)]}" opacity=".5"/>' for i in range(16))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><style>@font-face{{font-family:A;src:url(data:font/woff2;base64,{f});font-weight:100 900;font-stretch:62% 125%}}</style>'
            f'<defs>{DEFS}<radialGradient id="v" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="#8E1220" stop-opacity=".2"/><stop offset="1" stop-color="#1A0205" stop-opacity=".92"/></radialGradient></defs>'
            f'<rect width="640" height="360" fill="#5E0A14"/>{p}<rect width="640" height="360" fill="url(#v)"/>'
            f'<g transform="translate(84 62) scale(.362)"><path fill="url(#l)" d="{T}"/></g>'
            f'<text x="246" y="232" fill="#FFF6EA" font-family="A" font-size="146" style="font-stretch:75%;font-weight:800;letter-spacing:-3px">elón</text></svg>')


if __name__ == "__main__":
    from playwright.sync_api import sync_playwright
    R = "android/app/src/main/res/"
    salidas = [(icono(), 512, 512, "web/icono-512.png"), (icono(), 192, 192, "web/icono-192.png"), (icono(), 512, 512, "escritorio/icono.png"),
               (icono(), 96, 96, R + "mipmap-xhdpi/ic_launcher.png"), (icono(256), 96, 96, R + "mipmap-xhdpi/ic_launcher_round.png"),
               (icono(), 144, 144, R + "mipmap-xxhdpi/ic_launcher.png"), (icono(256), 144, 144, R + "mipmap-xxhdpi/ic_launcher_round.png"),
               (adaptable(), 432, 432, R + "drawable-nodpi/icono_fondo.png"), (silueta("-128 -128 768 768"), 432, 432, R + "drawable-nodpi/icono_figura.png"),
               (cartel(), 640, 360, R + "drawable-xhdpi/banner.png"),
               (icono(0), 1024, 1024, "iphone/Recursos/Assets.xcassets/Icono.appiconset/icono.png")]         # (sin esquinas: las recorta iOS)
    with sync_playwright() as p:
        n = p.chromium.launch()
        for svg, w, h, a in salidas:
            a = os.path.join(RAIZ, a); os.makedirs(os.path.dirname(a), exist_ok=True)
            g = n.new_page(viewport={"width": w, "height": h})
            g.set_content(f"<style>*{{margin:0}}svg{{display:block;width:{w}px;height:{h}px}}</style>{svg}"); g.wait_for_timeout(120)
            g.screenshot(path=a, omit_background=True); g.close()
        n.close()
    open(os.path.join(RAIZ, "web/icono.svg"), "w").write(icono())
    print(len(salidas), "iconos")

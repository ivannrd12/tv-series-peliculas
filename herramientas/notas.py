#!/usr/bin/env python3
"""notas.py VERSIÓN ARCHIVO… — lo que se lee en Releases: el resumen de docs/VERSIONES.md, qué bajarse y dónde está el resto.
Sin resumen para esa versión, falla: así no se publica ninguna sin él."""
import pathlib, re, sys

v, archivos = sys.argv[1].lstrip("v"), [pathlib.PurePath(a).name for a in sys.argv[2:]]
raiz = pathlib.Path(__file__).resolve().parent.parent
repo = "https://github.com/ivannrd12/tv-series-peliculas"
trozo = next((t for t in re.split(r"^## ", (raiz / "docs/VERSIONES.md").read_text("utf-8"), flags=re.M)[1:] if re.match(re.escape(v) + r"\b(?!\.\d)", t)), None)
if not trozo: sys.exit(f"Falta el resumen de la {v} en docs/VERSIONES.md")
titulo, _, puntos = trozo.partition("\n")
if len(puntos.strip().splitlines()) > 6: sys.exit(f"El resumen de la {v} es demasiado largo: seis puntos como mucho")

baja = [f"[{que}]({repo}/releases/download/v{v}/{a})" for que, patron in (("Android (móvil y tele)", r"-\d[\d.]*-android\.apk$"), ("Windows", r"\.exe$"),
        ("Linux (.deb)", r"\.deb$"), ("Linux (AppImage)", r"\.AppImage$")) for a in archivos if re.search(patron, a)]
if any(a.endswith(".ipa") for a in archivos): baja.append(f"[iPhone]({repo}/blob/main/docs/INSTALAR.md#iphone)")
print(f"## {titulo.partition('— ')[2] or titulo}\n\n{puntos.strip()}\n\n**Descargar:** {' · '.join(baja)}\n\n"
      f"[Todo lo nuevo]({repo}/blob/main/docs/NOVEDADES.md) · [Cómo se instala]({repo}/blob/main/docs/INSTALAR.md)")

#!/usr/bin/env python3
"""La interfaz de Telón (la carpeta web) en un solo archivo, para que el iPhone se ponga al día sin volver a instalar la app.
En iOS una app no puede instalar otra, pero casi todo Telón es la interfaz: la app la descarga, comprueba su huella y la usa (Interfaz.swift).

Uso: interfaz.py VERSION CARPETA_DE_SALIDA      → TVSP-3.28-interfaz-3.28.bin (JSON comprimido: { version, archivos: { ruta: base64 } })

El segundo número es la app más antigua con la que funciona. SÚBELO (NATIVA) cuando la web empiece a necesitar algo nuevo de Swift: con una app
anterior, en vez de ponerse al día sola, dirá que hay que instalar el .ipa."""
import base64, json, os, sys, zlib

NATIVA = "3.28"

if __name__ == "__main__":
    version, salida = sys.argv[1].lstrip("v"), sys.argv[2]
    WEB = os.environ.get("TELON_WEB") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
    archivos = {}
    for carpeta, _, l in os.walk(WEB):
        for n in l:
            f = os.path.join(carpeta, n)
            with open(f, "rb") as h: archivos[os.path.relpath(f, WEB).replace(os.sep, "/")] = base64.b64encode(h.read()).decode()
    assert "index.html" in archivos and "js/nucleo/claves.js" in archivos, "falta la web (herramientas/preparar-web.sh)"
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    d = c.compress(json.dumps({"version": version, "archivos": archivos}).encode()) + c.flush()
    f = os.path.join(salida, f"TVSP-{version}-interfaz-{NATIVA}.bin")
    with open(f, "wb") as h: h.write(d)
    print(f, len(d) // 1024, "KB,", len(archivos), "archivos")

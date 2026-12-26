#!/usr/bin/env python3
"""La «fuente» de Telón para AltStore: con ella, las versiones nuevas salen solas en AltStore → Mis apps.
Se publica con cada versión en Releases, así que esta dirección da siempre la última:
    https://github.com/ivannrd12/tv-series-peliculas/releases/latest/download/altstore.json
Uso: fuente-altstore.py VERSION ARCHIVO.ipa > altstore.json"""
import datetime, json, os, plistlib, re, sys, zipfile

version, ipa = sys.argv[1].lstrip("v"), sys.argv[2]
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = "https://github.com/ivannrd12/tv-series-peliculas"
CRUDO = "https://raw.githubusercontent.com/ivannrd12/tv-series-peliculas/main"
with zipfile.ZipFile(ipa) as z: info = plistlib.loads(z.read("Payload/Telon.app/Info.plist"))
assert info["CFBundleShortVersionString"] == version, (info["CFBundleShortVersionString"], version)
trozo = next((t for t in re.split(r"^## ", open(f"{RAIZ}/docs/NOVEDADES.md", encoding="utf-8").read(), flags=re.M) if t.startswith(version)), "")
novedades = "\n".join("• " + re.sub(r"\*\*|`", "", l) for l in re.findall(r"^- +(.+)$", trozo, flags=re.M))
print(json.dumps({
    "name": "Telón", "identifier": "es.ivan.tvsp.fuente", "subtitle": "Tu lista IPTV, con aspecto de plataforma", "website": REPO, "iconURL": f"{CRUDO}/web/icono-512.png", "tintColor": "#D90F2F",
    "apps": [{
        "name": "Telón", "bundleIdentifier": info["CFBundleIdentifier"], "developerName": "ivannrd12", "subtitle": "Canales, cine, series y deportes de tu lista", "category": "entertainment",
        "localizedDescription": "Telón ordena tu propia lista IPTV: canales con su guía, películas, series y la agenda de deportes. No trae contenido: pones tú tu lista. Gratis y de código abierto.",
        "iconURL": f"{CRUDO}/web/icono-512.png", "tintColor": "#D90F2F",
        "versions": [{"version": version, "buildVersion": info["CFBundleVersion"], "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "localizedDescription": novedades or "Mejoras y arreglos.",
                      "downloadURL": f"{REPO}/releases/download/v{version}/{os.path.basename(ipa)}", "size": os.path.getsize(ipa), "minOSVersion": info["MinimumOSVersion"]}],
        # AltStore compara esto con la app y no la instala si no coincide
        "appPermissions": {"entitlements": [], "privacy": {k: v for k, v in info.items() if k.startswith("NS") and k.endswith("UsageDescription")}},
    }], "news": [],
}, ensure_ascii=False, indent=2))

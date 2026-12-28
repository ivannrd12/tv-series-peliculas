#!/usr/bin/env python3
"""Escribe web/js/datos/equipos-liga.js: el número, el escudo y los colores de los equipos de las ligas más seguidas, para ponerlos
aunque ESPN no conteste o no tenga ese partido. Hay que pasarlo cada verano, con los ascensos:  python3 herramientas/equipos.py"""
import json, os, sys, urllib.request
E = "https://site.api.espn.com/apis/site/v2/sports/"
FUTBOL = "esp.1 esp.2 eng.1 eng.2 ita.1 ger.1 fra.1 por.1 ned.1 bel.1 sco.1 tur.1 ksa.1 usa.1 mex.1 arg.1 bra.1 esp.w.1 uefa.champions uefa.europa uefa.europa.conf".split()
OTROS = [("football", "nfl"), ("basketball", "nba"), ("basketball", "wnba"), ("hockey", "nhl"), ("baseball", "mlb")]
limpio = lambda t: " ".join(str(t or "").replace("|", " ").replace(";", " ").split())


def equipos(dep, liga):
    q = urllib.request.Request(f"{E}{dep}/{liga}/teams?limit=100&lang=es&region=es", headers={"User-Agent": "Mozilla/5.0"})
    return [x["team"] for x in json.load(urllib.request.urlopen(q, timeout=30))["sports"][0]["leagues"][0]["teams"]]


res, vistos = {}, set()
for s in FUTBOL:
    l = [t for t in equipos("soccer", s) if not (s.startswith("uefa") and t["id"] in vistos)]
    vistos |= {t["id"] for t in l}
    res["uefa" if s.startswith("uefa") else s] = res.get("uefa", []) * s.startswith("uefa") + [";".join([limpio(t["displayName"]), t["id"], t.get("color", ""), t.get("alternateColor", "")]) for t in l]
for dep, s in OTROS:
    res[s] = [";".join([limpio(t["displayName"]), t["logos"][0]["href"].split("/")[-1].split(".")[0], t.get("color", ""), t.get("alternateColor", "")]) for t in equipos(dep, s)]
js = "/* Hecho por herramientas/equipos.py (no tocar a mano). Por competición: «nombre;número (o siglas) de ESPN;color;segundo color». Lo usa clubes.js. */\nconst EQUIPOS_LIGA = {\n"
js += ",\n".join(f"  {json.dumps(k)}: {json.dumps('|'.join(v), ensure_ascii=False)}" for k, v in res.items()) + ",\n};\n"
salida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "js", "datos", "equipos-liga.js") if len(sys.argv) < 2 else sys.argv[1]
open(salida, "w", encoding="utf-8").write(js)
print(len(js), "bytes,", sum(map(len, res.values())), "equipos")

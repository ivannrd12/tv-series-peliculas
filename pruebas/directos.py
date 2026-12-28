"""Dos partidos en juego con todo lo que manda ESPN (los nombres de los campos, tal como llegan; los datos, inventados).

futbol(ini)      Barcelona 2-1 Real Madrid, minuto 67: goles, tarjetas, cambios, estadísticas y los dos onces
baloncesto(ini)  Lakers 88-91 Celtics, 3.er cuarto: parciales, mejores, canastas y titulares (sin «rosters»)
Devuelven lo que se pone en window.__crudo (arnes.py): { trozo de la dirección: respuesta }.
"""
from datetime import datetime, timezone

fecha = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
EQ = {529: ("Barcelona", "a50044", "004d98"), 541: ("Real Madrid", "febe10", "ffffff"), 13: ("Lakers", "552583", "fdb927"), 2: ("Celtics", "007a33", "ba9653")}


def equipo(i):
    n, c, c2 = EQ[i]
    return {"id": str(i), "displayName": n, "shortDisplayName": n, "color": c, "alternateColor": c2}


def stats(**k):
    return [{"name": n, "displayValue": str(v)} for n, v in k.items()]


def futbol(ini, goles=(2, 1), minuto=67, estado="in", ident=1001):
    det = lambda t, m, e, n, **k: {"type": {"text": t}, "clock": {"value": m * 60, "displayValue": f"{m}'"}, "team": {"id": str(e)}, "athletesInvolved": [{"displayName": n}], "scoringPlay": False, "redCard": False, "yellowCard": False, "penaltyKick": False, "ownGoal": False, "shootout": False, **k}
    st = {"displayClock": f"{minuto}'", "period": 2, "type": {"state": estado, "name": "STATUS_SECOND_HALF" if estado == "in" else "STATUS_FULL_TIME", "completed": estado == "post"}}
    lado = lambda i, donde, g, s: {"id": str(i), "homeAway": donde, "team": equipo(i), "score": str(g), "statistics": s}
    lista = {"events": [{"id": str(ident), "date": fecha(ini), "season": {"slug": "regular-season"}, "status": st, "competitions": [{"competitors": [
        lado(529, "home", goles[0], stats(possessionPct="58.9", totalShots=14, shotsOnTarget=6, wonCorners=7, foulsCommitted=9)),
        lado(541, "away", goles[1], stats(possessionPct="41.1", totalShots=9, shotsOnTarget=4, wonCorners=3, foulsCommitted=12))],
        "details": [det("Gol", 12, 529, "Lamine Yamal", scoringPlay=True), det("Tarjeta amarilla", 23, 541, "Aurélien Tchouaméni", yellowCard=True), det("Gol", 38, 541, "Kylian Mbappé", scoringPlay=True),
                    det("Gol - Penalti", 61, 529, "Raphinha", scoringPlay=True, penaltyKick=True)]}]}]}
    ev = lambda t, m, e, *n: {"type": {"type": t, "text": t}, "clock": {"value": m * 60, "displayValue": f"{m}'"}, "period": {"number": 1 if m <= 45 else 2}, "team": {"id": str(e)} if e else {}, "participants": [{"athlete": {"displayName": x}} for x in n], "scoringPlay": "goal" in t or "scored" in t}
    P = "Goalkeeper|Right Back|Center Right Defender|Center Left Defender|Left Back|Right Midfielder|Left Midfielder|Attacking Midfielder Right|Attacking Midfielder|Attacking Midfielder Left|Forward".split("|")
    Q = "Goalkeeper|Right Back|Center Right Defender|Center Left Defender|Left Back|Center Right Midfielder|Center Midfielder|Center Left Midfielder|Right Forward|Left Forward|Forward".split("|")
    once = lambda pos, l, fuera: [{"starter": True, "jersey": str(n), "athlete": {"displayName": a}, "position": {"name": p, "abbreviation": p[0]}} for p, (n, a) in zip(pos, l)] + [{"starter": False, "jersey": str(n), "athlete": {"displayName": a}, "position": {"name": "Substitute"}} for n, a in fuera]
    b = once(P, [(13, "Joan García"), (23, "Jules Koundé"), (5, "Pau Cubarsí"), (24, "Eric García"), (3, "Alejandro Balde"), (8, "Pedri"), (21, "Frenkie de Jong"), (10, "Lamine Yamal"), (16, "Fermín López"), (11, "Raphinha"), (9, "Robert Lewandowski")], [(25, "Wojciech Szczęsny"), (7, "Ferran Torres"), (6, "Gavi")])
    m = once(Q, [(1, "Thibaut Courtois"), (12, "Trent Alexander-Arnold"), (3, "Éder Militão"), (4, "Dean Huijsen"), (18, "Álvaro Carreras"), (8, "Federico Valverde"), (14, "Aurélien Tchouaméni"), (5, "Jude Bellingham"), (15, "Arda Güler"), (7, "Vinícius Júnior"), (10, "Kylian Mbappé")], [(13, "Andriy Lunin"), (11, "Rodrygo")])
    juegos = lambda i, r: {"team": {"id": str(i)}, "events": [{"gameDate": f"2026-11-0{k + 1}T20:00Z", "gameResult": g} for k, g in enumerate(r)]}
    resumen = {"lastFiveGames": [juegos(529, "WWDWW"), juegos(541, "WWWLW")],
               "header": {"competitions": [{"status": st, "competitors": [{"id": "529", "team": {"id": "529"}, "score": str(goles[0])}, {"id": "541", "team": {"id": "541"}, "score": str(goles[1])}]}]},
               "keyEvents": [ev("kickoff", 0, 0), ev("goal", 12, 529, "Lamine Yamal", "Pedri"), ev("yellow-card", 23, 541, "Aurélien Tchouaméni"), ev("goal", 38, 541, "Kylian Mbappé", "Vinícius Júnior"), ev("halftime", 45, 0),
                             ev("substitution", 58, 541, "Rodrygo", "Arda Güler"), ev("penalty---scored", 61, 529, "Raphinha"), ev("substitution", 65, 529, "Ferran Torres", "Robert Lewandowski")],
               "boxscore": {"teams": [{"team": {"id": "529"}, "statistics": stats(possessionPct="58.9", totalShots=14, shotsOnTarget=6, wonCorners=7, foulsCommitted=9, offsides=2, yellowCards=0, redCards=0, saves=3)},
                                      {"team": {"id": "541"}, "statistics": stats(possessionPct="41.1", totalShots=9, shotsOnTarget=4, wonCorners=3, foulsCommitted=12, offsides=1, yellowCards=1, redCards=0, saves=4)}]},
               "rosters": [{"team": {"id": "529"}, "formation": "4-2-3-1", "roster": b}, {"team": {"id": "541"}, "formation": "4-3-3", "roster": m}]}
    return {"/esp.1/scoreboard": lista, f"summary?event={ident}": resumen}


def baloncesto(ini, ident=2001):
    st = {"displayClock": "4:12", "period": 3, "type": {"state": "in", "name": "STATUS_IN_PROGRESS"}}
    par = [[28, 31], [30, 27], [30, 33]]
    lid = lambda n, v: {"leaders": [{"displayValue": str(v), "athlete": {"displayName": n}}]}
    lado = lambda i, donde, k, l: {"id": str(i), "homeAway": donde, "team": equipo(i), "score": str(sum(p[k] for p in par)), "linescores": [{"value": p[k], "displayValue": str(p[k])} for p in par], "leaders": [{"name": n, **lid(*x)} for n, x in l], "statistics": []}
    ld = [("points", ("Luka Dončić", 31)), ("rebounds", ("Deandre Ayton", 9)), ("assists", ("Luka Dončić", 8))]
    cd = [("points", ("Jaylen Brown", 27)), ("rebounds", ("Neemias Queta", 11)), ("assists", ("Derrick White", 6))]
    lista = {"events": [{"id": str(ident), "date": fecha(ini), "season": {"slug": "regular-season"}, "status": st, "competitions": [{"competitors": [lado(13, "home", 0, ld), lado(2, "away", 1, cd)]}]}]}
    jug = lambda n, num, tit, pts: {"starter": tit, "didNotPlay": False, "athlete": {"id": str(abs(hash(n)) % 99999), "displayName": n, "jersey": str(num), "position": {"abbreviation": "G", "name": "Guard"}}, "stats": ["28", str(pts)]}
    eq = lambda i, l, f: {"team": {"id": str(i)}, "statistics": [{"names": ["MIN", "PTS"], "athletes": [jug(n, k, True, p) for n, k, p in l] + [jug(n, k, False, p) for n, k, p in f]}]}
    s = lambda a, b, c, d, e, f, g: stats(fieldGoalPct=a, threePointFieldGoalPct=b, freeThrowPct=c, totalRebounds=d, assists=e, steals=f, blocks=g)
    jugada = lambda t, e, v, a, b, r: {"scoringPlay": True, "period": {"number": 3}, "clock": {"displayValue": r}, "team": {"id": str(e)}, "text": t, "scoreValue": v, "homeScore": a, "awayScore": b}
    resumen = {"lastFiveGames": [], "header": {"competitions": [{"status": st, "competitors": [{"id": str(i), "team": {"id": str(i)}, "score": str(sum(p[k] for p in par)), "linescores": [{"displayValue": str(p[k])} for p in par]} for k, i in enumerate((13, 2))]}]},
               "leaders": [{"team": {"id": str(i)}, "leaders": [{"name": n, **lid(*x)} for n, x in l]} for i, l in ((13, ld), (2, cd))],
               "boxscore": {"teams": [{"team": {"id": "13"}, "statistics": s(47, 38, 81, 33, 21, 6, 4)}, {"team": {"id": "2"}, "statistics": s(49, 41, 77, 36, 24, 5, 3)}],
                            "players": [eq(13, [("Luka Dončić", 77, 31), ("Austin Reaves", 15, 17), ("LeBron James", 23, 14), ("Rui Hachimura", 28, 8), ("Deandre Ayton", 5, 10)], [("Marcus Smart", 36, 8)]),
                                        eq(2, [("Jaylen Brown", 7, 27), ("Derrick White", 9, 18), ("Payton Pritchard", 11, 15), ("Sam Hauser", 30, 9), ("Neemias Queta", 88, 8)], [("Anfernee Simons", 4, 14)])]},
               "plays": [jugada("Austin Reaves anota lanzamiento de dos", 13, 2, 83, 88, "5:21"), jugada("Jaylen Brown anota triple", 2, 3, 83, 91, "5:02"), jugada("Luka Dončić anota triple", 13, 3, 86, 91, "4:40"), jugada("Luka Dončić anota tiro libre", 13, 1, 88, 91, "4:12")]}
    return {"/nba/scoreboard": lista, f"summary?event={ident}": resumen}

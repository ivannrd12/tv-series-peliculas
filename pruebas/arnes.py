"""
arnes.py — Lo común a todas las pruebas: servidor de la web, caja falsa, TMDB simulado
y un "aparato" (móvil o tele) con la app abierta en Chromium.

La web corre igual que dentro de la app Android: se simula el puente "Nativo"
(lo que en el aparato hace Java) con lo justo para cada prueba.
"""
import http.server
import json
import os
import socket
import subprocess
import sys
import threading
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(os.path.dirname(AQUI), "web")
DATOS = os.path.join(AQUI, "datos")
PUERTO_WEB = 9330
PUERTO_CAJA = 8738


# --------------------------------------------------------------------- servidores
class _Web(http.server.SimpleHTTPRequestHandler):
    """/web/… -> carpeta web · /datos/lista.m3u -> la lista de pruebas (como el asset loader de Android)."""
    def translate_path(self, path):
        p = path.split("?")[0]
        if p.startswith("/web/"):
            return os.path.join(WEB, p[5:])
        if p.startswith("/datos/"):
            return os.path.join(DATOS, os.path.basename(p))
        return os.path.join(DATOS, "nada")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


def _libre(puerto):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", puerto)) != 0


class Servidores:
    def __enter__(self):
        if not _libre(PUERTO_WEB) or not _libre(PUERTO_CAJA):
            sys.exit(f"Los puertos {PUERTO_WEB} o {PUERTO_CAJA} están ocupados (¿otra prueba a medias?)")
        self.web = http.server.ThreadingHTTPServer(("127.0.0.1", PUERTO_WEB), _Web)
        threading.Thread(target=self.web.serve_forever, daemon=True).start()
        self.caja = subprocess.Popen([sys.executable, os.path.join(AQUI, "caja_falsa.py"), str(PUERTO_CAJA)])
        time.sleep(0.6)
        return self

    def reiniciar_caja(self):
        self.caja.kill(); self.caja.wait()
        self.caja = subprocess.Popen([sys.executable, os.path.join(AQUI, "caja_falsa.py"), str(PUERTO_CAJA)])
        time.sleep(0.5)

    def __exit__(self, *a):
        self.web.shutdown()
        self.caja.kill()


# --------------------------------------------------------------------- TMDB simulado
GENEROS = {"genres": [{"id": 28, "name": "Acción"}, {"id": 878, "name": "Ciencia ficción"}, {"id": 18, "name": "Drama"}]}


def tmdb_simulado(route):
    u = route.request.url
    if "api_key=mala" in u:                 # una clave que TMDB rechaza
        return route.fulfill(status=401, content_type="application/json", body='{"status_code":7}',
                             headers={"Access-Control-Allow-Origin": "*"})
    if "/genre/" in u:
        cuerpo = GENEROS
    elif "/videos" in u:
        cuerpo = {"results": [{"site": "YouTube", "type": "Trailer", "key": "abc123", "official": True}]}
    elif "/search/person" in u:
        cuerpo = {"results": [{"id": 287, "name": "Brad Pitt", "popularity": 30, "known_for_department": "Acting"}]}
    elif "combined_credits" in u:
        cuerpo = {"cast": [{"id": 1, "media_type": "movie", "title": "Película 5", "popularity": 9}], "crew": []}
    elif "/search/multi" in u or "watch/providers" in u:
        cuerpo = {"results": []}
    elif "/search/" in u:
        cuerpo = {"results": [{"id": 603, "title": "X", "release_date": "1999-03-31", "genre_ids": [28, 878],
                               "vote_average": 8.2, "overview": "Sinopsis de prueba", "poster_path": "/abc.jpg"}]}
    else:
        cuerpo = {}
    route.fulfill(status=200, content_type="application/json", body=json.dumps(cuerpo),
                  headers={"Access-Control-Allow-Origin": "*"})


# --------------------------------------------------------------------- aparatos
NATIVO = """
window.__ordenes = [];
const NATIVO_PEDIR_WEB = (id, url) => window.Nativo._pedirWebViejo(id, url);
window.Nativo = {
  esTele: () => %(tele)s, listaPendiente: () => '', pendiente: () => '', nombre: () => %(nombre)s,
  version: () => 'pruebas', diagnostico: () => '', descargas: () => '[]', descargada: () => '',
  reproducir: j => { window.__reproducido = JSON.parse(j); },
  seguirViendo: j => { window.__seguir = JSON.parse(j); },
  programarAvisos: j => { window.__avisos = JSON.parse(j); },
  buscarTeles: () => setTimeout(() => alEncontrarTeles([{ nombre: 'Caja', ip: '127.0.0.1', puerto: %(caja)d, id: 'caja' }]), 200),
  bajarLista: u => setTimeout(() => alListaBajada(!u.includes('mal'), 'El servidor de la lista respondió con un error (404)'), 150),
  salir: () => {}, telePorIp: () => {},
  // Transmitir a una tele sin Telón (Emisor.java): aquí solo se apunta; las pruebas dicen cómo va con alEmision
  emitir: j => { (window.__emitido = window.__emitido || []).push(JSON.parse(j)); }, emision: () => '', emisionOrden: (o, v) => { (window.__ordenesTele = window.__ordenesTele || []).push([o, v]); }, bateria: () => window.__bateria || 'bien', abrirBateria: () => { window.__abreBateria = true; },
  guardarCuenta: (u, p) => { window.__cuenta = { u, p }; return true; }, hayCuenta: () => !!window.__cuenta,
  completar: t => window.__cuenta ? t.replaceAll('{U}', window.__cuenta.u).replaceAll('{P}', window.__cuenta.p) : t,
  // Los aparatos de casa (Hogar.java): aquí, ya conectado con la caja falsa, y sin cifrar (eso lo prueban HogarTest.java y pruebas_red.py)
  soy: () => window.Nativo.nombre(), enlazados: () => JSON.stringify(window.__enlazados || [{ id: 'caja', nombre: 'Caja', papel: 'tele' }]),
  ponerNombre: n => { window.Nativo.nombre = () => n; }, olvidarAparato: id => { window.__enlazados = JSON.parse(window.Nativo.enlazados()).filter(x => x.id !== id); },
  enlazar: b => { (window.__enlazar = window.__enlazar || []).push(b); }, enlazarNumero: n => { (window.__numeros = window.__numeros || []).push(n); }, enlazarDejar: () => {}, presentarse: () => {},
  casa: (id, base, ruta, cuerpo) => fetch(base + ruta + (ruta.includes('?') ? '&' : '?') + 'de=' + encodeURIComponent(window.Nativo.soy()), cuerpo == null ? { cache: 'no-store' } : { method: 'POST', body: cuerpo })
    .then(async r => alRespuestaWeb(id, r.ok, r.ok ? await r.text() : 'HTTP ' + r.status), () => alRespuestaWeb(id, false, 'no responde')),
  borrarListaLeida: () => { window.__listaBorrada = true; },
  miDireccion: () => 'http://192.168.1.20:8738/',
  // Grabaciones (la lógica de verdad está en Grabaciones.java): aquí solo se apuntan
  programarGrabacion: j => { const g = JSON.parse(j); window.__grabaciones = (window.__grabaciones || []).concat([{ ...g, ini: g.ini * 1000, fin: g.fin * 1000, estado: 'programada', bytes: 0, archivo: '/m/' + g.id + '.ts' }]); return ''; },
  grabaciones: () => JSON.stringify(window.__grabaciones || []),
  borrarGrabacion: id => { window.__grabaciones = (window.__grabaciones || []).filter(g => g.id !== id); },
  pararGrabacion: () => {}, espacioLibre: () => 50e9,
  // Vigilancia de la cuenta (la de verdad es VigilaCuenta.java)
  vigilarCuenta: j => { window.__vigila = JSON.parse(j); },
  panelPartido: (c, h, p) => { window.__panel = { c, h, p }; },
  avisosGol: j => { window.__goles = JSON.parse(j); },
  avisoPartido: t => { (window.__avisosGol = window.__avisosGol || []).push(t); },
  historialCuenta: () => JSON.stringify(window.__historial || []),
  borrarHistorialCuenta: () => { window.__historial = []; },
  // Proveedor IPTV falso (player_api.php): window.__proveedor = { enUso, maximo, caduca (s) } o null = no lo ofrece
  // ESPN simulado (deportes.js): window.__apiLlamadas cuenta las peticiones
  // Otras fuentes de deportes (acb.com, EuroLeague, Wikipedia): window.__fuera = { 'acb.com': texto o url => texto }; sin ella, no contestan
  _deFuera: (id, url) => {
    const F = window.__fuera || {}, k = Object.keys(F).find(x => url.includes(x));
    if (!k && !/acb\\.com|euroleague/.test(url)) return false;
    (window.__fueraPedidas = window.__fueraPedidas || []).push(url);
    setTimeout(() => { const r = k ? (typeof F[k] === 'function' ? F[k](url) : F[k]) : null; alRespuestaWeb(id, r != null, r ?? 'HTTP 404'); }, 30);
    return true;
  },
  pedirWeb: (id, url) => window.Nativo._deFuera(id, url) ? 0 : url.includes('site.api.espn.com') ? setTimeout(() => {
    window.__apiLlamadas = (window.__apiLlamadas || 0) + 1;
    const COLORES = { 529: ['a50044', '004d98'], 541: ['febe10', 'ffffff'], 9: ['1d428a', 'ffc72c'], 21: ['1d1160', 'e56020'] };
    const eq = (id, n) => ({ id: String(id), displayName: n, shortDisplayName: n, color: (COLORES[id] || [])[0], alternateColor: (COLORES[id] || [])[1] });
    const ev = (id, ini, l, v, estado = 'pre', gl = 0, gv = 0, min = '') => ({ id: String(id), date: new Date(ini * 1000).toISOString(),
      season: { slug: 'regular-season' }, status: { displayClock: min, type: { state: estado } },
      competitions: [{ competitors: [{ homeAway: 'home', team: eq(l[0], l[1]), score: String(gl) }, { homeAway: 'away', team: eq(v[0], v[1]), score: String(gv) }] }] });
    const fila = (rank, id, n, pts, desc) => ({ team: eq(id, n), note: desc ? { description: desc } : undefined,
      stats: [['rank', rank], ['points', pts], ['gamesPlayed', 17], ['wins', 10], ['ties', 3], ['losses', 4], ['pointDifferential', 0]].map(([name, value]) => ({ name, value })) });
    const slug = (url.match(/sports\\/[a-z]+\\/([^/]+)\\//) || [])[1];
    const liga = { leagues: [{ logos: [{ href: 'https://a.espncdn.com/i/leaguelogos/soccer/500/' + slug + '.png' }] }] };
    if (window.__espnFalla && new RegExp(window.__espnFalla).test(url)) return alRespuestaWeb(id, false, 'HTTP 500');      // (cada prueba: qué direcciones fallan)
    if (window.__espnMal && new RegExp(window.__espnMal).test(url)) return alRespuestaWeb(id, true, '{"code":400,"message":"Failed to get events endpoint."}');
    for (const [k, v] of Object.entries(window.__crudo || {})) if (url.includes(k) && !/dates=/.test(url)) return alRespuestaWeb(id, true, JSON.stringify(v));      // (respuestas enteras, como las da ESPN: directos.py)
    if (slug === 'esp.w.1') return alRespuestaWeb(id, true, '{}');            // una que ESPN «no tiene»
    const ini = window.__iniPartido || Catalogo.epg.base + 200 * 60, d = new Date(ini * 1000);
    const dia = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    // Un partido de la NBA con nombres completos y ciudad, como los da ESPN
    const warriors = ini2 => { const e = ev(2002, ini2, [9, 'Warriors'], [21, 'Suns']), c = e.competitions[0].competitors;
      Object.assign(c[0].team, { displayName: 'Golden State Warriors', location: 'Golden State' });
      Object.assign(c[1].team, { displayName: 'Phoenix Suns', location: 'Phoenix' }); return e; };
    let r = {};
    if (url.includes('/roster')) {
      const j = (n, num, pos, goles, asis) => ({ displayName: n, jersey: num, age: 25, citizenship: 'España', position: { name: pos },
        statistics: { splits: { categories: [{ name: 'offensive', stats: [{ name: 'totalGoals', value: goles }, { name: 'goalAssists', value: asis }] }] } } });
      r = { athletes: url.includes('/529/') ? [j('Delantero Uno', '9', 'Forward', 12, 1), j('Portero Uno', '1', 'Goalkeeper', 0, 0), j('Medio Uno', '8', 'Midfielder', 3, 9)] : [] };
    } else if (/\\/teams\\/\\d+\\?/.test(url)) {
      const st = { homeWins: 9, homeTies: 0, homeLosses: 1, homeGamesPlayed: 10, homePointsFor: 36, homePointsAgainst: 11, awayWins: 8, awayTies: 1, awayLosses: 0, awayGamesPlayed: 9, awayPointsFor: 35, awayPointsAgainst: 7 };
      r = { team: { color: 'a50044', alternateColor: '004d98', record: { items: [{ type: 'total', stats: Object.entries(st).map(([name, value]) => ({ name, value })) }] } } };
    } else if (url.includes('/schedule') && !url.includes('fixture')) {
      const f = Math.floor(Date.now() / 1000), e = ev(3100, f - 5 * 86400, [529, 'Barcelona'], [97, 'Osasuna'], 'post');
      e.competitions[0].venue = { fullName: 'Spotify Camp Nou', address: { city: 'Barcelona' } };
      e.competitions[0].competitors[0].score = { value: 3 }; e.competitions[0].competitors[1].score = { value: 0 };
      r = { events: url.includes('/529/') && slug === 'esp.1' ? [e] : [] };
    } else if (url.includes('/schedule')) {
      const f = Math.floor(Date.now() / 1000), pv2 = (i, h, l, v) => { const e = ev(i, f + h * 3600, l, v); e.competitions[0].status = e.status; delete e.status; return e; };
      r = { events: !url.includes('/529/') ? [] : slug === 'esp.1' ? [pv2(3001, 30, [88, 'Espanyol'], [529, 'Barcelona']), pv2(3003, 200, [529, 'Barcelona'], [97, 'Osasuna'])]
        : slug === 'uefa.champions' ? [pv2(3002, 100, [529, 'Barcelona'], [364, 'Liverpool'])] : [] };
    } else if (url.includes('/teams')) {
      r = slug === 'nba' ? { sports: [{ leagues: [{ teams: [[13, 'Lakers'], [2, 'Celtics'], [15, 'Bucks'], [9, 'Warriors'], [21, 'Suns']]
        .map(([i, n]) => ({ team: { id: String(i), shortDisplayName: n, displayName: n, logos: [{ href: 'https://a.espncdn.com/i/teamlogos/nba/500/' + i + '.png' }] } })) }] }] } : {};
    } else if (url.includes('/scoreboard?dates=')) {
      const pide = url.match(/dates=(\\d+)/)[1];
      const delDia = t => diaDeESPN(t).replace(/-/g, '');                     // (como ESPN: por el día de Nueva York)
      r = { ...liga, events: pide !== dia ? [] : slug === 'esp.1' ? [ev(1001, ini, [529, 'Barcelona'], [541, 'Real Madrid'])]
          : slug === 'eng.1' ? [ev(1002, ini, [33, 'Manchester United'], [40, 'Liverpool'])]
          : slug === 'nba' ? [ev(2001, window.__iniNba || ini, [13, 'Lakers'], [2, 'Celtics'])] : [] };
      // El de los Warriors: ESPN lo pone en el día de EE. UU. (window.__nbaDiaUS), que puede ser el «ayer» de aquí
      if (slug === 'nba' && pide === (window.__nbaDiaUS || dia)) r.events.push(warriors(window.__iniNba2 || ini));
      // Los que ponga cada prueba: window.__espn = { nfl: [[id, ini, [idLocal, nombre], [idVisitante, nombre]], …] }, por su día
      for (const e of (window.__espn || {})[slug] || []) if (delDia(e[1]) === pide) r.events.push(ev(...e));
      // Todo el fútbol del día de una vez: sin la liga con su nombre, solo su número («otra:National League»: una que la app no conoce)
      if (slug === 'all') {
        const num = s => Object.keys(NUMERO_LIGA).find(n => NUMERO_LIGA[n] === s) || 99999, de = (s, e) => { const x = ev(...e); x.uid = 's:600~l:' + num(s) + '~e:' + e[0]; if (s.startsWith('otra:')) x.competitions[0].altGameNote = s.slice(5); return x; };
        r = { leagues: [{ calendar: [] }], events: [...(pide === dia ? [de('esp.1', [1001, ini, [529, 'Barcelona'], [541, 'Real Madrid']]), de('eng.1', [1002, ini, [33, 'Manchester United'], [40, 'Liverpool']])] : []),
          ...Object.entries(window.__espn || {}).filter(([s]) => s.startsWith('otra:') || num(s) !== 99999).flatMap(([s, l]) => l.filter(e => delDia(e[1]) === pide).map(e => de(s, e)))] };
      }
    } else if (url.includes('/scoreboard')) {
      r = { ...liga, events: slug === 'esp.1' ? (window.__vivo || []).map(([id, l, v, gl, gv, min]) => ev(id, ini, l, v, 'in', gl, gv, min + "'")) : [] };
    } else if (url.includes('/statistics')) {
      r = { stats: [{ name: 'goalsLeaders', leaders: slug !== 'esp.1' ? [] : [['Goleador Uno', 15, 529, 'Barcelona'], ['Goleador Dos', 12, 541, 'Real Madrid']].map(([n, v, i, e]) => ({ value: v, displayValue: `Partidos: 16, Goles: ${v}`,
        athlete: { displayName: n, team: { id: String(i), displayName: e }, statistics: [{ name: 'appearances', value: 16 }, { name: 'goalAssists', value: 3 }] } })) }] };
    } else if (url.includes('/standings')) {
      const e = slug === 'esp.1' ? [fila(1, 529, 'Barcelona', 40, 'Champions League'), fila(2, 541, 'Real Madrid', 38, 'Champions League'),
        fila(3, 530, 'Atletico Madrid', 35, 'Champions League'), fila(4, 533, 'Villarreal', 33, 'Champions League'),
        fila(5, 543, 'Real Betis', 30, 'Europa League'), fila(6, 548, 'Real Sociedad', 25, ''), fila(7, 546, 'Getafe', 15, 'Relegation')]
        : slug === 'uefa.champions' ? [fila(5, 529, 'Barcelona', 13, 'Round of 16'), fila(1, 364, 'Liverpool', 18, 'Round of 16')]
        : slug === 'esp.2' ? [fila(1, 7001, 'Burgos', 35, 'Promotion'), fila(2, 7002, 'Racing Santander', 33, 'Promotion')] : [];
      r = { children: [{ standings: { entries: e } }] };
      if (slug === 'nba') {
        const nba = (seed, id, n, w, l) => ({ team: { id: String(id), shortDisplayName: n, logos: [{ href: 'https://a.espncdn.com/i/teamlogos/nba/500/' + n.toLowerCase() + '.png' }] },
          stats: [['playoffSeed', seed], ['wins', w], ['losses', l], ['winPercent', w / (w + l)]].map(([name, value]) => ({ name, value })) });
        r = { children: [{ abbreviation: 'East', standings: { entries: [nba(2, 2, 'Celtics', 20, 9), nba(1, 15, 'Bucks', 22, 7)] } },
                         { abbreviation: 'West', standings: { entries: [nba(1, 13, 'Lakers', 21, 8)] } }] };
      }
    } else if (url.includes('/summary')) {
      const juegos = (id, res) => ({ team: { id: String(id) }, events: [...res].map((g, k) => ({ gameDate: `2026-11-0${k + 1}T20:00Z`, gameResult: g })) });
      r = { lastFiveGames: [juegos(529, 'WWDWW'), juegos(541, 'WWWLW')],
        seasonseries: [{ type: 'head-to-head', events: [{ date: '2026-04-20T19:00Z', competitionName: 'LaLiga', statusType: { completed: true, state: 'post' },
          competitors: [{ homeAway: 'home', team: eq(541, 'Real Madrid'), score: '2' }, { homeAway: 'away', team: eq(529, 'Barcelona'), score: '3' }] },
          // el de hoy y uno que aún no se ha jugado: no son "enfrentamientos anteriores"
          { id: '9999', date: '2027-03-01T19:00Z', competitionName: 'LaLiga', statusType: { completed: false, state: 'pre' },
          competitors: [{ homeAway: 'home', team: eq(529, 'Barcelona'), score: '0' }, { homeAway: 'away', team: eq(541, 'Real Madrid'), score: '0' }] }] }],
        headToHeadGames: [{ team: eq(529, 'Barcelona'), events: [{ id: '777', gameDate: '2025-10-26T15:15Z', leagueName: 'LaLiga',
          homeTeamId: '529', awayTeamId: '541', homeTeamScore: '2', awayTeamScore: '1', opponent: { id: '541', displayName: 'Real Madrid' } }] }],
        rosters: window.__alineaciones || [] };
    }
    alRespuestaWeb(id, true, JSON.stringify(r));
  }, 30) : NATIVO_PEDIR_WEB(id, url),
  // Wikipedia simulada: en la española, la «foto» del Camp Nou es un mapa; la buena está en la inglesa
  pedirWebCon: (id, url) => window.Nativo._deFuera(id, url) || setTimeout(() => alRespuestaWeb(id, true, JSON.stringify(!url.includes('Camp') ? {} : { query: { pages: {
    1: { pageid: 1, index: 1, title: 'Camp Nou', description: url.includes('//es.') ? 'estadio de fútbol en Barcelona' : 'Football stadium in Barcelona',
      pageimage: url.includes('//es.') ? 'Location_map_Barcelona.png' : 'Camp_Nou_aerial.jpg', thumbnail: { source: 'https://a.espncdn.com/campo.svg', width: 1280 } },
    2: { pageid: 2, index: 2, title: 'Estación de Camp Nou', description: 'estación de metro', pageimage: 'Metro.jpg', thumbnail: { source: 'https://a.espncdn.com/metro.svg', width: 1280 } } } } })), 30),
  _pedirWebViejo: (id, url) => setTimeout(() => {
    if (url.includes('tdtchannels.com')) return alRespuestaWeb(id, true, [
      '#EXTM3U', '#EXTINF:-1 tvg-name="La 1" group-title="Generalistas",La 1', 'https://rtve.falso/la1/main.m3u8',
      '#EXTINF:-1 tvg-name="La 1" group-title="Autonómicas",La 1 Cataluña', 'https://rtve.falso/la1-cat/main.m3u8',
      '#EXTINF:-1 tvg-name="Antena 3" group-title="Generalistas",Antena 3', 'https://www.youtube.com/watch?v=xx',
      '#EXTINF:-1 tvg-name="Clan" group-title="Infantiles",Clan', 'https://rtve.falso/clan/main.m3u8?t=1',
    ].join('\\n'));
    const pv = window.__proveedor;
    if (!pv || !url.includes('player_api.php')) return alRespuestaWeb(id, false, 'HTTP 404');
    const q = new URL(url).searchParams, accion = q.get('action');
    let r = { user_info: { auth: 1, status: 'Active', exp_date: String(pv.caduca), active_cons: String(pv.enUso), max_connections: String(pv.maximo), is_trial: '0' } };
    if (accion === 'get_series_categories') r = [{ category_id: '7', category_name: 'SERIES NETFLIX' }];
    if (accion === 'get_series') r = [{ series_id: 55, name: 'Serie 0' }];
    if (accion === 'get_series_info') r = { episodes: { '1': [
      { season: 1, episode_num: 1, title: 'Serie 0 S01E01 - El principio', info: { plot: 'Todo empieza en un pueblo pequeño donde nadie se conoce.' } },
      { season: 1, episode_num: 2, title: 'Serie 0 S01E02', info: { plot: '' } } ] } };
    alRespuestaWeb(id, true, JSON.stringify(r));
  }, 50),
};
"""


class Aparato:
    """Un móvil o una tele con la app. Recoge los errores de JavaScript de la página."""

    def __init__(self, navegador, tele=False, nombre="Móvil", sin_app=False, clave_aviso=False, bienvenida=False, escritorio=False, zona=None, hora=None, iphone=False):
        """zona: la del aparato ("Asia/Tokyo") · hora: la que marca su reloj al abrir la app (segundos); luego corre como siempre."""
        tam = {"width": 1280, "height": 720} if tele else {"width": 390, "height": 844}
        self.ctx = navegador.new_context(viewport=tam, **({"timezone_id": zona} if zona else {}))
        if hora:
            self.ctx.add_init_script("(() => { const D = Date, dif = %d; window.Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + dif); } static now() { return D.now() + dif; } }; })()" % ((hora - time.time()) * 1000))
        self.ctx.route("https://api.themoviedb.org/**", tmdb_simulado)
        self.ctx.route("https://image.tmdb.org/**", lambda r: r.fulfill(status=404))
        self.ctx.route("https://raw.githubusercontent.com/**", lambda r: r.fulfill(status=404))
        self.ctx.route("http://logo/**", lambda r: r.fulfill(status=404))
        # Escudos y logos de ESPN: un dibujo cualquiera (sin red en las pruebas)
        self.ctx.route("https://a.espncdn.com/**", lambda r: r.fulfill(status=200, content_type="image/svg+xml",
                       body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#888"/></svg>'))
        # Los escudos de verdad de los demás clubes (escudos.js), igual; "/falla/" es uno que ya no está
        for sitio in ("https://static.acb.com/**", "https://media-cdn.incrowdsports.com/**", "https://media-cdn.cortextech.io/**", "https://thumb.wikimedia.org/**", "https://upload.wikimedia.org/**"):
            self.ctx.route(sitio, lambda r: r.fulfill(status=404) if "/falla/" in r.request.url else r.fulfill(status=200, content_type="image/svg+xml",
                           body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1h8v5L5 9.5 1 6z" fill="#3a7"/></svg>'))
        self.pag = self.ctx.new_page()
        self.errores = []
        self.pag.on("pageerror", lambda e: self.errores.append(str(e)))
        # El aviso de «pon tu clave de TMDB» saldría en todas las pruebas: solo lo mira la suya
        if not clave_aviso:
            self.pag.add_init_script("localStorage.setItem('tmdbAviso', '1')")
        # Y las ventanitas de la primera vez, igual
        if not bienvenida:
            self.pag.add_init_script("localStorage.setItem('bienvenida', '1')")
        if not sin_app:                     # sin_app: como un navegador normal (sin window.Nativo)
            self.pag.add_init_script(NATIVO % {"tele": "true" if tele else "false",
                                               "nombre": json.dumps(nombre), "caja": PUERTO_CAJA})
        if escritorio:
            self.pag.add_init_script("window.Nativo.escritorio = true")
        if iphone:
            self.pag.add_init_script("window.Nativo.iphone = true; window.Nativo.miDireccion = () => ''; window.Nativo.abrirAjustesDelMovil = () => { window.__ajustes = true; }")
        # Volver a pedir los partidos como si fuera la primera vez. La app ya los pide sola al arrancar: si esa petición
        # llegaba antes de que la prueba preparase su partido, se quedaban los viejos (fallaba a veces en GitHub)
        self.pag.add_init_script("""window.renovarDeportes = async () => {
          await Promise.allSettled(Object.values(Deportes._pidiendo));
          const viejos = new Set([...Object.keys(Deportes._mem), ...Object.keys(localStorage).filter(k => k.startsWith('dep:')).map(k => k.slice(4))].filter(k => k.startsWith('dia:')));
          for (const k of viejos) {
            delete Deportes._mem[k]; localStorage.removeItem('dep:' + k);
            for (const c of Conexion.cajas()) await pedir(c + '/deportes', { k, t: 0, datos: [] }, 2000).catch(() => {});
          }
          return Deportes.actualizar();
        };""")
        self.pag.goto(f"http://127.0.0.1:{PUERTO_WEB}/web/index.html")
        self.esperar(1.0)

    # atajos
    def js(self, codigo):
        return self.pag.evaluate(codigo)

    def esperar(self, s=0.4):
        time.sleep(s)

    def cargar_lista(self):
        self.pag.fill("#url-lista", "http://srv/get.php?usuario=prueba")
        self.pag.click("#cargar-url")
        self.esperar(2.0)

    def crear_perfil(self, nombre="Iván", avatar=None):
        self.pag.click("#nuevo")
        self.esperar(0.3)
        self.pag.fill(".dlg-texto", nombre)
        self.pag.keyboard.press("Enter")
        self.esperar(0.6)
        if self.js("!!document.querySelector('.av-rejilla')"):      # después del nombre, elegir avatar
            if avatar:
                self.pag.click(f"[data-av='{avatar}']")
            self.pag.click(".dialogo [data-si]")
        self.esperar(1.0)

    def ir(self, ruta, s=0.7):
        self.js(f"ir({json.dumps(ruta)})")
        self.esperar(s)

    def cerrar(self):
        self.ctx.close()


# --------------------------------------------------------------------- resultados
class Resultados:
    def __init__(self):
        self.bien = self.mal = 0

    def comprobar(self, nombre, condicion, detalle=""):
        if condicion:
            self.bien += 1
            print(f"  ✓ {nombre}")
        else:
            self.mal += 1
            print(f"  ✗ {nombre}  {detalle}")
            if os.environ.get("GITHUB_ACTIONS"):                # que se vea en el resumen de GitHub, sin abrir el registro
                print(f"::error title=Prueba::{nombre} {str(detalle)[:300]}")

    def sin_errores(self, aparato, donde):
        self.comprobar(f"sin errores de JavaScript ({donde})", not aparato.errores, "; ".join(aparato.errores[:3]))

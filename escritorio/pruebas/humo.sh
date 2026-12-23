#!/bin/bash
# Prueba de la app de escritorio sin pantalla (también en GitHub):
#   1) abre la app, carga la lista de pruebas desde un servidor local y comprueba que
#      las funciones de window.Nativo contestan;
#   2) si hay mpv y ffmpeg: reproduce dos canales de prueba (mpv sin imagen ni sonido) y
#      comprueba fallos, cambio de canal, «Datos del partido» y la salida.
# Uso: escritorio/pruebas/humo.sh
set -e
export PYTHONUTF8=1 PYTHONIOENCODING=utf-8      # en Windows, para poder escribir ✓ y ✗
cd "$(dirname "$0")/.."
ELECTRON=node_modules/electron/dist/electron
[ -f "$ELECTRON.exe" ] && ELECTRON="$ELECTRON.exe"                 # Windows
[ -f "$ELECTRON" ] || ELECTRON="npx electron"
PY=python3; command -v python3 >/dev/null && python3 -c "" 2>/dev/null || PY=python
# Sin pantalla (Linux de GitHub) se usa una falsa con xvfb-run; en Windows no hace falta
if [ -z "${XVFB+x}" ]; then XVFB=""; command -v xvfb-run >/dev/null && [ -z "$DISPLAY" -o -n "$CI" ] && XVFB="xvfb-run -a"; fi
$PY -m http.server 9555 --bind 127.0.0.1 --directory ../pruebas/datos >/dev/null 2>&1 &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null' EXIT
sleep 1
export TVSP_PRUEBA=1 TVSP_PRUEBA_ESPERA=3000
export TVSP_PRUEBA_JS='(async () => {
  const r = {};
  r.escritorio = EN_ESCRITORIO && ES_MOVIL && !ES_TELE;
  await Lista.desdeUrl("http://127.0.0.1:9555/lista.m3u");
  r.canales = Catalogo.items.filter(i => i.d).length;
  r.pelis = Catalogo.items.filter(i => i.t === "Películas").length;
  r.lista_borrada = (await fetch("/datos/lista.m3u")).status === 404;
  r.web = (await pedirSinNavegador("http://127.0.0.1:9555/lista.m3u")).startsWith("#EXTM3U");
  r.grabaciones = Array.isArray(JSON.parse(Nativo.grabaciones()));
  r.descargas = Array.isArray(JSON.parse(Nativo.descargas()));
  r.espacio = Nativo.espacioLibre() > 0;
  r.nombre = Nativo.nombre().startsWith("Ordenador");
  r.cuenta = Nativo.guardarCuenta("ivan", "secreta") && Nativo.hayCuenta() && Nativo.completar("u={U}&p={P}") === "u=ivan&p=secreta";
  r.programar = Nativo.programarGrabacion(JSON.stringify({ id: "g1", titulo: "Prueba", canal: "La 1", clave: "x", ini: Date.now() / 1000 + 3600, fin: Date.now() / 1000 + 7200, urls: ["http://127.0.0.1:9555/nada"] })) === "";
  r.solapa = Nativo.programarGrabacion(JSON.stringify({ id: "g2", titulo: "Otra", canal: "La 2", clave: "y", ini: Date.now() / 1000 + 3700, fin: Date.now() / 1000 + 7000, urls: [] })).includes("ya se graba");
  Nativo.borrarGrabacion("g1");
  r.borrada = JSON.parse(Nativo.grabaciones()).length === 0;
  r.ts_primero = urlsDe("http://h.tv/u/p/123", true)[0] === "http://h.tv/u/p/123";   // mpv: la original antes que HLS
  return r;
})()'
LOG=$(mktemp)
timeout 90 $XVFB $ELECTRON . --no-sandbox > "$LOG" 2>&1 || true
[ -n "$TVSP_VERBOSO" ] && cat "$LOG"
OUT=$(grep "^PRUEBA " "$LOG" | sed 's/^PRUEBA //' | tr -d '\r')
[ -n "$OUT" ] || { echo "✗ escritorio: la app no contestó. Lo que dijo:"; cat "$LOG"; exit 1; }
echo "$OUT"
OUT="$OUT" $PY - <<'PY'
import json, os, sys
d = json.loads(os.environ["OUT"]); r = d["resultado"] or {}
mal = [k for k, v in r.items() if v in (False, 0, None)] + (["errores: " + "; ".join(d["errores"])] if d["errores"] else [])
print("✓ escritorio: todo bien" if not mal and r else "✗ escritorio: " + ", ".join(mal or ["sin resultado"]))
sys.exit(1 if mal or not r else 0)
PY

# --- 2) El reproductor (mpv) ---
if { ! command -v mpv >/dev/null && [ ! -f mpv/mpv.exe ]; } || ! command -v ffmpeg >/dev/null; then echo "(sin mpv o ffmpeg: no se prueba el reproductor)"; exit 0; fi
VIDEOS=$(mktemp -d)
ffmpeg -loglevel error -y -f lavfi -i testsrc=size=320x240:rate=25 -f lavfi -i sine=frequency=440 -t 30 -c:v libx264 -preset ultrafast -c:a aac -f mpegts "$VIDEOS/canal1.ts"
ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=320x240:rate=25 -t 30 -c:v libx264 -preset ultrafast -f mpegts "$VIDEOS/canal2.ts"
ffmpeg -loglevel error -y -i "$VIDEOS/canal1.ts" -t 1.5 -c copy -f mpegts "$VIDEOS/corto.ts"
ffmpeg -loglevel error -y -f lavfi -i testsrc=size=320x240:rate=25 -t 60 -c:v libx264 -preset ultrafast -movflags +faststart "$VIDEOS/peli.mp4"
mkdir -p "$VIDEOS/ivan/secreta"                                  # como la dirección de un proveedor: /USUARIO/CLAVE/…
ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=25 -t 12 -c:v libx264 -preset ultrafast -b:v 6M -f mpegts "$VIDEOS/ivan/secreta/largo.ts"
ffmpeg -loglevel error -y -i "$VIDEOS/ivan/secreta/largo.ts" -c copy -f hls -hls_time 2 -hls_list_size 0 -hls_flags omit_endlist "$VIDEOS/vivo.m3u8"
$PY pruebas/servidor.py 9556 "$VIDEOS" >/dev/null 2>&1 &
VIDEO=$!
trap 'kill $SERVIDOR $VIDEO 2>/dev/null; sleep 1; rm -rf "$VIDEOS" 2>/dev/null || true' EXIT
sleep 1
unset TVSP_PRUEBA_JS
TVSP_PRUEBA_ESPERA=1500 TVSP_PRUEBA_REPRODUCTOR=http://127.0.0.1:9556 TVSP_MPV_EXTRA="--vo=null --ao=null" \
  timeout 180 $XVFB $ELECTRON . --no-sandbox > "$LOG" 2>&1 || true
[ -n "$TVSP_VERBOSO" ] && cat "$LOG"
OUT=$(grep "^PRUEBA " "$LOG" | sed 's/^PRUEBA //' | tr -d '\r')
[ -n "$OUT" ] || { echo "✗ reproductor: la app no contestó. Lo que dijo:"; cat "$LOG"; exit 1; }
echo "$OUT"
OUT="$OUT" $PY - <<'PY'
import json, os, sys
d = json.loads(os.environ["OUT"]); r = d["resultado"] or {}
mal = [k for k, v in r.items() if not v] + (["errores: " + "; ".join(d["errores"])] if d["errores"] else [])
print("✓ reproductor: todo bien" if not mal and r else "✗ reproductor: " + ", ".join(mal or ["sin resultado"]))
sys.exit(1 if mal or not r else 0)
PY

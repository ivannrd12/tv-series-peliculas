#!/bin/bash
# Prueba de la app de escritorio sin pantalla (también en GitHub):
#   1) abre la app, carga la lista de pruebas desde un servidor local y comprueba que
#      las funciones de window.Nativo contestan;
#   2) si hay mpv y ffmpeg: reproduce dos canales de prueba (mpv sin imagen ni sonido) y
#      comprueba fallos, cambio de canal, «Datos del partido» y la salida;
#   3) cuántas conexiones abre con un proveedor que solo admite una;
#   4) el vídeo en pequeño, con la ventana de mpv de verdad.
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
# Para probar «Actualizar la app»: un AppImage de mentira que se cambia por otro descargado del servidor local
NUEVA=../pruebas/datos/TVSP-9.9-prueba.AppImage; VIEJA=$(mktemp)
trap 'kill $SERVIDOR 2>/dev/null; rm -f ../pruebas/datos/TVSP-9.9-prueba.AppImage' EXIT
printf 'version nueva' > "$NUEVA"; printf 'version vieja' > "$VIEJA"
HUELLA=$($PY -c 'import hashlib; print(hashlib.sha256(b"version nueva").hexdigest())')
export TVSP_PRUEBA_ACTUALIZAR="http://127.0.0.1:9555/" TVSP_PRUEBA_APPIMAGE="$VIEJA"
command -v cygpath >/dev/null && export TVSP_PRUEBA_APPIMAGE=$(cygpath -w "$VIEJA")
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
  // Otra cuenta, para otra lista
  Nativo.guardarCuentaDe("l1", "ana", "otra\"clave"); r.otra_cuenta = Nativo.completar("{U:l1}/{P:l1}/{U}/{U:l2}") === "ana/otra\\\"clave/ivan/{U:l2}";
  // Tus vídeos: una carpeta
  r.carpeta = await new Promise(ok => { window.alVideosDeCarpeta = (id, l) => ok(Array.isArray(l) && l.length === 0); Nativo.videosDeCarpeta("mpv-config"); });
  // Actualizar: de otro sitio, no; con otra huella, no; la buena, sí
  const actualizar = d => new Promise(ok => { window.alActualizar = (e, v) => { if (e === "error" || e === "hecho") setTimeout(ok, 50, e + ":" + v); }; Nativo.actualizar(JSON.stringify(d)); });
  const url = "http://127.0.0.1:9555/TVSP-9.9-prueba.AppImage";
  r.tipo = Nativo.tipoInstalacion() === "appimage";
  r.no_de_otro_sitio = (await actualizar({ url: "http://127.0.0.2:9555/TVSP-9.9-prueba.AppImage", sha256: "HUELLA" })).includes("oficial");
  r.no_con_otra_huella = (await actualizar({ url, sha256: "0".repeat(64) })).includes("dañado");
  r.actualiza = (await actualizar({ url, sha256: "HUELLA" })).startsWith("hecho");
  return r;
})()'
TVSP_PRUEBA_JS=${TVSP_PRUEBA_JS//HUELLA/$HUELLA}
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

[ "$(cat "$VIEJA")" = "version nueva" ] && echo "✓ actualizar: el archivo es el nuevo" || { echo "✗ actualizar: el archivo no ha cambiado"; exit 1; }
unset TVSP_PRUEBA_APPIMAGE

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
  timeout 280 $XVFB $ELECTRON . --no-sandbox > "$LOG" 2>&1 || true
[ -n "$TVSP_VERBOSO" ] && cat "$LOG"
OUT=$(grep "^PRUEBA " "$LOG" | sed 's/^PRUEBA //' | tr -d '\r')
[ -n "$OUT" ] || { echo "✗ reproductor: la app no contestó. Lo que dijo:"; cat "$LOG"; exit 1; }
echo "$OUT" | cut -c1-3000
OUT="$OUT" $PY - <<'PY'
import json, os, sys
d = json.loads(os.environ["OUT"]); r = d["resultado"] or {}
mal = [k for k, v in r.items() if not v] + (["errores: " + "; ".join(d["errores"])] if d["errores"] else [])
print("✓ reproductor: todo bien" if not mal and r else "✗ reproductor: " + ", ".join(mal or ["sin resultado"]))
if mal and d.get("registro"): print("Lo que fue pasando:\n" + d["registro"])
sys.exit(1 if mal or not r else 0)
PY

# --- 3) Cuántas conexiones abre, con un proveedor de una sola conexión (pruebas/conexiones.js) ---
PROV=$(mktemp -d); command -v cygpath >/dev/null && PROV=$(cygpath -m "$PROV")
$PY ../pruebas/proveedor.py --videos "$PROV"
$PY ../pruebas/proveedor.py 9557 "$PROV" >/dev/null 2>&1 &
CUENTA=$!
trap 'kill $SERVIDOR $VIDEO $CUENTA 2>/dev/null; sleep 1; rm -rf "$VIDEOS" "$PROV" 2>/dev/null || true' EXIT
sleep 1
TVSP_PRUEBA_ESPERA=1500 TVSP_PRUEBA_CUENTA=http://127.0.0.1:9557 TVSP_MPV_EXTRA="--vo=null --ao=null" \
  timeout 480 $XVFB $ELECTRON . --no-sandbox > "$LOG" 2>&1 || true
sed -n '/^TABLA/,/^FIN TABLA/p' "$LOG" | grep -v TABLA || true
OUT=$(grep "^PRUEBA " "$LOG" | sed 's/^PRUEBA //' | tr -d '\r')
[ -n "$OUT" ] || { echo "✗ conexiones: la app no contestó. Lo que dijo:"; tail -c 6000 "$LOG"; exit 1; }
OUT="$OUT" $PY - <<'PY'
import json, os, sys
d = json.loads(os.environ["OUT"]); r = d["resultado"] or {}
mal = [k for k, v in r.items() if not v] + (["errores: " + "; ".join(d["errores"])] if d["errores"] else [])
print(f"✓ conexiones: todo bien ({len(r)})" if not mal and r else "✗ conexiones: " + ", ".join(mal or ["sin resultado"]))
sys.exit(1 if mal or not r else 0)
PY

# --- 4) El vídeo en pequeño, con la ventana de mpv de verdad (pruebas/pequeno.js) ---
MINI="$VIDEOS/mini.mkv"; ffmpeg -loglevel error -y -f lavfi -i testsrc=size=1280x720:rate=25 -f lavfi -i sine -t 180 -c:v libx264 -preset ultrafast -c:a aac "$MINI"
SALIDA=(--vo=x11 --ao=null); command -v cygpath >/dev/null && { MINI=$(cygpath -w "$MINI"); SALIDA=(--ao=null); }
PANTALLA=(); [ -n "$XVFB" ] && PANTALLA=(xvfb-run -a -s "-screen 0 1920x1080x24")
r=0; TVSP_MPV_EXTRA="${SALIDA[*]}" timeout 200 "${PANTALLA[@]}" $ELECTRON --no-sandbox pruebas/pequeno.js "$MINI" > "$LOG" 2>&1 || r=$?
grep "✓\|✗\|no hay mpv" "$LOG" || cat "$LOG"
[ $r = 0 ] && echo "✓ en pequeño: todo bien" || { echo "✗ en pequeño (acaba con $r)"; exit 1; }

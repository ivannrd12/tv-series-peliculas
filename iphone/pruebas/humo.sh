#!/bin/bash
# Prueba de la app en un iPhone simulado (en un Mac o en GitHub): usa la app como una persona contra un proveedor de mentira.
# Uso: iphone/pruebas/humo.sh RUTA/Telon.app [«iPhone 15 Pro»]     Deja las fotos en iphone/pruebas/fotos
set -e
cd "$(dirname "$0")"
APP="$1"; MODELO="${2:-iPhone 15 Pro}"; V=$(mktemp -d); mkdir -p fotos
x() { ffmpeg -loglevel error -y "$@"; }
x -f lavfi -i testsrc2=size=1280x720:rate=25 -f lavfi -i sine=frequency=440 -t 60 -c:v libx264 -preset ultrafast -b:v 2M -g 25 -c:a aac -ac 2 -f mpegts "$V/canal1.ts"
x -f lavfi -i smptebars=size=1280x720:rate=25 -f lavfi -i sine=frequency=660 -t 60 -c:v libx264 -preset ultrafast -b:v 2M -g 25 -c:a aac -ac 2 -f mpegts "$V/canal2.ts"
x -f lavfi -i testsrc=size=1280x536:rate=24 -f lavfi -i sine=frequency=330 -t 400 -c:v libx264 -preset ultrafast -b:v 500k -g 48 -c:a aac -ac 2 -metadata:s:a:0 language=spa "$V/peli.mkv"
x -i "$V/peli.mkv" -c copy "$V/final.mp4"                       # (sin «faststart»: el índice queda al final)
x -i "$V/canal1.ts" -c copy -f hls -hls_time 4 -hls_list_size 0 -hls_segment_filename "$V/trozo%d.ts" "$V/trozos.m3u8"
python3 servidor.py 9566 "$V" & S=$!
SDK=$(xcrun simctl list runtimes | grep -o 'com.apple.CoreSimulator.SimRuntime.iOS[-0-9]*' | tail -1)
ID=$(xcrun simctl create TelonPrueba "$MODELO" "$SDK"); echo "Simulador: $MODELO, $SDK"
H=""; for ((i = 0; i < ${APRETAR:-0}; i++)); do yes > /dev/null & H="$H $!"; done          # APRETAR=2: con el Mac ocupado, que es cuando salen los fallos
trap 'kill $S $H 2>/dev/null; xcrun simctl shutdown "$ID" 2>/dev/null; xcrun simctl delete "$ID" 2>/dev/null; rm -r "$V"' EXIT
xcrun simctl boot "$ID"; xcrun simctl bootstatus "$ID" -b >/dev/null
xcrun simctl status_bar "$ID" override --time 21:30 --batteryState charged --batteryLevel 100 2>/dev/null || true
xcrun simctl install "$ID" "$APP"
sleep 20                                    # (los avisos de bienvenida de iOS, que no salgan en las fotos)
LOG=$(mktemp)
( SIMCTL_CHILD_TVSP_PRUEBA=http://127.0.0.1:9566 SIMCTL_CHILD_TVSP_FOTOS="$V" xcrun simctl launch --console-pty "$ID" es.ivan.tvsp 2>&1 | tee "$LOG" | while IFS= read -r l; do
    l=${l%$'\r'}
    case "$l" in "FOTO "*) xcrun simctl io "$ID" screenshot --type=jpeg "fotos/${l#FOTO }.jpg" >/dev/null 2>&1; touch "$V/${l#FOTO }.hecha" ;; "PRUEBA "*|"   js:"*) echo "$l" ;;
      # A VLC le cuesta cerrar un vídeo: qué está haciendo (la primera vez)
      "· "*"Tarda en cerrarse"*) echo "$l"; [ -e "$V/tarda.txt" ] || { touch "$V/tarda.txt"; sample "$(pgrep -f 'Telon.app/Telon' | head -1)" 1 -file "$V/tarda.txt" >/dev/null 2>&1 & } ;;
    esac
  done ) & P=$!
for i in $(seq 600); do
  grep -q "PRUEBA FIN" "$LOG" && break; kill -0 $P 2>/dev/null || break
  # Un minuto y medio sin decir nada: se ha congelado. Dónde, antes de cerrarla (abrirla por primera vez puede tardar más)
  if grep -q PRUEBA "$LOG" && [ $(( $(date +%s) - $(stat -f %m "$LOG") )) -gt 90 ]; then
    echo "--- congelada:"; sample "$(pgrep -f 'Telon.app/Telon' | head -1)" 2 -file "$V/donde.txt" >/dev/null 2>&1 || true; sed -n '/Call graph/,/Total number/p' "$V/donde.txt" | cut -c1-190 | head -400; break
  fi
  sleep 1
done
xcrun simctl terminate "$ID" es.ivan.tvsp 2>/dev/null || true
cp "$LOG" fotos/registro.txt
[ -s "$V/tarda.txt" ] && { echo "--- a VLC le costó cerrar:"; sed -n '/Call graph/,/Total number/p' "$V/tarda.txt" | cut -c1-150 | head -350; }
# Las fotos, también en el registro (en pequeño), para verlas sin descargar nada
[ -n "$FOTOS_EN_REGISTRO" ] && for f in fotos/*.jpg; do ffmpeg -loglevel error -y -i "$f" -vf "scale='if(gt(iw,ih),900,430)':-2" -q:v 6 "$V/mini.jpg" && echo "FOTO64 $(basename "$f" .jpg) $(base64 < "$V/mini.jpg" | tr -d '\n')"; done
F=$(grep -o "PRUEBA FIN [0-9]*" "$LOG" | grep -o "[0-9]*$" || true)
if [ "$F" = 0 ]; then echo "✓ iPhone: todo bien ($(grep -c "PRUEBA ✓" "$LOG"))"; exit 0; fi
echo "✗ iPhone: ${F:-no ha acabado}"; tail -c 4000 "$LOG"
CR=$(ls -t ~/Library/Logs/DiagnosticReports/Telon* 2>/dev/null | head -1); [ -n "$CR" ] && { echo "--- se ha cerrado:"; head -c 6000 "$CR"; }
exit 1

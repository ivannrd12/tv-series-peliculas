#!/bin/bash
# Compila la app de Android (móviles y teles).
#  1) Prepara la web (clave de TMDB) y la copia dentro de la app: app/src/main/assets/web
#  2) Compila el APK: app/build/outputs/apk/release/app-release.apk
# Firma oficial: exportar antes TVSP_FIRMA (ruta del .jks), TVSP_FIRMA_CLAVE y TVSP_FIRMA_ALIAS.
# Antes de una versión nueva: cd ../pruebas && python3 pruebas.py
set -e
cd "$(dirname "$0")"
../herramientas/preparar-web.sh
rm -rf app/src/main/assets/web && mkdir -p app/src/main/assets
cp -r ../web app/src/main/assets/web
rm -f app/src/main/assets/web/hls.min.js          # en la app no hace falta (el vídeo lo reproduce Android)
gradle --no-daemon -q assembleRelease
ls -lh app/build/outputs/apk/release/app-release.apk

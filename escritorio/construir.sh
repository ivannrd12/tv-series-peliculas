#!/bin/bash
# Compila la app de escritorio.
#   ./construir.sh            → Linux: AppImage y .deb (en dist/)
#   ./construir.sh --win      → Windows: instalador .exe (mejor en Windows o en GitHub)
# Antes: npm ci. En Windows, mpv se mete dentro del instalador: tiene que estar en mpv/mpv.exe
# (GitHub lo descarga solo; a mano: https://github.com/shinchiro/mpv-winbuild-cmake/releases).
set -e
cd "$(dirname "$0")"
../herramientas/preparar-web.sh
rm -rf web && cp -r ../web web
rm -f web/hls.min.js                         # el vídeo lo reproduce mpv
mkdir -p mpv
# La versión de la app sale de la etiqueta de GitHub (v3.11 → 3.11.0) o de package.json
if [ -n "$VERSION" ]; then
  V="$VERSION"; while [ "$(echo "$V" | tr -cd . | wc -c)" -lt 2 ]; do V="$V.0"; done
  npm version "$V" --no-git-tag-version --allow-same-version >/dev/null
fi
if [ "$1" = "--win" ]; then npx electron-builder --win --publish never; else npx electron-builder --linux --publish never; fi
ls -lh dist/*.{AppImage,deb,exe} 2>/dev/null || true

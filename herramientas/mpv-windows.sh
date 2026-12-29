#!/bin/bash
# Pone en escritorio/mpv el mpv.exe que va dentro del instalador de Windows: siempre el mismo, y comprobado.
# Se baja de la copia guardada en este repositorio (versión «piezas» de Releases) y, si no está, de quien lo compila.
# Para cambiarlo por uno más nuevo: subirlo a «piezas», y poner aquí su nombre y su SHA-256 (sha256sum archivo.7z).
set -euo pipefail
NOMBRE=mpv-x86_64-20261210-git-afd386480c.7z
SHA=f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a
cd "$(dirname "$0")/.."
for DE in "ivannrd12/tv-series-peliculas/releases/download/piezas" "shinchiro/mpv-winbuild-cmake/releases/download/20261210"; do
  curl -fsSL --retry 3 -o mpv.7z "https://github.com/$DE/$NOMBRE" || { echo "No se puede bajar de $DE"; continue; }
  if [ "$(sha256sum mpv.7z | cut -d' ' -f1)" = "$SHA" ]; then
    mkdir -p escritorio/mpv && 7z e -y mpv.7z -oescritorio/mpv mpv.exe > /dev/null && rm mpv.7z
    echo "mpv: $NOMBRE (comprobado)"; exit 0
  fi
  echo "::warning::El mpv de $DE no es el esperado: no se usa"
done
echo "::error::No hay manera de conseguir $NOMBRE"; exit 1

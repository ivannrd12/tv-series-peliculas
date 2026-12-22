#!/bin/bash
# Prepara la web para meterla en una app: crea js/nucleo/claves.js con la clave de TMDB.
#   TMDB_CLAVE=xxxx herramientas/preparar-web.sh
# Sin TMDB_CLAVE la app funciona igual, pero las carátulas de TMDB y «Dónde ver» piden una clave en Ajustes.
set -e
cd "$(dirname "$0")/.."
cat > web/js/nucleo/claves.js <<FIN
// Generado por herramientas/preparar-web.sh: no editar ni subir a GitHub.
window.CLAVES_TVSP = { tmdb: "${TMDB_CLAVE:-}" };
FIN
echo "web lista (clave de TMDB: $([ -n "$TMDB_CLAVE" ] && echo sí || echo no))"

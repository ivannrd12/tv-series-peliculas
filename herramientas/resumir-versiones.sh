#!/bin/bash
# Deja con su resumen corto las versiones ya publicadas que aún llevan todas las novedades en su texto. Lo pasa GitHub al publicar una versión.
# Con «probar» detrás solo dice lo que haría.
set -euo pipefail
cd "$(dirname "$0")/.."; R="repos/${GITHUB_REPOSITORY:-ivannrd12/tv-series-peliculas}"; T=$(mktemp -d)
gh api "$R/releases?per_page=100" > "$T/todas.json"
for id in $(jq -r '.[] | select(.tag_name | test("^v[0-9]")) | select(.body // "" | startswith("# Novedades")) | .id' "$T/todas.json"); do
  v=$(jq -r ".[] | select(.id == $id) | .tag_name" "$T/todas.json"); mapfile -t archivos < <(jq -r ".[] | select(.id == $id) | .assets[].name" "$T/todas.json")
  python3 herramientas/notas.py "$v" "${archivos[@]}" > "$T/nota.md" || { echo "::warning::$v se queda como estaba"; continue; }
  if [ "${1:-}" = probar ]; then echo "$v: quedaría en $(wc -l < "$T/nota.md") líneas"; continue; fi
  jq -Rs '{body: .}' "$T/nota.md" | gh api -X PATCH "$R/releases/$id" --input - > /dev/null && echo "$v: resumida"
done

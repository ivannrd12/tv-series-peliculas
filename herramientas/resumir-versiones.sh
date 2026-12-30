#!/bin/bash
# Deja con su resumen corto las versiones ya publicadas que aún llevan todas las novedades en su texto. Lo pasa GitHub al publicar una versión.
# Con «probar» delante solo dice lo que haría.
set -euo pipefail
cd "$(dirname "$0")/.."
for t in $(gh release list --limit 100 --json tagName --jq '.[].tagName | select(test("^v[0-9]"))'); do
  gh release view "$t" --json body --jq '.body' | head -c 11 | grep -q '^# Novedades' || continue
  mapfile -t archivos < <(gh release view "$t" --json assets --jq '.assets[].name')
  python3 herramientas/notas.py "$t" "${archivos[@]}" > /tmp/nota.md || { echo "::warning::$t se queda como estaba"; continue; }
  if [ "${1:-}" = probar ]; then echo "$t: $(wc -l < /tmp/nota.md) líneas"; else gh release edit "$t" --notes-file /tmp/nota.md > /dev/null && echo "$t: resumida"; fi
done

#!/usr/bin/env bash
# ¿Se usa algún nombre que no existe? Un nombre mal escrito, o de otra función, no se nota hasta que alguien
# entra justo en esa pantalla con esos datos. Aquí se mira todo el código de una vez, sin abrir la app.
#   herramientas/revisar-nombres.sh        (necesita Node; se baja ESLint en una carpeta temporal)
set -euo pipefail
cd "$(dirname "$0")/.."
T="${RUNNER_TEMP:-/tmp}/revisar-nombres"
mkdir -p "$T/escritorio"
[ -d "$T/node_modules/eslint" ] || npm install --silent --no-audit --no-fund --prefix "$T" eslint@9 globals@16

cat > "$T/eslint.config.mjs" <<'FIN'
import globals from "globals";
const regla = { "no-undef": "error" };
export default [
  // La interfaz son scripts sueltos que comparten nombres: se miran todos juntos. (Los de aquí los pone la app o se cargan al hacer falta.)
  { files: ["web.js"], languageOptions: { ecmaVersion: 2023, sourceType: "script",
      globals: { ...globals.browser, Nativo: "readonly", Hls: "readonly", qrcode: "readonly", alPulsarAviso: "readonly" } }, rules: regla },
  { files: ["escritorio/**/*.js"], languageOptions: { ecmaVersion: 2023, sourceType: "commonjs", globals: { ...globals.node, ...globals.browser } }, rules: regla },
];
FIN

# En el mismo orden que index.html, con el nombre de cada archivo para saber dónde está el fallo
: > "$T/web.js"
while read -r f; do printf '// === %s\n' "$f" >> "$T/web.js"; cat "web/$f" >> "$T/web.js"; echo >> "$T/web.js"; done \
  < <(grep -o 'src="js/[^"?]*' web/index.html | sed 's/src="//' | grep -v nucleo/claves.js)
cp escritorio/*.js "$T/escritorio/"
cp -r escritorio/nativo "$T/escritorio/"

if (cd "$T" && node_modules/.bin/eslint --no-config-lookup -c eslint.config.mjs web.js escritorio > salida.txt 2>&1); then echo "✓ no se usa ningún nombre que no exista"
else
  # De la línea del archivo juntado, a su archivo
  grep -E '^ +[0-9]+:' "$T/salida.txt" | while read -r sitio _ resto; do
    l="${sitio%%:*}"; echo "✗ $(head -n "$l" "$T/web.js" | grep '^// === ' | tail -1 | cut -c8-): $resto"; done
  [ -s "$T/salida.txt" ] && grep -vE '^ +[0-9]+:' "$T/salida.txt" | head -20
  exit 1
fi

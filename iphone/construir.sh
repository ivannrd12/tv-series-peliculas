#!/bin/bash
# Compila la app de iPhone. Hace falta un Mac con Xcode y XcodeGen (brew install xcodegen).
#   iphone/construir.sh            el .ipa para instalar, sin firmar (lo firma AltStore con la cuenta de cada uno): iphone/salida/
#   iphone/construir.sh simulador  la app de pruebas para el simulador
# La versión: TVSP_VERSION=3.27
set -e
cd "$(dirname "$0")"
# Si junto a NSAllowsArbitraryLoads hay otra clave, iOS no le hace caso y prohíbe todo el http de fuera (así fallaron todas las películas en la 3.25)
if [ "$(grep -c 'NSAppTransportSecurity: { NSAllowsArbitraryLoads: true }$' project.yml)" != 1 ]; then echo "NSAppTransportSecurity: solo puede llevar NSAllowsArbitraryLoads" >&2; exit 1; fi
../herramientas/preparar-web.sh
./librerias.sh
xcodegen generate --quiet
OPC=(-project Telon.xcodeproj -scheme Telon -derivedDataPath construido -quiet)
[ -n "$TVSP_VERSION" ] && OPC+=("MARKETING_VERSION=$TVSP_VERSION" "CURRENT_PROJECT_VERSION=$TVSP_VERSION")
if [ "$1" = simulador ]; then
  xcodebuild "${OPC[@]}" -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGN_IDENTITY=- build
  echo "$PWD/construido/Build/Products/Debug-iphonesimulator/Telon.app"; exit 0
fi
xcodebuild "${OPC[@]}" -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
[ -d salida ] && rm -r salida
mkdir -p salida/Payload
cp -R construido/Build/Products/Release-iphoneos/Telon.app salida/Payload/
(cd salida && zip -qry "TVSP-${TVSP_VERSION:-dev}-iphone.ipa" Payload && rm -r Payload)
ls -lh salida

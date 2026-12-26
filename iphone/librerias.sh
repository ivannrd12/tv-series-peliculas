#!/bin/bash
# Baja el motor de VLC para iOS (MobileVLCKit, de VideoLAN, licencia LGPL 2.1) a iphone/Librerias.
# La dirección la da la ficha oficial de CocoaPods y se comprueba su huella.
set -e
cd "$(dirname "$0")"
VERSION=3.7.5
HUELLA=a76f7a6cfcde4209b56f943e6e18400659d8a7a93ff482f8b1d059468d11e6be      # al cambiar de versión, la que diga este guion
[ -d Librerias/MobileVLCKit.xcframework ] && [ "$(cat Librerias/version 2>/dev/null)" = "$VERSION" ] && exit 0
H=$(printf MobileVLCKit | md5 2>/dev/null || printf MobileVLCKit | md5sum | cut -d' ' -f1)
FICHA=$(curl -fsSL "https://cdn.cocoapods.org/Specs/${H:0:1}/${H:1:1}/${H:2:1}/MobileVLCKit/$VERSION/MobileVLCKit.podspec.json")
URL=$(FICHA="$FICHA" python3 -c 'import json,os; print(json.loads(os.environ["FICHA"])["source"]["http"])')
echo "MobileVLCKit $VERSION: $URL"
T=$(mktemp -d); trap 'rm -r "$T"' EXIT
curl -fsSL -o "$T/vlc" "$URL"
MIA=$(shasum -a 256 "$T/vlc" | cut -d' ' -f1); echo "huella: $MIA"
[ "$MIA" = "$HUELLA" ] || { echo "✗ El motor de VLC descargado no es el que se probó"; exit 1; }
mkdir -p "$T/x" Librerias
case "$URL" in *.zip) unzip -q "$T/vlc" -d "$T/x";; *) tar xf "$T/vlc" -C "$T/x";; esac
X=$(find "$T/x" -name MobileVLCKit.xcframework -type d | head -1)
[ -d Librerias/MobileVLCKit.xcframework ] && rm -r Librerias/MobileVLCKit.xcframework
mv "$X" Librerias/
echo "$VERSION" > Librerias/version

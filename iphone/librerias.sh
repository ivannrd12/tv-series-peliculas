#!/bin/bash
# Baja el motor de VLC para iOS (MobileVLCKit, de VideoLAN, licencia LGPL 2.1) a iphone/Librerias.
# La dirección la da la ficha oficial de CocoaPods y se comprueba su huella.
set -e
cd "$(dirname "$0")"
VERSION=3.7.5
[ -d Librerias/MobileVLCKit.xcframework ] && [ "$(cat Librerias/version 2>/dev/null)" = "$VERSION" ] && exit 0
H=$(printf MobileVLCKit | md5 2>/dev/null || printf MobileVLCKit | md5sum | cut -d' ' -f1)
FICHA=$(curl -fsSL "https://cdn.cocoapods.org/Specs/${H:0:1}/${H:1:1}/${H:2:1}/MobileVLCKit/$VERSION/MobileVLCKit.podspec.json")
read -r URL SHA <<< "$(FICHA="$FICHA" python3 -c 'import json,os; s=json.loads(os.environ["FICHA"])["source"]; print(s["http"], s.get("sha256") or s.get("sha1") or "-")')"
echo "MobileVLCKit $VERSION: $URL"
T=$(mktemp -d); trap 'rm -r "$T"' EXIT
curl -fsSL -o "$T/vlc" "$URL"
MIA=$(shasum -a 256 "$T/vlc" | cut -d' ' -f1); echo "huella: $MIA"
[ "$SHA" = "-" ] || [ "$SHA" = "$MIA" ] || { echo "✗ La huella del motor de VLC no es la que dice su ficha"; exit 1; }
mkdir -p "$T/x" Librerias
case "$URL" in *.zip) unzip -q "$T/vlc" -d "$T/x";; *) tar xf "$T/vlc" -C "$T/x";; esac
X=$(find "$T/x" -name MobileVLCKit.xcframework -type d | head -1)
[ -d Librerias/MobileVLCKit.xcframework ] && rm -r Librerias/MobileVLCKit.xcframework
mv "$X" Librerias/
echo "$VERSION" > Librerias/version

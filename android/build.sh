#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${SIGNING_DIR:?set SIGNING_DIR to a private directory with game.p12 and pass}"
: "${JAVA_HOME:?JDK 17 required}"
: "${ANDROID_HOME:?Android SDK with platform 35 and build tools 34.0.0 required}"
export PATH="$JAVA_HOME/bin:$PATH"
tools="$ANDROID_HOME/build-tools/34.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
aapt="${AAPT2:-$tools/aapt2}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
out="$(pwd)/../submissions/Sulgame-1.5.apk"
mkdir -p ../submissions "$tmp/classes"
"$aapt" compile --dir res -o "$tmp/res.zip"
"$aapt" link -I "$jar" --manifest AndroidManifest.xml -o "$tmp/game.apk" "$tmp/res.zip"
javac -encoding UTF-8 --release 8 -cp "$jar" -d "$tmp/classes" Game.java
"$tools/d8" --min-api 28 --lib "$jar" --output "$tmp" "$tmp"/classes/uk/ai_ve/sulgame/*.class
(cd "$tmp" && zip -q game.apk classes.dex)
align=("$tools/zipalign")
if [[ -n "${ANDROID_QEMU:-}" ]]; then
    align=("$ANDROID_QEMU" -L "$ANDROID_X86ROOT" "$tools/zipalign")
fi
"${align[@]}" -f 4 "$tmp/game.apk" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$SIGNING_DIR/game.p12" --ks-pass "file:$SIGNING_DIR/pass" --v4-signing-enabled false --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose "$tmp/signed.apk"
"${align[@]}" -c 4 "$tmp/signed.apk"
"$aapt" dump badging "$tmp/signed.apk" | grep -E "^(package:|sdkVersion|targetSdk|uses-permission|launchable-activity)"
if [[ -e "$out" ]]; then echo "File exists: $out" >&2; exit 1; fi
cp "$tmp/signed.apk" "$out"

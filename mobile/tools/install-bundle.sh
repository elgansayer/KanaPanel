#!/usr/bin/env bash
# Installs the signed release bundle on one device, split the way Google Play delivers it.
#   mobile/tools/install-bundle.sh SERIAL [AAB]
set -euo pipefail
cd "$(dirname "$0")/../.."
serial=${1:?usage: install-bundle.sh SERIAL [AAB]}
aab=${2:-android/app/build/outputs/bundle/release/app-release.aab}
sdk=${ANDROID_HOME:-$HOME/.local/opt/android-sdk}
jar=${BUNDLETOOL_JAR:-$HOME/.local/opt/bundletool/bundletool.jar}
key=${KANAPANEL_UPLOAD_KEY:-$HOME/.config/kanapanel/upload-key.properties}
prop() { sed -n "s/^$1=//p" "$key"; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(umask 077; prop storePassword > "$tmp/store"; prop keyPassword > "$tmp/key")
device=(--device-id="$serial" --adb="$sdk/platform-tools/adb")
java -jar "$jar" build-apks --bundle="$aab" --output="$tmp/app.apks" --connected-device "${device[@]}" \
  --ks="$(prop storeFile)" --ks-key-alias="$(prop keyAlias)" \
  --ks-pass=file:"$tmp/store" --key-pass=file:"$tmp/key"
java -jar "$jar" install-apks --apks="$tmp/app.apks" "${device[@]}"
"$sdk/platform-tools/adb" -s "$serial" shell am start -n app.kanapanel.reader/.MainActivity

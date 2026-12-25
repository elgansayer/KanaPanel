#!/usr/bin/env bash
set -euo pipefail

# Install a built KanaPanel Android APK onto a connected device over adb.
#
# Usage:
#   bash scripts/install-adb.sh [path/to/app.apk] [--launch] [--serial <id>]
#   npm run android:install
#   npm run android:install -- path/to/app.apk --launch
#
# If no APK path is given, the script searches common build outputs:
#   1. android-twa/app-release-signed.apk       (Bubblewrap TWA build)
#   2. android/app/build/outputs/apk/debug/app-debug.apk     (Capacitor debug)
#   3. android/app/build/outputs/apk/release/app-release.apk (Capacitor release)

APK_PATH=""
LAUNCH=0
SERIAL="${ANDROID_SERIAL:-}"

usage() {
  sed -n '3,14p' "$0" | sed 's/^# \?//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --launch)
      LAUNCH=1
      shift
      ;;
    -s|--serial)
      if [ $# -lt 2 ]; then
        echo "Error: $1 requires a device serial." >&2
        exit 1
      fi
      SERIAL="$2"
      shift 2
      ;;
    *)
      if [ -n "${APK_PATH}" ]; then
        echo "Error: unexpected argument '$1'." >&2
        exit 1
      fi
      APK_PATH="$1"
      shift
      ;;
  esac
done

if ! command -v adb >/dev/null 2>&1; then
  echo "Error: adb is not installed or not in PATH." >&2
  echo "Install Android platform-tools and retry." >&2
  exit 1
fi

if [ -z "${APK_PATH}" ]; then
  for candidate in \
    "android-twa/app-release-signed.apk" \
    "android/app/build/outputs/apk/debug/app-debug.apk" \
    "android/app/build/outputs/apk/release/app-release.apk"; do
    if [ -f "${candidate}" ]; then
      APK_PATH="${candidate}"
      break
    fi
  done
fi

if [ -z "${APK_PATH}" ] || [ ! -f "${APK_PATH}" ]; then
  echo "Error: no APK found." >&2
  echo "" >&2
  echo "Build one first:" >&2
  echo "  - Bubblewrap TWA: npm run android:build-twa  (produces android-twa/app-release-signed.apk)" >&2
  echo "  - Or pass an explicit path: npm run android:install -- path/to/app.apk" >&2
  exit 1
fi

ADB_ARGS=()
if [ -n "${SERIAL}" ]; then
  ADB_ARGS=(-s "${SERIAL}")
fi

echo "=== KanaPanel adb installer ==="
echo "APK: ${APK_PATH}"

DEVICE_COUNT="$(adb "${ADB_ARGS[@]}" devices | awk 'NR>1 && $2=="device" {count++} END {print count+0}')"
if [ "${DEVICE_COUNT}" -eq 0 ]; then
  echo "Error: no authorized Android device detected by adb." >&2
  echo "Enable USB debugging on your phone/tablet, connect it, and run: adb devices" >&2
  exit 1
fi

echo "Installing on device..."
adb "${ADB_ARGS[@]}" install -r "${APK_PATH}"

if [ "${LAUNCH}" -eq 1 ]; then
  case "${APK_PATH}" in
    android-twa/*|*/android-twa/*)
      PKG="app.kanapanel.reader"
      ;;
    *)
      PKG="com.kanapanel.reader"
      ;;
  esac
  echo "Launching ${PKG}..."
  adb "${ADB_ARGS[@]}" shell monkey -p "${PKG}" -c android.intent.category.LAUNCHER 1 >/dev/null
fi

echo "Done."

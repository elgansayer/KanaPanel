#!/usr/bin/env bash
set -euo pipefail

# Build (when no APK path is given) and install KanaPanel onto a connected Android device over adb.
#
# Usage:
#   npm run android:install
#   npm run android:install -- [--serial <id>] [--no-launch] [path/to/app.apk]
#   bash scripts/install-adb.sh [--serial <id>] [--no-launch] [path/to/app.apk]
#
# With no APK path, runs `npm run sync:mobile` and `android/gradlew assembleDebug`,
# then installs android/app/build/outputs/apk/debug/app-debug.apk and launches it.

APK_PATH=""
LAUNCH=1
SERIAL="${ANDROID_SERIAL:-}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${REPO_ROOT}"

usage() {
  sed -n '3,12p' "$0" | sed 's/^# \?//'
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
    --no-launch)
      LAUNCH=0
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

if [ -z "${ANDROID_HOME:-}" ] && [ -d "${HOME}/.local/opt/android-sdk" ]; then
  export ANDROID_HOME="${HOME}/.local/opt/android-sdk"
  export ANDROID_SDK_ROOT="${ANDROID_HOME}"
  export PATH="${ANDROID_HOME}/platform-tools:${PATH}"
fi

if ! command -v adb >/dev/null 2>&1; then
  echo "Error: adb is not installed or not in PATH." >&2
  echo "Install Android platform-tools and retry." >&2
  exit 1
fi

ADB_ARGS=()
if [ -n "${SERIAL}" ]; then
  ADB_ARGS=(-s "${SERIAL}")
fi

DEVICE_COUNT="$(adb "${ADB_ARGS[@]}" devices | awk 'NR>1 && $2=="device" {count++} END {print count+0}')"
if [ "${DEVICE_COUNT}" -eq 0 ]; then
  echo "Error: no authorized Android device detected by adb." >&2
  echo "Enable USB debugging on your phone/tablet, connect it, and run: adb devices" >&2
  exit 1
fi

# A phone connected by cable and by Wi-Fi is listed twice. Use the cable, unless these are two phones.
if [ -z "${SERIAL}" ] && [ "${DEVICE_COUNT}" -gt 1 ]; then
  CONNECTED="$(adb devices | awk 'NR>1 && $2=="device" {print $1}')"
  PHONES="$(for d in ${CONNECTED}; do adb -s "$d" shell getprop ro.serialno </dev/null | tr -d '\r'; done | sort -u | wc -l)"
  if [ "${PHONES}" -ne 1 ]; then
    echo "Error: more than one device is connected. Choose one with --serial <id>:" >&2
    echo "${CONNECTED}" >&2
    exit 1
  fi
  SERIAL="$(echo "${CONNECTED}" | grep -v ':' | head -n 1 || true)"
  SERIAL="${SERIAL:-$(echo "${CONNECTED}" | head -n 1)}"
  ADB_ARGS=(-s "${SERIAL}")
  echo "One phone, connected more than once. Using ${SERIAL}."
fi

if [ -z "${APK_PATH}" ]; then
  echo "=== Building KanaPanel debug APK ==="
  npm run sync:mobile
  (cd android && ./gradlew assembleDebug)
  APK_PATH="android/app/build/outputs/apk/debug/app-debug.apk"
fi

if [ ! -f "${APK_PATH}" ]; then
  echo "Error: APK not found at ${APK_PATH}" >&2
  exit 1
fi

echo "=== Installing KanaPanel over adb ==="
echo "APK: ${APK_PATH}"
adb "${ADB_ARGS[@]}" install -r "${APK_PATH}"

if [ "${LAUNCH}" -eq 1 ]; then
  echo "Launching app.kanapanel.reader..."
  adb "${ADB_ARGS[@]}" shell am start -n app.kanapanel.reader/.MainActivity >/dev/null
fi

echo "Done."

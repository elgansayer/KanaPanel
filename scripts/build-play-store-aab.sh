#!/usr/bin/env bash
set -euo pipefail

# One-command KanaPanel Google Play Store Android App Bundle (.aab) builder.
# Run this on your computer (or Google Cloud Shell) after publishing KanaPanel.
# Optional: pass a custom domain as the first argument, e.g.:
#   bash scripts/build-play-store-aab.sh reader.yourdomain.com

HOST="${1:-ais-pre-qzdcmcztk52biyribsf3jj-286726243243.us-west2.run.app}"
OUT_DIR="android-twa"

echo "=== KanaPanel Google Play Store (.aab) Builder ==="
echo "Target host: https://${HOST}"
echo ""

if ! command -v npx >/dev/null 2>&1; then
  echo "Error: Node.js / npx is required. Install Node.js 20+ and re-run."
  exit 1
fi

mkdir -p "${OUT_DIR}"

# Copy pre-configured twa-manifest.json and substitute host if overridden
node -e '
  const fs = require("fs");
  const host = process.argv[1];
  const manifest = JSON.parse(fs.readFileSync("twa-manifest.json", "utf8"));
  manifest.host = host;
  manifest.iconUrl = `https://${host}/pwa-512x512.png`;
  manifest.maskableIconUrl = `https://${host}/pwa-maskable-512x512.png`;
  manifest.webManifestUrl = `https://${host}/manifest.webmanifest`;
  manifest.signingKey = { path: "./android.keystore", alias: "kanapanel-upload" };
  manifest.shortcuts = [
    {
      name: "Manga Gallery",
      shortName: "Gallery",
      url: `https://${host}/`,
      chosenIconUrl: `https://${host}/pwa-192x192.png`,
    },
  ];
  fs.writeFileSync("android-twa/twa-manifest.json", JSON.stringify(manifest, null, 2));
' "${HOST}"

cd "${OUT_DIR}"

if [ ! -f "build.gradle" ]; then
  echo "Initializing Android TWA project from pre-filled twa-manifest.json..."
  npx --yes @bubblewrap/cli update --skipVersionUpgrade
else
  echo "Updating Android TWA project..."
  npx --yes @bubblewrap/cli update
fi

echo ""
echo "Building signed Android App Bundle (app-release-bundle.aab)..."
npx --yes @bubblewrap/cli build

echo ""
echo "=== Build Complete ==="
echo "Upload this file to Google Play Console:"
echo "  ${OUT_DIR}/app-release-bundle.aab"
echo ""
if [ -f "android.keystore" ] && command -v keytool >/dev/null 2>&1; then
  echo "Your Upload Key SHA-256 fingerprint (also add your Google Play App Signing SHA-256 from Play Console):"
  keytool -list -v -keystore android.keystore -alias kanapanel-upload 2>/dev/null | grep -i "SHA256:" || true
fi
echo ""
echo "Next step: Set ANDROID_TWA_PACKAGE_NAME=app.kanapanel.reader and"
echo "ANDROID_TWA_SHA256_CERT_FINGERPRINTS=<Play-App-Signing-SHA256> in AI Studio Secrets and re-publish."

#!/usr/bin/env bash
# Build a standalone Release app and install it on a USB-connected iPhone.
#
# Works with a free Apple ID (re-run every 7 days). Calls xcodebuild + devicectl
# directly, because `expo run:ios --device` fails on Macs without the iOS
# Simulator installed ("Can't determine id of Simulator app").
#
# Usage: npm run ios:release            (first connected iPhone, auto team)
#        DEVICE_ID=<udid> TEAM_ID=<id> npm run ios:release
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# 1. Native project (ios/ is generated, not committed)
if [ ! -d ios ]; then
  echo "▶ Generating native iOS project (expo prebuild)…"
  # prebuild rewrites the ios/android npm scripts; keep ours.
  cp package.json /tmp/photomanager-package.json.bak
  CI=1 npx expo prebuild --platform ios
  cp /tmp/photomanager-package.json.bak package.json
fi

# 2. Signing team: from the "Apple Development" certificate Xcode created
if [ -z "${TEAM_ID:-}" ]; then
  TEAM_ID="$(security find-certificate -c "Apple Development" -p 2>/dev/null \
    | openssl x509 -noout -subject 2>/dev/null \
    | sed -n 's/.*OU *= *\([A-Z0-9]\{10\}\).*/\1/p' | head -1)"
fi
if [ -z "$TEAM_ID" ]; then
  echo "✗ No 'Apple Development' certificate found."
  echo "  Xcode → Settings → Accounts → your Apple ID → Manage Certificates… → + → Apple Development"
  exit 1
fi

# 3. Device: first reachable physical iPhone
if [ -z "${DEVICE_ID:-}" ]; then
  DEVICE_ID="$(xcrun devicectl list devices 2>/dev/null \
    | grep -E 'physical' | grep -E 'connected|available' | grep -v unavailable | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1 || true)"
fi
if [ -z "$DEVICE_ID" ]; then
  echo "✗ No connected iPhone found. Plug it in via USB, unlock it and tap Trust."
  exit 1
fi

echo "▶ Team $TEAM_ID · device $DEVICE_ID"
echo "▶ Building Release (first build ~10–15 min, later builds faster)…"
xcodebuild \
  -workspace ios/PhotoManager.xcworkspace \
  -scheme PhotoManager \
  -configuration Release \
  -destination "id=$DEVICE_ID" \
  -derivedDataPath ios/build \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Automatic \
  -quiet

echo "▶ Installing on iPhone…"
xcrun devicectl device install app --device "$DEVICE_ID" \
  ios/build/Build/Products/Release-iphoneos/PhotoManager.app

echo "✓ Installed. First time only: iPhone Settings → General → VPN & Device Management → Trust."

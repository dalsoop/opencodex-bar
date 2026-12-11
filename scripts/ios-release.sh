#!/bin/bash
# Builds the signed iOS release (.ipa) for App Store Connect / TestFlight with an App Store Connect
# API key from the environment, leaving no key on disk. Xcode signs automatically with that key
# (it registers the bundle id and creates the certificate and profile when they are missing).
# Expects APPLE_API_KEY (key id), APPLE_API_ISSUER (issuer id), APPLE_API_KEY_P8 (the .p8 text)
# and APPLE_DEVELOPMENT_TEAM (team id), for example from a secrets manager:
#   <secrets-cli> run -- scripts/ios-release.sh
# Pass --upload to also send the build to App Store Connect (the app record must already exist).
set -euo pipefail
: "${APPLE_API_KEY:?}" "${APPLE_API_ISSUER:?}" "${APPLE_API_KEY_P8:?}" "${APPLE_DEVELOPMENT_TEAM:?}"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
(umask 077; printf '%s\n' "$APPLE_API_KEY_P8" > "$dir/AuthKey_${APPLE_API_KEY}.p8")
export APPLE_API_KEY_PATH="$dir/AuthKey_${APPLE_API_KEY}.p8"
unset APPLE_API_KEY_P8
cd "$(dirname "$0")/.."
# Xcode's export copies with the system rsync; a newer rsync earlier in PATH makes it fail with "Copy failed".
export PATH="/usr/bin:$PATH"
npm run build:ui
npx tauri ios build --export-method app-store-connect --config '{"build":{"beforeBuildCommand":""}}'
ipa=$(ls -t src-tauri/gen/apple/build/arm64/*.ipa | head -1)
echo "ipa: $ipa"
if [ "${1:-}" = "--upload" ]; then
  xcrun altool --upload-app --type ios --file "$ipa" --apiKey "$APPLE_API_KEY" --apiIssuer "$APPLE_API_ISSUER" \
    --p8-file-path "$APPLE_API_KEY_PATH"
fi

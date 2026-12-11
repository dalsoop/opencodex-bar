#!/bin/bash
# Builds the signed Android release APK from signing values in the environment, leaving no key on disk.
# Expects OPENCODEX_BAR_KEYSTORE_JKS_B64 (the keystore file as base64), OPENCODEX_BAR_KEY_ALIAS,
# OPENCODEX_BAR_STORE_PASSWORD and OPENCODEX_BAR_KEY_PASSWORD, for example from a secrets manager:
#   <secrets-cli> run -- scripts/android-release.sh
# ANDROID_HOME, NDK_HOME and JAVA_HOME must point at the Android SDK, NDK and a JDK.
set -euo pipefail
: "${OPENCODEX_BAR_KEYSTORE_JKS_B64:?}" "${OPENCODEX_BAR_KEY_ALIAS:?}" "${OPENCODEX_BAR_STORE_PASSWORD:?}" "${OPENCODEX_BAR_KEY_PASSWORD:?}"
: "${ANDROID_HOME:?}" "${NDK_HOME:?}" "${JAVA_HOME:?}"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
(umask 077; printf %s "$OPENCODEX_BAR_KEYSTORE_JKS_B64" | base64 -d > "$dir/release.jks")
export OPENCODEX_BAR_KEYSTORE_FILE="$dir/release.jks"
cd "$(dirname "$0")/.."
npm run build:ui
npx tauri android build --apk --target aarch64 --config '{"build":{"beforeBuildCommand":""}}'

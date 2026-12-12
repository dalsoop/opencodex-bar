# Building from source

Requires [Rust](https://rustup.rs) and Node.js. The app is built with [Tauri](https://tauri.app).

```bash
git clone https://github.com/dalsoop/opencodex-bar.git
cd opencodex-bar
npm install

npx tauri build --bundles app,dmg   # macOS
npx tauri build                     # Windows (.msi, .exe) and Linux (.deb, .AppImage)
```

On Linux, install the build dependencies first:

```bash
sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Translations are in `ui/public/locales/*.json`. Icon sources are in `docs/icon/`.

## Android

Needs the Android SDK and NDK (`ANDROID_HOME`, `NDK_HOME`) and a JDK (`JAVA_HOME`).

```bash
npx tauri android build --apk --target aarch64
```

Without signing values the release APK is left unsigned. To sign it, either:

- set `OPENCODEX_BAR_KEYSTORE_FILE`, `OPENCODEX_BAR_KEY_ALIAS`, `OPENCODEX_BAR_STORE_PASSWORD` and `OPENCODEX_BAR_KEY_PASSWORD` in the environment, or
- put `storeFile`, `keyAlias` and `password` in `src-tauri/gen/android/keystore.properties` (git-ignored).

`scripts/android-release.sh` does the first from a base64 keystore in `OPENCODEX_BAR_KEYSTORE_JKS_B64` and removes the decoded file when it exits.

## iOS

Needs Xcode with the iOS platform installed and an Apple developer team.

```bash
npx tauri ios build
```

For a signed build for App Store Connect or TestFlight, `scripts/ios-release.sh` takes an App Store Connect API key from the environment (`APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8`, `APPLE_DEVELOPMENT_TEAM`) and lets Xcode sign automatically. Add `--upload` to send the build. Register the bundle id in your developer account and create the app record in App Store Connect first; Apple does not allow either from Xcode's automatic signing.

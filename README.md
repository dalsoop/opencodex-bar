<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="OpenCodex Bar app icon" width="48" /><br />
  OpenCodex Bar
</h1>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/github/v/release/dalsoop/opencodex-bar?label=release&color=007aff" alt="Latest release" /></a>
  <a href="https://github.com/dalsoop/opencodex-bar/releases"><img src="https://img.shields.io/github/downloads/dalsoop/opencodex-bar/total?color=34c759" alt="Total downloads" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android%20%C2%B7%20iOS-8e8e93" alt="Platforms: macOS, Windows, Linux, Android, iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dalsoop/opencodex-bar?color=8e8e93" alt="MIT License" /></a>
</p>

<h3 align="center">Every AI account's remaining quota in your menu bar. Switch accounts in one click.</h3>

<p align="center">
  For people who run several AI subscriptions behind an <a href="#-what-you-need">OpenCodex Hub</a>.<br />
  No browser tab to open, no dashboard to dig through: look up, click once.
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20Release-007aff?style=for-the-badge" alt="Download the latest release" height="44" /></a>
</p>

<p align="center"><sub>macOS (Apple Silicon) · Windows · Linux · Android · iOS (TestFlight) &nbsp;|&nbsp; English · 한국어</sub></p>

<p align="center">
  <picture><source srcset='docs/screenshots/hero-demo.webp' type='image/webp'><img src='docs/screenshots/popover-main.png' alt='OpenCodex Bar menu bar click to open popover and one-click account switch demo' width='760' /></picture>
</p>

## ✨ Features

<table>
  <tr>
    <td width="42%" valign="top">
      <h3>📊 Menu Bar HUD &amp; One-Click Switch</h3>
      <p>The menu bar shows how many accounts are usable and how much quota the active one has left.</p>
      <p>Open the panel to see every account's plan, remaining quota, and reset time, then click any other account to make it the active one. Accounts whose Hub reports reset tickets (Codex) also show how many are left.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-main.png" alt="OpenCodex Bar panel listing accounts with remaining quota per provider" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>🤖 AI Agent or Manual Setup in 3 Steps</h3>
      <p>Copy one prompt into Claude Code, Codex, or another AI agent and it connects the app to your Hub for you.</p>
      <p>Prefer to do it yourself? Type in the Hub URL and Read Key and you are done.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/onboarding.png" alt="OpenCodex Bar setup window with AI Agent and Manual setup tabs" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>📌 Pin Only What You Use &amp; Settings</h3>
      <p>Star the providers you want in the menu bar; the rest stay out of the way.</p>
      <p>Refresh interval, language (English or Korean), and Hub connection all live in one small Settings panel.</p>
    </td>
    <td width="58%">
      <img src="docs/screenshots/popover-settings.png" alt="OpenCodex Bar settings panel with pinned providers" />
    </td>
  </tr>
  <tr>
    <td width="42%" valign="top">
      <h3>📱 On Your Phone Too</h3>
      <p>The same accounts, quota bars and one-tap switch, full screen on Android and iPhone.</p>
      <p>The phone talks to your Hub directly, so the Hub must be reachable from it.</p>
    </td>
    <td width="58%" align="center">
      <img src="docs/store/iphone-1-accounts.png" alt="OpenCodex Bar on a phone, listing accounts with remaining quota" width="46%" />
      <img src="docs/store/iphone-2-switch.png" alt="OpenCodex Bar on a phone, switching the active account" width="46%" />
    </td>
  </tr>
</table>

Works with Antigravity, Grok, Claude, Codex, Cursor, local LLMs, and any other provider your Hub reports. Exhausted or paused accounts are dimmed so the usable ones stand out.

## 🔌 What You Need

- A running **OpenCodex Hub**, with its address (for example `http://127.0.0.1:10100`) and its **Read Key**.

OpenCodex Bar is only a viewer and switcher for a Hub you already have. It does not include a Hub and does not sign in to any AI service itself.

## 📥 Install

Download the file for your system from the [latest release](https://github.com/dalsoop/opencodex-bar/releases/latest), then open it and install as usual.

| System | File |
| --- | --- |
| 🍎 macOS (Apple Silicon) | `OpenCodex-Bar_<version>_aarch64.dmg` |
| 🪟 Windows | `OpenCodex-Bar_<version>_x64-setup.exe` (or the `.msi`) |
| 🐧 Linux (Debian / Ubuntu) | `OpenCodex-Bar_<version>_amd64.deb` |
| 🤖 Android (arm64) | `OpenCodex-Bar_<version>_arm64.apk` |

> **macOS: one extra step.** The app is not signed by Apple, so macOS refuses to open it at first. After dragging it into Applications, run this once in Terminal, then open the app:
>
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

On Windows, SmartScreen may show a warning for the same reason; choose **More info → Run anyway**.

On Android, allow installing from your browser or file manager when asked. The phone app has no menu bar: it opens straight to the same provider and account view. Enter your Hub address and Read Key under **⚙ Settings**; the Hub must be reachable from the phone, so `127.0.0.1` will not work there. iOS has no download yet and builds from source (see below).

## 🚀 First Run

The first time you open the app, a three-step setup window appears.

1. **Agree and start.** Read the notice, tick the consent checkbox, and click **Get Started**.
2. **Connect to your Hub.** Pick one of two ways:
   - 🤖 **AI Agent Setup**: click **Copy Prompt**, paste it into Claude Code, Codex, or another AI agent, and wait. The agent finds your Hub address and Read Key and configures the app; the setup window notices by itself and moves on. Click **Check Now** if you do not want to wait.
   - ⌨️ **Manual Setup**: enter the **Hub URL** and **Read Key** (the **Local** button fills in the default local address), then click **Connect & Next**. If your Hub is behind Cloudflare Access, open **Cloudflare Access (optional)** and add the Client ID and Secret.
3. **Choose what the menu bar shows.** Tick the providers you want pinned and click **Start**.

That is all. The icon is now in your menu bar (the system tray on Windows and Linux). Your key is stored only on your computer. To run the setup again, open **⚙ Settings → Setup Wizard**.

## 🖱 Everyday Use

- **Check quota**: glance at the menu bar, or click the icon for the full list.
- **Switch accounts**: hover an inactive account (an arrow appears) and click it. Your Hub starts using that account.
- **Pin or hide a provider**: click the star (`★` / `☆`) next to its name.
- **Refresh now**: click `↻` at the top of the panel.

## ⚠️ Disclaimer / 주의사항

> [!WARNING]
> **This is an unofficial tool that works through a proxy. You use it entirely at your own risk.**
>
> - Routing AI accounts through a proxy or switching between multiple accounts may violate the providers' Terms of Service. **Any account restriction, suspension, ban, charge, or data loss is solely your responsibility.**
> - The software is provided **"AS IS"** under the [MIT License](LICENSE), with no warranty and no liability on the author's part.
> - This project is independent. It is not affiliated with or endorsed by OpenCodex, Anthropic, OpenAI, Google, xAI, or Cursor.
>
> **공식적이지 않은 프록시 방식의 도구이며, 사용에 따른 책임은 전적으로 사용자 본인에게 있습니다.**
>
> - 프록시를 통한 AI 계정 사용과 다계정 전환은 각 서비스의 이용약관 위반이 될 수 있습니다. **계정 제한·정지·영구 차단, 과금, 데이터 손실 등 모든 결과는 사용자 본인의 책임입니다.**
> - 본 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 **"있는 그대로(AS-IS)"** 제공되며, 제작자는 어떠한 보증도 책임도 지지 않습니다.
> - 본 프로젝트는 OpenCodex, Anthropic, OpenAI, Google, xAI, Cursor와 무관한 독립 프로젝트입니다.

---

## 🛠 For Developers

<details>
<summary><b>Command-line interface</b></summary>

The app binary is also a CLI. Run with no arguments it opens the app; run with a command it prints JSON and exits. Scripts and AI agents should use it rather than editing `config.json` directly.

```bash
# macOS path shown. Linux: `opencodex-bar`, Windows: `opencodex-bar.exe`
BIN="/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar"

"$BIN" capabilities --json     # list commands, flags, and exit codes
"$BIN" setup --hub "https://opencodex.example.com" --read-key "your-hub-read-key" --json
"$BIN" status --json           # current settings (secrets hidden) and quota summary
"$BIN" doctor --json           # diagnostics
"$BIN" switch --provider anthropic --suffix a1b2 --json
```

| Command | What it does |
| --- | --- |
| `capabilities` | Describes the CLI: commands, flags, exit codes. |
| `setup` | Sets the Hub address and credentials, tests the connection, and saves only if the test passes. |
| `status` | Shows the saved settings and, per provider, total and usable accounts and the active account's remaining quota. |
| `switch` | Makes the account whose ID ends in `--suffix` (4+ characters) the active one for `--provider`. |
| `doctor` | Checks the config file, credentials, and Hub connection, with a suggested fix for each problem. |

`setup` options: `--hub <URL>`, `--read-key <KEY>`, `--cf-id <ID>`, `--cf-secret <SECRET>`, `--sops-file <PATH>`, `--sops-key-file <PATH>`, `--pinned <p1,p2,...>`, `--lang <auto|en|ko>`, `--interval <seconds, 15 or more>`, `--dry-run` (test without saving), `--no-test` (save without testing).

Exit codes: `0` success, `1` failure, `64` wrong usage. Secrets are never printed.

Settings are saved to `opencodex-bar/config.json` in your user config directory, readable only by you. Instead of storing a Read Key there, you can keep it in a SOPS-encrypted file: save the two paths with `setup --sops-file <PATH> --sops-key-file <PATH>`. The environment variables `OPENCODEX_BAR_SOPS_FILE` and `OPENCODEX_BAR_SOPS_KEY_FILE` still work and win over the saved paths, but an app started from Finder or at login does not see your shell environment.

</details>

<details>
<summary><b>Hub API</b></summary>

OpenCodex Bar uses two endpoints on your Hub (or on a proxy in front of it). Both take the Read Key in the `x-opencodex-hub-accounts-key` header.

- `GET /v1/hub-accounts` → `{ "schemaVersion": 1, "providers": { ... } }`
- `POST /v1/hub-accounts/switch` with body `{ "provider": "...", "idSuffix": "...." }`

</details>

<details>
<summary><b>Build from source</b></summary>

Requires [Rust](https://rustup.rs) and Node.js (or Bun). The app is built with [Tauri](https://tauri.app).

```bash
git clone https://github.com/dalsoop/opencodex-bar.git
cd opencodex-bar
npm install

# macOS (.app / .dmg)
npx tauri build --bundles app,dmg

# Windows (.msi / .exe) and Linux (.deb / .AppImage)
npx tauri build
```

Phones (needs the Android SDK + NDK, or Xcode with an Apple development team):

```bash
npx tauri android build --apk --target aarch64
npx tauri ios build
```

For a signed iOS build for App Store Connect / TestFlight, `scripts/ios-release.sh` takes an App Store Connect API key from the environment (`APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8`, `APPLE_DEVELOPMENT_TEAM`) and lets Xcode sign automatically; add `--upload` to send the build. The bundle id must be registered in your developer account first.

To sign the Android release build, set `OPENCODEX_BAR_KEYSTORE_FILE`, `OPENCODEX_BAR_KEY_ALIAS`, `OPENCODEX_BAR_STORE_PASSWORD` and `OPENCODEX_BAR_KEY_PASSWORD` in the environment, or put `storeFile`, `keyAlias` and `password` in `src-tauri/gen/android/keystore.properties` (git-ignored). With neither, the APK is left unsigned. `scripts/android-release.sh` does the first form from a base64 keystore in `OPENCODEX_BAR_KEYSTORE_JKS_B64` and removes the decoded file when it exits.

On Linux, install the build dependencies first:

```bash
sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Translations live in `ui/public/locales/*.json`.

</details>

## 📄 License

[MIT](LICENSE)

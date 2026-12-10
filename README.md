# OpenCodex Bar

**See how much quota each of your AI accounts has left, and switch the active one, from the menu bar.**

OpenCodex Bar is a small menu-bar app for people who run several AI subscriptions behind an [OpenCodex Hub](#what-you-need). Instead of opening a browser tab to check what is left or to change accounts, you look at the menu bar and click once.

<p align="center">
  <img src="docs/screenshots/popover-main.png" alt="OpenCodex Bar popover showing accounts and remaining quota per provider" width="46%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/popover-settings.png" alt="OpenCodex Bar settings" width="46%" />
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><b>Download the latest release</b></a>
  &nbsp;·&nbsp; macOS · Windows · Linux
</p>

## What it does

- **Shows what is left, at a glance.** The menu-bar icon shows, per provider, how many accounts are still usable and how much of the active account's quota remains.
- **Lists everything in one panel.** Click the icon to see every account with its plan, remaining quota, and time until reset. Supported providers: Antigravity, Grok, Claude, Codex, Cursor, Local LLM.
- **Switches accounts in one click.** Click an inactive account (`○`) and your Hub starts using it.
- **Shows only what you care about.** Star (`★`) the providers you want in the menu bar. Exhausted or paused accounts are dimmed.
- **English and Korean.** Follows your system language; you can change it in Settings.

## What you need

- A running **OpenCodex Hub**, with its address (for example `http://127.0.0.1:10100`) and its **Read Key**.

OpenCodex Bar is only a viewer and switcher for a Hub you already have. It does not include a Hub and does not sign in to any AI service itself.

## Install

Download the file for your system from the [latest release](https://github.com/dalsoop/opencodex-bar/releases/latest):

| System | File |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<version>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<version>_x64-setup.exe` (or the `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<version>_amd64.deb` |

Then open it and install as usual.

> **macOS: one extra step.** The app is not signed by Apple, so macOS refuses to open it at first. After dragging it into Applications, run this once in Terminal, then open the app:
>
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

On Windows, SmartScreen may show a warning for the same reason; choose **More info → Run anyway**.

## First run

The first time you open the app, a three-step setup window appears.

<p align="center">
  <img src="docs/screenshots/onboarding.png" alt="OpenCodex Bar setup wizard: AI Agent / Manual Hub connection and Menu Bar HUD provider selection" width="96%" />
</p>

**1. Agree and start.** Read the notice, tick the consent checkbox, and click **Get Started**.

**2. Connect to your Hub.** Pick one of two ways:

- **AI Agent Setup** — let your coding agent do it. Click **Copy Prompt**, paste it into Claude Code, Codex, or another AI agent, and wait. The agent finds your Hub address and Read Key and configures the app; the setup window notices by itself and moves on. Click **Check Now** if you do not want to wait.
- **Manual Setup** — type it in yourself. Enter the **Hub URL** and **Read Key** (the **Local** button fills in the default local address), then click **Connect & Next**. If your Hub is behind Cloudflare Access, open **Cloudflare Access (optional)** and add the Client ID and Secret.

**3. Choose what the menu bar shows.** Tick the providers you want pinned and click **Start**.

That is all. The icon is now in your menu bar (the system tray on Windows and Linux). Your key is stored only on your computer. To run the setup again, open **⚙ Settings → Setup Wizard**.

## Disclaimer / 주의사항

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

## For developers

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

`setup` options: `--hub <URL>`, `--read-key <KEY>`, `--cf-id <ID>`, `--cf-secret <SECRET>`, `--pinned <p1,p2,...>`, `--lang <auto|en|ko>`, `--interval <seconds, 15 or more>`, `--dry-run` (test without saving), `--no-test` (save without testing).

Exit codes: `0` success, `1` failure, `64` wrong usage. Secrets are never printed.

Settings are saved to `opencodex-bar/config.json` in your user config directory, readable only by you. Instead of storing a Read Key there, you can keep it in a SOPS-encrypted file and set `OPENCODEX_BAR_SOPS_FILE` and `OPENCODEX_BAR_SOPS_KEY_FILE`.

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

On Linux, install the build dependencies first:

```bash
sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Translations live in `ui/public/locales/*.json`.

</details>

## License

[MIT](LICENSE)

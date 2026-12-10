# OpenCodex Bar

**A lightweight, cross-platform (`macOS · Linux · Windows`) menu-bar HUD and one-click account switcher for OpenCodex Hub.**  
Built with Tauri v2 (~15 MB native bundle, zero Electron overhead) and vanilla HTML/CSS/JS.

<p align="center">
  <img src="docs/screenshots/popover-main.png" alt="OpenCodex Bar Main Popover" width="46%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/popover-settings.png" alt="OpenCodex Bar Settings" width="46%" />
</p>

## Why OpenCodex Bar?

When running multiple AI subscriptions behind an OpenCodex Hub, checking remaining quotas or switching active accounts usually means opening a browser tab every time. OpenCodex Bar puts everything in your menu bar:

- **Game-HUD Tray Icon**: Displays usable account counts and brand-colored progress bars right in the macOS menu bar (compact 32×32 HUD tile + hover tooltip on Windows/Linux).
- **Zero-Scroll Single View**: See all providers (`Antigravity`, `Grok`, `Claude`, `Codex`, `Cursor`, `Local LLM`), plan badges (`Ultra`, `Max 20x`, `Pro`, `Free`), reset countdowns, and sub-window quotas (`5h`, `Fable`, `Weekly`, `API usage`) in one auto-sized popover.
- **One-Click Account Switch**: Click any inactive account (`○`) to switch the active account on your Hub immediately.
- **Pin What Matters**: Star (`★`) only the providers you want in the menu bar; exhausted or paused accounts dim automatically.
- **i18n Built-In**: Auto-detects system language (`English` / `한국어`) with easy JSON locale files (`ui/locales/*.json`).

---

## Quick Start

### 1. Build Locally
Requires [Rust](https://rustup.rs) and Node.js (or Bun).

```bash
git clone https://github.com/dalsoop/opencodex-bar.git
cd opencodex-bar
npm install

# macOS (.app / .dmg)
npx tauri build --bundles app,dmg

# Linux (.deb / .AppImage)
# Prerequisite: sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
npx tauri build

# Windows (.msi / .exe)
npx tauri build
```

> **macOS unsigned build**: Clear the quarantine flag once before launching:
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

### 2. Connect to Your Hub
1. Launch **OpenCodex Bar** — on first run, the **3-step Setup Wizard** opens automatically (re-open anytime from `⚙ Settings → Setup Wizard`).
2. Enter your **Hub URL** (e.g. `http://127.0.0.1:10100` or your reverse-proxy URL) and **Hub Read Key** (plus optional Cloudflare Access credentials), then click **Test & Continue**.
3. Pick the providers to pin in your menu-bar HUD and click **Finish & Open HUD**.

### 3. Official CLI & AI-Agent Setup (App Interop Contract)
AI agents and scripts should configure and inspect OpenCodex Bar through its built-in CLI (sharing the exact same Rust Core, validation, `0600` persistence, and secret redaction as the GUI):

```bash
# macOS binary path (Linux: `opencodex-bar`, Windows: `opencodex-bar.exe`)
BIN="/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar"

# 1. Discover CLI surface
"$BIN" capabilities --json

# 2. Configure, test live connection, and save (exit 0 on success, 64 on usage error, 1 on failure)
"$BIN" setup --hub "https://opencodex.example.com" --read-key "your-hub-read-key" --json
# Supports: --cf-id, --cf-secret, --pinned google-antigravity,xai, --lang auto|en|ko, --interval 60, --dry-run

# 3. Diagnostics (doctor/v1 JSON protocol) & status
"$BIN" doctor --json
"$BIN" status --json

# 4. Switch active Hub account
"$BIN" switch --provider anthropic --suffix a1b2 --json
```

*(Optional SOPS)* Leave `--read-key` blank and pass `OPENCODEX_BAR_SOPS_FILE` + `OPENCODEX_BAR_SOPS_KEY_FILE`.

---

## Hub API Contract

OpenCodex Bar talks to two lightweight endpoints on your Hub (or a thin proxy in front of it):

- `GET /v1/hub-accounts` (`x-opencodex-hub-accounts-key`) → `{ "schemaVersion": 1, "providers": { ... } }`
- `POST /v1/hub-accounts/switch` (`x-opencodex-hub-accounts-key`, body `{ "provider": "...", "idSuffix": "...." }`)

---

## Disclaimer & Risk Notice (주의사항 및 면책 고지)

> [!WARNING]
> - **Use at Your Own Risk**: Provided **"AS IS"** under the [MIT License](LICENSE) without warranty of any kind. Any account restriction, ban, billing issue, or data loss is **solely the user's responsibility** — the author assumes zero liability.
> - **Proxies Are Not Safe by Default**: Routing AI accounts, OAuth tokens, or API keys through third-party proxies or multi-account switchers carries security risks and **may violate upstream providers' Terms of Service (ToS)**, potentially resulting in account suspension. Never enter credentials on untrusted machines or proxy servers.
> - **Unofficial Client**: Independent open-source project, not affiliated with or endorsed by OpenCodex, Anthropic, OpenAI, Google, xAI, or Cursor.
>
> ---
> - **사용자 책임 (MIT, AS-IS)**: 본 앱 및 프록시 사용으로 발생하는 **계정 제한·영구 정지(ban), 과금, 보안 사고, 데이터 손실 등 모든 결과는 전적으로 사용자 본인의 책임**이며 제작자는 일체 책임지지 않습니다.
> - **프록시 사용 주의**: 서드파티 프록시·중계 허브·다계정 전환은 본질적으로 안전을 보장하지 않으며, 각 AI 서비스의 이용약관(ToS) 위반으로 계정 정지 사유가 될 수 있습니다.
> - **비공식 오픈소스**: 본 프로젝트는 언급된 모든 AI 서비스 및 OpenCodex와 무관한 독립 클라이언트입니다.

## License

[MIT](LICENSE)

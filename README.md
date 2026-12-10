# OpenCodex Bar

Lightweight, cross-platform (**macOS · Linux · Windows**) Tauri v2 menu-bar / system-tray app for monitoring OpenCodex Hub account quotas and switching active accounts with one click.

> [!WARNING]
> **Disclaimer & Risk Notice (주의사항 및 면책 고지)**
>
> - **Use at Your Own Risk / 사용자 책임**: This software is provided **"AS IS"** under the [MIT License](LICENSE), without warranty of any kind. **Any account suspension, ban, rate-limiting, billing issue, or data loss resulting from using this app or any proxy/hub setup is solely the responsibility of the user — the author assumes zero liability.**
> - **Proxies Are Not Inherently Safe / 프록시 사용 주의**: Routing AI accounts, OAuth tokens, or API keys through third-party proxies, relay hubs, or multi-account switchers carries inherent security and policy risks and **may violate upstream providers' Terms of Service (ToS)**, potentially leading to account restriction or permanent suspension. Never enter credentials on untrusted machines or proxy servers.
> - **Unofficial Project / 비공식 프로젝트**: This is an independent open-source client and is not affiliated with, endorsed by, or sponsored by OpenCodex, Anthropic, OpenAI, Google, xAI, or Cursor. All product names, trademarks, and brand colors belong to their respective owners.
>
> ---
> - 본 소프트웨어는 [MIT 라이선스](LICENSE)에 따라 어떠한 보증 없이("AS IS") 제공됩니다.
> - **프록시·중계 허브·다계정 전환 기능의 사용은 본질적으로 안전을 보장하지 않으며**, 각 AI 서비스의 이용약관(ToS)에 따라 **계정 제한 또는 영구 정지(ban)** 사유가 될 수 있습니다.
> - 본 앱 및 프록시 사용으로 발생하는 **계정 정지, 보안 사고, 과금, 데이터 손실 등 모든 결과는 전적으로 사용자 본인의 책임**이며 제작자는 어떠한 책임도 지지 않습니다.

## Features
- **Game-HUD Tray Icon**: Dynamic 2x Retina tray icon on macOS (compact 32×32 HUD tile on Windows/Linux + hover tooltip summary) showing usable account counts and brand-colored progress bars for pinned providers.
- **Single-View Zero-Scroll Popover**: All providers (`Antigravity`, `Grok`, `Claude`, `Codex`, `Cursor`, `Local LLM`) and accounts shown at a glance with auto-fitting height, subscription plan badges (`[Max 20x]`, `[Pro]`, `[Ultra]`, `[Free]`), reset countdowns, and grayed-out exhausted/paused accounts.
- **Sub-Window Quota Chips**: Inline mini progress bars for secondary windows (`5h` windows with reset countdown, `Fable`, `Weekly`, `First-party models`, `API usage`).
- **One-Click Active Account Switching**: Click any inactive account to switch the active account on your Hub (`POST /v1/hub-accounts/switch`).
- **Built-In Settings View**: Configure Hub URL, pinned menu-bar providers, refresh interval, language (`Auto` / `English` / `한국어`), and credentials (Read Key + optional Cloudflare Access service token, or SOPS via `OPENCODEX_BAR_SOPS_FILE` & `OPENCODEX_BAR_SOPS_KEY_FILE`).
- **i18n Ready**: Lightweight JSON locale dictionaries (`ui/locales/en.json`, `ui/locales/ko.json`) with automatic system locale detection and fallback to English. To add a language, drop a new JSON file in `ui/locales/` and register its code in `ui/i18n.js` and `ui/index.html`.

## Hub API Contract

OpenCodex Bar expects two endpoints on your Hub (or a thin read-only proxy in front of your OpenCodex Hub):
- `GET /v1/hub-accounts` (header `x-opencodex-hub-accounts-key`) → `{ "schemaVersion": 1, "providers": { ... } }`
- `POST /v1/hub-accounts/switch` (header `x-opencodex-hub-accounts-key`, body `{ "provider": "...", "idSuffix": "...." }`)

## Build Locally

Prerequisites: Rust toolchain + Node.js or Bun.

```bash
# Install Tauri CLI
npm install   # or: bun install

# macOS (.app / .dmg)
npx tauri build --bundles app,dmg

# Linux (.deb / .AppImage)
# Requires: libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
npx tauri build

# Windows (.msi / .exe)
npx tauri build
```

> **macOS unsigned build note**: If you install a locally built unsigned `.app`, clear the quarantine attribute before opening:
> ```bash
> xattr -cr "/Applications/OpenCodex Bar.app"
> ```

## License

[MIT](LICENSE)

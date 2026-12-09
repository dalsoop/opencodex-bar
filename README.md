# OpenCodex Bar

Lightweight, cross-platform (**macOS · Linux · Windows**) Tauri v2 menu-bar / system-tray app for monitoring OpenCodex Hub account quotas and switching active accounts with one click.

## Features
- **Game-HUD Tray Icon**: Dynamic 2x Retina tray icon showing usable account counts + brand-colored progress bars for pinned providers.
- **Single-View Zero-Scroll Popover**: All providers (`Antigravity`, `Grok`, `Claude`, `Codex`, `Cursor`, `Local LLM`) and accounts shown at a glance with auto-fitting height, subscription plan badges (`[Max 20x]`, `[Pro]`, `[Ultra]`, `[Free]`), reset countdowns, and grayed-out exhausted/paused accounts.
- **Sub-Window Quota Chips**: Inline mini progress bars for secondary windows (`Fable`, `Gem (Weekly)`, `Cla`, `First-party models`, `API usage`).
- **One-Click Active Account Switching**: Click any inactive account to switch the active account on the Hub (`POST /v1/hub-accounts/switch`).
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
npx tauri build --bundles app

# Linux (.deb / .AppImage)
# Requires: libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
npx tauri build

# Windows (.msi / .exe)
npx tauri build
```

## License

MIT

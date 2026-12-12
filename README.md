# OpenCodex Bar

English · [한국어](README.ko.md)

Shows how much quota each AI account behind your [OpenCodex](https://github.com/lidge-jun/opencodex) Hub has left, and switches the active account with one click. It lives in the menu bar on macOS, Windows and Linux, and runs full screen on Android and iOS.

<picture><source srcset="docs/screenshots/hero-demo.webp" type="image/webp"><img src="docs/screenshots/popover-main.png" alt="Clicking the menu bar icon opens a panel listing each provider's accounts with their remaining quota; clicking another account makes it the active one" width="760" /></picture>

## Before you install

- **You need a Hub you already run.** This app only reads from it and tells it which account to use. It does not include a Hub and does not sign in to any AI service.
- **The Hub must answer two extra endpoints** that a stock OpenCodex release does not have. See [What the Hub must provide](#what-the-hub-must-provide).
- **It is unofficial and you use it at your own risk.** Running AI accounts through a proxy, or switching between several, may break a provider's terms of service. Any restriction, ban, charge or data loss is yours to bear. The software comes as is under the [MIT License](LICENSE), and is not affiliated with OpenCodex, Anthropic, OpenAI, Google, xAI or Cursor.

## Install

Download from the [latest release](https://github.com/dalsoop/opencodex-bar/releases/latest).

| System | File | First launch |
| --- | --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<version>_aarch64.dmg` | Not signed by Apple. After dragging it to Applications, run `xattr -cr "/Applications/OpenCodex Bar.app"` once. |
| Windows | `OpenCodex-Bar_<version>_x64-setup.exe` or `.msi` | SmartScreen may warn: **More info → Run anyway**. |
| Linux (Debian, Ubuntu) | `OpenCodex-Bar_<version>_amd64.deb` | |
| Android (arm64) | `OpenCodex-Bar_<version>_arm64.apk` | Allow installing from your browser or file manager. |
| iOS | No download | [Build from source](docs/building.md#ios). |

## Connect it to your Hub

On first launch a setup window asks for the **Hub URL** and its **Read Key**. If the Hub is behind Cloudflare Access, add the service token under **Cloudflare Access (optional)**.

Instead of typing them, you can click **Copy Prompt** and paste it into Claude Code, Codex or another coding agent on the same computer. The agent configures the app through its [command line](docs/cli.md) and the window moves on by itself.

On a phone there is no setup window: enter the same two values under **⚙ Settings**. The phone talks to the Hub directly, so `127.0.0.1` will not work there.

Your key stays on your device.

## Use it

- The menu bar shows, for each provider you pinned, how many accounts are usable and how much the active one has left.
- Click the icon for every account: plan, remaining quota per window, and reset time.
- Click another account, or its **Switch** button, to make it the active one on the Hub.
- Click the star next to a provider to pin it to the menu bar or take it off.
- A value the Hub has not refreshed for ten minutes says how long ago it was checked. Many Hubs refresh only the active account.
- Codex accounts show how many rate-limit reset tickets are left, when the Hub reports it.

## What the Hub must provide

Both endpoints take the Read Key in the `x-opencodex-hub-accounts-key` header.

| Request | Purpose |
| --- | --- |
| `GET /v1/hub-accounts` | Returns `{ "schemaVersion": 1, "providers": { "<provider>": [account, ...] } }`. |
| `POST /v1/hub-accounts/switch` | Body `{ "provider": "...", "idSuffix": "...." }`. Makes that account the active one. |

Each account has `id` (the app keeps only its last four characters), `email`, `plan`, `active`, `paused`, `needsReauth` and `quota`. `quota` may hold `fiveHourPercent`, `weeklyPercent` and `monthlyPercent` (percent used) with their `...ResetAt` times, `customWindows` (`label`, `percent`, `resetAt`), `resetCredits` and `updatedAt`. Times are milliseconds since the epoch. Fields the Hub leaves out are simply not shown.

## More

- [Command line](docs/cli.md): set up, check and switch from scripts.
- [Building from source](docs/building.md): desktop, Android and iOS.

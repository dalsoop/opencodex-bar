<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="GUJO OpenCodex Bar app icon" width="48" /><br />
  GUJO OpenCodex Bar
</h1>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/github/v/release/dalsoop/opencodex-bar?label=release&color=007aff" alt="Latest release" /></a>
  <a href="https://github.com/dalsoop/opencodex-bar/releases"><img src="https://img.shields.io/github/downloads/dalsoop/opencodex-bar/total?color=34c759" alt="Total downloads" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android%20%C2%B7%20iOS-8e8e93" alt="Platforms: macOS, Windows, Linux, Android, iOS" />
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dalsoop/opencodex-bar?color=8e8e93" alt="MIT License" /></a>
</p>

<h3 align="center">AI subscription usage status bar (for <a href="https://github.com/lidge-jun/opencodex">OpenCodex</a> users)</h3>

<p align="center">
  See all your AI subscription usage at a glance.
</p>

<p align="center">
  <a href="https://github.com/dalsoop/opencodex-bar/releases/latest"><img src="https://img.shields.io/badge/Download-Latest%20Release-007aff?style=for-the-badge" alt="Download the latest release" height="44" /></a>
</p>

<p align="center"><b>English</b> · <a href="README.ko.md">한국어</a></p>

<p align="center">
  <img src='docs/screenshots/popover-main.png' alt='GUJO OpenCodex Bar popover: the accounts of each provider with the share of every quota that is used' width='760' />
</p>

Click the icon in the menu bar. If you cannot see it, because macOS hides the icons that have no room, open the app again: on a Mac the same content then comes up in a window of its own. Closing that window leaves the app in the menu bar.

## Four tabs

- **Accounts**: one line per account, in the order in which OpenCodex uses them: the one in use, the next ones, then those that come back later, the paused ones last. Each line says how much is used of the 5 hours and of the week, and how long until each of them resets. Point at a line, or go to it with the keyboard, for every quota, its reset and the reason of a block. Click it to enter the day on which you paid for the subscription, from which the next payment is worked out month after month, or the day on which a cancelled one ends, and to open the provider's page of that subscription in a browser profile of its own for that account. The day is kept on this computer only.

  An account that lost its sign-in says **Sign-in expired**, with the button **Sign in again** beside it. The provider's page opens in the browser profile of that account. Claude's page shows a code to paste into the line under the account; for the others you approve on the page, and a code to type there is already on your clipboard. The line turns normal by itself once it is done, and signing in to another account by mistake changes nothing. **+ Add account** works the same way. The kept detail of a line also pauses and resumes the account and says whether OpenCodex takes it first, as it comes or later. Removing an account stays on OpenCodex's own page.
- **Programs**: whether Claude Code and Codex on this computer go through OpenCodex or straight to their own provider, and which model and account answered last. When an account is refused, all accounts are used up or OpenCodex is down, the tab says so. Every change asks first and can be undone.
- **Models**, in two views. **All models** has every model of OpenCodex under its provider, each with OpenCodex's own switch. **Switched on** has only what programs are offered: one line per model, under the accounts that answer for it, and gray where none of them can answer now. An entry that a person made is marked and comes first: a **relay**, which asks several models in turn and shows which one answers now and when it hands over, an **alias** of one model, and a model **added by hand**. A relay that took the name of an OpenAI model says so. A model that is off leaves the lists that programs pick from, on every computer; a program that asks for it by name still gets its answer. Each provider has **All on** and **All off** for the models shown, and **Undo** brings back exactly the former set. With the [reader](#for-developers), models that somebody asked for lately, or that a setting of OpenCodex names, are marked, and a click on a model lets it answer instead: for new sessions on this computer, or for Claude on every computer.
- **Coupons**: the usage resets of all accounts, the one that expires first at the top, and below them the next payment or the end of your subscriptions, the soonest first.

<p align="center">
  <img src='docs/screenshots/popover-models.png' alt='The Models tab with the models that are switched on: two relays with the model that answers now, an alias, and the models of each provider under its accounts' width='560' />
</p>

**What the app writes.** The accounts, the models and what answers in place of what belong to OpenCodex, so such a change reaches every computer that uses it: switching the account in use, signing an account in, pausing it, its place in the order, a model on or off, whether new models start disabled, and the model that answers for Claude everywhere. The app sends each of them only when you press it, and then shows what OpenCodex holds.

Switching a program changes only the few keys of its own settings file that decide the connection and the model. Everything else in the file stays as it is, byte for byte, and no key is shown or copied.

**One browser profile per account.** The first press on **Check plan ↗** makes a profile named after the account in ego lite, and you sign in there once. From then on the button shows that account, however many accounts you have with the provider. Without ego lite the app uses Chrome, Edge or Brave, which name the profile themselves, and without any of them it opens the page as an ordinary link. The app passes only the address of the page: it sees neither the password nor the page. A sign-in for OpenCodex runs between OpenCodex and the provider; the app hands over the one-time code that you paste and never gets the token. Remove a profile in the browser whenever you like; the next press makes a new one.

## On a phone

<p align="center">
  <img src="docs/store/iphone-1-accounts.png" alt="Phone screen: used quota per account" width="260" />
  &nbsp;&nbsp;
  <img src="docs/store/iphone-2-switch.png" alt="Phone screen: switching the account in use" width="260" />
</p>

## Before you start

You need [OpenCodex](https://opencodex.me) with your accounts signed in. Get its [app for macOS, Windows or Linux](https://github.com/lidge-jun/opencodex/releases/latest), or in a terminal:

```bash
npm install -g --allow-scripts=bun @bitkyc08/opencodex
ocx start
```

- **OpenCodex on the same computer:** there is nothing to enter. The app reads the key that OpenCodex makes for the programs of its computer, `~/.opencodex/admin-api-token`, whenever it needs it. It keeps no copy, and macOS asks for no permission.
- **OpenCodex on another computer:** you need its address and the content of that file from there. This key opens all settings of that OpenCodex, so the app keeps it only in the Keychain of your Mac, never in a file.

The usage of a Google Antigravity account shows only while that account is in use. OpenCodex does not ask for the others, because Google may block an account for it.

## Install

On macOS the app comes from Gujo, which also updates it. [0.2.8](https://github.com/dalsoop/opencodex-bar/releases/tag/v0.2.8) is the last version with files here, and it needs a Hub with the reader under [Hub API](#for-developers). For the current version on another system, [build it](#for-developers).

| Device | File |
| --- | --- |
| macOS (Apple Silicon) | `OpenCodex-Bar_<version>_aarch64.dmg` |
| Windows | `OpenCodex-Bar_<version>_x64-setup.exe` (or the `.msi`) |
| Linux (Debian / Ubuntu) | `OpenCodex-Bar_<version>_amd64.deb` |
| Android (arm64) | `OpenCodex-Bar_<version>_arm64.apk` |

There is no iOS download yet.

On macOS, the app displays as **GUJO OpenCodex Bar**. Its filename stays `OpenCodex Bar.app` so existing installs and login items keep working.

For the **GitHub macOS download**, move the app to Applications, then run this once in Terminal. The app is not signed by Apple and will not open without it.

```bash
xattr -cr "/Applications/OpenCodex Bar.app"
```

**Gujo for macOS:** Right-click the menu bar icon and choose **Check for Updates…**. Approve the matching code in your browser to enable automatic checks. Gujo grants an account-wide device key, not a product-only key. GUJO OpenCodex Bar stores it in Keychain, separately from the key of your OpenCodex. To revoke it, choose **Gujo Update Account… → Sign Out**. The GitHub download has no Gujo updater.

On **Windows**, if SmartScreen warns, choose **More info → Run anyway**.

## Connect

On first launch a setup window appears. With OpenCodex on the same computer it says **Connected**, and you go on. If not, it says in one sentence what is missing: OpenCodex itself, the right address or the key. Once OpenCodex runs, the window connects by itself.

Or click **Copy Prompt** and paste it into Claude Code or Codex, and the agent does the setup for you.

<img src="docs/screenshots/onboarding.png" alt="Setup window with AI Agent and Manual setup tabs" width="420" />

On a phone, enter the address and the Read Key of a [Hub with the reader](#for-developers) under **⚙ Settings**. `127.0.0.1` will not work there.

## Disclaimer

> [!WARNING]
> **This is an unofficial tool that works through a proxy. You use it entirely at your own risk.**
>
> - Using AI accounts through a proxy, or switching between several, may violate a provider's terms of service. Any restriction, suspension, charge or data loss is your responsibility.
> - It is provided as is under the [MIT License](LICENSE), with no warranty and no liability on the author's part.
> - It is an independent project, not affiliated with OpenCodex, Anthropic, OpenAI, Google, xAI or Cursor.

## For Developers

<details>
<summary><b>Command line</b></summary>

The app binary is also a CLI. With no arguments it opens the app; with a command it prints JSON and exits.

```bash
# macOS path shown. Linux: `opencodex-bar`, Windows: `opencodex-bar.exe`
BIN="/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar"

"$BIN" setup --hub http://127.0.0.1:10100 --json
ssh other-computer cat .opencodex/admin-api-token | "$BIN" setup --hub "https://opencodex.example.com" --read-key - --json
"$BIN" status --json
"$BIN" doctor --json
"$BIN" switch --provider anthropic --suffix a1b2 --json
"$BIN" clients --json
"$BIN" client --client claude --route own --json
"$BIN" capabilities --json
```

| Command | What it does |
| --- | --- |
| `setup` | Saves the address and credentials, after testing the connection. |
| `status` | Shows the saved settings (secrets hidden) and a usage summary per provider. |
| `doctor` | Checks the config file, credentials and connection, with a fix for each problem. |
| `switch` | Makes the account whose id ends in `--suffix` the one in use for `--provider`. |
| `clients` | Shows how Claude Code and Codex on this computer are connected. |
| `client` | Changes one of them: `--client claude\|codex` with `--route opencodex\|own`, `--model <name>` or `--undo`. |
| `capabilities` | Lists commands, flags and exit codes. |

On a Mac, a start by a person opens the window. A script that wants only the menu bar icon says so: `open -g --env GUJO_START=background -a "OpenCodex Bar"`.

Exit codes: `0` success, `1` failure, `64` wrong usage.

| `setup` option | Meaning |
| --- | --- |
| `--hub <URL>` | OpenCodex address |
| `--read-key <KEY>` | Only for OpenCodex on another computer: its admin token, or the Read Key of a Hub with the reader. `-` reads it from standard input, so that it stands in no command line |
| `--cf-id <ID>`, `--cf-secret <SECRET>` | Cloudflare Access service token |
| `--sops-file <PATH>`, `--sops-key-file <PATH>` | Read the credentials from a SOPS-encrypted file instead of saving a Read Key |
| `--client-base <URL>`, `--client-key-command <CMD>` | Address of OpenCodex for Claude Code on this computer, and the command that prints its key. Only needed to connect a Claude Code that was never connected. |
| `--pinned <p1,p2,...>` | Providers shown in the menu bar |
| `--lang <auto\|en\|ko>` | Interface language |
| `--interval <seconds>` | Refresh interval, 15 or more |
| `--dry-run` | Test without saving |
| `--no-test` | Save without testing. Not for an admin token: only the test tells it from a Read Key |

Settings are saved to `opencodex-bar/config.json` in your user config directory, readable only by you. An admin token is never written there.

</details>

<details>
<summary><b>Hub API</b></summary>

A plain OpenCodex is read by the addresses of its own dashboard, with the admin token in the `x-opencodex-api-key` header: `/api/oauth/accounts`, `/api/codex-auth/accounts`, `/api/codex-auth/active` and `/api/provider-quotas`. A switch is a `PUT` to `/api/oauth/accounts/active` or `/api/codex-auth/active`. The Models tab reads `/api/models`, `/api/selected-models`, `/api/combos`, `/api/aliases` and `/api/model-discovery`, and changes a switch by `PUT` to `/api/model-visibility`, `/api/selected-models` and `/api/model-discovery`. The code is in `src-tauri/src/plain.rs` and `src-tauri/src/plain_models.rs`.

A Hub can have a reader in front of OpenCodex that tells more and takes a Read Key, which opens only this. The app finds out by itself: an address that answers `/v1/hub-accounts` has the reader. The coupons, letting another model answer, and signing an account in, pausing and ordering it from the app need this reader; without it they stay on OpenCodex's own pages.

The reader has these endpoints, all with the Read Key in the `x-opencodex-hub-accounts-key` header. After a reading that failed the app also asks OpenCodex's own `GET /healthz`, without a key.

- `GET /v1/hub-accounts` returns `{ "schemaVersion": 1, "providers": { ... } }`. The refresh button and **Refresh quotas** in the menu add `?refresh=1`, asking the Hub to read the providers again rather than answer from what it holds; the regular poll never does. A Hub that ignores the parameter still works. An optional `readAt` (milliseconds) is the time of the values; a document that still comes after 45 seconds counts as no new answer. Without it the app takes its own clock.
- `POST /v1/hub-accounts/switch` takes `{ "provider": "...", "idSuffix": "...." }`.
- `POST /v1/hub-accounts/pause` takes `{ "provider", "idSuffix", "paused" }`, and `…/order` `{ "provider", "idSuffix", "order" }` with 1 before the others, 0 as they come and -1 after them.
- `POST /v1/hub-accounts/sign-in` takes `{ "provider", "idSuffix" }` and begins OpenCodex's own sign-in for that account; with `null` as `idSuffix` it adds one. The answer is `{ "signIn": { "id", "state", "reason", "url", "code", "pastes" } }`: `url` is the page to open, `code` one to type there, and `pastes` says that the page shows a code instead, which goes to `…/sign-in/code` as `{ "id", "code" }`. `GET …/sign-in?id=` tells how it stands (`waiting`, `done` or `failed` with a `reason`), and `…/sign-in/cancel` with `{ "id" }` gives it up. No answer has a token in it.
- `POST /v1/hub-accounts/model-map` lets another model answer for every computer that asks the Hub. It takes `{ "from": "<model>" | "*", "to": "<model>" | null, "was": "<model>" | null }`: `*` is every Claude model, `null` in `to` ends the change, and `was` is what the app showed, so that two computers do not overwrite each other. The app offers this only to a Hub whose answer has `modelMap.bar`.
- `GET /v1/hub-accounts/model-list` returns every model with its switch, asked for when the Models tab opens: `{ "models": [{ "provider", "id", "name", "on", "used", "in" }], "newModels": "on" | "off" | "admit" | null }`. `used` is `{ "requests", "by": [{ "name", "requests" }] }` for a model that somebody asked for lately, else `null`; `in` lists the settings that name it (`combo:<id>`, `subagent`, …). Three more fields are optional: `relay` of a combo, `{ "targets": [{ "provider", "id" }], "strategy", "quotaOnly" }` in the order in which it asks them, with `quotaOnly` for one that hands over for a used-up quota alone; `alias`, a second name that a person gave the model; and `custom`, `true` for a model added by hand. `POST` to the same path takes one of `{ "changes": [{ "provider", "id", "on" }] }`, `{ "undo": <as it came> }` or `{ "newModels": "on" | "off" }` and answers with the list read back and an `undo` that restores what this change altered; `409` with the list means that only a part went through. Behind it are OpenCodex's own `PUT /api/model-visibility` and `PUT /api/model-discovery`.

Every field of the answer reaches the window except the ids and secrets; `ui/test/hub-accounts.json` is an example with invented accounts. Beyond the account's name, plan, `quota` and `health`, all fields are optional:

| Field of an account | What the app shows |
| --- | --- |
| `quotaFailure` | Why the Hub could not read the quota the last time (`rate_limited`, `timeout`, …). The numbers turn pale and carry the time of their reading (`quota.updatedAt`). |
| `refused` | `{ "model", "since", "last", "passes", "says" }`: the provider refuses requests of this account whatever its quota says. `passes` names a model that still goes through. `says` is the provider's own sentence, shown as it is; without names, addresses and ids. |
| `tickets` | `{ "state": "read" \| "failed", "items": [{ "name", "left", "endsAt", "clears", "usableNow" }] }`: reset tickets by name, with their expiry and what they reset. "None" and "could not be read" are told apart. |
| `can` | What the app may offer for it: `signIn`, `pause`, `order`. Without it the app links to the Hub dashboard instead. |
| `blockEnded` | `true` when the Hub holds the account blocked although a later reading contradicts that, never for one that is simply used up. The line then asks whether you paid, with a refresh beside it. |
| `hub` | OpenCodex's own row of the account: the end of a cooldown (`health.until`), why it was paused (`pauseDetails`) and its place in the order (`priority`). |

Beside `providers` the answer can have four more fields, all optional:

| Field | What the app shows |
| --- | --- |
| `models` | `{ "claude": [{ "id", "name", "provider", "window" }], "codex": [...] }`: the models each program can ask for. Without it there is no list to choose from. |
| `answered` | `{ "claude": { "asked", "served", "provider", "idSuffix", "at" }, "codex": ... }`: the last answer, over all computers with the same key. |
| `signsIn` | The providers of which an account can be added from the app. |
| `modelMap` | `{ "entries": { "<model>": "<route>" }, "bar": null \| { "from", "to", "at", "kept" } }`: the models the Hub answers in place of others, and the one change made from this app. |

Without `tickets` the app reads `quota.resetCredits` and `quota.resetCreditExpiries` (milliseconds since the epoch). The app never spends a ticket and never removes an account: the links open that provider's accounts in the Hub dashboard (`/#providers?provider=<id>&tab=accounts`), in a window of the app itself (the system browser on mobile). That window keeps its own web storage, so a dashboard sign-in there lasts across openings and restarts.

After a switch the app reads the accounts back and says so only when the Hub has taken it. When every account of a provider is out, the popover says so with the time of the first reset, and so does the menu bar for a pinned provider.

When a reading fails (no connection, a timeout, a 5xx), the last values stay and the time at the lower edge tells their age. The app tries again after 5, 10 and 20 seconds, then every 30. After three minutes without an answer one line names the time of the last one. That OpenCodex is not running is said only when `/healthz` shows it for a minute: a refused connection, or a 502, 503 or 504 from the server in front of it. It is asked at the address the programs of the computer use. A pressed refresh goes on trying for 20 seconds. A switch or another change is never sent a second time.

</details>

<details>
<summary><b>Same words and rules as OpenCodex</b></summary>

The popover shows an account with the used share, the states and the words of OpenCodex's own account list. The colours are the app's own: a bar has the colour of its provider and turns grey when the account cannot go on. In the list of providers a red X on an empty bar is an expired sign-in. The words are generated from OpenCodex's source into `ui/public/locales/opencodex.*.json`. Take them again before a release:

```bash
bun run words            # from the latest OpenCodex release, or name a tag
```

The rules behind the states and the order of the accounts are in `src-tauri/src/hub.rs`, with tests. The order follows OpenCodex's default for each provider: one account until it is used up, then the next one; for Codex the least used one.

</details>

<details>
<summary><b>Build for desktop</b></summary>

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

</details>

<details>
<summary><b>Build for Android</b></summary>

Needs the Android SDK and NDK (`ANDROID_HOME`, `NDK_HOME`) and a JDK (`JAVA_HOME`).

```bash
npx tauri android build --apk --target aarch64
```

The release APK is unsigned unless you give signing values in one of two ways:

- environment variables `OPENCODEX_BAR_KEYSTORE_FILE`, `OPENCODEX_BAR_KEY_ALIAS`, `OPENCODEX_BAR_STORE_PASSWORD` and `OPENCODEX_BAR_KEY_PASSWORD`
- `storeFile`, `keyAlias` and `password` in `src-tauri/gen/android/keystore.properties` (git-ignored)

`scripts/android-release.sh` builds from a base64 keystore in `OPENCODEX_BAR_KEYSTORE_JKS_B64` and removes the decoded file when it exits.

</details>

<details>
<summary><b>Build for iOS</b></summary>

Needs Xcode with the iOS platform installed and an Apple developer team.

```bash
npx tauri ios build
```

`scripts/ios-release.sh` makes a signed build for App Store Connect or TestFlight from an App Store Connect API key in the environment: `APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8` and `APPLE_DEVELOPMENT_TEAM`. Add `--upload` to send the build.

Register the bundle id and create the app record in your developer account first.

</details>

## License

[MIT](LICENSE). The words in `ui/public/locales/opencodex.*.json` come from [OpenCodex](https://github.com/lidge-jun/opencodex) (MIT, © 2026 opencodex contributors).

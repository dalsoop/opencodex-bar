# Command line

The app binary is also a CLI. With no arguments it opens the app; with a command it prints JSON and exits. Scripts and AI agents should use it instead of editing `config.json`.

```bash
# macOS path shown. Linux: `opencodex-bar`, Windows: `opencodex-bar.exe`
BIN="/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar"

"$BIN" setup --hub "https://opencodex.example.com" --read-key "your-hub-read-key" --json
"$BIN" status --json
"$BIN" doctor --json
"$BIN" switch --provider anthropic --suffix a1b2 --json
"$BIN" capabilities --json
```

| Command | What it does |
| --- | --- |
| `setup` | Sets the Hub address and credentials, tests the connection, and saves only if the test passes. |
| `status` | Shows the saved settings (secrets hidden) and, per provider, total and usable accounts and the active account's remaining quota. |
| `doctor` | Checks the config file, credentials and Hub connection, with a suggested fix for each problem. |
| `switch` | Makes the account whose id ends in `--suffix` (4 or more characters) the active one for `--provider`. |
| `capabilities` | Describes the CLI: commands, flags, exit codes. |

Exit codes: `0` success, `1` failure, `64` wrong usage. Secrets are never printed.

## `setup` options

| Option | Meaning |
| --- | --- |
| `--hub <URL>` | Hub address |
| `--read-key <KEY>` | Hub Read Key |
| `--cf-id <ID>`, `--cf-secret <SECRET>` | Cloudflare Access service token, when the Hub is behind Access |
| `--sops-file <PATH>`, `--sops-key-file <PATH>` | Read the credentials from a SOPS-encrypted file instead of saving a Read Key |
| `--pinned <p1,p2,...>` | Providers shown in the menu bar |
| `--lang <auto\|en\|ko>` | Interface language |
| `--interval <seconds>` | Refresh interval, 15 or more |
| `--dry-run` | Test without saving |
| `--no-test` | Save without testing |

## Where settings live

`opencodex-bar/config.json` in your user config directory, readable only by you.

To keep the Read Key out of that file, put it in a SOPS-encrypted file with the fields `hub-accounts-read-key` and, optionally, `cf-access-client-id` and `cf-access-client-secret`, then save the two paths with `setup --sops-file <PATH> --sops-key-file <PATH>`. The environment variables `OPENCODEX_BAR_SOPS_FILE` and `OPENCODEX_BAR_SOPS_KEY_FILE` also work and take priority, but an app started from Finder or at login does not see your shell environment.

use crate::clients::{Client, Clients, Route, Wish};
use crate::hub::{
    config_path, fetch_hub_snapshot, load_config, resolve_creds, save_config, switch_hub_account,
    AppConfig,
};
use crate::plain::settle_key;
use serde_json::{json, Value};

const EXIT_OK: i32 = 0;
const EXIT_FAIL: i32 = 1;
const EXIT_USAGE: i32 = 64;

fn print_help() {
    println!(
        "GUJO OpenCodex Bar CLI v{}

USAGE:
  opencodex-bar <COMMAND> [OPTIONS]

COMMANDS:
  capabilities [--json]          Describe CLI surface and contract
  status [--json]                Show current config (redacted) and live Hub quota summary
  setup [OPTIONS] [--json]       Configure Hub URL/credentials, test connection, and save (0600)
  switch --provider P --suffix S [--json]
                                 Switch active Hub account for provider P matching idSuffix S
  clients [--json]               Show how Claude Code and Codex on this computer are connected
  client --client <claude|codex> (--route <opencodex|own> | --model M | --undo) [--json]
                                 Connect one to OpenCodex or to its own provider, set the model of its new
                                 sessions, or take the last change back
  doctor [--json]                Run diagnostics (doctor/v1 JSON protocol)
  help                           Show this message

SETUP OPTIONS:
  --hub <URL>                    Address of OpenCodex (on this computer http://127.0.0.1:10100)
  --read-key <KEY>               Only for OpenCodex on another computer: the content of its
                                 ~/.opencodex/admin-api-token (kept in the Keychain), or the
                                 Read Key of a Hub. `-` reads it from standard input. Never printed.
  --cf-id <ID>                   Cloudflare Access Client ID (optional)
  --cf-secret <SECRET>           Cloudflare Access Client Secret (optional)
  --sops-file <PATH>             SOPS-encrypted credentials file, used when no Read Key is saved
  --sops-key-file <PATH>         age key file that decrypts it
  --pinned <p1,p2,...>           Comma-separated menu-bar provider IDs
  --client-base <URL>            OpenCodex address for Claude Code on this computer
  --client-key-command <CMD>     Command that prints Claude Code's OpenCodex key (a command, never the key)
  --lang <auto|en|ko>            UI language preference
  --interval <SEC>               Refresh interval in seconds (>= 15)
  --dry-run                      Validate & test without writing config.json
  --no-test                      Save config without running live Hub check",
        env!("CARGO_PKG_VERSION")
    );
}

fn redacted_config(cfg: &AppConfig) -> Value {
    json!({
        "hubBase": cfg.hub_base,
        "pinned": cfg.pinned,
        "refreshIntervalSec": cfg.refresh_interval_sec,
        "language": cfg.language,
        "onboardingCompleted": cfg.onboarding_completed,
        "hasReadKey": !cfg.read_key.trim().is_empty(),
        "hasCfAccess": !cfg.cf_access_client_id.trim().is_empty() && !cfg.cf_access_client_secret.trim().is_empty(),
        "sopsFile": cfg.sops_file,
        "sopsKeyFile": cfg.sops_key_file,
        "clientBase": cfg.client_base,
        "clientKeyCommand": cfg.client_key_command,
        "configPath": config_path().to_string_lossy(),
    })
}

fn take_opt(args: &[String], idx: &mut usize) -> Result<String, i32> {
    if *idx + 1 >= args.len() {
        eprintln!("Missing value for {}", args[*idx]);
        return Err(EXIT_USAGE);
    }
    *idx += 1;
    Ok(args[*idx].clone())
}

/// The program and the change of a `client` command.
fn client_wish(args: &[String]) -> Result<(Client, Wish), &'static str> {
    let (mut client, mut wish) = (None, None);
    let mut args = args.iter().map(String::as_str);
    while let Some(arg) = args.next() {
        match arg {
            "--json" => {}
            "--undo" => wish = Some(Wish::Undo),
            "--client" => client = match args.next() {
                Some("claude") => Some(Client::Claude),
                Some("codex") => Some(Client::Codex),
                _ => return Err("--client must be claude or codex"),
            },
            "--route" => wish = match args.next() {
                Some("opencodex") => Some(Wish::Route(Route::Opencodex)),
                Some("own") => Some(Wish::Route(Route::Own)),
                _ => return Err("--route must be opencodex or own"),
            },
            "--model" => wish = Some(Wish::Model(args.next().ok_or("--model needs a model")?.to_string())),
            _ => return Err("Unknown option for client"),
        }
    }
    client.zip(wish).ok_or("client requires --client and one of --route, --model, --undo")
}

fn emit(val: &Value, json_mode: bool) {
    if json_mode {
        println!("{}", serde_json::to_string_pretty(val).unwrap_or_else(|_| "{}".into()));
    } else {
        println!("{}", serde_json::to_string_pretty(val).unwrap_or_else(|_| "{}".into()));
    }
}

/// If CLI arguments are provided, executes the command and returns `Some(exit_code)`.
/// Returns `None` when invoked with no subcommand (launch GUI normally).
pub fn maybe_run_cli() -> Option<i32> {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    // Ignore macOS LaunchServices `-psn_*` argument
    let args: Vec<String> = raw_args
        .into_iter()
        .filter(|a| !a.starts_with("-psn_"))
        .collect();
    if args.is_empty() {
        return None;
    }

    let cmd = args[0].as_str();
    let rest = &args[1..];
    let json_mode = rest.iter().any(|a| a == "--json");

    match cmd {
        "-h" | "--help" | "help" => {
            print_help();
            Some(EXIT_OK)
        }
        "-V" | "--version" | "version" => {
            if json_mode {
                emit(&json!({ "app": "opencodex-bar", "version": env!("CARGO_PKG_VERSION") }), true);
            } else {
                println!("opencodex-bar {}", env!("CARGO_PKG_VERSION"));
            }
            Some(EXIT_OK)
        }
        "capabilities" => {
            let exe = std::env::current_exe()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|_| "opencodex-bar".to_string());
            let out = json!({
                "schema": "capabilities/v1",
                "app": "opencodex-bar",
                "version": env!("CARGO_PKG_VERSION"),
                "executable": exe,
                "configPath": config_path().to_string_lossy(),
                "commands": [
                    { "name": "capabilities", "flags": ["--json"], "mutating": false },
                    { "name": "status", "flags": ["--json"], "mutating": false },
                    { "name": "setup", "flags": ["--hub", "--read-key", "--cf-id", "--cf-secret", "--sops-file", "--sops-key-file", "--client-base", "--client-key-command", "--pinned", "--lang", "--interval", "--dry-run", "--no-test", "--json"], "mutating": true },
                    { "name": "switch", "flags": ["--provider", "--suffix", "--json"], "mutating": true },
                    { "name": "clients", "flags": ["--json"], "mutating": false },
                    { "name": "client", "flags": ["--client", "--route", "--model", "--undo", "--json"], "mutating": true },
                    { "name": "doctor", "flags": ["--json"], "mutating": false }
                ],
                "protocols": {
                    "doctor": "doctor/v1",
                    "exitCodes": { "ok": 0, "fail": 1, "usage": 64 },
                    "secretRedaction": true
                }
            });
            emit(&out, json_mode);
            Some(EXIT_OK)
        }
        "status" => {
            let rt = match tokio::runtime::Runtime::new() {
                Ok(r) => r,
                Err(e) => {
                    eprintln!("runtime error: {}", e);
                    return Some(EXIT_FAIL);
                }
            };
            let cfg = load_config();
            let creds = resolve_creds(&cfg);
            let snap = rt.block_on(fetch_hub_snapshot(&cfg, creds.as_ref(), false));
            let mut summary = serde_json::Map::new();
            for (prov, accs) in &snap.providers {
                let usable = accs.iter().filter(|a| a.usable).count();
                let active = accs.iter().find(|a| a.active);
                let quota = active.and_then(|a| a.quota.as_ref());
                summary.insert(
                    prov.clone(),
                    json!({
                        "total": accs.len(),
                        "usable": usable,
                        "activeUsedPct": active.and_then(|a| a.used_percent),
                        "activeFiveHourPct": quota.and_then(|q| q.five_hour_percent),
                        "activeWeeklyPct": quota.and_then(|q| q.weekly_percent),
                    }),
                );
            }
            let ok = snap.error.is_none();
            let out = json!({
                "ok": ok,
                "config": redacted_config(&cfg),
                "authSource": snap.auth_source,
                "fetchedAt": snap.fetched_at,
                "error": snap.error,
                "providers": summary,
            });
            emit(&out, json_mode);
            Some(if ok { EXIT_OK } else { EXIT_FAIL })
        }
        "setup" => {
            let mut cfg = load_config();
            let mut dry_run = false;
            let mut no_test = false;
            let mut i = 0;
            while i < rest.len() {
                match rest[i].as_str() {
                    "--json" => {}
                    "--dry-run" => dry_run = true,
                    "--no-test" => no_test = true,
                    "--hub" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.hub_base = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--read-key" => match take_opt(rest, &mut i) {
                        Ok(v) if v == "-" => cfg.read_key = std::io::read_to_string(std::io::stdin()).unwrap_or_default().trim().to_string(),
                        Ok(v) => cfg.read_key = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--cf-id" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.cf_access_client_id = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--cf-secret" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.cf_access_client_secret = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--sops-file" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.sops_file = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--sops-key-file" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.sops_key_file = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--client-base" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.client_base = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--client-key-command" => match take_opt(rest, &mut i) {
                        Ok(v) => cfg.client_key_command = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--pinned" => match take_opt(rest, &mut i) {
                        Ok(v) => {
                            let list: Vec<String> = v
                                .split(',')
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty())
                                .collect();
                            if list.is_empty() {
                                eprintln!("--pinned requires at least one provider");
                                return Some(EXIT_USAGE);
                            }
                            cfg.pinned = list;
                        }
                        Err(code) => return Some(code),
                    },
                    "--lang" => match take_opt(rest, &mut i) {
                        Ok(v) => match v.trim().to_ascii_lowercase().as_str() {
                            "auto" | "en" | "ko" => cfg.language = v.trim().to_ascii_lowercase(),
                            _ => {
                                eprintln!("--lang must be auto, en, or ko");
                                return Some(EXIT_USAGE);
                            }
                        },
                        Err(code) => return Some(code),
                    },
                    "--interval" => match take_opt(rest, &mut i) {
                        Ok(v) => match v.parse::<u64>() {
                            Ok(n) if n >= 15 => cfg.refresh_interval_sec = n,
                            _ => {
                                eprintln!("--interval must be an integer >= 15");
                                return Some(EXIT_USAGE);
                            }
                        },
                        Err(code) => return Some(code),
                    },
                    other => {
                        eprintln!("Unknown option for setup: {}", other);
                        return Some(EXIT_USAGE);
                    }
                }
                i += 1;
            }

            if cfg.hub_base.trim().is_empty() {
                eprintln!("--hub cannot be empty");
                return Some(EXIT_USAGE);
            }
            cfg.onboarding_completed = true;

            let mut test_ok = true;
            let mut test_error: Option<String> = None;
            let mut accounts_found: usize = 0;
            let mut auth_source = "none".to_string();

            if !no_test {
                let rt = match tokio::runtime::Runtime::new() {
                    Ok(r) => r,
                    Err(e) => {
                        eprintln!("runtime error: {}", e);
                        return Some(EXIT_FAIL);
                    }
                };
                let creds = match rt.block_on(settle_key(&mut cfg, !dry_run)) {
                    Ok(proven) => proven.or_else(|| resolve_creds(&cfg)),
                    Err(e) => {
                        emit(&json!({ "ok": false, "saved": false, "error": e }), json_mode);
                        return Some(EXIT_FAIL);
                    }
                };
                let snap = rt.block_on(fetch_hub_snapshot(&cfg, creds.as_ref(), false));
                auth_source = snap.auth_source;
                accounts_found = snap.providers.values().map(|v| v.len()).sum();
                if let Some(err) = snap.error {
                    test_ok = false;
                    test_error = Some(err);
                }
            }

            // Only the test tells an admin token from a Read Key, and the settings file never holds one.
            if no_test && cfg.read_key.starts_with("ocx_admin_") {
                eprintln!("--no-test cannot save the admin token of an OpenCodex: leave it out");
                return Some(EXIT_USAGE);
            }

            let mut saved = false;
            if !dry_run && (test_ok || no_test) {
                if let Err(e) = save_config(&cfg) {
                    emit(&json!({ "ok": false, "error": e }), json_mode);
                    return Some(EXIT_FAIL);
                }
                saved = true;
            }

            let out = json!({
                "ok": test_ok,
                "dryRun": dry_run,
                "saved": saved,
                "tested": !no_test,
                "authSource": auth_source,
                "accountsFound": accounts_found,
                "error": test_error,
                "config": redacted_config(&cfg),
            });
            emit(&out, json_mode);
            Some(if test_ok { EXIT_OK } else { EXIT_FAIL })
        }
        "switch" => {
            let mut provider = String::new();
            let mut suffix = String::new();
            let mut i = 0;
            while i < rest.len() {
                match rest[i].as_str() {
                    "--json" => {}
                    "--provider" => match take_opt(rest, &mut i) {
                        Ok(v) => provider = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    "--suffix" => match take_opt(rest, &mut i) {
                        Ok(v) => suffix = v.trim().to_string(),
                        Err(code) => return Some(code),
                    },
                    other => {
                        eprintln!("Unknown option for switch: {}", other);
                        return Some(EXIT_USAGE);
                    }
                }
                i += 1;
            }
            if provider.is_empty() || suffix.len() < 4 {
                eprintln!("switch requires --provider <name> and --suffix <at least 4 chars>");
                return Some(EXIT_USAGE);
            }
            let cfg = load_config();
            let Some(creds) = resolve_creds(&cfg) else {
                emit(&json!({ "ok": false, "error": "err:no_auth_key" }), json_mode);
                return Some(EXIT_FAIL);
            };
            let rt = match tokio::runtime::Runtime::new() {
                Ok(r) => r,
                Err(e) => {
                    eprintln!("runtime error: {}", e);
                    return Some(EXIT_FAIL);
                }
            };
            match rt.block_on(switch_hub_account(&cfg, &creds, &provider, &suffix)) {
                Ok(()) => {
                    emit(&json!({ "ok": true, "provider": provider, "idSuffix": suffix }), json_mode);
                    Some(EXIT_OK)
                }
                Err(e) => {
                    emit(&json!({ "ok": false, "provider": provider, "idSuffix": suffix, "error": e }), json_mode);
                    Some(EXIT_FAIL)
                }
            }
        }
        "clients" => {
            emit(&json!({ "clients": Clients::of(&load_config()).states() }), json_mode);
            Some(EXIT_OK)
        }
        "client" => {
            let (client, wish) = match client_wish(rest) {
                Ok(asked) => asked,
                Err(usage) => {
                    eprintln!("{usage}");
                    return Some(EXIT_USAGE);
                }
            };
            let clients = Clients::of(&load_config());
            let done = clients.apply(client, wish);
            emit(&json!({ "ok": done.is_ok(), "error": done.as_ref().err(), "clients": clients.states() }), json_mode);
            Some(if done.is_ok() { EXIT_OK } else { EXIT_FAIL })
        }
        "doctor" => {
            let mut findings = Vec::new();
            let cfg_p = config_path();
            let cfg_exists = cfg_p.is_file();
            findings.push(json!({
                "id": "config.file",
                "severity": if cfg_exists { "ok" } else { "warn" },
                "title": if cfg_exists { "config.json exists" } else { "config.json not created yet" },
                "checkKind": "structural",
                "detail": cfg_p.to_string_lossy(),
                "remedy": if cfg_exists { Value::Null } else { json!("Run `opencodex-bar setup --hub http://127.0.0.1:10100 --json`, or with the address of another computer and --read-key") }
            }));

            let cfg = load_config();
            let creds = resolve_creds(&cfg);
            let has_creds = creds.is_some();
            findings.push(json!({
                "id": "auth.credentials",
                "severity": if has_creds { "ok" } else { "fail" },
                "title": if has_creds { "Hub credentials resolved" } else { "Missing Hub credentials" },
                "checkKind": "structural",
                "detail": creds.as_ref().map(|c| c.source.clone()).unwrap_or_else(|| "none".into()),
                "remedy": if has_creds { Value::Null } else { json!("Start OpenCodex on this computer (https://opencodex.me), or give the key of one on another computer with `opencodex-bar setup --hub <URL> --read-key -`") }
            }));

            let mut has_fail = !has_creds;
            if has_creds {
                if let Ok(rt) = tokio::runtime::Runtime::new() {
                    let snap = rt.block_on(fetch_hub_snapshot(&cfg, creds.as_ref(), false));
                    if let Some(err) = &snap.error {
                        has_fail = true;
                        findings.push(json!({
                            "id": "hub.connectivity",
                            "severity": "fail",
                            "title": "Hub request failed",
                            "checkKind": "behavioral",
                            "detail": err,
                            "remedy": "Check that OpenCodex runs, its address (--hub) and, for another computer, its key (--read-key)"
                        }));
                    } else {
                        let total: usize = snap.providers.values().map(|v| v.len()).sum();
                        let usable: usize = snap
                            .providers
                            .values()
                            .flat_map(|v| v.iter())
                            .filter(|a| a.usable)
                            .count();
                        let reauth_cnt: usize = snap
                            .providers
                            .values()
                            .flat_map(|v| v.iter())
                            .filter(|a| a.needs_reauth)
                            .count();
                        findings.push(json!({
                            "id": "hub.connectivity",
                            "severity": "ok",
                            "title": format!("Connected to Hub ({} accounts, {} usable)", total, usable),
                            "checkKind": "behavioral",
                            "detail": cfg.hub_base,
                        }));
                        if reauth_cnt > 0 {
                            findings.push(json!({
                                "id": "accounts.reauth",
                                "severity": "warn",
                                "title": format!("{} account(s) require re-authentication", reauth_cnt),
                                "checkKind": "behavioral",
                                "remedy": "Re-authenticate the affected account(s) on your OpenCodex Hub"
                            }));
                        }
                    }
                }
            }

            let out = json!({
                "schema": "doctor/v1",
                "source": "opencodex-bar",
                "findings": findings,
            });
            emit(&out, json_mode);
            Some(if has_fail { EXIT_FAIL } else { EXIT_OK })
        }
        other => {
            eprintln!("Unknown command: '{}'. Run `opencodex-bar --help`.", other);
            Some(EXIT_USAGE)
        }
    }
}

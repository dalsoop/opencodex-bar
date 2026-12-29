use crate::gap::Trouble;
use crate::{plain, plain_models};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;
use std::time::Duration;

pub const DEFAULT_HUB_BASE: &str = "http://127.0.0.1:10100";

fn default_language() -> String {
    "auto".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub hub_base: String,
    pub pinned: Vec<String>,
    pub refresh_interval_sec: u64,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default)]
    pub read_key: String,
    #[serde(default)]
    pub cf_access_client_id: String,
    #[serde(default)]
    pub cf_access_client_secret: String,
    /// SOPS-encrypted credentials file and its age key file. Paths, not secrets.
    /// Kept here because a menu-bar app started by the system has no shell environment.
    #[serde(default)]
    pub sops_file: String,
    #[serde(default)]
    pub sops_key_file: String,
    /// The address of OpenCodex for Claude Code on this computer, and the command that prints its key. A command, not a
    /// key: with both, a Claude Code that uses its own sign-in can be connected from the window.
    #[serde(default)]
    pub client_base: String,
    #[serde(default)]
    pub client_key_command: String,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            hub_base: DEFAULT_HUB_BASE.to_string(),
            pinned: vec!["google-antigravity".to_string(), "xai".to_string()],
            refresh_interval_sec: 60,
            language: default_language(),
            onboarding_completed: false,
            read_key: String::new(),
            cf_access_client_id: String::new(),
            cf_access_client_secret: String::new(),
            sops_file: String::new(),
            sops_key_file: String::new(),
            client_base: String::new(),
            client_key_command: String::new(),
        }
    }
}

impl AppConfig {
    fn keep_setup_fields(&mut self, file: AppConfig) {
        self.sops_file = file.sops_file;
        self.sops_key_file = file.sops_key_file;
        self.client_base = file.client_base;
        self.client_key_command = file.client_key_command;
    }
}

/// What opencodex sends and this app does not calculate with. It goes on to the window as it is, so a new field is
/// never lost on the way there.
type More = serde_json::Map<String, serde_json::Value>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomWindow {
    pub label: Option<String>,
    pub percent: Option<f64>,
    pub reset_at: Option<i64>,
    #[serde(flatten)]
    pub more: More,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountQuota {
    pub five_hour_percent: Option<f64>,
    pub five_hour_reset_at: Option<i64>,
    pub weekly_percent: Option<f64>,
    pub weekly_reset_at: Option<i64>,
    pub monthly_percent: Option<f64>,
    pub monthly_reset_at: Option<i64>,
    /// Reset tickets left; absent when the Hub does not know.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_credits: Option<i64>,
    /// When those tickets expire (ms since epoch), as far as the Hub knows.
    #[serde(default)]
    pub reset_credit_expiries: Vec<i64>,
    #[serde(default)]
    pub custom_windows: Vec<CustomWindow>,
    #[serde(flatten)]
    pub more: More,
    pub updated_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubAccount {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub id_suffix: String,
    /// The name under which this app keeps what it knows about the account itself. It is made of the Hub's id, which
    /// for a provider with a sign-in comes from the provider's own account: the same after a new sign-in.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub own_id: String,
    pub label: Option<String>,
    pub email: Option<String>,
    pub plan: Option<String>,
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub paused: bool,
    #[serde(default)]
    pub needs_reauth: bool,
    pub health: Option<String>,
    #[serde(default)]
    pub quota_unavailable: bool,
    /// Why the Hub could not read the quota the last time (`rate_limited`, `timeout`, …).
    pub quota_failure: Option<String>,
    pub quota: Option<AccountQuota>,
    /// The three below are worked out here, once for the menu bar, the window and the command line.
    #[serde(default)]
    pub flag: Flag,
    #[serde(default)]
    pub usable: bool,
    pub used_percent: Option<f64>,
    /// When an account that is used up or rate limited may go on (ms since epoch), as far as that is known.
    #[serde(default)]
    pub back_at: Option<i64>,
    pub refused: Option<Refused>,
    /// Its place in the Hub's own list, for one that has no name.
    #[serde(default)]
    pub ordinal: usize,
    /// Its place in the order in which the Hub gives out requests, from 1; none while it gets no request.
    #[serde(default)]
    pub turn: Option<usize>,
    #[serde(flatten)]
    pub more: More,
}

/// The provider refuses this account's requests for a model family, by the Hub's request record. The Hub itself calls
/// such an account healthy.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Refused {
    pub model: String,
    pub since: i64,
    /// Another model family that went through since.
    pub passes: Option<String>,
    #[serde(flatten)]
    pub more: More,
}

/// An account's state, under the names and by the rules of opencodex's account table
/// (`accountFlag` in its `gui/src/provider-workspace/account-quota-table.ts`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Flag {
    #[default]
    Ok,
    Paused,
    Verify,
    Reauth,
    Refused,
    RateLimited,
    QuotaLimited,
    QuotaExhausted,
    QuotaFull,
    Warning,
    Stale,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubSnapshot {
    pub fetched_at: String,
    pub auth_source: String,
    pub providers: HashMap<String, Vec<HubAccount>>,
    /// The providers of which no account can go on.
    #[serde(default)]
    pub out: HashMap<String, Out>,
    #[serde(flatten)]
    pub beside: Beside,
    /// Why this reading failed; what stands above is then that of the last one.
    pub error: Option<String>,
    /// What to say about that. Not every failed reading is worth a word.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trouble: Option<Trouble>,
    /// The Hub's own time of what it said. The same one twice is the same document, handed on while OpenCodex was away.
    #[serde(skip)]
    pub read_at: Option<i64>,
}

/// What the Hub says beside the accounts. It goes on to the window as it is; a Hub that does not say it leaves it out.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beside {
    /// The models each program can ask for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub models: Option<serde_json::Value>,
    /// What was asked last and who answered, over all computers with the same key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answered: Option<serde_json::Value>,
    /// The models the Hub answers in place of others, for everybody who asks it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_map: Option<serde_json::Value>,
    /// The providers of which an account can be added from here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signs_in: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Out {
    /// Every account is used up or rate limited, and none has another trouble.
    pub used_up: bool,
    /// When the first account is back (ms since epoch), as far as that is known.
    pub back_at: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct ResolvedCreds {
    pub read_key: String,
    pub cf_id: String,
    pub cf_secret: String,
    pub source: String,
}

static OVERRIDE_CONFIG_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Pins the config base directory. Mobile has no `dirs` lookup, so the app
/// passes its sandboxed config dir here before the first `load_config()`.
#[cfg_attr(not(any(target_os = "android", target_os = "ios")), allow(dead_code))]
pub fn set_config_dir(dir: PathBuf) {
    let _ = OVERRIDE_CONFIG_DIR.set(dir);
}

fn config_base_dir() -> PathBuf {
    if let Some(dir) = OVERRIDE_CONFIG_DIR.get() {
        return dir.clone();
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        dirs::config_dir().unwrap_or_else(|| PathBuf::from("."))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        PathBuf::from(".")
    }
}

pub fn config_path() -> PathBuf {
    config_base_dir().join("opencodex-bar").join("config.json")
}

pub fn load_config() -> AppConfig {
    let path = config_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
            if cfg.hub_base.trim().is_empty() {
                cfg.hub_base = DEFAULT_HUB_BASE.to_string();
            }
            if cfg.pinned.is_empty() {
                cfg.pinned = AppConfig::default().pinned;
            }
            if cfg.refresh_interval_sec < 15 {
                cfg.refresh_interval_sec = 60;
            }
            return cfg;
        }
    }
    AppConfig::default()
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn short_hostname() -> String {
    if let Ok(out) = Command::new("hostname").output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if let Some(first) = s.split('.').next() {
                if !first.is_empty() {
                    return first.to_string();
                }
            }
        }
    }
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "unknown".to_string())
}

/// Saves what the window changed. The fields that only `setup` on the command line writes come from the file: it may
/// have run after the app read them.
pub fn save_from_window(cfg: &mut AppConfig) -> Result<(), String> {
    cfg.keep_setup_fields(load_config());
    save_config(cfg)
}

/// Mobile cannot spawn `sops`; credentials come from the saved config only.
#[cfg(any(target_os = "android", target_os = "ios"))]
fn try_sops_creds(_cfg: &AppConfig) -> Option<ResolvedCreds> {
    None
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn try_sops_creds(cfg: &AppConfig) -> Option<ResolvedCreds> {
    // The environment wins; the saved paths cover launches without one (Finder, login item).
    let path = |var: &str, saved: &str| {
        std::env::var(var)
            .ok()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| Some(saved.trim().to_string()).filter(|v| !v.is_empty()))
            .map(PathBuf::from)
    };
    let enc = path("OPENCODEX_BAR_SOPS_FILE", &cfg.sops_file)?;
    let age = path("OPENCODEX_BAR_SOPS_KEY_FILE", &cfg.sops_key_file)?;
    if !enc.is_file() || !age.is_file() {
        return None;
    }
    let host = short_hostname();
    let sops_bin = if std::path::Path::new("/opt/homebrew/bin/sops").is_file() {
        "/opt/homebrew/bin/sops"
    } else {
        "sops"
    };
    let cur_path = std::env::var("PATH").unwrap_or_default();
    let new_path = format!("/opt/homebrew/bin:/usr/local/bin:{}", cur_path);
    read_sops_fields(&host, |args| {
        let out = Command::new(sops_bin)
            .args(args)
            .arg(&enc)
            .env("SOPS_AGE_KEY_FILE", &age)
            .env("PATH", &new_path)
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        // SOPS emits an extracted string directly, not a JSON document.
        String::from_utf8(out.stdout).ok()
    })
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn read_sops_fields(
    host: &str,
    mut extract: impl FnMut([&str; 3]) -> Option<String>,
) -> Option<ResolvedCreds> {
    // Other clients share this encrypted file. Never request its root or their keys.
    let read_key = extract(["decrypt", "--extract", r#"["hub-accounts-read-key"]"#])?;
    if read_key.trim().is_empty() {
        return None;
    }
    let cf_id = extract(["decrypt", "--extract", r#"["cf-access-client-id"]"#]).unwrap_or_default();
    let cf_secret =
        extract(["decrypt", "--extract", r#"["cf-access-client-secret"]"#]).unwrap_or_default();
    Some(ResolvedCreds {
        read_key,
        cf_id,
        cf_secret,
        source: format!("sops ({})", host),
    })
}

#[cfg(all(test, not(any(target_os = "android", target_os = "ios"))))]
mod sops_tests {
    use super::read_sops_fields;

    #[test]
    fn only_extracts_bar_fields_never_data_key_or_document_root() {
        let mut paths = Vec::new();
        let creds = read_sops_fields("test", |[command, flag, path]| {
            assert_eq!((command, flag), ("decrypt", "--extract"));
            assert!(!path.contains("data-key"));
            paths.push(path.to_owned());
            Some(format!("fixture-{}", paths.len()))
        })
        .unwrap();
        assert_eq!(
            paths,
            [
                r#"["hub-accounts-read-key"]"#,
                r#"["cf-access-client-id"]"#,
                r#"["cf-access-client-secret"]"#
            ]
        );
        assert_eq!(creds.read_key, "fixture-1");
        assert_eq!(creds.cf_id, "fixture-2");
        assert_eq!(creds.cf_secret, "fixture-3");
    }

    #[test]
    fn missing_read_key_stops_extraction_but_access_fields_are_optional() {
        let mut calls = 0;
        assert!(read_sops_fields("test", |_| {
            calls += 1;
            None
        })
        .is_none());
        assert_eq!(calls, 1);
        let creds = read_sops_fields("test", |[_, _, path]| {
            (path == r#"["hub-accounts-read-key"]"#).then(|| "fixture".to_owned())
        })
        .unwrap();
        assert!(creds.cf_id.is_empty() && creds.cf_secret.is_empty());
    }
}

/// Reads the accounts, from the Hub's reader where there is one and else from opencodex itself.
pub async fn fetch_hub_snapshot(cfg: &AppConfig, cached_creds: Option<&ResolvedCreds>, force: bool) -> HubSnapshot {
    let creds = cached_creds.cloned().or_else(|| resolve_creds(cfg));
    let mut snap = match &creds {
        Some(creds) if plain::is_plain(creds) => plain::read(cfg, creds, force).await,
        _ => read_reader(cfg, creds.as_ref(), force).await,
    };
    // A Read Key is saved, and there is no reader here that knows it.
    if snap.error.as_deref().is_some_and(|e| plain::NO_READER.contains(&e)) {
        if let Some(own) = plain::creds(cfg) {
            snap = plain::read(cfg, &own, force).await;
        }
    }
    if let Some(error) = snap.error.take() {
        snap.error = Some(plain::why(cfg, error).await);
    }
    snap
}

pub async fn switch_hub_account(cfg: &AppConfig, creds: &ResolvedCreds, provider: &str, id_suffix: &str) -> Result<(), String> {
    if plain::is_plain(creds) {
        return plain::switch(cfg, creds, provider, id_suffix).await;
    }
    let switched = switch_at_reader(cfg, creds, provider, id_suffix).await;
    // The reader names its reason; without one it is not there.
    match (&switched, plain::creds(cfg)) {
        (Err(e), Some(own)) if ["err:switch_failed:401:", "err:switch_failed:404:"].contains(&e.as_str()) => {
            plain::switch(cfg, &own, provider, id_suffix).await
        }
        _ => switched,
    }
}

pub fn resolve_creds(cfg: &AppConfig) -> Option<ResolvedCreds> {
    if !cfg.read_key.trim().is_empty() {
        return Some(ResolvedCreds {
            read_key: cfg.read_key.trim().to_string(),
            cf_id: cfg.cf_access_client_id.trim().to_string(),
            cf_secret: cfg.cf_access_client_secret.trim().to_string(),
            source: "manual".to_string(),
        });
    }
    try_sops_creds(cfg).or_else(|| plain::creds(cfg))
}

pub fn own_id(provider: &str, id: &str) -> String {
    if id.is_empty() {
        return String::new();
    }
    Sha256::digest(format!("{provider}\0{id}")).iter().take(12).map(|byte| format!("{byte:02x}")).collect()
}

/// opencodex names the 5-hour window of a Codex account `short…`, as its store does; its own dashboard reads both names.
fn short_is_five_hours(q: &mut AccountQuota) {
    if q.five_hour_percent.is_none() {
        q.five_hour_percent = q.more.get("shortPercent").and_then(|v| v.as_f64());
        q.five_hour_reset_at = q.more.get("shortResetAt").and_then(|v| v.as_i64()).or(q.five_hour_reset_at);
    }
}

pub fn normalize_accounts(mut raw: HashMap<String, Vec<HubAccount>>, now_ms: i64) -> HashMap<String, Vec<HubAccount>> {
    for (provider, accs) in raw.iter_mut() {
        for (i, a) in accs.iter_mut().enumerate() {
            a.ordinal = i + 1;
            a.quota.iter_mut().for_each(short_is_five_hours);
            a.flag = flag(a, now_ms);
            a.back_at = back_at(a, now_ms);
            a.usable = matches!(a.flag, Flag::Ok | Flag::Warning | Flag::Stale);
            a.used_percent = a.quota.as_ref().and_then(headline);
        }
        put_in_order(provider, accs, now_ms);
        for a in accs.iter_mut() {
            if a.id_suffix.is_empty() && !a.id.is_empty() {
                let chars: Vec<char> = a.id.chars().collect();
                let start = chars.len().saturating_sub(4);
                a.id_suffix = chars[start..].iter().collect();
            }
            a.own_id = own_id(provider, &a.id);
            // Never retain full upstream account ID in memory/UI
            a.id.clear();
            if let Some(row) = a.more.get_mut("hub").and_then(|row| row.as_object_mut()) {
                row.remove("id");
                row.remove("slotId");
            }
        }
    }
    raw
}

/// Puts the accounts in the order in which the Hub uses them, and those that get no request after them: the used-up
/// ones by their return, then those that wait for a person, then the paused ones.
///
/// The Hub fills one account after the other ("fill-first", `pickNextFillFirstAnthropicAccount` in opencodex's
/// `anthropic-routing.ts`, `stableGenericRoster` in its `generic-account-failover.ts`): the active one, then round the
/// ring of the account ids in alphabetical order. Of the Codex accounts it takes the least used one next. A higher
/// `priority` goes first with both.
fn put_in_order(provider: &str, accs: &mut [HubAccount], now_ms: i64) {
    let mut ring: Vec<String> = accs.iter().map(|a| a.id.to_lowercase()).collect();
    ring.sort();
    let place = |a: &HubAccount| ring.iter().position(|id| *id == a.id.to_lowercase()).unwrap_or(0);
    let start = accs.iter().find(|a| a.active).map_or(0, place);
    let priority = |a: &HubAccount| a.more.get("hub").and_then(|row| row["priority"].as_i64()).unwrap_or(0);
    let key = |a: &HubAccount| {
        let group = match a.flag {
            _ if gets_requests(a, now_ms) => 0,
            Flag::Paused => 3,
            Flag::Refused | Flag::Reauth | Flag::Verify => 2,
            _ => 1,
        };
        let used = if provider == "openai" && !a.active { a.used_percent.unwrap_or(0.0).round() as i64 } else { 0 };
        let round = (place(a) + ring.len() - start) % ring.len();
        (group, if group == 0 { -priority(a) } else { a.back_at.unwrap_or(i64::MAX) }, used, round)
    };
    accs.sort_by_cached_key(key);
    for (i, a) in accs.iter_mut().enumerate() {
        a.turn = gets_requests(a, now_ms).then_some(i + 1);
    }
}

/// Whether the Hub sends requests to an account. One whose requests the provider refuses still gets them: the Hub
/// itself calls it healthy.
fn gets_requests(a: &HubAccount, now_ms: i64) -> bool {
    let full = a.quota.as_ref().is_some_and(|q| quota_flag(q, now_ms).is_some());
    a.usable || (a.flag == Flag::Refused && !full && a.health.as_deref().unwrap_or("Healthy") == "Healthy")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawHubResponse {
    read_at: Option<i64>,
    providers: HashMap<String, Vec<HubAccount>>,
    #[serde(flatten)]
    beside: Beside,
}

/// Longer than the Hub gives a provider that does not answer: the accounts must show then too.
const HUB_TIMEOUT: Duration = Duration::from_secs(25);

/// The Hub writes its model lists anew after a switch, or hands a code to the provider, and its reader waits a minute for that.
const CHANGE_TIMEOUT: Duration = Duration::from_secs(90);

/// Address of the accounts read. `force` asks the Hub to read the providers again instead of
/// answering from what it holds; only a person's refresh sends it, never the poll.
fn hub_accounts_url(hub_base: &str, force: bool) -> String {
    let base = format!("{}/v1/hub-accounts", hub_base.trim_end_matches('/'));
    if force {
        format!("{}?refresh=1", base)
    } else {
        base
    }
}

fn hub_request(creds: &ResolvedCreds, method: reqwest::Method, url: &str) -> Result<reqwest::RequestBuilder, String> {
    let client = reqwest::Client::builder()
        .timeout(HUB_TIMEOUT)
        .user_agent("opencodex-bar/0.1")
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client
        .request(method, url)
        .header("x-opencodex-hub-accounts-key", &creds.read_key)
        .header("accept", "application/json");
    if !creds.cf_id.is_empty() && !creds.cf_secret.is_empty() {
        req = req
            .header("cf-access-client-id", &creds.cf_id)
            .header("cf-access-client-secret", &creds.cf_secret);
    }
    Ok(req)
}

async fn read_hub<T: serde::de::DeserializeOwned>(url: &str, creds: &ResolvedCreds) -> Result<T, String> {
    let req = hub_request(creds, reqwest::Method::GET, url)?;
    let resp = req.send().await.map_err(|e| format!("err:connect:{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("err:http:{}", resp.status().as_u16()));
    }
    resp.json().await.map_err(|e| format!("err:json_parse:{}", e))
}

/// The accounts as the Hub's own reader gives them.
pub async fn read_reader(
    cfg: &AppConfig,
    cached_creds: Option<&ResolvedCreds>,
    force: bool,
) -> HubSnapshot {
    let mut snap = HubSnapshot {
        fetched_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        auth_source: "none".to_string(),
        providers: HashMap::new(),
        out: HashMap::new(),
        beside: Beside::default(),
        error: None,
        trouble: None,
        read_at: None,
    };
    let Some(creds) = cached_creds.cloned().or_else(|| resolve_creds(cfg)) else {
        snap.error = Some("err:no_auth_key".to_string());
        return snap;
    };
    snap.auth_source = creds.source.clone();
    match read_hub::<RawHubResponse>(&hub_accounts_url(&cfg.hub_base, force), &creds).await {
        Ok(read) => {
            snap.providers = normalize_accounts(read.providers, chrono::Utc::now().timestamp_millis());
            snap.out = snap.providers.iter().filter_map(|(id, accs)| Some((id.clone(), all_out(accs)?))).collect();
            snap.beside = read.beside;
            snap.read_at = read.read_at;
            // A clock of the Hub that is ahead must not name a time to come.
            if let Some(at) = read.read_at.and_then(chrono::DateTime::from_timestamp_millis).filter(|at| *at < chrono::Utc::now()) {
                snap.fetched_at = at.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
            }
        }
        Err(e) => snap.error = Some(e),
    }
    snap
}

/// Asks the Hub's reader for a change; a refusal is `<what>:<status>:<the reader's word for it>`.
async fn ask_hub(cfg: &AppConfig, creds: &ResolvedCreds, path: &str, body: serde_json::Value, what: &str) -> Result<serde_json::Value, String> {
    let url = format!("{}{}", hub_accounts_url(&cfg.hub_base, false), path);
    let req = hub_request(creds, reqwest::Method::POST, &url)?.timeout(CHANGE_TIMEOUT).json(&body);
    let resp = req.send().await.map_err(|e| format!("err:connect:{e}"))?;
    let status = resp.status();
    let body: serde_json::Value = resp.json().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("{}:{}:{}", what, status.as_u16(), body["error"].as_str().unwrap_or_default()));
    }
    Ok(body)
}

async fn switch_at_reader(
    cfg: &AppConfig,
    creds: &ResolvedCreds,
    provider: &str,
    id_suffix: &str,
) -> Result<(), String> {
    let body = serde_json::json!({ "provider": provider, "idSuffix": id_suffix });
    ask_hub(cfg, creds, "/switch", body, "err:switch_failed").await.map(drop)
}

/// What opencodex's accounts page offers for one account beside the switch.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccountChange {
    Pause(bool),
    /// 1 before the others, 0 as they come, -1 after them.
    Order(i8),
}

pub async fn change_account(cfg: &AppConfig, creds: &ResolvedCreds, provider: &str, id_suffix: &str, change: AccountChange) -> Result<(), String> {
    let (path, field, value) = match change {
        AccountChange::Pause(paused) => ("/pause", "paused", serde_json::json!(paused)),
        AccountChange::Order(order) => ("/order", "order", serde_json::json!(order)),
    };
    let body = serde_json::json!({ "provider": provider, "idSuffix": id_suffix, field: value });
    ask_hub(cfg, creds, path, body, "err:account").await.map(drop)
}

/// A sign-in that the Hub began and whose page the person opens here. The Hub keeps the token; `code` is one to type on that
/// page, or none where the page shows one to paste here (`pastes`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignIn {
    pub id: String,
    /// `waiting`, `done` or `failed`.
    pub state: String,
    pub reason: Option<String>,
    pub url: Option<String>,
    pub code: Option<String>,
    #[serde(default)]
    pub pastes: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignInAnswer {
    sign_in: SignIn,
}

async fn ask_sign_in(cfg: &AppConfig, creds: &ResolvedCreds, step: &str, body: serde_json::Value) -> Result<SignIn, String> {
    let answer = ask_hub(cfg, creds, &format!("/sign-in{step}"), body, "err:sign_in").await?;
    serde_json::from_value::<SignInAnswer>(answer).map(|a| a.sign_in).map_err(|e| format!("err:json_parse:{e}"))
}

/// Without an account of the Hub (`id_suffix`) the sign-in adds one.
pub async fn start_sign_in(cfg: &AppConfig, creds: &ResolvedCreds, provider: &str, id_suffix: Option<&str>) -> Result<SignIn, String> {
    ask_sign_in(cfg, creds, "", serde_json::json!({ "provider": provider, "idSuffix": id_suffix })).await
}

/// Hands over the code that the provider's page showed, or gives the sign-in up.
pub async fn end_sign_in(cfg: &AppConfig, creds: &ResolvedCreds, id: &str, code: Option<&str>) -> Result<SignIn, String> {
    let step = if code.is_some() { "/code" } else { "/cancel" };
    ask_sign_in(cfg, creds, step, serde_json::json!({ "id": id, "code": code })).await
}

/// How a sign-in stands; `None` when the Hub no longer knows it.
pub async fn read_sign_in(cfg: &AppConfig, creds: &ResolvedCreds, id: &str) -> Result<Option<SignIn>, String> {
    let url = format!("{}/sign-in?id={id}", hub_accounts_url(&cfg.hub_base, false));
    match read_hub::<SignInAnswer>(&url, creds).await {
        Ok(answer) => Ok(Some(answer.sign_in)),
        Err(e) if e == "err:http:404" => Ok(None),
        Err(e) => Err(e),
    }
}

/// One entry of the Hub's model map, for everybody who asks the Hub.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MapWish {
    pub from: String,
    /// The model that answers in its place; `None` ends the entry.
    pub to: Option<String>,
    /// What the map said when the person decided. Another computer may have changed it since: the Hub compares.
    pub was: Option<String>,
}

pub async fn change_model_map(cfg: &AppConfig, creds: &ResolvedCreds, wish: &MapWish) -> Result<(), String> {
    ask_hub(cfg, creds, "/model-map", serde_json::json!(wish), "err:model_map").await.map(drop)
}

fn model_list_url(cfg: &AppConfig) -> String {
    format!("{}/model-list", hub_accounts_url(&cfg.hub_base, false))
}

/// Every model of the Hub with its switch, as the Hub's reader gives it.
pub async fn read_model_list(cfg: &AppConfig, creds: &ResolvedCreds) -> Result<serde_json::Value, String> {
    if plain::is_plain(creds) {
        return plain_models::read(cfg, creds).await;
    }
    let read = read_hub(&model_list_url(cfg), creds).await;
    match (&read, plain::creds(cfg)) {
        (Err(e), Some(own)) if plain::NO_READER.contains(&e.as_str()) => plain_models::read(cfg, &own).await,
        _ => read,
    }
}

/// Sends the switches that a person pressed, or `undo` as the Hub gave it. The answer is the list as it stands then; with
/// an `error` in it when only a part went through.
pub async fn change_model_list(cfg: &AppConfig, creds: &ResolvedCreds, wish: &serde_json::Value) -> Result<serde_json::Value, String> {
    if plain::is_plain(creds) {
        return plain_models::change(cfg, creds, wish).await;
    }
    let req = hub_request(creds, reqwest::Method::POST, &model_list_url(cfg))?.timeout(CHANGE_TIMEOUT).json(wish);
    let resp = req.send().await.map_err(|e| format!("err:connect:{e}"))?;
    let status = resp.status().as_u16();
    let body: serde_json::Value = resp.json().await.unwrap_or_default();
    if body["models"].is_array() {
        return Ok(body);
    }
    // The reader names its reason; without one it is not there.
    match (body["error"].as_str(), plain::creds(cfg)) {
        (None, Some(own)) if [401, 404].contains(&status) => plain_models::change(cfg, &own, wish).await,
        (reason, _) => Err(format!("err:model_list:{status}:{}", reason.unwrap_or_default())),
    }
}

/// opencodex's pools of windows with a name of their own (`QUOTA_POOLS`), by the label of their 5-hour window.
const POOLS: [&str; 3] = ["Gem", "Cla", "Argon"];

/// Codex gives its times in seconds.
pub fn epoch_ms(at: i64) -> i64 {
    if at < 100_000_000_000 { at * 1000 } else { at }
}

/// The measured windows of a named pool: its 5-hour window and its week.
fn pool_windows<'a>(q: &'a AccountQuota, pool: &'a str) -> impl Iterator<Item = &'a CustomWindow> {
    q.custom_windows.iter().filter(move |w| {
        let label = w.label.as_deref().unwrap_or("");
        w.percent.is_some() && (label == pool || label.strip_suffix(" (Weekly)") == Some(pool))
    })
}

/// A window at 100 % that has not reset yet: `Some(true)` when its reset time is known.
fn full(percent: Option<f64>, reset_at: Option<i64>, now_ms: i64) -> Option<bool> {
    percent.filter(|p| *p >= 100.0)?;
    match reset_at.map(epoch_ms) {
        Some(at) if at <= now_ms => None,
        at => Some(at.is_some()),
    }
}

/// Used up when a window of the whole account is full, or when every named pool has a full window.
fn quota_flag(q: &AccountQuota, now_ms: i64) -> Option<Flag> {
    let word = |known: bool| if known { Flag::QuotaExhausted } else { Flag::QuotaFull };
    let account: Vec<bool> = [
        full(q.weekly_percent, q.weekly_reset_at, now_ms),
        full(q.monthly_percent, q.monthly_reset_at, now_ms),
        full(q.five_hour_percent, q.five_hour_reset_at, now_ms),
    ]
    .into_iter()
    .flatten()
    .collect();
    if !account.is_empty() {
        return Some(word(account.contains(&true)));
    }
    let pools: Vec<Option<bool>> = POOLS
        .iter()
        .filter_map(|pool| {
            let windows: Vec<_> = pool_windows(q, pool).collect();
            (!windows.is_empty())
                .then(|| windows.iter().filter_map(|w| full(w.percent, w.reset_at, now_ms)).max())
        })
        .collect();
    let spent: Vec<bool> = pools.iter().flatten().copied().collect();
    (!pools.is_empty() && spent.len() == pools.len()).then(|| word(!spent.contains(&false)))
}

fn flag(a: &HubAccount, now_ms: i64) -> Flag {
    let health = a.health.as_deref().unwrap_or("Healthy");
    if a.paused {
        return Flag::Paused;
    }
    match health {
        "Verification required" => return Flag::Verify,
        "Reauthentication required" | "Account suspended" => return Flag::Reauth,
        _ if a.needs_reauth => return Flag::Reauth,
        _ if a.refused.is_some() => return Flag::Refused,
        _ => {}
    }
    // The Hub holds a used-up account as "Rate limited" too: a full window says more.
    if let Some(flag) = a.quota.as_ref().and_then(|q| quota_flag(q, now_ms)) {
        return flag;
    }
    match health {
        "Rate limited" => return Flag::RateLimited,
        "Quota limited" => return Flag::QuotaLimited,
        _ => {}
    }
    if health != "Healthy" || (a.quota_failure.is_some() && a.quota.is_some()) {
        return Flag::Warning;
    }
    if a.quota_unavailable || a.quota_failure.is_some() {
        return Flag::Stale;
    }
    Flag::Ok
}

/// When the full windows of a quota have reset: the last of the whole account, or of the first named pool to be free again.
fn quota_back_at(q: &AccountQuota, now_ms: i64) -> Option<i64> {
    let last = |windows: &mut dyn Iterator<Item = (Option<f64>, Option<i64>)>| -> Option<i64> {
        let ends: Vec<Option<i64>> = windows
            .filter(|(percent, reset)| full(*percent, *reset, now_ms).is_some())
            .map(|(_, reset)| reset.map(epoch_ms))
            .collect();
        ends.into_iter().collect::<Option<Vec<i64>>>()?.into_iter().max()
    };
    last(&mut [(q.weekly_percent, q.weekly_reset_at), (q.monthly_percent, q.monthly_reset_at), (q.five_hour_percent, q.five_hour_reset_at)].into_iter())
        .or_else(|| POOLS.iter().filter_map(|pool| last(&mut pool_windows(q, pool).map(|w| (w.percent, w.reset_at)))).min())
}

fn back_at(a: &HubAccount, now_ms: i64) -> Option<i64> {
    if !USED_UP.contains(&a.flag) {
        return None;
    }
    let until = a.more.get("hub").and_then(|row| row["health"]["until"].as_str());
    let until = until.and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()).map(|t| t.timestamp_millis());
    until.max(a.quota.as_ref().and_then(|q| quota_back_at(q, now_ms))).filter(|at| *at > now_ms)
}

/// The states that end by themselves.
const USED_UP: [Flag; 4] = [Flag::RateLimited, Flag::QuotaLimited, Flag::QuotaExhausted, Flag::QuotaFull];

pub fn all_out(accs: &[HubAccount]) -> Option<Out> {
    (!accs.is_empty() && !accs.iter().any(|a| a.usable)).then(|| Out {
        used_up: accs.iter().all(|a| USED_UP.contains(&a.flag)),
        back_at: accs.iter().filter_map(|a| a.back_at).min(),
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Window {
    FiveHours,
    Week,
    Month,
    Other,
}

/// The windows that stand for an account in the menu bar, 5 hours before the week, each with its share and its reset:
/// those of the whole account, else of its first named pool, else the first other one. The window's `accountWindows`
/// does the same.
pub fn account_windows(q: &AccountQuota) -> Vec<(Window, f64, Option<i64>)> {
    let measured = |windows: &[(Window, Option<f64>, Option<i64>)]| -> Vec<(Window, f64, Option<i64>)> {
        windows.iter().filter_map(|(w, p, at)| Some((*w, (*p)?.clamp(0.0, 100.0), at.map(epoch_ms)))).collect()
    };
    let whole = measured(&[
        (Window::FiveHours, q.five_hour_percent, q.five_hour_reset_at),
        (Window::Week, q.weekly_percent, q.weekly_reset_at),
        (Window::Month, q.monthly_percent, q.monthly_reset_at),
    ]);
    if !whole.is_empty() {
        return whole;
    }
    let named = |pool: &&str| {
        let mut windows: Vec<_> = pool_windows(q, pool).collect();
        windows.sort_by_key(|w| w.label.as_deref() != Some(*pool));
        measured(&windows.iter().map(|w| (if w.label.as_deref() == Some(*pool) { Window::FiveHours } else { Window::Week }, w.percent, w.reset_at)).collect::<Vec<_>>())
    };
    POOLS.iter().map(|pool| named(&pool)).find(|windows| !windows.is_empty()).unwrap_or_else(|| {
        q.custom_windows.iter().filter(|w| w.percent.is_some()).take(1).flat_map(|w| measured(&[(Window::Other, w.percent, w.reset_at)])).collect()
    })
}

/// The one share that stands for an account, chosen as in opencodex's header (`pickHeadline`):
/// a full window of the whole account first, then weekly, monthly, 5-hour, then the first other window.
pub fn headline(q: &AccountQuota) -> Option<f64> {
    let account = [q.weekly_percent, q.monthly_percent, q.five_hour_percent];
    let mut account = account.into_iter().flatten();
    let first = account.clone().next();
    account
        .find(|p| *p >= 100.0)
        .or(first)
        .or_else(|| q.custom_windows.iter().find_map(|w| w.percent))
        .map(|p| p.clamp(0.0, 100.0))
}

impl HubSnapshot {
    /// A failed read keeps the last accounts and the time they were read, and says that it failed.
    pub fn or_last(mut self, last: Option<&HubSnapshot>) -> Self {
        if let (Some(_), Some(last)) = (&self.error, last) {
            self.providers = last.providers.clone();
            self.out = last.out.clone();
            self.beside = last.beside.clone();
            self.fetched_at = last.fetched_at.clone();
            self.read_at = last.read_at;
        }
        self
    }

    /// The Hub was not reached, or the server before it had nothing behind it. Such a reading may work a moment later.
    pub fn is_missed(&self) -> bool {
        self.error.as_deref().is_some_and(|e| e.starts_with("err:connect:") || e.starts_with("err:http:5"))
    }
}

/// Whether OpenCodex itself does not run: nobody listens at the address the programs of this computer use, or the
/// server before it has nothing behind it. Asked only after a failed reading; `/healthz` needs no key and changes
/// nothing. No answer at all may be the network of this computer, so it is not taken for OpenCodex.
pub async fn opencodex_is_off(cfg: &AppConfig) -> bool {
    let base = [&cfg.client_base, &cfg.hub_base].into_iter().map(|b| b.trim().trim_end_matches('/')).find(|b| !b.is_empty());
    let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(5)).build() else { return false };
    match client.get(format!("{}/healthz", base.unwrap_or(DEFAULT_HUB_BASE))).send().await {
        Ok(answer) => matches!(answer.status().as_u16(), 502..=504),
        Err(e) => std::iter::successors(Some(&e as &dyn std::error::Error), |e| e.source())
            .filter_map(|e| e.downcast_ref::<std::io::Error>())
            .any(|e| e.kind() == std::io::ErrorKind::ConnectionRefused),
    }
}

#[cfg(test)]
mod account_tests {
    use super::*;

    const NOW: i64 = 1_798_000_000_000;

    /// An account as the Hub sends it, as the window receives it.
    fn account(json: serde_json::Value) -> HubAccount {
        let raw = HashMap::from([("p".to_string(), vec![serde_json::from_value(json).unwrap()])]);
        normalize_accounts(raw, NOW).remove("p").unwrap().remove(0)
    }

    fn quota(json: serde_json::Value) -> HubAccount {
        account(serde_json::json!({ "health": "Healthy", "quota": json }))
    }

    #[test]
    fn share_is_what_is_used_and_a_full_window_leads() {
        assert_eq!(quota(serde_json::json!({"fiveHourPercent": 15, "weeklyPercent": 2})).used_percent, Some(2.0));
        assert_eq!(quota(serde_json::json!({"fiveHourPercent": 100, "weeklyPercent": 2})).used_percent, Some(100.0));
        assert_eq!(quota(serde_json::json!({"monthlyPercent": 7, "customWindows": [{"label": "API usage", "percent": 90}]})).used_percent, Some(7.0));
        assert_eq!(quota(serde_json::json!({"customWindows": [{"label": "Gem", "percent": 0}, {"label": "Cla", "percent": 100}]})).used_percent, Some(0.0));
        assert_eq!(quota(serde_json::Value::Null).used_percent, None);
    }

    #[test]
    fn five_hours_stand_before_the_week_and_one_window_stands_alone() {
        let shown = |json: serde_json::Value| account_windows(&quota(json).quota.unwrap()).into_iter().map(|(w, used, _)| (w, used)).collect::<Vec<_>>();
        use Window::*;
        assert_eq!(shown(serde_json::json!({"weeklyPercent": 31, "fiveHourPercent": 95})), [(FiveHours, 95.0), (Week, 31.0)]);
        assert_eq!(shown(serde_json::json!({"weeklyPercent": 31})), [(Week, 31.0)]);
        assert_eq!(shown(serde_json::json!({"weeklyPercent": 20, "shortPercent": 35})), [(FiveHours, 35.0), (Week, 20.0)]);
        assert_eq!(shown(serde_json::json!({"monthlyPercent": 7, "customWindows": [{"label": "API usage", "percent": 90}]})), [(Month, 7.0)]);
        let pools = serde_json::json!({"customWindows": [{"label": "Gem (Weekly)", "percent": 14}, {"label": "Gem", "percent": 6}, {"label": "Cla", "percent": 90}]});
        assert_eq!(shown(pools), [(FiveHours, 6.0), (Week, 14.0)]);
        assert_eq!(shown(serde_json::json!({"customWindows": [{"label": "API usage", "percent": 90}, {"label": "Other", "percent": 1}]})), [(Other, 90.0)]);
        assert_eq!(shown(serde_json::json!({"resetCredits": 1})), []);
    }

    #[test]
    fn a_full_five_hour_window_of_a_codex_account_uses_it_up_as_well() {
        let reset = (NOW + 3_600_000) / 1000;
        let a = quota(serde_json::json!({"weeklyPercent": 20, "shortPercent": 100, "shortResetAt": reset, "shortWindowSeconds": 18000}));
        assert_eq!((a.flag, a.usable, a.used_percent, a.back_at), (Flag::QuotaExhausted, false, Some(100.0), Some(reset * 1000)));
        let free = quota(serde_json::json!({"weeklyPercent": 20, "shortPercent": 35, "shortResetAt": reset}));
        assert_eq!((free.flag, free.quota.unwrap().five_hour_percent), (Flag::Ok, Some(35.0)));
    }

    #[test]
    fn any_full_window_of_the_account_uses_it_up_until_its_reset() {
        let full = |reset: i64| quota(serde_json::json!({"fiveHourPercent": 3, "weeklyPercent": 100, "weeklyResetAt": reset})).flag;
        assert_eq!(full(NOW + 60_000), Flag::QuotaExhausted);
        assert_eq!(full((NOW + 60_000) / 1000), Flag::QuotaExhausted);
        assert_eq!(full(NOW - 60_000), Flag::Ok);
        assert_eq!(quota(serde_json::json!({"weeklyPercent": 100})).flag, Flag::QuotaFull);
    }

    #[test]
    fn named_pools_use_an_account_up_only_together() {
        let pools = |gem: i64, cla: i64| {
            quota(serde_json::json!({"customWindows": [
                {"label": "Gem", "percent": 0, "resetAt": NOW + 1}, {"label": "Gem (Weekly)", "percent": gem, "resetAt": NOW + 1},
                {"label": "Cla (Weekly)", "percent": cla, "resetAt": NOW + 1}]}))
            .flag
        };
        assert_eq!(pools(20, 100), Flag::Ok);
        assert_eq!(pools(100, 100), Flag::QuotaExhausted);
        // A window outside opencodex's pools (Cursor) does not decide.
        assert_eq!(quota(serde_json::json!({"customWindows": [{"label": "API usage", "percent": 100}]})).flag, Flag::Ok);
    }

    #[test]
    fn state_comes_before_quota_and_a_refused_read_is_a_warning() {
        let with = |extra: serde_json::Value| {
            let mut json = serde_json::json!({"health": "Healthy", "quota": {"weeklyPercent": 100}});
            json.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            account(json).flag
        };
        assert_eq!(with(serde_json::json!({"paused": true, "needsReauth": true})), Flag::Paused);
        assert_eq!(with(serde_json::json!({"needsReauth": true, "health": "Refresh failed"})), Flag::Reauth);
        assert_eq!(with(serde_json::json!({"health": "Rate limited"})), Flag::QuotaFull);
        assert_eq!(with(serde_json::json!({"health": "Rate limited", "quota": {"weeklyPercent": 60}})), Flag::RateLimited);
        assert_eq!(with(serde_json::json!({"quota": {"weeklyPercent": 97}, "refused": {"model": "opus", "since": 1}})), Flag::Refused);
        assert_eq!(with(serde_json::json!({"quota": {"weeklyPercent": 5}, "quotaFailure": "rate_limited"})), Flag::Warning);
        assert_eq!(with(serde_json::json!({"quota": null, "quotaUnavailable": true})), Flag::Stale);
        assert_eq!(with(serde_json::json!({"quota": null})), Flag::Ok);
    }

    /// The document of the Hub's reader for recorded answers of opencodex with invented accounts.
    const RECORDED: &str = include_str!("../../ui/test/hub-accounts.json");

    fn recorded() -> (serde_json::Value, HashMap<String, Vec<HubAccount>>) {
        let document: serde_json::Value = serde_json::from_str(RECORDED).unwrap();
        let raw: RawHubResponse = serde_json::from_value(document.clone()).unwrap();
        (document["providers"].clone(), normalize_accounts(raw.providers, 1_795_842_000_000))
    }

    /// The fields of `given` that `shown` lacks or changed; a null says nothing.
    fn lost(given: &serde_json::Value, shown: &serde_json::Value, at: String, found: &mut Vec<String>) {
        match given {
            serde_json::Value::Null => {}
            serde_json::Value::Object(fields) => fields.iter().for_each(|(k, v)| lost(v, &shown[k], format!("{at}.{k}"), found)),
            serde_json::Value::Array(items) => items.iter().enumerate().for_each(|(i, v)| lost(v, &shown[i], format!("{at}[{i}]"), found)),
            _ if given.as_f64().is_some() && given.as_f64() == shown.as_f64() => {}
            _ if given != shown => found.push(at),
            _ => {}
        }
    }

    #[test]
    fn everything_the_reader_sends_reaches_the_window_but_the_account_ids() {
        let (given, mut shown) = recorded();
        for accs in shown.values_mut() {
            accs.sort_by_key(|a| a.ordinal);
        }
        let mut found = Vec::new();
        lost(&given, &serde_json::to_value(shown).unwrap(), String::new(), &mut found);
        found.retain(|at| !(at.ends_with(".id") || at.ends_with(".hub.slotId")));
        assert_eq!(found, Vec::<String>::new());
    }

    #[test]
    fn what_the_reader_says_beside_the_accounts_reaches_the_window_unchanged() {
        let document: serde_json::Value = serde_json::from_str(RECORDED).unwrap();
        let raw: RawHubResponse = serde_json::from_value(document.clone()).unwrap();
        let shown = serde_json::to_value(raw.beside).unwrap();
        for field in ["models", "answered", "modelMap"] {
            assert_eq!(shown[field], document[field], "{field}");
        }
        let without: RawHubResponse = serde_json::from_value(serde_json::json!({"providers": {}})).unwrap();
        assert_eq!(serde_json::to_value(without.beside).unwrap(), serde_json::json!({}));
    }

    #[test]
    fn all_accounts_out_each_for_its_own_reason() {
        let claude = &recorded().1["anthropic"];
        let states: Vec<_> = claude.iter().map(|a| (a.flag, a.back_at)).collect();
        assert_eq!(states, [(Flag::Refused, None), (Flag::QuotaExhausted, Some(1_795_853_400_000)), (Flag::Paused, None)]);
        assert_eq!(all_out(claude), Some(Out { used_up: false, back_at: Some(1_795_853_400_000) }));
        assert_eq!(all_out(&claude[1..2]).map(|o| o.used_up), Some(true));
        assert_eq!(all_out(&recorded().1["cursor"]), None);
        assert_eq!(all_out(&[]), None);
    }

    /// The accounts of a provider as they stand in the window: id and turn.
    fn stand(provider: &str, accs: serde_json::Value) -> Vec<(String, Option<usize>)> {
        let raw = HashMap::from([(provider.to_string(), serde_json::from_value(accs).unwrap())]);
        let shown = normalize_accounts(raw, NOW).remove(provider).unwrap();
        shown.into_iter().map(|a| (a.id_suffix, a.turn)).collect()
    }

    fn turns(expected: &[(&str, Option<usize>)]) -> Vec<(String, Option<usize>)> {
        expected.iter().map(|(id, turn)| (id.to_string(), *turn)).collect()
    }

    #[test]
    fn accounts_stand_in_the_order_in_which_the_hub_uses_them() {
        let acc = |id: &str, more: serde_json::Value| {
            let mut a = serde_json::json!({"id": id, "health": "Healthy"});
            a.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            a
        };
        let used = |percent: i64| serde_json::json!({"quota": {"weeklyPercent": percent, "weeklyResetAt": NOW + 1000 - percent}});
        // The list's own order says nothing: after the active one the ring of the ids goes on, and starts again.
        let ring = serde_json::json!([acc("d", used(1)), acc("a", used(2)), acc("c", serde_json::json!({"active": true})), acc("b", used(3))]);
        assert_eq!(stand("anthropic", ring.clone()), turns(&[("c", Some(1)), ("d", Some(2)), ("a", Some(3)), ("b", Some(4))]));
        assert_eq!(stand("openai", ring), turns(&[("c", Some(1)), ("d", Some(2)), ("a", Some(3)), ("b", Some(4))]));
        let codex = serde_json::json!([acc("a", used(50)), acc("b", used(10)), acc("c", serde_json::json!({"active": true}))]);
        assert_eq!(stand("openai", codex), turns(&[("c", Some(1)), ("b", Some(2)), ("a", Some(3))]));
        let first = serde_json::json!([acc("a", serde_json::json!({"active": true})), acc("b", serde_json::json!({"hub": {"priority": 5}}))]);
        assert_eq!(stand("anthropic", first), turns(&[("b", Some(1)), ("a", Some(2))]));
    }

    #[test]
    fn accounts_that_get_no_request_stand_last_the_first_to_return_first() {
        let full = |id: &str, back: i64, active: bool| serde_json::json!({"id": id, "active": active, "health": "Rate limited", "quota": {"fiveHourPercent": 100, "fiveHourResetAt": NOW + back}});
        let accs = serde_json::json!([
            {"id": "a", "paused": true}, full("b", 9, true), {"id": "c", "needsReauth": true}, full("d", 5, false), {"id": "e", "health": "Healthy"},
            {"id": "f", "health": "Healthy", "refused": {"model": "opus", "since": NOW}},
        ]);
        // The Hub goes on sending to an account that the provider refuses.
        assert_eq!(stand("anthropic", accs), turns(&[("e", Some(1)), ("f", Some(2)), ("d", None), ("b", None), ("c", None), ("a", None)]));
    }

    #[test]
    fn a_used_up_account_is_back_when_its_last_full_window_has_reset() {
        let back = |json| quota(json).back_at;
        assert_eq!(back(serde_json::json!({"fiveHourPercent": 100, "fiveHourResetAt": NOW + 5, "weeklyPercent": 100, "weeklyResetAt": NOW + 9})), Some(NOW + 9));
        assert_eq!(back(serde_json::json!({"fiveHourPercent": 100, "fiveHourResetAt": NOW + 5, "weeklyPercent": 100})), None);
        assert_eq!(back(serde_json::json!({"weeklyPercent": 60, "weeklyResetAt": NOW + 9})), None);
        // Named pools: usable again with the first of them.
        assert_eq!(back(serde_json::json!({"customWindows": [{"label": "Gem", "percent": 100, "resetAt": NOW + 9}, {"label": "Cla", "percent": 100, "resetAt": NOW + 5}]})), Some(NOW + 5));
    }

    #[test]
    fn a_failed_read_keeps_the_last_accounts_and_their_time() {
        let snap = |at: &str, error: Option<&str>, accounts: usize| HubSnapshot {
            fetched_at: at.into(),
            auth_source: "manual".into(),
            providers: HashMap::from([("xai".to_string(), vec![quota(serde_json::json!({})); accounts])]),
            out: HashMap::new(),
            beside: Beside { model_map: Some(at.into()), ..Beside::default() },
            error: error.map(str::to_string),
            ..Default::default()
        };
        let good = snap("12:00", None, 2);
        let failed = snap("12:01", Some("err:http:502"), 0).or_last(Some(&good));
        assert_eq!((failed.fetched_at.as_str(), failed.providers["xai"].len()), ("12:00", 2));
        assert_eq!(serde_json::to_value(&failed).unwrap()["modelMap"], "12:00");
        assert_eq!(failed.error.as_deref(), Some("err:http:502"));
        assert_eq!(snap("12:02", None, 1).or_last(Some(&failed)).providers["xai"].len(), 1);
    }

    #[test]
    fn only_a_hub_out_of_reach_counts_as_missed() {
        let missed = |error: Option<&str>| HubSnapshot { error: error.map(str::to_string), ..Default::default() }.is_missed();
        assert!(["err:connect:timed out", "err:http:502", "err:http:503"].iter().all(|e| missed(Some(e))));
        assert!([None, Some("err:no_auth_key"), Some("err:http:401"), Some("err:http:404"), Some("err:json_parse:x")].iter().all(|e| !missed(*e)));
    }

    #[test]
    fn opencodex_is_off_only_where_nobody_listens_or_a_gateway_says_so() {
        use std::io::{Read, Write};
        let ask = |base: String| {
            let cfg = AppConfig { client_base: base, ..Default::default() };
            tauri::async_runtime::block_on(opencodex_is_off(&cfg))
        };
        let answering = |status: &'static str| {
            let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}/", server.local_addr().unwrap());
            std::thread::spawn(move || {
                let (mut peer, _) = server.accept().unwrap();
                let mut asked = [0; 1024];
                let n = peer.read(&mut asked).unwrap();
                assert!(asked[..n].starts_with(b"GET /healthz "));
                write!(peer, "HTTP/1.1 {status}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").unwrap();
            });
            base
        };
        assert!(!ask(answering("200 OK")));
        assert!(!ask(answering("404 Not Found")));
        assert!(ask(answering("502 Bad Gateway")));
        assert!(ask(answering("503 Service Unavailable")));
        let nobody = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        assert!(ask(format!("http://{nobody}")));
        assert!(!ask("http://no-such-host.invalid".into()));
    }
}

#[cfg(test)]
mod ticket_tests {
    use super::HubAccount;

    /// What the window receives for a quota as the Hub sent it.
    fn shown(quota: &str) -> serde_json::Value {
        let account: HubAccount = serde_json::from_str(&format!(r#"{{"quota":{quota}}}"#)).unwrap();
        serde_json::to_value(account).unwrap()["quota"].take()
    }

    #[test]
    fn ticket_count_and_expiries_reach_the_window() {
        let quota = shown(r#"{"resetCredits":2,"resetCreditExpiries":[1798934400000,1800403200000]}"#);
        assert_eq!(quota["resetCredits"], 2);
        assert_eq!(quota["resetCreditExpiries"], serde_json::json!([1798934400000_i64, 1800403200000_i64]));
    }

    #[test]
    fn a_measured_zero_is_not_an_unknown_count() {
        assert_eq!(shown(r#"{"resetCredits":0}"#)["resetCredits"], 0);
        assert!(shown("{}").get("resetCredits").is_none());
    }
}

#[cfg(test)]
mod url_tests {
    use super::hub_accounts_url;

    #[test]
    fn only_a_forced_read_asks_the_hub_to_refresh() {
        assert_eq!(hub_accounts_url("https://hub.example/", false), "https://hub.example/v1/hub-accounts");
        assert_eq!(
            hub_accounts_url("https://hub.example", true),
            "https://hub.example/v1/hub-accounts?refresh=1"
        );
    }
}

#[cfg(test)]
mod model_map_tests {
    use super::*;
    use std::io::{Read, Write};

    /// A Hub that takes one request, answers it with `status` and `body`, and hands back what it was sent.
    fn fake_hub(status: &'static str, body: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let served = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut sent = Vec::new();
            let mut part = [0; 4096];
            while !String::from_utf8_lossy(&sent).ends_with('}') {
                let read = stream.read(&mut part).unwrap();
                sent.extend_from_slice(&part[..read]);
            }
            write!(stream, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
            String::from_utf8(sent).unwrap()
        });
        (base, served)
    }

    fn ask(status: &'static str, body: &'static str, wish: MapWish) -> (Result<(), String>, String) {
        let (hub_base, served) = fake_hub(status, body);
        let cfg = AppConfig { hub_base, ..AppConfig::default() };
        let creds = ResolvedCreds { read_key: "fixture".into(), cf_id: String::new(), cf_secret: String::new(), source: "manual".into() };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        (rt.block_on(change_model_map(&cfg, &creds, &wish)), served.join().unwrap())
    }

    /// What the change of a switch gives back, and what was sent for it.
    fn switch(status: &'static str, body: &'static str, wish: serde_json::Value) -> (Result<serde_json::Value, String>, String) {
        let (hub_base, served) = fake_hub(status, body);
        let cfg = AppConfig { hub_base, ..AppConfig::default() };
        let creds = ResolvedCreds { read_key: "fixture".into(), cf_id: String::new(), cf_secret: String::new(), source: "manual".into() };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        (rt.block_on(change_model_list(&cfg, &creds, &wish)), served.join().unwrap())
    }

    #[test]
    fn a_switch_goes_out_as_it_was_pressed_and_comes_back_as_the_hub_holds_it() {
        let wish = serde_json::json!({ "changes": [{ "id": "model-b", "on": false, "provider": "toy" }] });
        let (done, sent) = switch("200 OK", r#"{"ok":true,"models":[],"undo":[{"any":"thing"}]}"#, wish.clone());
        assert!(sent.starts_with("POST /v1/hub-accounts/model-list HTTP/1.1\r\n"), "{sent}");
        assert_eq!(serde_json::from_str::<serde_json::Value>(sent.split("\r\n\r\n").nth(1).unwrap()).unwrap(), wish);
        // The way back goes to the window as the Hub gave it.
        assert_eq!(done.unwrap()["undo"], serde_json::json!([{ "any": "thing" }]));
    }

    #[test]
    fn a_change_that_went_through_in_part_shows_the_list_and_a_refusal_keeps_its_word() {
        let wish = serde_json::json!({ "changes": [] });
        let part = switch("409 Conflict", r#"{"error":"partly","models":[],"undo":[1]}"#, wish.clone()).0.unwrap();
        assert_eq!((part["error"].as_str(), &part["undo"]), (Some("partly"), &serde_json::json!([1])));
        let refused = switch("404 Not Found", r#"{"error":"model_not_listed"}"#, wish.clone()).0;
        assert_eq!(refused, Err("err:model_list:404:model_not_listed".into()));
        assert_eq!(switch("502 Bad Gateway", "no", wish).0, Err("err:model_list:502:".into()));
    }

    fn wish(to: Option<&str>, was: Option<&str>) -> MapWish {
        MapWish { from: "*".into(), to: to.map(str::to_string), was: was.map(str::to_string) }
    }

    #[test]
    fn a_save_from_the_window_keeps_what_setup_wrote_meanwhile() {
        let mut window = AppConfig { language: "ko".into(), client_base: "https://old.example".into(), ..Default::default() };
        let file = AppConfig {
            client_base: "https://hub.example".into(),
            client_key_command: "/path/key".into(),
            sops_file: "/path/file".into(),
            sops_key_file: "/path/age".into(),
            ..Default::default()
        };
        window.keep_setup_fields(file.clone());
        let expected = AppConfig { language: "ko".into(), ..file };
        assert_eq!(serde_json::to_value(window).unwrap(), serde_json::to_value(expected).unwrap());
    }

    #[test]
    fn a_change_says_what_stood_there_so_that_the_hub_can_compare() {
        let (done, sent) = ask("200 OK", r#"{"ok":true}"#, wish(Some("model-b"), None));
        assert_eq!(done, Ok(()));
        assert!(sent.starts_with("POST /v1/hub-accounts/model-map HTTP/1.1\r\n"), "{sent}");
        assert!(sent.to_ascii_lowercase().contains("x-opencodex-hub-accounts-key: fixture\r\n"), "{sent}");
        assert!(sent.ends_with(r#"{"from":"*","to":"model-b","was":null}"#), "{sent}");
        assert!(ask("200 OK", "{}", wish(None, Some("model-b"))).1.ends_with(r#"{"from":"*","to":null,"was":"model-b"}"#));
    }

    #[test]
    fn a_refusal_keeps_the_hubs_word_for_it() {
        let refused = ask("409 Conflict", r#"{"error":"changed_elsewhere"}"#, wish(Some("model-b"), None)).0;
        assert_eq!(refused, Err("err:model_map:409:changed_elsewhere".into()));
        // A Hub without the call.
        assert_eq!(ask("404 Not Found", "no", wish(None, None)).0, Err("err:model_map:404:".into()));
    }
}

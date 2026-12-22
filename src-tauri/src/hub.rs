use serde::{Deserialize, Serialize};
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
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomWindow {
    pub label: Option<String>,
    pub percent: Option<f64>,
    pub reset_at: Option<i64>,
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
    /// Manual rate-limit reset coupons left (Codex accounts); absent when the Hub does not report it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_credits: Option<i64>,
    /// When those coupons expire (ms since epoch), as far as the Hub knows.
    #[serde(default)]
    pub reset_credit_expiries: Vec<i64>,
    #[serde(default)]
    pub custom_windows: Vec<CustomWindow>,
    pub updated_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubAccount {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub id_suffix: String,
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
    pub quota: Option<AccountQuota>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubSnapshot {
    pub fetched_at: String,
    pub auth_source: String,
    pub providers: HashMap<String, Vec<HubAccount>>,
    pub error: Option<String>,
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

pub fn resolve_creds(cfg: &AppConfig) -> Option<ResolvedCreds> {
    if !cfg.read_key.trim().is_empty() {
        return Some(ResolvedCreds {
            read_key: cfg.read_key.trim().to_string(),
            cf_id: cfg.cf_access_client_id.trim().to_string(),
            cf_secret: cfg.cf_access_client_secret.trim().to_string(),
            source: "manual".to_string(),
        });
    }
    try_sops_creds(cfg)
}

fn normalize_accounts(mut raw: HashMap<String, Vec<HubAccount>>) -> HashMap<String, Vec<HubAccount>> {
    for accs in raw.values_mut() {
        for a in accs.iter_mut() {
            if a.id_suffix.is_empty() && !a.id.is_empty() {
                let chars: Vec<char> = a.id.chars().collect();
                let start = chars.len().saturating_sub(4);
                a.id_suffix = chars[start..].iter().collect();
            }
            // Never retain full upstream account ID in memory/UI
            a.id.clear();
        }
    }
    raw
}

#[derive(Deserialize)]
struct RawHubResponse {
    providers: HashMap<String, Vec<HubAccount>>,
}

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

pub async fn fetch_hub_snapshot(
    cfg: &AppConfig,
    cached_creds: Option<&ResolvedCreds>,
    force: bool,
) -> HubSnapshot {
    let now_iso = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let owned;
    let creds = match cached_creds {
        Some(c) => c,
        None => match resolve_creds(cfg) {
            Some(c) => {
                owned = c;
                &owned
            }
            None => {
                return HubSnapshot {
                    fetched_at: now_iso,
                    auth_source: "none".to_string(),
                    providers: HashMap::new(),
                    error: Some("err:no_auth_key".to_string()),
                };
            }
        },
    };

    let url = hub_accounts_url(&cfg.hub_base, force);
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("opencodex-bar/0.1")
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return HubSnapshot {
                fetched_at: now_iso,
                auth_source: creds.source.clone(),
                providers: HashMap::new(),
                error: Some(e.to_string()),
            };
        }
    };

    let mut req = client
        .get(&url)
        .header("x-opencodex-hub-accounts-key", &creds.read_key)
        .header("accept", "application/json");
    if !creds.cf_id.is_empty() && !creds.cf_secret.is_empty() {
        req = req
            .header("cf-access-client-id", &creds.cf_id)
            .header("cf-access-client-secret", &creds.cf_secret);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<RawHubResponse>().await {
            Ok(parsed) => HubSnapshot {
                fetched_at: now_iso,
                auth_source: creds.source.clone(),
                providers: normalize_accounts(parsed.providers),
                error: None,
            },
            Err(e) => HubSnapshot {
                fetched_at: now_iso,
                auth_source: creds.source.clone(),
                providers: HashMap::new(),
                error: Some(format!("err:json_parse:{}", e)),
            },
        },
        Ok(resp) => HubSnapshot {
            fetched_at: now_iso,
            auth_source: creds.source.clone(),
            providers: HashMap::new(),
            error: Some(format!("err:http:{}", resp.status().as_u16())),
        },
        Err(e) => HubSnapshot {
            fetched_at: now_iso,
            auth_source: creds.source.clone(),
            providers: HashMap::new(),
            error: Some(format!("err:connect:{}", e)),
        },
    }
}

pub async fn switch_hub_account(
    cfg: &AppConfig,
    creds: &ResolvedCreds,
    provider: &str,
    id_suffix: &str,
) -> Result<(), String> {
    let url = format!("{}/v1/hub-accounts/switch", cfg.hub_base.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("opencodex-bar/0.1")
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = client
        .post(&url)
        .header("x-opencodex-hub-accounts-key", &creds.read_key)
        .header("content-type", "application/json")
        .json(&serde_json::json!({ "provider": provider, "idSuffix": id_suffix }));
    if !creds.cf_id.is_empty() && !creds.cf_secret.is_empty() {
        req = req
            .header("cf-access-client-id", &creds.cf_id)
            .header("cf-access-client-secret", &creds.cf_secret);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("err:switch_failed:{}", resp.status().as_u16()));
    }
    Ok(())
}

#[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
pub fn primary_remaining(q: &Option<AccountQuota>) -> Option<i32> {
    let q = q.as_ref()?;
    let used = q
        .five_hour_percent
        .or(q.weekly_percent)
        .or(q.monthly_percent)
        .or_else(|| {
            q.custom_windows
                .iter()
                .find(|w| {
                    w.percent.is_some()
                        && w.label
                            .as_deref()
                            .map(|l| l.to_ascii_lowercase().contains("weekly"))
                            .unwrap_or(false)
                })
                .and_then(|w| w.percent)
        })
        .or_else(|| q.custom_windows.iter().find_map(|w| w.percent))?;
    Some((100.0 - used).round().clamp(0.0, 100.0) as i32)
}

#[cfg_attr(any(target_os = "android", target_os = "ios"), allow(dead_code))]
pub fn is_usable(a: &HubAccount) -> bool {
    if a.paused || a.needs_reauth {
        return false;
    }
    let h = a.health.as_deref().unwrap_or("").to_lowercase();
    if h.contains("fail") || h.contains("rate") || h.contains("limit") {
        return false;
    }
    if let Some(rem) = primary_remaining(&a.quota) {
        if rem <= 0 {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod coupon_tests {
    use super::HubAccount;

    /// What the window receives for a quota as the Hub sent it.
    fn shown(quota: &str) -> serde_json::Value {
        let account: HubAccount = serde_json::from_str(&format!(r#"{{"quota":{quota}}}"#)).unwrap();
        serde_json::to_value(account).unwrap()["quota"].take()
    }

    #[test]
    fn coupon_count_and_expiries_reach_the_window() {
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

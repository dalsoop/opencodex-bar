//! An opencodex as anybody installs it, read and switched by the addresses its own dashboard uses. A Hub with our reader
//! (`/v1/hub-accounts`) tells more and is asked there; what a plain one does not tell is left out.

use crate::hub::{all_out, epoch_ms, headline, load_config, normalize_accounts, read_reader, AccountQuota, AppConfig, HubAccount, HubSnapshot, ResolvedCreds};
use crate::keychain;
use reqwest::Method;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

/// Where the key came from, as the settings name it.
const THIS_COMPUTER: &str = "opencodex";
const KEYCHAIN: &str = "keychain";

const KEY_REFUSED: &str = "err:key_refused";
const NOT_OPENCODEX: &str = "err:not_opencodex";

/// opencodex asks the providers now and then before it answers, and gives one that hangs 8 seconds.
const TIMEOUT: Duration = Duration::from_secs(25);
/// A change makes it write the programs' model lists anew; its own page waits this long.
const CHANGE_TIMEOUT: Duration = Duration::from_secs(60);

/// What an address without our reader answers, or the reader to a key that it does not know.
pub const NO_READER: [&str; 2] = ["err:http:401", "err:http:404"];

const GOOGLE: &str = "google-antigravity";
const CODEX: &str = "openai";

fn address(cfg: &AppConfig) -> &str {
    cfg.hub_base.trim().trim_end_matches('/')
}

fn is_this_computer(cfg: &AppConfig) -> bool {
    let url = reqwest::Url::parse(address(cfg)).ok();
    url.as_ref().and_then(|url| url.host_str()).is_some_and(|host| matches!(host, "127.0.0.1" | "localhost" | "[::1]"))
}

fn variable(name: &str) -> Option<String> {
    std::env::var(name).ok().map(|value| value.trim().to_owned()).filter(|value| !value.is_empty())
}

/// opencodex's own folder on this computer.
fn home() -> Option<PathBuf> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    return None;
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    variable("OPENCODEX_HOME").map(PathBuf::from).or_else(|| Some(dirs::home_dir()?.join(".opencodex")))
}

/// The admin token that opencodex made for the programs of this computer. Its own menu bar app reads the same file.
fn local_key() -> Option<String> {
    variable("OPENCODEX_ADMIN_AUTH_TOKEN").or_else(|| {
        let key = std::fs::read_to_string(home()?.join("admin-api-token")).ok()?;
        Some(key.trim().to_owned()).filter(|key| !key.is_empty())
    })
}

fn creds_with(cfg: &AppConfig, key: String, source: &str) -> ResolvedCreds {
    ResolvedCreds {
        read_key: key,
        cf_id: cfg.cf_access_client_id.trim().to_string(),
        cf_secret: cfg.cf_access_client_secret.trim().to_string(),
        source: source.to_string(),
    }
}

/// The key of a plain opencodex: the one the person gave for this address, or the one lying on this computer.
pub fn creds(cfg: &AppConfig) -> Option<ResolvedCreds> {
    let given = keychain::read(address(cfg)).map(|key| creds_with(cfg, key, KEYCHAIN));
    given.or_else(|| is_this_computer(cfg).then(local_key).flatten().map(|key| creds_with(cfg, key, THIS_COMPUTER)))
}

pub fn is_plain(creds: &ResolvedCreds) -> bool {
    [THIS_COMPUTER, KEYCHAIN].contains(&creds.source.as_str())
}

/// An opencodex that took the key.
pub struct Opencodex {
    base: String,
    creds: ResolvedCreds,
    /// The Codex account in use; none before its first request.
    codex: Option<String>,
}

impl Opencodex {
    pub async fn open(cfg: &AppConfig, creds: &ResolvedCreds) -> Result<Self, String> {
        let mut found = Self { base: address(cfg).to_string(), creds: creds.clone(), codex: None };
        let mut answer = found.get("/api/codex-auth/active").await;
        // opencodex makes a new token when it is installed anew; the one read before is then an old one.
        let retries = answer.as_ref().is_err_and(|e| e == KEY_REFUSED) && is_this_computer(cfg) && is_plain(creds);
        if let Some(key) = retries.then(local_key).flatten() {
            found.creds.read_key = key;
            answer = found.get("/api/codex-auth/active").await;
        }
        let answer = answer?;
        let active = answer.get("activeCodexAccountId").ok_or(NOT_OPENCODEX)?;
        found.codex = active.as_str().map(str::to_owned);
        Ok(found)
    }

    pub async fn ask(&self, method: Method, path: &str, body: Option<Value>) -> Result<(u16, Value), String> {
        // A redirect must not carry the key to another host.
        let timeout = if method == Method::GET { TIMEOUT } else { CHANGE_TIMEOUT };
        let client = reqwest::Client::builder().timeout(timeout).redirect(reqwest::redirect::Policy::none()).user_agent("opencodex-bar/0.1");
        let client = client.build().map_err(|e| e.to_string())?;
        let mut req = client.request(method, format!("{}{path}", self.base)).header("x-opencodex-api-key", &self.creds.read_key).header("accept", "application/json");
        if !self.creds.cf_id.is_empty() && !self.creds.cf_secret.is_empty() {
            req = req.header("cf-access-client-id", &self.creds.cf_id).header("cf-access-client-secret", &self.creds.cf_secret);
        }
        if let Some(body) = body {
            req = req.json(&body);
        }
        let resp = req.send().await.map_err(|e| format!("err:connect:{e}"))?;
        match resp.status().as_u16() {
            401 => Err(KEY_REFUSED.to_string()),
            status => Ok((status, resp.json().await.unwrap_or_default())),
        }
    }

    /// An address that this version of opencodex does not have, or a provider that it does not know, tells nothing.
    pub async fn get(&self, path: &str) -> Result<Value, String> {
        match self.ask(Method::GET, path, None).await? {
            (200..=299, answer) => Ok(answer),
            (400..=499, _) => Ok(Value::Null),
            (status, _) => Err(format!("err:http:{status}")),
        }
    }

    /// `force` has opencodex ask the providers; else it answers from what it read in the last minutes.
    async fn accounts(&self, force: bool) -> Result<HashMap<String, Vec<HubAccount>>, String> {
        let forced = if force { "?refresh=1" } else { "" };
        let google = async {
            // Google may close an account that is asked for its usage while it is not in use: only the report on the one in use.
            let mut answer = self.get(&format!("/api/oauth/accounts?provider={GOOGLE}")).await?;
            if answer["activeAccountId"].is_string() {
                add_report(&mut answer, &self.get(&format!("/api/provider-quotas{forced}")).await?);
            }
            Ok(answer)
        };
        let of = |provider: &str| format!("/api/oauth/accounts?provider={provider}&quota=1{}", if force { "&refresh=1" } else { "" });
        let (claude, grok, cursor, codex) = (of("anthropic"), of("xai"), of("cursor"), format!("/api/codex-auth/accounts{forced}"));
        let (claude, grok, cursor, google, codex) = tokio::try_join!(self.get(&claude), self.get(&grok), self.get(&cursor), google, self.get(&codex))?;
        let now_ms = chrono::Utc::now().timestamp_millis();
        let by_provider = [("anthropic", claude), ("xai", grok), ("cursor", cursor), (GOOGLE, google), (CODEX, codex)];
        let read = |(provider, answer): (&str, Value)| (provider.to_string(), accounts_of(provider, &answer, self.codex.as_deref(), now_ms));
        Ok(by_provider.into_iter().map(read).collect())
    }
}

/// Puts opencodex's report on Google into the row of the account in use.
fn add_report(answer: &mut Value, reports: &Value) {
    let report = reports["reports"].as_array().into_iter().flatten().find(|report| report["provider"] == GOOGLE);
    let in_use = answer["accounts"].as_array_mut().into_iter().flatten().find(|row| row["active"] == true);
    if let (Some(report), Some(row)) = (report, in_use) {
        row["quota"] = report["quota"].clone();
    }
}

/// The accounts of one provider as the Hub's reader would give them, from opencodex's answer.
fn accounts_of(provider: &str, answer: &Value, codex: Option<&str>, now_ms: i64) -> Vec<HubAccount> {
    // The Codex sign-in of this computer has a row of its own, also when there is none.
    let rows = answer["accounts"].as_array().into_iter().flatten().filter(|row| row["id"] != "__main__" || row["hasCredential"] == true);
    let rows: Vec<&Value> = rows.collect();
    let in_use = |row: &Value| match (provider, codex) {
        (CODEX, Some(id)) => row["id"] == id,
        (CODEX, None) => rows.len() == 1,
        _ => row["active"] == true,
    };
    rows.iter().filter_map(|row| account(provider, row, in_use(row), now_ms)).collect()
}

fn account(provider: &str, row: &Value, active: bool, now_ms: i64) -> Option<HubAccount> {
    let text = |names: &[&str]| names.iter().find_map(|name| row[*name].as_str().filter(|text| !text.is_empty()));
    let quota = row["quota"].as_object().and_then(|quota| quota_of(quota.clone(), now_ms));
    let is_measured = quota.as_ref().is_some_and(|q| headline(q).is_some());
    let mut hub = row.clone();
    hub.as_object_mut()?.remove("quota");
    serde_json::from_value(json!({
        "id": row["id"].as_str()?,
        "label": text(&["alias", "label", "accountLabel", "maskedLabel", "email"]),
        "email": text(&["email", "maskedLabel"]),
        "plan": text(&["planLabel", "plan"]),
        "active": active,
        "paused": row["paused"] == true,
        "needsReauth": row["needsReauth"] == true,
        "health": text(&["healthLabel"]).or_else(|| row["health"]["status"].as_str()),
        "quotaUnavailable": !is_measured,
        "quotaFailure": row["quotaFailure"].as_str(),
        "readOnlyInUse": provider == GOOGLE && !active,
        "tickets": { "state": "notAsked" },
        "quota": quota,
        "hub": hub,
    }))
    .ok()
}

/// opencodex's quota without the windows that have started anew since it was read: what they hold now is not known.
fn quota_of(mut quota: Map<String, Value>, now_ms: i64) -> Option<AccountQuota> {
    // The store of the Codex accounts names the 5-hour window so.
    for (short, long) in [("shortPercent", "fiveHourPercent"), ("shortResetAt", "fiveHourResetAt")] {
        if let Some(value) = quota.remove(short) {
            quota.entry(long).or_insert(value);
        }
    }
    let is_over = |reset: Option<&Value>| reset.and_then(Value::as_i64).is_some_and(|at| epoch_ms(at) <= now_ms);
    for window in ["fiveHour", "weekly", "monthly"] {
        if is_over(quota.get(&format!("{window}ResetAt"))) {
            quota.remove(&format!("{window}Percent"));
            quota.remove(&format!("{window}ResetAt"));
        }
    }
    for windows in ["customWindows", "displayWindows"] {
        if let Some(list) = quota.get_mut(windows).and_then(Value::as_array_mut) {
            list.retain(|window| !is_over(window.get("resetAt")));
        }
    }
    serde_json::from_value(Value::Object(quota)).ok()
}

pub async fn read(cfg: &AppConfig, creds: &ResolvedCreds, force: bool) -> HubSnapshot {
    let read = async { Opencodex::open(cfg, creds).await?.accounts(force).await }.await;
    let (accounts, error) = read.map_or_else(|e| (HashMap::new(), Some(e)), |accounts| (accounts, None));
    let providers = normalize_accounts(accounts, chrono::Utc::now().timestamp_millis());
    HubSnapshot {
        fetched_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        auth_source: creds.source.clone(),
        out: providers.iter().filter_map(|(id, accs)| Some((id.clone(), all_out(accs)?))).collect(),
        providers,
        error,
        ..Default::default()
    }
}

pub async fn switch(cfg: &AppConfig, creds: &ResolvedCreds, provider: &str, id_suffix: &str) -> Result<(), String> {
    let opencodex = Opencodex::open(cfg, creds).await?;
    let list = if provider == CODEX { "/api/codex-auth/accounts".to_string() } else { format!("/api/oauth/accounts?provider={provider}") };
    let answer = opencodex.get(&list).await?;
    let ids = answer["accounts"].as_array().into_iter().flatten().filter_map(|row| row["id"].as_str());
    let ids: Vec<&str> = ids.filter(|id| id.ends_with(id_suffix)).collect();
    let [id] = ids[..] else { return Err("err:switch_failed:404:account_not_found".to_string()) };
    let (path, body) = match provider {
        CODEX => ("/api/codex-auth/active", json!({ "accountId": id })),
        _ => ("/api/oauth/accounts/active", json!({ "provider": provider, "accountId": id })),
    };
    match opencodex.ask(Method::PUT, path, Some(body)).await? {
        // 503: the account is chosen; only the model lists that opencodex writes afterwards are late.
        (200..=299 | 503, _) => Ok(()),
        (status, answer) => {
            let reason = answer["error"].as_str().or_else(|| answer["error"]["message"].as_str()).unwrap_or_default();
            Err(format!("err:switch_failed:{status}:{reason}"))
        }
    }
}

/// Puts a newly typed key where it belongs before the settings are written. The settings file keeps a Read Key, which only
/// opens our reader. The admin token of a plain opencodex goes to the Keychain, and nowhere when it already lies on this
/// computer. A key that nobody took is not written at all. Without `keep` it is only tried.
pub async fn settle_key(cfg: &mut AppConfig, keep: bool) -> Result<Option<ResolvedCreds>, String> {
    let key = cfg.read_key.trim().to_string();
    if key.is_empty() {
        return Ok(None);
    }
    let mut creds = creds_with(cfg, key, "manual");
    let Some(error) = read_reader(cfg, Some(&creds), false).await.error else { return Ok(Some(creds)) };
    let has_no_reader = NO_READER.contains(&error.as_str());
    if !has_no_reader || Opencodex::open(cfg, &creds).await.is_err() {
        let saved = load_config();
        let is_saved = saved.read_key.trim() == creds.read_key && address(&saved) == address(cfg);
        return if is_saved { Ok(None) } else { Err(why(cfg, error).await) };
    }
    if is_this_computer(cfg) && local_key().as_ref() == Some(&creds.read_key) {
        creds.source = THIS_COMPUTER.to_string();
    } else {
        creds.source = KEYCHAIN.to_string();
        if keep {
            keychain::keep(address(cfg), &creds.read_key)?;
        }
    }
    cfg.read_key.clear();
    Ok(Some(creds))
}

/// Whether opencodex answers at the address; `/healthz` needs no key.
async fn answers(cfg: &AppConfig) -> Result<bool, reqwest::Error> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(5)).build()?;
    let answer = client.get(format!("{}/healthz", address(cfg))).send().await?;
    Ok(answer.json::<Value>().await.is_ok_and(|health| health["service"] == "opencodex"))
}

/// A failed reading in the words of what the person can do about it: no opencodex here, a wrong address, or the key.
pub async fn why(cfg: &AppConfig, error: String) -> String {
    if error.starts_with("err:http:5") {
        return error;
    }
    match answers(cfg).await {
        Ok(true) if ["err:http:401", "err:http:403", "err:http:404"].contains(&error.as_str()) => KEY_REFUSED.to_string(),
        Ok(true) => error,
        Ok(false) => NOT_OPENCODEX.to_string(),
        Err(_) if is_this_computer(cfg) => {
            let installed = home().is_some_and(|home| home.join("admin-api-token").is_file());
            if installed { "err:connect:opencodex_off" } else { "err:no_opencodex" }.to_string()
        }
        Err(e) => format!("err:connect:{e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hub::Flag;

    const NOW: i64 = 1_798_502_623_000;

    fn read(provider: &str, codex: Option<&str>, answer: Value) -> Vec<HubAccount> {
        normalize_accounts(HashMap::from([(provider.to_string(), accounts_of(provider, &answer, codex, NOW))]), NOW).remove(provider).unwrap()
    }

    // The rows below are those of opencodex 2.100.38, with invented accounts.
    fn claude(id: &str, active: bool, quota: Value) -> Value {
        json!({ "id": id, "email": "a***r@example.com", "active": active, "plan": "max_20x", "planLabel": "Ultra", "maskedLabel": "a***r@example.com",
            "health": { "status": "healthy" }, "healthLabel": "Healthy", "paused": false, "priority": 0, "quota": quota, "quotaUnavailable": false })
    }

    #[test]
    fn claude_accounts_with_what_they_used() {
        let quota = json!({ "fiveHourPercent": 100, "fiveHourResetAt": NOW + 7_200_000, "weeklyPercent": 60, "weeklyResetAt": NOW + 86_400_000, "updatedAt": NOW });
        let over = json!({ "fiveHourPercent": 100, "fiveHourResetAt": NOW - 1, "weeklyPercent": 31, "weeklyResetAt": NOW + 86_400_000, "updatedAt": NOW });
        let accounts = read("anthropic", None, json!({ "accounts": [claude("aaaa0001", true, quota), claude("aaaa0002", false, over)] }));
        let by = |suffix: &str| accounts.iter().find(|a| a.id_suffix == suffix).unwrap();
        let full = by("0001");
        assert_eq!((full.active, full.flag, full.back_at, full.used_percent), (true, Flag::QuotaExhausted, Some(NOW + 7_200_000), Some(100.0)));
        assert_eq!((full.plan.as_deref(), full.email.as_deref(), full.id.as_str()), (Some("Ultra"), Some("a***r@example.com"), ""));
        // Its 5-hour window has started anew since: what it holds now is not known, the week is.
        let free = by("0002");
        assert_eq!((free.active, free.flag, free.used_percent), (false, Flag::Ok, Some(31.0)));
        assert_eq!(free.quota.as_ref().unwrap().five_hour_percent, None);
    }

    #[test]
    fn codex_accounts_with_the_one_in_use() {
        let row = |id: &str, more: Value| {
            let mut row = json!({ "id": id, "slotId": id, "email": "o***r@example.com", "plan": "plus", "isMain": false, "hasCredential": true, "needsReauth": false,
                "health": { "status": "healthy" }, "healthLabel": "Healthy",
                "quota": { "updatedAt": NOW, "weeklyPercent": 20, "weeklyResetAt": 1_798_761_816, "shortPercent": 10, "shortResetAt": 1_798_509_816, "resetCredits": 2 } });
            row.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            row
        };
        // The sign-in of the Codex app has a row also when there is none.
        let main = row("__main__", json!({ "isMain": true, "hasCredential": false, "needsReauth": true, "quota": null }));
        let accounts = read(CODEX, Some("chatgpt-0002"), json!({ "accounts": [main, row("chatgpt-0001", json!({})), row("chatgpt-0002", json!({}))] }));
        assert_eq!(accounts.len(), 2);
        let active: Vec<&str> = accounts.iter().filter(|a| a.active).map(|a| a.id_suffix.as_str()).collect();
        assert_eq!(active, ["0002"]);
        let quota = accounts[0].quota.as_ref().unwrap();
        assert_eq!((quota.five_hour_percent, quota.five_hour_reset_at, quota.reset_credits), (Some(10.0), Some(1_798_509_816), Some(2)));
        // Before its first request opencodex names none; a single account is the one.
        assert!(read(CODEX, None, json!({ "accounts": [row("chatgpt-0001", json!({}))] }))[0].active);
    }

    #[test]
    fn google_tells_the_usage_of_the_account_in_use_only() {
        let row = |id: &str, active: bool| json!({ "id": id, "email": "g***r@example.com", "active": active, "healthLabel": "Healthy", "paused": false });
        let mut answer = json!({ "activeAccountId": "gggg0001", "accounts": [row("gggg0001", true), row("gggg0002", false)] });
        let window = json!({ "label": "Gem", "percent": 40, "resetAt": NOW + 60_000 });
        add_report(&mut answer, &json!({ "reports": [
            { "provider": CODEX, "quota": { "weeklyPercent": 99 } },
            { "provider": GOOGLE, "quota": { "customWindows": [window], "updatedAt": NOW } },
        ] }));
        let accounts = read(GOOGLE, None, answer);
        let told: Vec<_> = accounts.iter().map(|a| (a.id_suffix.as_str(), a.used_percent, a.usable, a.more["readOnlyInUse"] == true)).collect();
        assert_eq!(told, [("0001", Some(40.0), true, false), ("0002", None, true, true)]);
    }

    #[test]
    fn a_provider_without_accounts_and_an_unknown_one_are_empty() {
        assert!(read("cursor", None, json!({ "activeAccountId": null, "accounts": [] })).is_empty());
        assert!(read("cursor", None, Value::Null).is_empty());
    }

    #[test]
    fn only_an_address_of_this_computer_gets_the_key_lying_here() {
        let at = |hub_base: &str| is_this_computer(&AppConfig { hub_base: hub_base.to_string(), ..Default::default() });
        assert!(["http://127.0.0.1:10100", "http://localhost:10100/", "http://[::1]:10100"].into_iter().all(at));
        assert!(!["https://opencodex.example.com", "http://127.0.0.1.example.com", "http://localhost@example.com", ""].into_iter().any(at));
    }
}

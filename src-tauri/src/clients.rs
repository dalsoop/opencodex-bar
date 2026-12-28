//! How the programs of this computer are connected: Claude Code and Codex through opencodex, or each straight to its
//! own provider with the sign-in it has here.
//!
//! Each program is told by its own settings file. This module reads what those files say and changes only the few keys
//! that decide it. Every other byte of the file stays, and nothing that is or prints a key is shown or logged.

use crate::hub::{config_path, AppConfig};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

mod settings_text;
use settings_text::{read_json, read_toml, write_json, write_toml};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Client {
    Claude,
    Codex,
}

/// Whether requests of a program go through opencodex or to its own provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Route {
    Opencodex,
    Own,
    /// An address or provider that is neither.
    Other,
}

/// What a person can change about a program.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Wish {
    Route(Route),
    /// What new sessions begin with.
    Model(String),
    Undo,
}

/// The keys that decide the connection and the model of a program, with their values; `None` for a key that is absent.
type Values = BTreeMap<String, Option<String>>;

const BASE: &str = "env.ANTHROPIC_BASE_URL";
const HELPER: &str = "apiKeyHelper";
const PROVIDER: &str = "model_provider";
const CATALOG: &str = "model_catalog_json";
const MODEL: &str = "model";

/// Written, not left out: a running Claude Code whose address is taken out goes on asking the old one, without its key.
const ANTHROPIC: &str = "https://api.anthropic.com";

impl Client {
    const ALL: [Client; 2] = [Client::Claude, Client::Codex];

    fn keys(self) -> [&'static str; 3] {
        match self {
            Client::Claude => [BASE, HELPER, MODEL],
            Client::Codex => [PROVIDER, CATALOG, MODEL],
        }
    }

    fn read(self, text: &str) -> Result<Values, String> {
        match self {
            Client::Claude => read_json(text, &self.keys()),
            Client::Codex => read_toml(text, &self.keys()),
        }
    }

    fn write(self, text: &str, values: &Values) -> Result<String, String> {
        match self {
            Client::Claude => write_json(text, values),
            Client::Codex => write_toml(text, values),
        }
    }
}

/// What the window shows of one program.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientState {
    pub client: Client,
    /// Why nothing can be said or changed: `absent`, `unreadable`, or `own_key` (a key stands in the file itself).
    pub trouble: Option<&'static str>,
    pub route: Route,
    /// The host or provider of a route that is neither opencodex nor the program's own.
    pub other: Option<String>,
    /// What a new session begins with; `None` leaves it to the program.
    pub model: Option<String>,
    /// Whether the program has a sign-in of its own on this computer; `None` when that cannot be told.
    pub signed_in: Option<bool>,
    /// Whether the address and key of opencodex are known here, so that the program can be connected to it.
    pub can_opencodex: bool,
    /// The last change made here, while it is still what the file says.
    pub last: Option<Change>,
    /// The file no longer says the connection that was last set here.
    pub changed_elsewhere: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub route: Option<Route>,
    pub model: Option<String>,
    pub at: i64,
}

/// What is kept of a program for the way back.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Kept {
    /// The values with which the program was last connected to opencodex.
    opencodex: Option<Values>,
    last: Option<Last>,
}

/// The last change made here: the keys it changed, with what stood there before and what it wrote.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Last {
    before: Values,
    after: Values,
    change: Change,
}

impl Last {
    /// Whether the change is still in force. A model chosen since in the program itself does not undo a connection.
    fn holds(&self, now: &Values) -> bool {
        let decides = |key: &str| self.change.model.is_some() || key != MODEL;
        self.after.iter().filter(|(key, _)| decides(key)).all(|(key, value)| now.get(key) == Some(value))
    }
}

pub struct Clients {
    claude_home: PathBuf,
    codex_home: PathBuf,
    kept: PathBuf,
    /// Hosts known to be opencodex.
    hosts: Vec<String>,
    /// The address and key command to connect Claude Code with, where whoever manages this computer has set them.
    given: Option<Values>,
}

static WRITING: Mutex<()> = Mutex::new(());

fn host_of(address: &str) -> String {
    let rest = address.split_once("://").map_or(address, |(_, rest)| rest);
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    host.rsplit('@').next().unwrap_or_default().to_ascii_lowercase()
}

fn home(var: &str, folder: &str) -> PathBuf {
    let set = std::env::var_os(var).filter(|v| !v.is_empty()).map(PathBuf::from);
    set.unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(folder))
}

/// The value of a key, when it is there and not empty.
fn value<'a>(values: &'a Values, key: &str) -> Option<&'a str> {
    values.get(key)?.as_deref().filter(|v| !v.trim().is_empty())
}

/// Models that only opencodex answers to; the program's own provider does not know them.
fn only_opencodex(client: Client, model: &str) -> bool {
    match client {
        Client::Claude => ["ocx-claude", "claude-ocx"].iter().any(|p| model.starts_with(p)) || model.contains('/'),
        Client::Codex => model.contains('/'),
    }
}

impl Clients {
    pub fn of(cfg: &AppConfig) -> Self {
        let given = (!cfg.client_base.trim().is_empty() && !cfg.client_key_command.trim().is_empty()).then(|| {
            Values::from([
                (BASE.to_string(), Some(cfg.client_base.trim().trim_end_matches('/').to_string())),
                (HELPER.to_string(), Some(cfg.client_key_command.trim().to_string())),
            ])
        });
        Self {
            claude_home: home("CLAUDE_CONFIG_DIR", ".claude"),
            codex_home: home("CODEX_HOME", ".codex"),
            kept: config_path().with_file_name("connections.json"),
            hosts: [&cfg.hub_base, &cfg.client_base].iter().map(|a| host_of(a)).filter(|h| !h.is_empty()).collect(),
            given,
        }
    }

    fn file(&self, client: Client) -> PathBuf {
        match client {
            Client::Claude => self.claude_home.join("settings.json"),
            Client::Codex => self.codex_home.join("config.toml"),
        }
    }

    /// The text of a program's settings; empty when the program is here and has none yet.
    fn text(&self, client: Client) -> Result<String, &'static str> {
        let used = match client {
            Client::Claude => self.claude_home.is_dir(),
            Client::Codex => self.file(client).exists() || self.codex_home.join("auth.json").exists(),
        };
        if !used {
            return Err("absent");
        }
        match fs::read_to_string(self.file(client)) {
            Ok(text) => Ok(text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
            Err(_) => Err("unreadable"),
        }
    }

    fn values(&self, client: Client) -> Result<(String, Values), &'static str> {
        let text = self.text(client)?;
        let values = client.read(&text).map_err(|_| "unreadable")?;
        if client == Client::Claude {
            let own = read_json(&text, &["env.ANTHROPIC_API_KEY", "env.ANTHROPIC_AUTH_TOKEN"]).map_err(|_| "unreadable")?;
            if own.values().any(Option::is_some) {
                return Err("own_key");
            }
        }
        Ok((text, values))
    }

    fn kept(&self) -> BTreeMap<Client, Kept> {
        let raw = fs::read_to_string(&self.kept).unwrap_or_default();
        let named: BTreeMap<String, Kept> = serde_json::from_str(&raw).unwrap_or_default();
        Client::ALL.into_iter().filter_map(|c| Some((c, named.get(name(c))?.clone()))).collect()
    }

    /// The address of opencodex that Codex on this computer names in its own `[model_providers.opencodex]`.
    fn codex_hub(&self) -> Option<String> {
        let table = fs::read_to_string(self.file(Client::Codex)).ok()?.parse::<toml::Table>().ok()?;
        Some(table.get("model_providers")?.get("opencodex")?.get("base_url")?.as_str()?.to_string())
    }

    /// The route, and what to call one that is neither.
    fn route(&self, client: Client, values: &Values, kept: Option<&Kept>) -> (Route, Option<String>) {
        match client {
            Client::Claude => {
                let Some(base) = value(values, BASE) else {
                    return if value(values, HELPER).is_none() { (Route::Own, None) } else { (Route::Other, Some(HELPER.into())) };
                };
                let host = host_of(base);
                let before = kept.and_then(|k| value(k.opencodex.as_ref()?, BASE)).map(host_of);
                if self.hosts.contains(&host) || before.as_ref() == Some(&host) || self.codex_hub().map(|a| host_of(&a)) == Some(host.clone()) {
                    (Route::Opencodex, None)
                } else if host == host_of(ANTHROPIC) && value(values, HELPER).is_none() {
                    (Route::Own, None)
                } else {
                    (Route::Other, Some(host))
                }
            }
            Client::Codex => match value(values, PROVIDER) {
                None | Some("openai") => (Route::Own, None),
                Some("opencodex") => (Route::Opencodex, None),
                Some(other) => (Route::Other, Some(other.to_string())),
            },
        }
    }

    /// The values that connect a program to opencodex, as far as they are known on this computer.
    fn to_opencodex(&self, client: Client, now: &Values, kept: Option<&Kept>) -> Option<Values> {
        let last = kept.and_then(|k| k.opencodex.clone());
        let mut values = match client {
            Client::Claude => last.or_else(|| self.given.clone())?,
            Client::Codex => {
                self.codex_hub()?;
                last.unwrap_or_else(|| Values::from([(PROVIDER.into(), Some("opencodex".into())), (CATALOG.into(), now[CATALOG].clone())]))
            }
        };
        if let Some(model) = value(now, MODEL) {
            values.insert(MODEL.into(), Some(model.into()));
        }
        Some(values)
    }

    /// The values that connect a program to its own provider.
    fn to_own(client: Client, now: &Values) -> Values {
        let model = value(now, MODEL).filter(|m| !only_opencodex(client, m)).map(str::to_string);
        match client {
            Client::Claude => Values::from([(BASE.into(), Some(ANTHROPIC.into())), (HELPER.into(), None), (MODEL.into(), model)]),
            Client::Codex => {
                let catalog = now[CATALOG].clone().filter(|path| !path.contains("opencodex"));
                Values::from([(PROVIDER.into(), Some("openai".into())), (CATALOG.into(), catalog), (MODEL.into(), model)])
            }
        }
    }

    fn signed_in(&self, client: Client) -> Option<bool> {
        match client {
            Client::Claude => {
                if self.claude_home.join(".credentials.json").is_file() {
                    return Some(true);
                }
                if !cfg!(target_os = "macos") {
                    return Some(false);
                }
                // Asks whether the entry exists and not what it holds, which needs no consent.
                let asked = Command::new("/usr/bin/security").args(["find-generic-password", "-s", "Claude Code-credentials"]).output();
                match asked.ok()?.status.code() {
                    Some(0) => Some(true),
                    Some(44) => Some(false),
                    _ => None,
                }
            }
            Client::Codex => {
                let in_file = self.codex_home.join("auth.json").is_file();
                let text = fs::read_to_string(self.file(client)).unwrap_or_default();
                let store = read_toml(&text, &["cli_auth_credentials_store"]).ok()?;
                match value(&store, "cli_auth_credentials_store") {
                    None | Some("file") => Some(in_file),
                    _ => in_file.then_some(true),
                }
            }
        }
    }

    fn state(&self, client: Client) -> ClientState {
        let kept = self.kept().remove(&client);
        let none = ClientState {
            client,
            trouble: None,
            route: Route::Own,
            other: None,
            model: None,
            signed_in: None,
            can_opencodex: false,
            last: None,
            changed_elsewhere: false,
        };
        let values = match self.values(client) {
            Ok((_, values)) => values,
            Err(trouble) => return ClientState { trouble: Some(trouble), ..none },
        };
        let (route, other) = self.route(client, &values, kept.as_ref());
        let can_opencodex = route == Route::Opencodex || self.to_opencodex(client, &values, kept.as_ref()).is_some();
        let last = kept.and_then(|k| k.last);
        let still = last.as_ref().is_some_and(|l| l.holds(&values));
        ClientState {
            route,
            other,
            model: value(&values, MODEL).map(str::to_string),
            signed_in: self.signed_in(client),
            can_opencodex,
            changed_elsewhere: !still && last.as_ref().is_some_and(|l| l.change.route.is_some()),
            last: last.filter(|_| still).map(|l| l.change),
            ..none
        }
    }

    pub fn states(&self) -> Vec<ClientState> {
        Client::ALL.into_iter().map(|c| self.state(c)).collect()
    }

    pub fn apply(&self, client: Client, wish: Wish) -> Result<(), String> {
        match wish {
            Wish::Route(to) => self.set_route(client, to),
            Wish::Model(model) => self.set_model(client, &model),
            Wish::Undo => self.undo(client),
        }
    }

    fn set_route(&self, client: Client, to: Route) -> Result<(), String> {
        self.write(client, |clients, now, kept| {
            let values = match to {
                Route::Own => Self::to_own(client, now),
                Route::Opencodex => clients.to_opencodex(client, now, Some(kept)).ok_or("err:client:no_opencodex")?,
                Route::Other => return Err("err:client:unknown_route".into()),
            };
            Ok((values, Some(Change { route: Some(to), model: None, at: now_ms() })))
        })
    }

    fn set_model(&self, client: Client, model: &str) -> Result<(), String> {
        let model = model.trim();
        if model.is_empty() || model.chars().any(char::is_control) {
            return Err("err:client:bad_model".into());
        }
        self.write(client, |clients, now, kept| {
            if clients.route(client, now, Some(kept)).0 == Route::Own && only_opencodex(client, model) {
                return Err("err:client:needs_opencodex".into());
            }
            let change = Change { route: None, model: Some(model.into()), at: now_ms() };
            Ok((Values::from([(MODEL.into(), Some(model.into()))]), Some(change)))
        })
    }

    /// Puts back what stood before the last change, as long as nobody changed it since.
    fn undo(&self, client: Client) -> Result<(), String> {
        self.write(client, |_, now, kept| {
            let last = kept.last.as_ref().ok_or("err:client:nothing_to_undo")?;
            if !last.holds(now) {
                return Err("err:client:changed_elsewhere".into());
            }
            let mut before = last.before.clone();
            before.retain(|key, _| now.get(key) == last.after.get(key));
            if before.get(BASE) == Some(&None) {
                before.insert(BASE.into(), Some(ANTHROPIC.into()));
            }
            Ok((before, None))
        })
    }

    /// Writes the values that `wanted` makes of the present ones, and keeps the way back when it names a change.
    fn write(
        &self,
        client: Client,
        wanted: impl FnOnce(&Self, &Values, &Kept) -> Result<(Values, Option<Change>), String>,
    ) -> Result<(), String> {
        let _writing = WRITING.lock().unwrap_or_else(|e| e.into_inner());
        let mut all = self.kept();
        let (text, before) = self.values(client).map_err(refused)?;
        let mut kept = all.get(&client).cloned().unwrap_or_default();
        let (new, change) = wanted(self, &before, &kept)?;
        let mut after = before.clone();
        after.extend(new);
        if after == before {
            return Ok(());
        }
        if self.route(client, &before, Some(&kept)).0 == Route::Opencodex {
            kept.opencodex = Some(before.clone());
        }
        let changed = client.write(&text, &after)?;
        let changed_keys = |of: &Values| of.iter().filter(|(k, _)| before.get(*k) != after.get(*k)).map(|(k, v)| (k.clone(), v.clone())).collect();
        kept.last = change.map(|change| Last { before: changed_keys(&before), after: changed_keys(&after), change });
        // Kept first: without the former values there would be no way back.
        let was = all.insert(client, kept);
        self.keep(&all)?;
        save(&self.file(client), &text, &changed).inspect_err(|_| {
            match was {
                Some(was) => all.insert(client, was),
                None => all.remove(&client),
            };
            let _ = self.keep(&all);
        })
    }

    fn keep(&self, all: &BTreeMap<Client, Kept>) -> Result<(), String> {
        let named: BTreeMap<&str, &Kept> = all.iter().map(|(c, k)| (name(*c), k)).collect();
        let text = serde_json::to_string_pretty(&named).map_err(|e| e.to_string())?;
        if let Some(folder) = self.kept.parent() {
            fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        }
        replace(&self.kept, &text)
    }
}

fn name(client: Client) -> &'static str {
    match client {
        Client::Claude => "claude",
        Client::Codex => "codex",
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn refused(trouble: &str) -> String {
    format!("err:client:{trouble}")
}

/// Replaces a settings file that still reads as `was`. The program and other tools write it too.
fn save(path: &Path, was: &str, text: &str) -> Result<(), String> {
    // A link stays a link: the file it names is the one that is replaced.
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if fs::read_to_string(&path).unwrap_or_default() != was {
        return Err("err:client:changed_meanwhile".into());
    }
    replace(&path, text)?;
    if fs::read_to_string(&path).ok().as_deref() != Some(text) {
        return Err("err:client:not_in_force".into());
    }
    Ok(())
}

/// Writes beside the file and renames, so that a reader finds the old text or the new one and never a part.
fn replace(path: &Path, text: &str) -> Result<(), String> {
    let file_name = path.file_name().and_then(|n| n.to_str()).ok_or("err:client:unreadable")?;
    let beside = path.with_file_name(format!(".{file_name}.{}.tmp", std::process::id()));
    let written = (|| {
        let mut new = fs::OpenOptions::new();
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut new, 0o600);
        let mut file = new.write(true).create(true).truncate(true).open(&beside)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(path).map(|m| m.permissions().mode()).unwrap_or(0o600);
            file.set_permissions(fs::Permissions::from_mode(mode))?;
        }
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        fs::rename(&beside, path)
    })();
    written.map_err(|e: std::io::Error| {
        let _ = fs::remove_file(&beside);
        format!("err:client:not_written:{:?}", e.kind())
    })
}

#[cfg(test)]
mod tests;

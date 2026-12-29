//! The models of an opencodex without our reader, with the switches of its own Models page. The answers have the form of the
//! reader's `/v1/model-list`. A model that is off only leaves the lists that programs pick from.

use crate::hub::{AppConfig, ResolvedCreds};
use crate::plain::Opencodex;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const COMBO: &str = "combo";
const OPENAI: &str = "openai";

/// Provider and id.
type Key = (String, String);

/// One switch on that page is two lists: what is blocked, and what a provider with a list of its own allows.
#[derive(Debug, Clone, PartialEq)]
struct Row {
    native: bool,
    blocked: bool,
    listed: bool,
    shown: Value,
}

impl Row {
    fn on(&self) -> bool {
        self.listed && !self.blocked
    }
}

/// How a model shall stand, or stood before a change that is taken back.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Switch {
    provider: String,
    id: String,
    on: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    blocked: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    listed: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged, rename_all = "camelCase", rename_all_fields = "camelCase")]
enum Wish {
    NewModels { new_models: String },
    Undo { undo: Vec<Switch> },
    Changes { changes: Vec<Switch> },
}

/// What opencodex tells about its models, over several addresses.
struct Told {
    models: Value,
    /// The providers with a list of their own.
    selected: Value,
    combos: Value,
    aliases: Value,
    policy: Value,
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn has(allowed: &Value, id: &str) -> bool {
    list(allowed).any(|one| one == id)
}

impl Told {
    async fn ask(opencodex: &Opencodex) -> Result<Self, String> {
        let get = |path: &'static str| opencodex.get(path);
        let (models, selected, combos, aliases, policy) =
            tokio::try_join!(get("/api/models"), get("/api/selected-models"), get("/api/combos"), get("/api/aliases"), get("/api/model-discovery"))?;
        if !models.is_array() {
            // An opencodex from before this address.
            return Err("err:http:404".into());
        }
        Ok(Self { models, selected: selected["selected"].clone(), combos: combos["combos"].clone(), aliases: aliases["models"].clone(), policy: policy["policy"].clone() })
    }

    fn rows(&self) -> BTreeMap<Key, Row> {
        let row = |model: &Value| {
            let (provider, id) = (model["provider"].as_str()?, model["id"].as_str()?);
            let allowed = &self.selected[provider];
            let native = model["native"] == true;
            let listed = native || list(allowed).next().is_none() || has(allowed, id);
            let blocked = model["disabled"] == true;
            let name = if provider == COMBO { model["namespaced"].as_str().unwrap_or(id) } else { id };
            let mut shown = json!({ "provider": provider, "id": id, "name": name, "on": listed && !blocked });
            let mut tell = |field: &str, value: Value| shown[field] = value;
            if let Some(combo) = list(&self.combos).find(|combo| provider == COMBO && combo["id"] == id) {
                let targets: Vec<Value> = list(&combo["targets"]).map(|to| json!({ "provider": to["provider"], "id": to["model"] })).collect();
                let strategy = combo["strategy"].as_str().unwrap_or("failover");
                tell("relay", json!({ "targets": targets, "strategy": strategy, "quotaOnly": combo["quotaOnlyFallback"] == true }));
            }
            // A name that opencodex makes by a rule of its own is no entry of a person.
            let alias = &self.aliases[provider][id];
            if alias["source"] == "user" {
                tell("alias", alias["alias"].clone());
            }
            if model["custom"] == true {
                tell("custom", json!(true));
            }
            if model["fastRowAvailable"] == true {
                tell("fast", json!(true));
            }
            if model["contextWindow"].is_u64() {
                tell("window", model["contextWindow"].clone());
            }
            Some(((provider.to_owned(), id.to_owned()), Row { native, blocked, listed, shown }))
        };
        list(&self.models).filter_map(row).collect()
    }

    /// In the page's order: OpenAI's own models first, then the providers by name, each with its models as opencodex lists them.
    fn answer(&self) -> Value {
        let rows = self.rows();
        let key = |model: &Value| Some((model["provider"].as_str()?.to_owned(), model["id"].as_str()?.to_owned()));
        let mut keys: Vec<Key> = list(&self.models).filter_map(key).collect();
        keys.sort_by(|(a, _), (b, _)| (a != OPENAI, a).cmp(&(b != OPENAI, b)));
        let models: Vec<&Value> = keys.iter().filter_map(|key| Some(&rows.get(key)?.shown)).collect();
        json!({ "models": models, "newModels": self.policy })
    }
}

/// The requests of opencodex's own page that bring the switches there. None for what stands so already.
fn requests(rows: &BTreeMap<Key, Row>, selected: &Value, wanted: &[Switch]) -> Vec<(&'static str, Value)> {
    let mut by_provider: BTreeMap<&str, Vec<&Switch>> = BTreeMap::new();
    for switch in wanted {
        by_provider.entry(&switch.provider).or_default().push(switch);
    }
    let mut asked = Vec::new();
    for (provider, switches) in by_provider {
        let visibility = |ids: Vec<&str>, enabled: bool| {
            let native = |id: &str| rows.get(&(provider.to_owned(), id.to_owned())).is_some_and(|row| row.native);
            let targets: Vec<Value> = ids.into_iter().map(|id| json!({ "id": id, "native": native(id) })).collect();
            (!targets.is_empty()).then(|| ("/api/model-visibility", json!({ "scope": "models", "provider": provider, "enabled": enabled, "targets": targets })))
        };
        // Taking back "on" of a model that the provider's own list did not allow takes it off that list again. An empty list
        // would allow every model, so then it is blocked instead.
        let unlisted = |switch: &&&Switch| !switch.on && switch.listed == Some(false);
        let taken_off: Vec<&str> = switches.iter().filter(unlisted).map(|switch| switch.id.as_str()).collect();
        let left: Vec<&Value> = list(&selected[provider]).filter(|id| !id.as_str().is_some_and(|id| taken_off.contains(&id))).collect();
        if !taken_off.is_empty() && !left.is_empty() {
            asked.push(("/api/selected-models", json!({ "provider": provider, "models": left })));
        }
        let of = |on: bool| switches.iter().filter(move |switch| switch.on == on);
        asked.extend(visibility(of(true).map(|switch| switch.id.as_str()).collect(), true));
        let off = of(false).filter(|switch| switch.blocked == Some(true) || !unlisted(switch) || left.is_empty());
        asked.extend(visibility(off.map(|switch| switch.id.as_str()).collect(), false));
    }
    asked
}

async fn put(opencodex: &Opencodex, path: &str, body: Value) -> Result<(), String> {
    match opencodex.ask(Method::PUT, path, Some(body)).await? {
        (200..=299, _) => Ok(()),
        (status, answer) => Err(format!("err:model_list:{status}:{}", answer["error"].as_str().unwrap_or_default())),
    }
}

pub async fn read(cfg: &AppConfig, creds: &ResolvedCreds) -> Result<Value, String> {
    Ok(Told::ask(&Opencodex::open(cfg, creds).await?).await?.answer())
}

/// Sets the switches that a person pressed, or takes such a change back. The answer is the list as it stands then, with an
/// `error` in it when only a part went through.
pub async fn change(cfg: &AppConfig, creds: &ResolvedCreds, wish: &Value) -> Result<Value, String> {
    let wish = serde_json::from_value(wish.clone()).map_err(|_| "err:model_list:400:invalid_request")?;
    let opencodex = Opencodex::open(cfg, creds).await?;
    let (mut wanted, is_undo) = match wish {
        Wish::NewModels { new_models } => {
            put(&opencodex, "/api/model-discovery", json!({ "policy": new_models })).await?;
            return Ok(Told::ask(&opencodex).await?.answer());
        }
        Wish::Undo { undo } => (undo, true),
        Wish::Changes { changes } => (changes, false),
    };
    let told = Told::ask(&opencodex).await?;
    let before = told.rows();
    let row = |rows: &BTreeMap<Key, Row>, switch: &Switch| rows.get(&(switch.provider.clone(), switch.id.clone())).cloned();
    if !is_undo && wanted.iter().any(|switch| row(&before, switch).is_none()) {
        return Err("err:model_list:404:model_not_listed".into());
    }
    // One that left opencodex since, or that somebody switched back, needs nothing.
    wanted.retain(|switch| row(&before, switch).is_some_and(|row| row.on() != switch.on));
    let mut refused = None;
    for (path, body) in requests(&before, &told.selected, &wanted) {
        if let Err(e) = put(&opencodex, path, body).await {
            refused = Some(e);
            break;
        }
    }
    let told = Told::ask(&opencodex).await?;
    let after = told.rows();
    let done: Vec<&Switch> = wanted.iter().filter(|switch| row(&after, switch).is_some_and(|row| row.on() == switch.on)).collect();
    if let Some(refused) = refused.filter(|_| done.is_empty()) {
        return Err(refused);
    }
    let back = done.iter().filter_map(|switch| {
        let was = row(&before, switch)?;
        Some(Switch { on: was.on(), blocked: Some(was.blocked), listed: Some(was.listed), ..(*switch).clone() })
    });
    let back: Vec<Switch> = back.collect();
    let mut answer = told.answer();
    answer["undo"] = if back.is_empty() { Value::Null } else { json!(back) };
    if done.len() < wanted.len() {
        answer["error"] = json!("partly");
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Parts of the answers of opencodex 2.100.38.
    fn told() -> Told {
        let model = |provider: &str, id: &str, more: Value| {
            let mut row = json!({ "provider": provider, "id": id, "namespaced": format!("{provider}/{id}"), "disabled": false, "contextWindow": 500_000, "fastRowAvailable": true });
            row.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            row
        };
        Told {
            models: json!([
                model("anthropic", "claude-haiku-4-5", json!({ "contextWindow": 200_000, "fastRowAvailable": false })),
                model("combo", "astra-relay", json!({ "namespaced": "gpt-6.3-astra", "fastRowAvailable": false })),
                model("combo", "mixed", json!({ "disabled": true })),
                model("openai", "gpt-6.2-sol", json!({ "native": true, "namespaced": "gpt-6.2-sol" })),
                model("openai", "gpt-6-luna", json!({ "native": true, "namespaced": "gpt-6-luna" })),
                model("xai", "grok-4.5", json!({})),
                model("xai", "grok-4.6", json!({})),
                model("xai", "grok-own", json!({ "custom": true, "contextWindow": 131_072, "fastRowAvailable": false })),
            ]),
            selected: json!({ "xai": ["grok-4.5", "grok-own"] }),
            combos: json!([
                { "id": "astra-relay", "model": "gpt-6.3-astra", "strategy": "failover", "quotaOnlyFallback": true, "nativeAlias": true,
                  "targets": [{ "provider": "openai", "model": "gpt-6.3-astra", "weight": 1 }, { "provider": "anthropic", "model": "claude-opus-5-5", "weight": 1 }] },
                { "id": "mixed", "model": "combo/mixed", "strategy": "round-robin", "targets": [{ "provider": "xai", "model": "grok-4.5" }] },
            ]),
            aliases: json!({ "xai": { "grok-4.5": { "alias": "fastest", "source": "user" }, "grok-4.6": { "alias": "grok", "source": "builtin" } } }),
            policy: json!("on"),
        }
    }

    fn shown(id: &str) -> Value {
        told().answer()["models"].as_array().unwrap().iter().find(|model| model["id"] == id).unwrap().clone()
    }

    fn switch(provider: &str, id: &str, on: bool) -> Switch {
        Switch { provider: provider.into(), id: id.into(), on, blocked: None, listed: None }
    }

    #[test]
    fn the_list_is_the_one_of_opencodexs_page_with_openai_first() {
        let answer = told().answer();
        let rows: Vec<String> = list(&answer["models"]).map(|m| format!("{} {}", m["id"].as_str().unwrap(), m["on"])).collect();
        // A model that its provider's own list leaves out is off, though nobody blocked it.
        assert_eq!(rows, ["gpt-6.2-sol true", "gpt-6-luna true", "claude-haiku-4-5 true", "astra-relay true", "mixed false", "grok-4.5 true", "grok-4.6 false", "grok-own true"]);
        assert_eq!(answer["newModels"], "on");
    }

    #[test]
    fn what_a_person_made_is_told_and_what_opencodex_makes_by_itself_is_not() {
        assert_eq!(shown("astra-relay")["name"], "gpt-6.3-astra");
        assert_eq!(
            shown("astra-relay")["relay"],
            json!({ "targets": [{ "provider": "openai", "id": "gpt-6.3-astra" }, { "provider": "anthropic", "id": "claude-opus-5-5" }], "strategy": "failover", "quotaOnly": true })
        );
        assert_eq!((&shown("mixed")["relay"]["strategy"], &shown("mixed")["relay"]["quotaOnly"]), (&json!("round-robin"), &json!(false)));
        assert_eq!((&shown("grok-4.5")["alias"], &shown("grok-4.6")["alias"]), (&json!("fastest"), &Value::Null));
        assert_eq!((&shown("grok-own")["custom"], &shown("grok-4.5")["custom"]), (&json!(true), &Value::Null));
        assert_eq!((&shown("grok-4.5")["fast"], &shown("claude-haiku-4-5")["fast"], &shown("claude-haiku-4-5")["window"]), (&json!(true), &Value::Null, &json!(200_000)));
    }

    #[test]
    fn the_switches_go_the_way_of_opencodexs_page() {
        let told = told();
        let asked = requests(&told.rows(), &told.selected, &[switch("xai", "grok-4.5", false), switch("openai", "gpt-6-luna", false), switch("xai", "grok-4.6", true)]);
        let visible = |provider: &str, enabled: bool, id: &str, native: bool| {
            ("/api/model-visibility", json!({ "scope": "models", "provider": provider, "enabled": enabled, "targets": [{ "id": id, "native": native }] }))
        };
        assert_eq!(asked, [visible("openai", false, "gpt-6-luna", true), visible("xai", true, "grok-4.6", false), visible("xai", false, "grok-4.5", false)]);
        assert!(requests(&told.rows(), &told.selected, &[]).is_empty());
    }

    #[test]
    fn taking_on_back_leaves_a_providers_own_list_as_it_was() {
        let mut told = told();
        told.selected = json!({ "xai": ["grok-4.5", "grok-own", "grok-4.6"] });
        let back = Switch { blocked: Some(false), listed: Some(false), ..switch("xai", "grok-4.6", false) };
        let asked = requests(&told.rows(), &told.selected, std::slice::from_ref(&back));
        assert_eq!(asked, [("/api/selected-models", json!({ "provider": "xai", "models": ["grok-4.5", "grok-own"] }))]);
        // Without another model on that list it would allow every one: then this one is blocked.
        told.selected = json!({ "xai": ["grok-4.6"] });
        let asked = requests(&told.rows(), &told.selected, &[back]);
        assert_eq!(asked[0].0, "/api/model-visibility");
        assert_eq!(asked.len(), 1);
    }

    #[test]
    fn a_wish_is_one_of_the_three_that_the_window_sends() {
        let read = |wish: Value| serde_json::from_value::<Wish>(wish);
        assert!(matches!(read(json!({ "newModels": "off" })), Ok(Wish::NewModels { .. })));
        assert!(matches!(read(json!({ "changes": [{ "provider": "xai", "id": "grok-4.5", "on": false }] })), Ok(Wish::Changes { .. })));
        assert!(matches!(read(json!({ "undo": [{ "provider": "xai", "id": "grok-4.5", "on": true, "blocked": false, "listed": true }] })), Ok(Wish::Undo { .. })));
        assert!(read(json!({ "anything": 1 })).is_err());
    }
}

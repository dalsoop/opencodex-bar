use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

const HUB: &str = "https://hub.example.com";

/// A settings file as a person has it: other keys around, own spacing, an escaped and a long number, no line end.
const CLAUDE: &str = r#"{
  "apiKeyHelper": "cat /home/a/.opencodex/key",
  "env": {
    "ANTHROPIC_BASE_URL": "https://hub.example.com",
    "TMPDIR":   "/tmp/a"
  },
  "permissions": { "allow": ["Bash(ls:*)"],  "deny": [] },
  "model": "opus[1m]",
  "hooks": {"Stop": [ {"hooks": [{"type": "command", "command": "echo \"\u00e9\""}]} ]},
  "big": 12345678901234567890.10
}"#;

const CODEX: &str = r#"
model_catalog_json = "/home/a/.codex/opencodex-catalog.json"
model_provider = "opencodex"
approval_policy = "never" # mine

# Auto-injected by opencodex (undo: ocx restore)
[model_providers.opencodex]
name = "OpenCodex Proxy"
base_url = "https://hub.example.com/v1"

[projects."/home/a"]
trust_level = "trusted"
"#;

struct Home(PathBuf, Clients);

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

impl Home {
    fn new(claude: Option<&str>, codex: Option<&str>) -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("ocx-bar-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let clients = Clients { claude_home: dir.join("claude"), codex_home: dir.join("codex"), kept: dir.join("bar/connections.json"), hosts: vec!["hub.example.com".into()], given: None };
        for (client, text) in [(Client::Claude, claude), (Client::Codex, codex)] {
            if let Some(text) = text {
                fs::create_dir_all(clients.file(client).parent().unwrap()).unwrap();
                fs::write(clients.file(client), text).unwrap();
            }
        }
        // Says that Claude Code is signed in here, so that no test asks this computer's keychain.
        fs::create_dir_all(&clients.claude_home).unwrap();
        fs::write(clients.claude_home.join(".credentials.json"), "{}").unwrap();
        Home(dir, clients)
    }

    fn text(&self, client: Client) -> String {
        fs::read_to_string(self.1.file(client)).unwrap()
    }

    fn write(&self, client: Client, text: &str) {
        fs::write(self.1.file(client), text).unwrap();
    }
}

#[test]
fn claude_goes_to_anthropic_by_an_explicit_address_and_nothing_else_changes() {
    let home = Home::new(Some(CLAUDE), None);
    assert_eq!(home.1.state(Client::Claude).route, Route::Opencodex);
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    let expected = CLAUDE.replace("  \"apiKeyHelper\": \"cat /home/a/.opencodex/key\",\n", "").replace(HUB, "https://api.anthropic.com");
    assert_eq!(home.text(Client::Claude), expected);
    let state = home.1.state(Client::Claude);
    assert_eq!((state.route, state.model.as_deref(), state.can_opencodex), (Route::Own, Some("opus[1m]"), true));
}

#[test]
fn claude_comes_back_to_opencodex_with_the_address_and_command_it_had() {
    let home = Home::new(Some(CLAUDE), None);
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    // Another program writes the file in between; its key stays.
    home.write(Client::Claude, &home.text(Client::Claude).replace("\"big\"", "\"theme\": \"dark\",\n  \"big\""));
    home.1.set_route(Client::Claude, Route::Opencodex).unwrap();
    let values = read_json(&home.text(Client::Claude), &[BASE, HELPER, MODEL, "theme"]).unwrap();
    let expected = [(BASE, HUB), (HELPER, "cat /home/a/.opencodex/key"), (MODEL, "opus[1m]"), ("theme", "dark")];
    assert_eq!(values, expected.map(|(k, v)| (k.to_string(), Some(v.to_string()))).into());
}

#[test]
fn undo_puts_the_values_back_once_and_never_over_a_change_of_somebody_else() {
    let home = Home::new(Some(CLAUDE), None);
    assert!(home.1.undo(Client::Claude).is_err());
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    home.1.undo(Client::Claude).unwrap();
    let state = home.1.state(Client::Claude);
    assert_eq!((state.route, state.last, state.changed_elsewhere), (Route::Opencodex, None, false));
    assert_eq!(serde_json::from_str::<serde_json::Value>(&home.text(Client::Claude)).unwrap(), serde_json::from_str::<serde_json::Value>(CLAUDE).unwrap());

    home.1.set_route(Client::Claude, Route::Own).unwrap();
    let other = home.text(Client::Claude).replace("api.anthropic.com", "gateway.example.net");
    home.write(Client::Claude, &other);
    let state = home.1.state(Client::Claude);
    assert_eq!((state.route, state.other.as_deref(), state.last, state.changed_elsewhere), (Route::Other, Some("gateway.example.net"), None, true));
    assert_eq!(home.1.undo(Client::Claude), Err("err:client:changed_elsewhere".into()));
    assert_eq!(home.text(Client::Claude), other);
}

#[test]
fn a_model_chosen_in_the_program_itself_stays_and_does_not_block_the_way_back() {
    let home = Home::new(Some(CLAUDE), None);
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    home.write(Client::Claude, &home.text(Client::Claude).replace("opus[1m]", "haiku"));
    assert!(!home.1.state(Client::Claude).changed_elsewhere);
    home.1.undo(Client::Claude).unwrap();
    let state = home.1.state(Client::Claude);
    assert_eq!((state.route, state.model.as_deref()), (Route::Opencodex, Some("haiku")));
}

#[test]
fn a_claude_that_was_never_connected_needs_an_address_and_a_command_from_whoever_manages_it() {
    let mut home = Home::new(Some("{\n  \"outputStyle\": \"x\"\n}\n"), None);
    let state = home.1.state(Client::Claude);
    assert_eq!((state.route, state.can_opencodex), (Route::Own, false));
    assert_eq!(home.1.set_route(Client::Claude, Route::Opencodex), Err("err:client:no_opencodex".into()));

    home.1.given = Some(Values::from([(BASE.into(), Some(HUB.into())), (HELPER.into(), Some("/opt/key".into()))]));
    home.1.set_route(Client::Claude, Route::Opencodex).unwrap();
    let connected = "{\n  \"outputStyle\": \"x\",\n  \"apiKeyHelper\": \"/opt/key\",\n  \"env\": {\n    \"ANTHROPIC_BASE_URL\": \"https://hub.example.com\"\n  }\n}\n";
    assert_eq!(home.text(Client::Claude), connected);
    // Back to a file without an address would leave running sessions at the hub without a key.
    home.1.undo(Client::Claude).unwrap();
    assert_eq!(home.text(Client::Claude), connected.replace("  \"apiKeyHelper\": \"/opt/key\",\n", "").replace(HUB, "https://api.anthropic.com"));
    assert_eq!(home.1.state(Client::Claude).route, Route::Own);
}

#[test]
fn a_model_only_opencodex_knows_does_not_go_along_to_anthropic_but_comes_back() {
    let home = Home::new(Some(CLAUDE), None);
    home.1.set_model(Client::Claude, "ocx-claude-xai--grok-4.7").unwrap();
    assert_eq!(home.text(Client::Claude), CLAUDE.replace("opus[1m]", "ocx-claude-xai--grok-4.7"));
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    assert_eq!(home.1.state(Client::Claude).model, None);
    assert_eq!(home.1.set_model(Client::Claude, "ocx-claude-xai--grok-4.7"), Err("err:client:needs_opencodex".into()));
    home.1.set_route(Client::Claude, Route::Opencodex).unwrap();
    assert_eq!(home.1.state(Client::Claude).model.as_deref(), Some("ocx-claude-xai--grok-4.7"));
}

#[test]
fn codex_changes_its_provider_and_the_catalog_of_opencodex_only() {
    let home = Home::new(None, Some(CODEX));
    let state = home.1.state(Client::Codex);
    assert_eq!((state.route, state.signed_in), (Route::Opencodex, Some(false)));
    home.1.set_route(Client::Codex, Route::Own).unwrap();
    let own = CODEX.replace("model_catalog_json = \"/home/a/.codex/opencodex-catalog.json\"\n", "").replace("\"opencodex\"\n", "\"openai\"\n");
    assert_eq!(home.text(Client::Codex), own);
    home.1.set_route(Client::Codex, Route::Opencodex).unwrap();
    assert_eq!(home.text(Client::Codex).parse::<toml::Table>().unwrap(), CODEX.parse::<toml::Table>().unwrap());
    home.1.set_model(Client::Codex, "anthropic/claude-opus-5-6").unwrap();
    assert_eq!(home.1.state(Client::Codex).model.as_deref(), Some("anthropic/claude-opus-5-6"));
}

#[test]
fn a_file_with_a_key_in_it_or_one_that_cannot_be_read_is_left_alone() {
    let trouble = |text: &str| {
        let home = Home::new(Some(text), None);
        let refused = home.1.set_route(Client::Claude, Route::Own).is_err() && home.1.set_model(Client::Claude, "opus").is_err();
        assert!(refused && home.text(Client::Claude) == text && !home.0.join("bar").exists());
        home.1.state(Client::Claude).trouble
    };
    assert_eq!(trouble(r#"{"env": {"ANTHROPIC_AUTH_TOKEN": "x"}}"#), Some("own_key"));
    assert_eq!(trouble(r#"{"model": "opus", "model": "haiku"}"#), Some("unreadable"));
    assert_eq!(trouble(r#"{"model": "opus""#), Some("unreadable"));
    assert_eq!(trouble(r#"{"model": ["opus"]}"#), Some("unreadable"));
    let home = Home::new(None, None);
    assert_eq!(home.1.state(Client::Codex).trouble, Some("absent"));
}

#[test]
fn a_program_without_settings_gets_a_file_of_its_own() {
    let home = Home::new(None, None);
    assert_eq!(home.1.state(Client::Claude).route, Route::Own);
    home.1.set_model(Client::Claude, "claude-opus-5-6").unwrap();
    assert_eq!(read_json(&home.text(Client::Claude), &[MODEL]).unwrap()[MODEL].as_deref(), Some("claude-opus-5-6"));
}

#[test]
fn a_file_changed_while_it_is_being_changed_is_not_overwritten() {
    let home = Home::new(Some(CLAUDE), None);
    let path = home.1.file(Client::Claude);
    assert_eq!(save(&path, "what was read before", "{}"), Err("err:client:changed_meanwhile".into()));
    assert_eq!(home.text(Client::Claude), CLAUDE);
}

#[cfg(unix)]
#[test]
fn a_link_and_the_rights_of_the_file_stay() {
    use std::os::unix::fs::{symlink, PermissionsExt};
    let home = Home::new(Some(CLAUDE), None);
    let (link, real) = (home.1.file(Client::Claude), home.0.join("real.json"));
    fs::rename(&link, &real).unwrap();
    fs::set_permissions(&real, fs::Permissions::from_mode(0o640)).unwrap();
    symlink(&real, &link).unwrap();
    home.1.set_route(Client::Claude, Route::Own).unwrap();
    assert!(link.is_symlink() && home.1.state(Client::Claude).route == Route::Own);
    assert_eq!(fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o640);
    assert_eq!(fs::metadata(&home.1.kept).unwrap().permissions().mode() & 0o777, 0o600);
}

#[test]
fn the_window_and_the_core_name_a_wish_alike() {
    let read = |json: &str| serde_json::from_str::<Wish>(json).unwrap();
    assert_eq!(read(r#"{"route":"own"}"#), Wish::Route(Route::Own));
    assert_eq!(read(r#"{"model":"opus"}"#), Wish::Model("opus".into()));
    assert_eq!(read(r#""undo""#), Wish::Undo);
}

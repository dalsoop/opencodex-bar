//! A browser profile of its own for each account, so that a provider's page shows the account it was opened for. The
//! person signs in there once. This app opens the page and neither reads nor keeps anything of that sign-in.

use crate::{file, hub};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Two quick presses must not make two profiles.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Opens `url` in the profile of the account; an error leaves it to the browser that opens links.
pub fn open(kept: &Path, own_id: &str, name: &str, url: &str) -> Result<(), String> {
    if !url.starts_with("https://") || own_id.len() < 8 || !own_id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("err:profile:not_an_account_page".into());
    }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let browser = installed().ok_or("err:profile:no_browser")?;
    let profile = match browser.helper() {
        Some(helper) => named(&helper, kept, own_id, name),
        None => read(kept).remove(own_id).unwrap_or_else(|| folder(own_id)),
    };
    browser.open(&profile, url).map_err(|e| format!("err:profile:{}", e.kind()))
}

/// The profile's folder where the browser takes any name. It makes the profile at the first start with it.
fn folder(own_id: &str) -> String {
    format!("OpenCodex Bar {}", &own_id[..8])
}

/// The name under which the profile stands in which an account of the provider is being added. An attempt that came to
/// nothing leaves its profile to the next one.
pub fn for_new(kept: &Path, provider: &str) -> String {
    let taken = read(kept);
    let name = |n: usize| hub::own_id(provider, &format!("new {n}"));
    (0..).map(name).find(|own_id| !taken.values().any(|used| *used == folder(own_id))).unwrap_or_default()
}

/// The profile in which an account was added is that account's own from now on.
pub fn keep(kept: &Path, provider: &str, own_id: &str) -> Result<(), String> {
    let new = for_new(kept, provider);
    let mut all = read(kept);
    let profile = all.remove(&new).unwrap_or_else(|| folder(&new));
    all.insert(own_id.to_string(), profile);
    write(kept, &all)
}

fn read(kept: &Path) -> BTreeMap<String, String> {
    fs::read_to_string(kept).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write(kept: &Path, all: &BTreeMap<String, String>) -> Result<(), String> {
    if let Some(parent) = kept.parent() {
        let _ = fs::create_dir_all(parent);
    }
    file::replace(kept, &serde_json::to_string_pretty(all).unwrap_or_default()).map_err(|e| e.to_string())
}

/// What the person reads in the browser: the provider and the address, never whole.
pub fn visible_name(provider: &str, address: &str) -> String {
    let shown = match address.split_once('@') {
        Some((who, at)) if !who.contains('*') => format!("{}***@{at}", who.chars().next().map(String::from).unwrap_or_default()),
        _ => address.to_string(),
    };
    format!("OpenCodex Bar {provider} {shown}").trim_end().to_string()
}

/// ego lite numbers its profiles itself and gives them the name one asks for, so the number is kept. A profile the
/// person has removed is made again.
fn named(helper: &Path, kept: &Path, own_id: &str, name: &str) -> String {
    let mut all = read(kept);
    let known = all.get(own_id).cloned().unwrap_or_default();
    // The functions are ego lite's own but stand in none of its guides: without them its start option makes the profile.
    let id = ask(helper, &script(&known, name)).unwrap_or(if known.is_empty() { folder(own_id) } else { known.clone() });
    if id != known {
        all.insert(own_id.to_string(), id.clone());
        let _ = write(kept, &all);
    }
    id
}

fn script(known: &str, name: &str) -> String {
    let [known, name] = [known, name].map(|text| serde_json::Value::from(text).to_string());
    format!("const known = {known}; const has = (await profiles()).some((p) => p.id === known); console.log(JSON.stringify({{ profile: has ? known : (await createProfile({name})).id }}));")
}

#[derive(Deserialize)]
struct Answer {
    profile: String,
}

/// The helper starts ego lite when it does not run.
fn ask(helper: &Path, script: &str) -> Option<String> {
    let mut run = Command::new(helper).args(["nodejs", "-e", script]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().ok()?;
    let end = Instant::now() + Duration::from_secs(20);
    while run.try_wait().ok()?.is_none() {
        if Instant::now() > end {
            let _ = run.kill();
            let _ = run.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let said = run.wait_with_output().ok()?;
    // This version writes everything a script says to the error stream.
    answer(&String::from_utf8_lossy(&[said.stdout, b"\n".to_vec(), said.stderr].concat()))
}

/// Notices of the helper stand around the answer.
fn answer(said: &str) -> Option<String> {
    let found = said.lines().rev().find_map(|line| serde_json::from_str::<Answer>(line).ok())?.profile;
    // It becomes the name of a folder.
    (!found.is_empty() && !found.starts_with(['-', '.']) && !found.contains(['/', '\\'])).then_some(found)
}

/// A browser with profiles that takes one by name at its start, also while it runs.
struct Browser(PathBuf);

/// ego lite first, for it names a profile after the account; then those that take the same start option.
#[cfg(target_os = "macos")]
fn installed() -> Option<Browser> {
    let home = dirs::home_dir().unwrap_or_default().join("Applications");
    ["ego lite", "Google Chrome", "Microsoft Edge", "Brave Browser"]
        .iter()
        .flat_map(|name| [Path::new("/Applications"), home.as_path()].map(|at| at.join(format!("{name}.app"))))
        .find(|app| app.join("Contents/Info.plist").is_file())
        .map(Browser)
}

#[cfg(target_os = "windows")]
fn installed() -> Option<Browser> {
    let roots: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)", "LocalAppData"].iter().filter_map(std::env::var_os).map(PathBuf::from).collect();
    [r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe", r"BraveSoftware\Brave-Browser\Application\brave.exe"]
        .iter()
        .flat_map(|exe| roots.iter().map(move |root| root.join(exe)))
        .find(|exe| exe.is_file())
        .map(Browser)
}

#[cfg(target_os = "linux")]
fn installed() -> Option<Browser> {
    let path = std::env::var_os("PATH")?;
    ["google-chrome", "google-chrome-stable", "microsoft-edge", "microsoft-edge-stable", "brave-browser"]
        .iter()
        .find_map(|exe| std::env::split_paths(&path).map(|at| at.join(exe)).find(|exe| exe.is_file()))
        .map(Browser)
}

impl Browser {
    /// ego lite's helper, which knows its profiles.
    fn helper(&self) -> Option<PathBuf> {
        let helper = self.0.join("Contents/Frameworks/ego Framework.framework/Versions/Current/Helpers/ego-browser");
        helper.is_file().then_some(helper)
    }

    fn open(&self, profile: &str, url: &str) -> std::io::Result<()> {
        let start = [format!("--profile-directory={profile}"), url.to_string()];
        #[cfg(target_os = "macos")]
        // `-n`: a start of its own, whose options reach the browser that runs; without it they are dropped.
        let mut run = Command::new("/usr/bin/open").arg("-n").arg("-a").arg(&self.0).arg("--args").args(start).spawn()?;
        #[cfg(not(target_os = "macos"))]
        let mut run = Command::new(&self.0).args(start).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
        // Away from the lock: without a browser that runs, this start is the browser.
        std::thread::spawn(move || run.wait());
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_says_whose_profile_it_is_and_never_the_whole_address() {
        assert_eq!(visible_name("Claude", "anna@example.com"), "OpenCodex Bar Claude a***@example.com");
        assert_eq!(visible_name("Claude", "a***@example.com"), "OpenCodex Bar Claude a***@example.com");
        assert_eq!(visible_name("Cursor", ""), "OpenCodex Bar Cursor");
    }

    #[test]
    fn a_name_cannot_leave_its_place_in_the_script() {
        let script = script("Profile 3", "x'); deleteProfile(\"Default\"); (\"\\");
        assert!(script.contains(r#"createProfile("x'); deleteProfile(\"Default\"); (\"\\")"#), "{script}");
    }

    #[test]
    fn the_answer_is_found_between_notices_and_must_be_a_folder_name() {
        assert_eq!(answer("[notice] update\n{\"profile\":\"Profile 3\"}\n\n"), Some("Profile 3".into()));
        for bad in ["", "Error", "{\"profile\":\"\"}", "{\"profile\":\"../Default\"}", "{\"profile\":\"--x\"}"] {
            assert_eq!(answer(bad), None, "{bad}");
        }
    }

    #[test]
    fn only_an_account_and_a_page_of_the_web_are_opened() {
        let kept = Path::new("/nonexistent/profiles.json");
        for (id, url) in [("0123456789ab", "file:///etc/hosts"), ("0123456789ab", "--no-sandbox"), ("../../x-0", "https://example.com"), ("", "https://example.com")] {
            assert_eq!(open(kept, id, "n", url), Err("err:profile:not_an_account_page".into()), "{id} {url}");
        }
    }

    #[test]
    fn the_profile_of_an_added_account_becomes_its_own_and_the_next_one_gets_another() {
        let kept = std::env::temp_dir().join(format!("opencodex-bar-added-{}.json", std::process::id()));
        let first = for_new(&kept, "anthropic");
        assert_ne!(first, for_new(&kept, "xai"));
        // A browser that takes any name as a profile: the name itself is the profile.
        keep(&kept, "anthropic", "0123456789ab").unwrap();
        assert_eq!(read(&kept)["0123456789ab"], folder(&first));
        assert_ne!(for_new(&kept, "anthropic"), first);
        // ego lite: the number it gave is kept under the name of the attempt.
        let next = for_new(&kept, "anthropic");
        let mut all = read(&kept);
        all.insert(next.clone(), "Profile 7".into());
        write(&kept, &all).unwrap();
        keep(&kept, "anthropic", "ba9876543210").unwrap();
        assert_eq!((read(&kept).get("ba9876543210").cloned(), read(&kept).get(&next)), (Some("Profile 7".into()), None));
        fs::remove_file(&kept).unwrap();
    }

    /// A stand-in for ego lite's helper: it says the profile whose number stands in the file `n`, and counts.
    #[cfg(unix)]
    #[test]
    fn a_profile_is_made_once_kept_and_made_again_when_it_is_gone() {
        use std::os::unix::fs::PermissionsExt;
        let at = std::env::temp_dir().join(format!("opencodex-bar-profiles-{}", std::process::id()));
        fs::create_dir_all(&at).unwrap();
        let (helper, kept) = (at.join("helper"), at.join("profiles.json"));
        let says = |text: &str| {
            fs::write(&helper, format!("#!/bin/sh\necho \"$3\" >> {}/asked\n{text}\n", at.display())).unwrap();
            fs::set_permissions(&helper, fs::Permissions::from_mode(0o755)).unwrap();
            named(&helper, &kept, "0123456789ab", "OpenCodex Bar Claude")
        };
        assert_eq!(says(r#"echo '{"profile":"Profile 3"}'"#), "Profile 3");
        assert_eq!(says(r#"echo '{"profile":"Profile 3"}'"#), "Profile 3");
        assert!(fs::read_to_string(at.join("asked")).unwrap().contains(r#"known = "Profile 3""#));
        assert_eq!(says(r#"echo '{"profile":"Profile 7"}' >&2"#), "Profile 7", "the helper answers on its error stream");
        assert_eq!(says("exit 1"), "Profile 7", "a helper that fails does not cost the profile");
        fs::remove_file(&kept).unwrap();
        assert_eq!(says("exit 1"), "OpenCodex Bar 01234567");
        assert_eq!(fs::read_to_string(&kept).unwrap(), "{\n  \"0123456789ab\": \"OpenCodex Bar 01234567\"\n}");
        fs::remove_dir_all(&at).unwrap();
    }
}

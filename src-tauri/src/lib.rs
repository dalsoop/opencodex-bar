#[cfg(desktop)]
mod cli;
#[cfg(desktop)]
mod clients;
mod file;
mod gap;
#[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
mod gujo;
mod hub;
mod keychain;
mod plain;
mod plain_models;
mod plan_dates;
#[cfg(desktop)]
mod profiles;
#[cfg(target_os = "macos")]
mod start;
#[cfg(desktop)]
mod tray_icon;

use gap::{Gap, Trouble};
use hub::{
    fetch_hub_snapshot, load_config, resolve_creds, save_from_window, switch_hub_account, AccountChange, AppConfig,
    HubSnapshot, MapWish, ResolvedCreds, SignIn,
};
#[cfg(desktop)]
use clients::{Client, ClientState, Clients, Wish};
#[cfg(desktop)]
use hub::{account_windows, Flag, Out, Window};
#[cfg(desktop)]
use plan_dates::PlanDates;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
#[cfg(desktop)]
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(desktop)]
use tauri::{PhysicalPosition, PhysicalSize, WindowEvent};
use tokio::sync::{Mutex, Notify};
#[cfg(desktop)]
use tray_icon::{render_tray_image, BarSlot};

#[cfg(desktop)]
const TRAY_ID: &str = "opencodex-bar-tray";
/// The page's own width, in the popover and in the window.
#[cfg(desktop)]
const WIDTH: f64 = 560.0;
#[cfg(desktop)]
const BLUR_TOGGLE_GUARD_MS: u64 = 280;
#[cfg(desktop)]
const SHOW_FOCUS_GRACE_MS: u64 = 150;

/// A person's press is not answered with a failure before the readings were tried this long.
const PATIENCE: Duration = Duration::from_secs(20);
const PRESS_RETRY: Duration = Duration::from_secs(3);

/// The reader gives the same document for half a minute on purpose. One that still comes after this long is all it has:
/// OpenCodex did not answer it. Measured from its first coming, as the clocks of two computers may differ.
const SAME_DOCUMENT: Duration = Duration::from_secs(45);

/// A reading has ended, whoever asked for it. The wait for the next one begins anew.
static READING_ENDED: Notify = Notify::const_new();

#[cfg(desktop)]
static LAST_BLUR_HIDE_MS: AtomicU64 = AtomicU64::new(0);
#[cfg(desktop)]
static LAST_SHOWN_MS: AtomicU64 = AtomicU64::new(0);

#[cfg(desktop)]
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

struct SharedState {
    config: AppConfig,
    creds: Option<ResolvedCreds>,
    snapshot: Option<HubSnapshot>,
    /// Readings are numbered as they start; one up to `outdated` was overtaken while it ran and is not shown.
    started: u64,
    outdated: u64,
    gap: Gap,
    /// When the document shown now came for the first time.
    came: Option<Instant>,
}

impl SharedState {
    /// The readings that run now tell the state before a refresh or a switch, or that of another Hub.
    fn outdate_running(&mut self) {
        self.outdated = self.started;
    }

    /// No fresh answer: the Hub was out of reach, or its reader handed on what it had said before.
    fn is_missed(&self, read: &HubSnapshot, now: Instant) -> bool {
        read.is_missed() || (self.is_known(read) && self.came.is_some_and(|came| now.duration_since(came) >= SAME_DOCUMENT))
    }

    fn is_known(&self, read: &HubSnapshot) -> bool {
        read.read_at.is_some() && self.snapshot.as_ref().is_some_and(|last| last.read_at == read.read_at)
    }

    /// What to show once reading `seq` has ended, and whether that is this reading. `off`: OpenCodex does not run.
    fn settle(&mut self, seq: u64, force: bool, mut read: HubSnapshot, off: bool, now: Instant) -> (HubSnapshot, bool) {
        if seq <= self.outdated {
            return (self.snapshot.clone().unwrap_or(read), false);
        }
        if force && read.error.is_none() {
            self.outdate_running();
        }
        if self.is_missed(&read, now) {
            self.gap.missed(now, off);
            read.trouble = self.gap.trouble(now);
        } else {
            self.gap.ended(now);
            if !self.is_known(&read) {
                self.came = Some(now);
            }
            read.trouble = read.error.is_some().then_some(Trouble::Error);
        }
        let snap = read.or_last(self.snapshot.as_ref());
        self.snapshot = Some(snap.clone());
        (snap, true)
    }

    /// The wait before the next reading that nobody asks for.
    fn wait(&self, now: Instant) -> Duration {
        let every = Duration::from_secs(self.config.refresh_interval_sec.max(15));
        self.gap.wait(now).map_or(every, |wait| wait.min(every))
    }
}

type AppState = Arc<Mutex<SharedState>>;

#[cfg(desktop)]
fn resolve_lang(pref: &str) -> &'static str {
    match pref.trim().to_ascii_lowercase().as_str() {
        "ko" => "ko",
        "en" => "en",
        // The system's own setting: an app started at login has no LANG.
        _ => match sys_locale::get_locale() {
            Some(locale) if locale.to_ascii_lowercase().starts_with("ko") => "ko",
            _ => "en",
        },
    }
}

#[cfg(desktop)]
fn build_tray_menu(app: &AppHandle, lang: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let (open_lbl, refresh_lbl, quit_lbl) = match lang {
        "ko" => ("GUJO OpenCodex Bar 열기", "할당량 새로고침", "종료"),
        _ => ("Open GUJO OpenCodex Bar", "Refresh quotas", "Quit"),
    };
    let open_item = MenuItem::with_id(app, "open", open_lbl, true, None::<&str>)?;
    let refresh_item = MenuItem::with_id(app, "refresh", refresh_lbl, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", quit_lbl, true, None::<&str>)?;
    #[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
    if let Some([check, account]) = gujo::menu_items(app, lang)? {
        return Menu::with_items(
            app,
            &[&open_item, &refresh_item, &check, &account, &quit_item],
        );
    }
    Menu::with_items(app, &[&open_item, &refresh_item, &quit_item])
}

#[cfg(desktop)]
const DYNAMIC_PALETTE: [(u8, u8, u8); 8] = [
    (245, 158, 11), // amber
    (236, 72, 153), // pink
    (20, 184, 166), // teal
    (99, 102, 241), // indigo
    (132, 204, 22), // lime
    (249, 115, 22), // orange
    (6, 182, 212),  // cyan
    (139, 92, 246), // violet
];

#[cfg(desktop)]
fn fnv1a_32(input: &str) -> u32 {
    let mut h: u32 = 2166136261;
    for b in input.bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(16777619);
    }
    h
}

#[cfg(desktop)]
fn brand_rgb(pid: &str) -> (u8, u8, u8) {
    match pid.to_ascii_lowercase().as_str() {
        "google-antigravity" | "gemini" | "google-gemini" => (66, 133, 244),
        "xai" => (56, 189, 248),
        "anthropic" => (217, 119, 87),
        "openai" => (16, 163, 127),
        "cursor" => (168, 85, 247),
        "local-llm" | "ollama" | "vllm" | "lmstudio" => (245, 158, 11),
        "openrouter" => (99, 102, 241),
        "deepseek" => (59, 130, 246),
        lower => DYNAMIC_PALETTE[(fnv1a_32(lower) as usize) % DYNAMIC_PALETTE.len()],
    }
}

#[cfg(desktop)]
fn provider_display_name(pid: &str) -> String {
    match pid.to_ascii_lowercase().as_str() {
        "google-antigravity" => "Antigravity".to_string(),
        "xai" => "Grok".to_string(),
        "anthropic" => "Claude".to_string(),
        "openai" => "Codex".to_string(),
        "cursor" => "Cursor".to_string(),
        "local-llm" => "Local LLM".to_string(),
        "ollama" => "Ollama".to_string(),
        "vllm" => "vLLM".to_string(),
        "lmstudio" => "LM Studio".to_string(),
        "openrouter" => "OpenRouter".to_string(),
        "deepseek" => "DeepSeek".to_string(),
        "gemini" | "google-gemini" => "Gemini".to_string(),
        _ => pid
            .split(|c: char| c == '-' || c == '_' || c.is_whitespace())
            .filter(|s| !s.is_empty())
            .map(|part| {
                let lower = part.to_ascii_lowercase();
                if matches!(lower.as_str(), "llm" | "ai" | "api" | "gpt" | "oss" | "cpu" | "gpu") {
                    lower.to_ascii_uppercase()
                } else {
                    let mut chars = lower.chars();
                    match chars.next() {
                        Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                        None => String::new(),
                    }
                }
            })
            .collect::<Vec<_>>()
            .join(" "),
    }
}

/// Mobile has no tray; the webview renders everything from `snapshot-updated`.
#[cfg(mobile)]
fn update_tray(_app: &AppHandle, _cfg: &AppConfig, _snap: Option<&HubSnapshot>) {}

#[cfg(desktop)]
struct TrayWords {
    used: &'static str,
    five_hours: &'static str,
    week: &'static str,
    month: &'static str,
    until: &'static str,
    reauth: &'static str,
    refused: &'static str,
    used_up: &'static str,
    none: &'static str,
    first: &'static str,
    out: &'static str,
}

/// The clock time, with the day when that is not today.
#[cfg(desktop)]
fn local_time(ms: i64) -> String {
    let Some(at) = chrono::DateTime::from_timestamp_millis(ms) else {
        return String::new();
    };
    let at = at.with_timezone(&chrono::Local);
    let today = at.date_naive() == chrono::Local::now().date_naive();
    at.format(if today { "%H:%M" } else { "%-m/%-d %H:%M" }).to_string()
}

#[cfg(desktop)]
fn out_sentence(name: &str, out: &Out, words: &TrayWords) -> String {
    let what = if out.used_up { words.used_up } else { words.none };
    match out.back_at {
        Some(at) => format!("{} {}, {}", name, what, words.first.replace("{}", &local_time(at))),
        None => format!("{} {}", name, what),
    }
}

/// What is used of each window, by name. Of a used-up account the window that holds it, and until when.
#[cfg(desktop)]
fn windows_sentence(windows: &[(Window, f64, Option<i64>)], back_at: Option<i64>, words: &TrayWords) -> String {
    let share = |(window, used, _): &(Window, f64, Option<i64>)| {
        let name = match window {
            Window::FiveHours => words.five_hours,
            Window::Week => words.week,
            Window::Month => words.month,
            Window::Other => "",
        };
        format!("{name}{}%", used.round())
    };
    let full = windows.iter().filter(|(_, used, _)| *used >= 100.0).max_by_key(|(_, _, at)| at.unwrap_or(i64::MAX));
    match (full, back_at) {
        (Some(full), Some(at)) => format!("{}, {}", words.used.replace("{}", &share(full)), words.until.replace("{}", &local_time(at))),
        (Some(full), None) => words.used.replace("{}", &share(full)),
        _ if windows.is_empty() => "–".to_string(),
        _ => words.used.replace("{}", &windows.iter().map(share).collect::<Vec<_>>().join(" · ")),
    }
}

/// Whether the icon is drawn faded: what it shows was read once and may have changed since. Before the first reading
/// there is nothing to fade, and the grey of an empty slot would hardly be seen.
#[cfg(desktop)]
fn is_stale(snap: Option<&HubSnapshot>) -> bool {
    snap.is_some_and(|s| s.trouble.is_some() && !s.providers.is_empty())
}

#[cfg(desktop)]
fn update_tray(app: &AppHandle, cfg: &AppConfig, snap: Option<&HubSnapshot>) {
    let mut slots = Vec::new();
    let mut tip_parts = Vec::new();
    let mut out_parts = Vec::new();
    let words = match resolve_lang(&cfg.language) {
        "ko" => TrayWords {
            used: "{} 사용", five_hours: "5시간 ", week: "주간 ", month: "30일 ", until: "{} 초기화", reauth: "로그인 만료", refused: "요청 거부됨", used_up: "모두 사용함",
            none: "사용 가능한 계정 없음", first: "가장 빠른 초기화 {}", out: "사용 불가",
        },
        _ => TrayWords {
            used: "{} used", five_hours: "5h ", week: "Week ", month: "30d ", until: "resets {}", reauth: "Sign-in expired", refused: "Requests refused", used_up: "all used up",
            none: "no usable account", first: "first reset {}", out: "out",
        },
    };
    for pid in &cfg.pinned {
        let accs = snap.and_then(|s| s.providers.get(pid)).map(|v| v.as_slice()).unwrap_or(&[]);
        let usable = accs.iter().filter(|a| a.usable).count();
        let active = accs.iter().find(|a| a.active).or_else(|| accs.first());
        let windows = active.and_then(|a| a.quota.as_ref()).map(account_windows).unwrap_or_default();
        let blocked = active.map(|a| a.flag).filter(|f| matches!(f, Flag::Reauth | Flag::Refused));
        let out = snap.and_then(|s| s.out.get(pid));
        if snap.is_some() {
            let share = match blocked {
                Some(Flag::Reauth) => words.reauth.to_string(),
                Some(_) => words.refused.to_string(),
                None => windows_sentence(&windows, active.and_then(|a| a.back_at), &words),
            };
            let name = provider_display_name(pid);
            tip_parts.push(match out {
                Some(out) => out_sentence(&name, out, &words),
                None => format!("{} {} ({}/{})", name, share, usable, accs.len()),
            });
            if let Some(out) = out {
                out_parts.push(format!("{} {}", name, out.back_at.map_or(words.out.to_string(), local_time)));
            }
        }
        slots.push(BarSlot { shares: windows.iter().map(|(_, used, _)| *used).collect(), usable: active.is_none_or(|a| a.usable), needs_reauth: blocked == Some(Flag::Reauth), usable_count: usable, brand_rgb: brand_rgb(pid) });
    }
    let img = render_tray_image(&slots, is_stale(snap));
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(img));
        let tooltip = if tip_parts.is_empty() {
            "GUJO OpenCodex Bar".to_string()
        } else {
            format!("GUJO OpenCodex Bar — {}", tip_parts.join(" · "))
        };
        let _ = tray.set_tooltip(Some(tooltip));
        // Beside the icon only while a pinned provider has no account left: which one, and from when it goes on.
        let _ = tray.set_title(Some(out_parts.join(" · ")).filter(|title| !title.is_empty()));
    }
}

/// `force` is a person's refresh (button or tray menu): the Hub reads the providers again first. While the Hub is out
/// of reach the reading is tried again for `patience`; only the reading, never what a person changed before it.
async fn refresh_inner(app: &AppHandle, state: &AppState, force: bool, patience: Duration) -> HubSnapshot {
    let begun = Instant::now();
    loop {
        let snap = read_once(app, state, force).await;
        if !snap.is_missed() || begun.elapsed() + PRESS_RETRY > patience {
            return snap;
        }
        tokio::time::sleep(PRESS_RETRY).await;
    }
}

async fn read_once(app: &AppHandle, state: &AppState, force: bool) -> HubSnapshot {
    let (cfg, creds, seq) = {
        let mut guard = state.lock().await;
        if guard.creds.is_none() {
            guard.creds = resolve_creds(&guard.config);
        }
        guard.started += 1;
        (guard.config.clone(), guard.creds.clone(), guard.started)
    };
    let read = fetch_hub_snapshot(&cfg, creds.as_ref(), force).await;
    let missed = state.lock().await.is_missed(&read, Instant::now());
    let off = missed && hub::opencodex_is_off(&cfg).await;
    let (snap, shown) = state.lock().await.settle(seq, force, read, off, Instant::now());
    if shown {
        update_tray(app, &cfg, Some(&snap));
        let _ = app.emit("snapshot-updated", &snap);
    }
    READING_ENDED.notify_one();
    snap
}

#[tauri::command]
async fn reload_config_and_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let cfg = load_config();
    {
        let mut guard = state.lock().await;
        if guard.config.hub_base != cfg.hub_base {
            guard.snapshot = None;
        }
        guard.outdate_running();
        guard.config = cfg.clone();
        guard.creds = resolve_creds(&cfg);
    }
    #[cfg(desktop)]
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(&app, resolve_lang(&cfg.language)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    let snap = refresh_inner(&app, &state, false, Duration::ZERO).await;
    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "opencodex-bar".to_string());
    Ok(serde_json::json!({
        "config": cfg,
        "snapshot": snap,
        "configPath": hub::config_path().to_string_lossy(),
        "exePath": exe_path,
    }))
}

#[tauri::command]
async fn get_state(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let guard = state.lock().await;
    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "opencodex-bar".to_string());
    Ok(serde_json::json!({
        "config": guard.config,
        "snapshot": guard.snapshot,
        "configPath": hub::config_path().to_string_lossy(),
        "exePath": exe_path,
    }))
}

#[tauri::command]
async fn refresh_now(app: AppHandle, state: State<'_, AppState>) -> Result<HubSnapshot, String> {
    Ok(refresh_inner(&app, &state, true, PATIENCE).await)
}

async fn hub_access(state: &AppState) -> Result<(AppConfig, ResolvedCreds), String> {
    let mut guard = state.lock().await;
    if guard.creds.is_none() {
        guard.creds = resolve_creds(&guard.config);
    }
    let creds = guard.creds.clone().ok_or_else(|| "err:no_auth_key".to_string())?;
    Ok((guard.config.clone(), creds))
}

#[tauri::command]
async fn switch_account(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: String,
    id_suffix: String,
) -> Result<HubSnapshot, String> {
    let (cfg, creds) = hub_access(&state).await?;
    switch_hub_account(&cfg, &creds, &provider, &id_suffix).await?;
    state.lock().await.outdate_running();
    let snap = refresh_inner(&app, &state, false, PATIENCE).await;
    // Read back: only what the Hub now names as active counts as switched.
    let active = snap.providers.get(&provider).is_some_and(|accs| accs.iter().any(|a| a.active && a.id_suffix == id_suffix));
    if snap.error.is_none() && !active {
        return Err("err:switch_failed:409:not_taken_over".to_string());
    }
    Ok(snap)
}

/// Pauses an account, lets it go on, or puts it before or after the others.
#[tauri::command]
async fn change_account(app: AppHandle, state: State<'_, AppState>, provider: String, id_suffix: String, change: AccountChange) -> Result<HubSnapshot, String> {
    let (cfg, creds) = hub_access(&state).await?;
    hub::change_account(&cfg, &creds, &provider, &id_suffix, change).await?;
    state.lock().await.outdate_running();
    Ok(refresh_inner(&app, &state, false, PATIENCE).await)
}

#[tauri::command]
async fn start_sign_in(state: State<'_, AppState>, provider: String, id_suffix: Option<String>) -> Result<SignIn, String> {
    let (cfg, creds) = hub_access(&state).await?;
    hub::start_sign_in(&cfg, &creds, &provider, id_suffix.as_deref()).await
}

#[tauri::command]
async fn end_sign_in(state: State<'_, AppState>, id: String, code: Option<String>) -> Result<SignIn, String> {
    let (cfg, creds) = hub_access(&state).await?;
    hub::end_sign_in(&cfg, &creds, &id, code.as_deref()).await
}

const SIGN_IN_POLL: Duration = Duration::from_secs(3);

/// Waits until a sign-in has ended, however it did, and reads the accounts again. The Hub ends one after ten minutes.
#[tauri::command]
async fn follow_sign_in(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<serde_json::Value, String> {
    let ended = loop {
        tokio::time::sleep(SIGN_IN_POLL).await;
        let (cfg, creds) = hub_access(&state).await?;
        match hub::read_sign_in(&cfg, &creds, &id).await {
            Ok(Some(now)) if now.state != "waiting" => break now,
            // The Hub's reader started anew. Whether the sign-in went through stands in the accounts.
            Ok(None) => break SignIn { id, state: "failed".into(), reason: Some("unknown".into()), ..Default::default() },
            _ => {}
        }
    };
    state.lock().await.outdate_running();
    let snapshot = refresh_inner(&app, &state, false, PATIENCE).await;
    Ok(serde_json::json!({ "signIn": ended, "snapshot": snapshot }))
}

/// Lets another model answer in place of one, for everybody who asks the Hub, or ends that.
#[tauri::command]
async fn change_model_map(app: AppHandle, state: State<'_, AppState>, wish: MapWish) -> Result<HubSnapshot, String> {
    let (cfg, creds) = hub_access(&state).await?;
    let changed = hub::change_model_map(&cfg, &creds, &wish).await;
    // Read again after a refusal too: it says that somebody else changed the map.
    state.lock().await.outdate_running();
    let snap = refresh_inner(&app, &state, false, if changed.is_ok() { PATIENCE } else { Duration::ZERO }).await;
    changed.map(|()| snap)
}

#[tauri::command]
async fn model_list(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let (cfg, creds) = hub_access(&state).await?;
    hub::read_model_list(&cfg, &creds).await
}

/// Switches models on or off in the lists that programs pick from, for everybody who asks the Hub.
#[tauri::command]
async fn change_model_list(app: AppHandle, state: State<'_, AppState>, wish: serde_json::Value) -> Result<serde_json::Value, String> {
    let (cfg, creds) = hub_access(&state).await?;
    let changed = hub::change_model_list(&cfg, &creds, &wish).await;
    // The snapshot names the models that each program can pick.
    state.lock().await.outdate_running();
    tauri::async_runtime::spawn(async move {
        refresh_inner(&app, &app.state::<AppState>(), false, Duration::ZERO).await;
    });
    changed
}

#[tauri::command]
async fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    mut config: AppConfig,
) -> Result<HubSnapshot, String> {
    plain::settle_key(&mut config, true).await?;
    save_from_window(&mut config)?;
    {
        let mut guard = state.lock().await;
        if guard.config.hub_base != config.hub_base {
            // The accounts of another Hub are no earlier reading of this one's.
            guard.snapshot = None;
        }
        guard.outdate_running();
        guard.config = config.clone();
        guard.creds = resolve_creds(&config);
    }
    #[cfg(desktop)]
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(&app, resolve_lang(&config.language)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    Ok(refresh_inner(&app, &state, false, Duration::ZERO).await)
}

fn plan_dates_file() -> std::path::PathBuf {
    hub::config_path().with_file_name("ends.json")
}

/// The days of the subscriptions that were entered here.
#[tauri::command]
async fn read_plan_dates() -> Result<PlanDates, String> {
    plan_dates::read(&plan_dates_file(), chrono::Local::now().date_naive())
}

#[tauri::command]
async fn change_plan_date(state: State<'_, AppState>, own_id: String, change: plan_dates::Change) -> Result<PlanDates, String> {
    // One change after the other: each writes the whole file.
    let _changing = state.lock().await;
    plan_dates::change(&plan_dates_file(), &own_id, change, chrono::Local::now().date_naive())
}

// Claude Code and Codex run on a computer: a phone has neither, and the window leaves their tab out.
#[cfg(mobile)]
#[tauri::command]
async fn client_states() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

#[cfg(mobile)]
#[tauri::command]
async fn change_client() -> Result<Vec<serde_json::Value>, String> {
    Ok(Vec::new())
}

/// How the programs of this computer are connected, read from their files every time: others write those too, and
/// `setup` on the command line writes ours.
#[cfg(desktop)]
#[tauri::command]
async fn client_states() -> Result<Vec<ClientState>, String> {
    Ok(Clients::of(&load_config()).states())
}

#[cfg(desktop)]
#[tauri::command]
async fn change_client(client: Client, wish: Wish) -> Result<Vec<ClientState>, String> {
    let clients = Clients::of(&load_config());
    clients.apply(client, wish)?;
    Ok(clients.states())
}

// Single full-screen webview on mobile: nothing to open, close or resize.
#[cfg(mobile)]
#[tauri::command]
async fn open_onboarding(_app: AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn open_onboarding(app: AppHandle) -> Result<(), String> {
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.center();
        bring_forward(&win);
    }
    Ok(())
}

// Single full-screen webview on mobile: nothing to open, close or resize.
#[cfg(mobile)]
#[tauri::command]
async fn close_onboarding(_app: AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn close_onboarding(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.hide();
    }
    // The setup stood in the place of the window that a person's start opens.
    #[cfg(target_os = "macos")]
    open_window(&app, bring_forward).map_err(|e| e.to_string())?;
    Ok(())
}

/// A phone's browser has no profiles; the window opens the page as any other link then.
#[cfg(mobile)]
#[tauri::command]
async fn open_for_account() -> Result<(), String> {
    Err("err:profile:no_browser".into())
}

/// Opens a provider's page in the browser profile that belongs to the account.
#[cfg(desktop)]
#[tauri::command]
async fn open_for_account(own_id: String, provider: String, address: String, url: String) -> Result<(), String> {
    let kept = hub::config_path().with_file_name("profiles.json");
    // A page for an account that is being added.
    let own_id = if own_id.is_empty() { profiles::for_new(&kept, &provider) } else { own_id };
    let name = profiles::visible_name(&provider_display_name(&provider), &address);
    let opened = tauri::async_runtime::spawn_blocking(move || profiles::open(&kept, &own_id, &name, &url));
    opened.await.map_err(|e| e.to_string())?
}

/// The profile in which an account was added becomes that account's own.
#[tauri::command]
async fn keep_profile(provider: String, own_id: String) -> Result<(), String> {
    #[cfg(desktop)]
    profiles::keep(&hub::config_path().with_file_name("profiles.json"), &provider, &own_id)?;
    #[cfg(mobile)]
    let _ = (provider, own_id);
    Ok(())
}

// Single full-screen webview on mobile: the dashboard opens in the system browser.
#[cfg(mobile)]
#[tauri::command]
async fn open_dashboard(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Shows the Hub dashboard at `url` in the app's own window. The window keeps the app's
/// persistent web storage, so a dashboard sign-in lasts across openings and restarts.
#[cfg(desktop)]
#[tauri::command]
async fn open_dashboard(app: AppHandle, url: String) -> Result<(), String> {
    let url: tauri::Url = url.parse().map_err(|e| format!("{e}"))?;
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    if let Some(win) = app.get_webview_window("dashboard") {
        win.navigate(url).map_err(|e| e.to_string())?;
        bring_forward(&win);
        return Ok(());
    }
    let win = tauri::WebviewWindowBuilder::new(&app, "dashboard", tauri::WebviewUrl::External(url))
        .title("OpenCodex Hub")
        .inner_size(1100.0, 760.0)
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    bring_forward(&win);
    Ok(())
}

// Single full-screen webview on mobile: nothing to open, close or resize.
#[cfg(mobile)]
#[tauri::command]
async fn fit_height(_height: f64) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn fit_height(window: tauri::WebviewWindow, height: f64) -> Result<(), String> {
    let clamped = height.clamp(320.0, 820.0);
    let old_pos = window.outer_position().ok();
    let old_size = window.outer_size().ok();
    let scale = window.scale_factor().unwrap_or(1.0);
    let _ = window.set_size(tauri::LogicalSize::new(WIDTH, clamped));
    // Above a bottom tray the popover grows upward: keep its bottom edge where it was.
    if window.label() == "popover" && ANCHORED_BOTTOM.load(Ordering::Relaxed) {
        if let (Some(pos), Some(sz)) = (old_pos, old_size) {
            if let Ok(Some(mon)) = window.current_monitor() {
                let mp = mon.position();
                let ms = mon.size();
                let new_h = (clamped * scale).round() as i32;
                let bottom = pos.y + sz.height as i32;
                let margin = (8.0 * scale).round() as i32;
                let min_y = mp.y + margin;
                let max_y = (mp.y + ms.height as i32 - new_h - margin).max(min_y);
                let new_y = (bottom - new_h).clamp(min_y, max_y);
                let _ = window.set_position(PhysicalPosition::new(pos.x, new_y));
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn toggle_pin(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: String,
) -> Result<AppConfig, String> {
    let (cfg, snap) = {
        let mut guard = state.lock().await;
        if let Some(pos) = guard.config.pinned.iter().position(|p| p == &provider) {
            if guard.config.pinned.len() > 1 {
                guard.config.pinned.remove(pos);
            }
        } else {
            guard.config.pinned.push(provider);
        }
        save_from_window(&mut guard.config)?;
        (guard.config.clone(), guard.snapshot.clone())
    };
    update_tray(&app, &cfg, snap.as_ref());
    Ok(cfg)
}

#[cfg(desktop)]
type TrayAnchor = (PhysicalPosition<f64>, Option<PhysicalSize<f64>>);

/// Where the tray icon was at the last click, for opens that carry no position (tray menu "Open").
#[cfg(desktop)]
static LAST_ANCHOR: std::sync::Mutex<Option<TrayAnchor>> = std::sync::Mutex::new(None);
/// Whether the popover hangs above a bottom tray (Windows taskbar) and so grows upward.
#[cfg(desktop)]
static ANCHORED_BOTTOM: AtomicBool = AtomicBool::new(false);

/// Divisor from a monitor's physical pixels to the units its global coordinates are uniform in.
/// macOS lays screens out in points, so "physical" values are points times that screen's own
/// scale and two screens of different density overlap in pixel space. Elsewhere pixels are global.
#[cfg(desktop)]
fn layout_div(scale: f64) -> f64 {
    if cfg!(target_os = "macos") {
        scale
    } else {
        1.0
    }
}

#[cfg(desktop)]
fn place_popover(win: &tauri::WebviewWindow, (pos, rect_size): TrayAnchor) {
    let (ax, top, bottom) = match rect_size {
        Some(rs) => (pos.x + rs.width / 2.0, pos.y, pos.y + rs.height),
        None => (pos.x, pos.y, pos.y),
    };
    let mid = (top + bottom) / 2.0;

    // The tray's monitor is the one that contains the anchor when both are read at that monitor's scale.
    let mons = win.available_monitors().unwrap_or_default();
    let mon = mons
        .iter()
        .find(|m| {
            let k = layout_div(m.scale_factor());
            let (mx, my) = (m.position().x as f64 / k, m.position().y as f64 / k);
            let (mw, mh) = (m.size().width as f64 / k, m.size().height as f64 / k);
            let (x, y) = (ax / k, mid / k);
            x >= mx && x <= mx + mw && y >= my && y <= my + mh
        })
        .cloned()
        .or_else(|| win.primary_monitor().ok().flatten());
    let Some(mon) = mon else { return };

    let k = layout_div(mon.scale_factor());
    // Points on macOS, pixels elsewhere.
    let px = mon.scale_factor() / k;
    let (gap, margin) = (6.0 * px, 8.0 * px);
    let (mx, my) = (mon.position().x as f64 / k, mon.position().y as f64 / k);
    let (mw, mh) = (mon.size().width as f64 / k, mon.size().height as f64 / k);
    let (ax, top, bottom) = (ax / k, top / k, bottom / k);

    // The window's own size is reported at the scale of the screen it was last on.
    let win_scale = win.scale_factor().unwrap_or(1.0);
    let (win_w, win_h) = win
        .outer_size()
        .map(|s| (s.width as f64 / win_scale * px, s.height as f64 / win_scale * px))
        .unwrap_or((560.0 * px, 520.0 * px));

    let below_tray = top <= my + mh / 2.0;
    ANCHORED_BOTTOM.store(!below_tray, Ordering::Relaxed);
    let min_x = mx + margin;
    let max_x = (mx + mw - win_w - margin).max(min_x);
    let min_y = my + margin;
    let max_y = (my + mh - win_h - margin).max(min_y);
    let x = (ax - win_w / 2.0).clamp(min_x, max_x);
    let y = if below_tray { bottom + gap } else { top - win_h - gap }.clamp(min_y, max_y);

    if cfg!(target_os = "macos") {
        let _ = win.set_position(tauri::LogicalPosition::new(x, y));
    } else {
        let _ = win.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
    }
}

#[cfg(desktop)]
fn toggle_popover(app: &AppHandle, anchor: Option<TrayAnchor>, from_tray_click: bool) {
    if let Some(win) = app.get_webview_window("popover") {
        let now = now_ms();
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
            LAST_BLUR_HIDE_MS.store(0, Ordering::Relaxed);
            return;
        }
        // On macOS/Windows, clicking the tray icon while the popover is focused
        // often fires Focused(false) (which hides the popover) milliseconds before
        // the tray click event arrives. Treat that click as closing, not reopening.
        if from_tray_click {
            let last_blur = LAST_BLUR_HIDE_MS.load(Ordering::Relaxed);
            if last_blur > 0 && now.saturating_sub(last_blur) < BLUR_TOGGLE_GUARD_MS {
                LAST_BLUR_HIDE_MS.store(0, Ordering::Relaxed);
                return;
            }
        }
        // An open without a click position still belongs under the tray icon,
        // not wherever the hidden window happens to sit.
        let anchor = anchor
            .or_else(|| {
                let rect = app.tray_by_id(TRAY_ID)?.rect().ok()??;
                let scale = win.scale_factor().unwrap_or(1.0);
                let size = rect.size.to_physical::<f64>(scale);
                (size.width > 0.0 && size.height > 0.0)
                    .then(|| (rect.position.to_physical::<f64>(scale), Some(size)))
            })
            .or_else(|| *LAST_ANCHOR.lock().unwrap());
        if let Some(anchor) = anchor {
            *LAST_ANCHOR.lock().unwrap() = Some(anchor);
            place_popover(&win, anchor);
        }
        LAST_SHOWN_MS.store(now, Ordering::Relaxed);
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

/// The windows with a title bar. The popover is none.
#[cfg(target_os = "macos")]
const WINDOWS: [&str; 3] = ["window", "onboarding", "dashboard"];

/// Brings a window to the front. While one is open the app stands in the Dock and in the app switcher, where a person
/// finds it again behind other windows.
#[cfg(desktop)]
fn bring_forward(win: &tauri::WebviewWindow) {
    put_up(win);
    let _ = win.set_focus();
}

/// Shows a window and leaves the front to the app that has it.
#[cfg(desktop)]
fn put_up(win: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    let _ = win.app_handle().set_activation_policy(tauri::ActivationPolicy::Regular);
    // `set_focus` does nothing to a minimized window.
    let _ = win.unminimize();
    let _ = win.show();
}

/// Out of the Dock again once no other window is open than the one that closes.
#[cfg(target_os = "macos")]
fn leave_dock(app: &AppHandle, closing: &str) {
    let is_open = |win: tauri::WebviewWindow| win.is_visible().unwrap_or(false) || win.is_minimized().unwrap_or(false);
    if !WINDOWS.iter().any(|label| *label != closing && app.get_webview_window(label).is_some_and(is_open)) {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    }
}

/// The popover's page in a window of its own, for a person who starts the app and may not see its menu bar icon: macOS
/// hides the icons that have no room.
#[cfg(target_os = "macos")]
fn open_window(app: &AppHandle, show: fn(&tauri::WebviewWindow)) -> tauri::Result<()> {
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    let win = match app.get_webview_window("window") {
        Some(win) => win,
        None => tauri::WebviewWindowBuilder::new(app, "window", tauri::WebviewUrl::App("index.html".into()))
            .title("GUJO OpenCodex Bar")
            // The other styles lay the page under the title bar, and the window would be too low by its height.
            .title_bar_style(tauri::TitleBarStyle::Transparent)
            .inner_size(WIDTH, 520.0)
            .resizable(false)
            .maximizable(false)
            .center()
            .focused(false)
            .build()?,
    };
    show(&win);
    Ok(())
}

/// The app was started while it runs. Where nothing is connected yet, the setup is what a person needs first.
#[cfg(target_os = "macos")]
fn started_again(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>().inner().clone();
        let is_set_up = {
            let state = state.lock().await;
            state.config.onboarding_completed || state.snapshot.as_ref().is_some_and(|s| !s.providers.is_empty())
        };
        if is_set_up {
            open_window(&app, bring_forward).map_err(|e| e.to_string())
        } else {
            open_onboarding(app).await
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    if let Some(code) = cli::maybe_run_cli() {
        std::process::exit(code);
    }
    #[cfg(target_os = "macos")]
    let in_background = start::take_background_mark();
    let cfg = load_config();
    let shared: AppState = Arc::new(Mutex::new(SharedState {
        config: cfg.clone(),
        creds: None,
        snapshot: None,
        started: 0,
        outdated: 0,
        gap: Gap::default(),
        came: None,
    }));

    let shared_setup = shared.clone();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(shared)
        .invoke_handler(tauri::generate_handler![
            get_state,
            reload_config_and_refresh,
            refresh_now,
            switch_account,
            change_account,
            start_sign_in,
            end_sign_in,
            follow_sign_in,
            update_config,
            toggle_pin,
            fit_height,
            open_onboarding,
            close_onboarding,
            open_dashboard,
            client_states,
            change_client,
            change_model_map,
            model_list,
            change_model_list,
            read_plan_dates,
            change_plan_date,
            open_for_account,
            keep_profile,
        ]);

    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if window.label() == "popover" {
            if let WindowEvent::Focused(false) = event {
                let now = now_ms();
                let shown = LAST_SHOWN_MS.load(Ordering::Relaxed);
                if now.saturating_sub(shown) >= SHOW_FOCUS_GRACE_MS
                    && window.is_visible().unwrap_or(false)
                {
                    LAST_BLUR_HIDE_MS.store(now, Ordering::Relaxed);
                    let _ = window.hide();
                }
            }
        } else if let WindowEvent::CloseRequested { api, .. } = event {
            // Both keep their place and what they show for the next time.
            if matches!(window.label(), "onboarding" | "window") {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(target_os = "macos")]
            leave_dock(window.app_handle(), window.label());
        }
    });

    // Otherwise every start takes the front, also one at login.
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(false);

    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut app = builder
        .setup(move |app| {
            #[cfg(mobile)]
            {
                // The sandboxed app config dir is only known once the app exists.
                let dir = app.path().app_config_dir()?;
                hub::set_config_dir(dir);
                let cfg = load_config();
                tauri::async_runtime::block_on(async {
                    let mut guard = shared_setup.lock().await;
                    guard.config = cfg;
                    guard.creds = None;
                });

                if let Some(win) = app.get_webview_window("popover") {
                    let _ = win.show();
                } else {
                    tauri::WebviewWindowBuilder::new(
                        app,
                        "popover",
                        tauri::WebviewUrl::App("index.html".into()),
                    )
                    .build()?;
                }
            }

            #[cfg(desktop)]
            {
                #[cfg(not(target_os = "macos"))]
                let by_person = true;
                // The event that tells a login item is at hand only now.
                #[cfg(target_os = "macos")]
                let by_person = !in_background && start::is_no_login_item();
                #[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
                let by_person = !gujo::updated_without_window() && by_person;
                #[cfg(target_os = "macos")]
                if !by_person {
                    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                }

                #[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
                gujo::setup(resolve_lang(&cfg.language));
                let menu = build_tray_menu(app.handle(), resolve_lang(&cfg.language))?;

                let init_slots: Vec<BarSlot> = cfg
                    .pinned
                    .iter()
                    .map(|p| BarSlot {
                        shares: Vec::new(),
                        usable: true,
                        needs_reauth: false,
                        usable_count: 0,
                        brand_rgb: brand_rgb(p),
                    })
                    .collect();
                let init_img = render_tray_image(&init_slots, is_stale(None));

                let state_menu = shared_setup.clone();
                let _tray = TrayIconBuilder::with_id(TRAY_ID)
                    .icon(init_img)
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(move |app, event| match event.id.as_ref() {
                        "open" => toggle_popover(app, None, false),
                        "refresh" => {
                            let app_h = app.clone();
                            let st = state_menu.clone();
                            tauri::async_runtime::spawn(async move {
                                refresh_inner(&app_h, &st, true, PATIENCE).await;
                            });
                        }
                        #[cfg(all(target_os = "macos", feature = "gujo-sparkle"))]
                        id @ ("gujo-check" | "gujo-account") => gujo::handle(app, id),
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        #[cfg(target_os = "macos")]
                        const TRIGGER_STATE: MouseButtonState = MouseButtonState::Down;
                        #[cfg(not(target_os = "macos"))]
                        const TRIGGER_STATE: MouseButtonState = MouseButtonState::Up;

                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state,
                            position,
                            rect,
                            ..
                        } = event
                        {
                            if button_state == TRIGGER_STATE {
                                let scale = tray
                                    .app_handle()
                                    .get_webview_window("popover")
                                    .and_then(|w| w.scale_factor().ok())
                                    .unwrap_or(1.0);
                                let rp = rect.position.to_physical::<f64>(scale);
                                let rs = rect.size.to_physical::<f64>(scale);
                                let anchor = if rs.width > 0.0 && rs.height > 0.0 {
                                    Some((rp, Some(rs)))
                                } else {
                                    Some((position, None))
                                };
                                toggle_popover(tray.app_handle(), anchor, true);
                            }
                        }
                    })
                    .build(app)?;

                if by_person {
                    #[cfg(target_os = "macos")]
                    let show = if start::is_in_front() { bring_forward } else { put_up };
                    #[cfg(not(target_os = "macos"))]
                    let show = bring_forward;
                    // Not yet set up, and nobody gave a key another way.
                    let is_new = !cfg.onboarding_completed && !resolve_creds(&cfg).is_some_and(|creds| !plain::is_plain(&creds));
                    if is_new {
                        if let Some(win) = app.get_webview_window("onboarding") {
                            let _ = win.center();
                            show(&win);
                        }
                    } else {
                        #[cfg(target_os = "macos")]
                        open_window(app.handle(), show)?;
                    }
                }
            }

            // Initial refresh + background polling loop
            let app_bg = app.handle().clone();
            let st_bg = shared_setup.clone();
            tauri::async_runtime::spawn(async move {
                read_once(&app_bg, &st_bg, false).await;
                loop {
                    let wait = st_bg.lock().await.wait(Instant::now());
                    if tokio::time::timeout(wait, READING_ENDED.notified()).await.is_err() {
                        read_once(&app_bg, &st_bg, false).await;
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running GUJO OpenCodex Bar");
    // Before it runs: the icon is in the Dock until then, and at a person's start it would go and come again within a second.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(if in_background { tauri::ActivationPolicy::Accessory } else { tauri::ActivationPolicy::Regular });
    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            if start::wants_front() {
                started_again(_app.clone());
            } else {
                // macOS puts the icon into the Dock at every second start.
                leave_dock(_app, "");
            }
        }
    });
}

#[cfg(test)]
mod reading_tests {
    use super::*;

    fn read(at: &str, error: Option<&str>) -> HubSnapshot {
        HubSnapshot { fetched_at: at.into(), error: error.map(str::to_string), ..Default::default() }
    }

    /// Lets the readings end in the given order; each is (number, forced, time, error). Says what is shown after each.
    fn shown(state: &mut SharedState, ends: &[(u64, bool, &str, Option<&str>)]) -> Vec<String> {
        let settle = |&(seq, force, at, error): &(u64, bool, &str, Option<&str>)| state.settle(seq, force, read(at, error), false, Instant::now()).0.fetched_at;
        ends.iter().map(settle).collect()
    }

    fn state(started: u64) -> SharedState {
        SharedState { config: AppConfig::default(), creds: None, snapshot: None, started, outdated: 0, gap: Gap::default(), came: None }
    }

    #[test]
    fn a_poll_that_ran_during_a_refresh_never_replaces_it() {
        // Poll 1 started before refresh 2, poll 3 after it; poll 3 ends first and shows the values of before.
        let ends = [(3, false, "poll 3", None), (2, true, "refresh", None), (1, false, "poll 1", None)];
        assert_eq!(shown(&mut state(3), &ends), ["poll 3", "refresh", "refresh"]);
        // A refresh that failed leaves the way free for the poll that did not.
        let ends = [(1, true, "refresh", Some("err:http:502")), (2, false, "poll", None)];
        assert_eq!(shown(&mut state(2), &ends), ["refresh", "poll"]);
    }

    #[test]
    fn only_values_that_were_read_once_can_be_out_of_date() {
        let known = |trouble| HubSnapshot { providers: [("openai".to_string(), Vec::new())].into(), trouble, ..Default::default() };
        // No reading yet, and first ones that failed: nothing is there to fade.
        let nothing = |trouble| HubSnapshot { trouble, ..read("", Some("err:connect:refused")) };
        assert_eq!([None, Some(&nothing(None)), Some(&nothing(Some(Trouble::Off)))].map(is_stale), [false; 3]);
        assert_eq!([None, Some(Trouble::Late), Some(Trouble::Off), Some(Trouble::Error)].map(|t| is_stale(Some(&known(t)))), [false, true, true, true]);
    }

    #[test]
    fn the_icon_fades_only_after_a_good_reading_and_not_for_a_new_hub() {
        let start = Instant::now();
        let mut state = state(0);
        let faded = |state: &mut SharedState, secs, error: Option<&str>, off| {
            state.started += 1;
            let mut snap = read(&format!("at {secs}"), error);
            if error.is_none() {
                snap.providers.insert("openai".into(), Vec::new());
            }
            is_stale(Some(&state.settle(state.started, false, snap, off, start + Duration::from_secs(secs)).0))
        };
        // Nothing was read yet, however long and in whatever way the readings fail.
        assert!(!faded(&mut state, 0, Some("err:connect:refused"), true));
        assert!(!faded(&mut state, 130, Some("err:connect:refused"), true));
        assert!(!faded(&mut state, 140, Some("err:http:401"), false));
        // A good reading, one miss, a long gap, a refusal, a good reading again.
        assert!(!faded(&mut state, 150, None, false));
        assert!(!faded(&mut state, 210, Some("err:http:502"), false));
        assert!(faded(&mut state, 340, Some("err:http:503"), false));
        assert!(faded(&mut state, 350, Some("err:http:401"), false));
        assert!(!faded(&mut state, 360, None, false));
        // Another hub: what the last one said is gone.
        state.snapshot = None;
        state.outdate_running();
        assert!(!faded(&mut state, 370, Some("err:http:401"), false));
    }

    #[test]
    fn a_reading_from_before_a_switch_or_of_another_hub_is_not_kept() {
        let mut state = state(2);
        state.outdate_running();
        let (_, kept) = state.settle(2, true, read("before", None), false, Instant::now());
        assert!(!kept && state.snapshot.is_none());
        state.started += 1;
        assert!(state.settle(3, false, read("after", None), false, Instant::now()).1);
    }

    #[test]
    fn a_gap_keeps_the_last_values_and_says_so_late_while_a_refused_key_is_said_at_once() {
        let start = Instant::now();
        let mut state = state(0);
        let mut seen = |secs, error, off| {
            state.started += 1;
            let now = start + Duration::from_secs(secs);
            let snap = state.settle(state.started, false, read(&format!("at {secs}"), error), off, now).0;
            (snap.fetched_at, snap.trouble, state.wait(now).as_secs())
        };
        assert_eq!(seen(0, None, false), ("at 0".into(), None, 60));
        assert_eq!(seen(60, Some("err:http:502"), false), ("at 0".into(), None, 5));
        assert_eq!(seen(65, Some("err:connect:refused"), false), ("at 0".into(), None, 10));
        assert_eq!(seen(185, Some("err:http:503"), false), ("at 0".into(), Some(Trouble::Late), 30));
        assert_eq!(seen(215, None, false), ("at 215".into(), None, 60));
        assert_eq!(seen(275, Some("err:http:401"), false), ("at 215".into(), Some(Trouble::Error), 60));
        assert_eq!(seen(335, Some("err:http:502"), true), ("at 215".into(), None, 5));
        assert_eq!(seen(400, Some("err:http:502"), true), ("at 215".into(), Some(Trouble::Off), 30));
    }

    #[test]
    fn a_document_the_reader_still_hands_on_after_its_time_is_no_new_answer() {
        let start = Instant::now();
        let mut state = state(0);
        let mut seen = |secs, read_at| {
            state.started += 1;
            let now = start + Duration::from_secs(secs);
            let snap = state.settle(state.started, false, HubSnapshot { read_at: Some(read_at), ..read("", None) }, true, now).0;
            (snap.trouble, state.wait(now).as_secs())
        };
        assert_eq!(seen(0, 1), (None, 60));
        assert_eq!(seen(30, 1), (None, 60));
        assert_eq!(seen(60, 1), (None, 5));
        assert_eq!(seen(125, 1), (Some(Trouble::Off), 30));
        assert_eq!(seen(155, 2), (None, 60));
    }
}

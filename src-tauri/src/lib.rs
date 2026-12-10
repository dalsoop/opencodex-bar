mod cli;
mod hub;
mod tray_icon;

use hub::{
    fetch_hub_snapshot, is_usable, load_config, primary_remaining, resolve_creds, save_config,
    switch_hub_account, AppConfig, HubSnapshot, ResolvedCreds,
};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WindowEvent};
use tokio::sync::Mutex;
use tray_icon::{render_tray_image, BarSlot};

const TRAY_ID: &str = "opencodex-bar-tray";

struct SharedState {
    config: AppConfig,
    creds: Option<ResolvedCreds>,
    snapshot: Option<HubSnapshot>,
}

type AppState = Arc<Mutex<SharedState>>;

fn resolve_lang(pref: &str) -> &'static str {
    match pref.trim().to_ascii_lowercase().as_str() {
        "ko" => "ko",
        "en" => "en",
        _ => {
            for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
                if let Ok(val) = std::env::var(key) {
                    if val.to_ascii_lowercase().starts_with("ko") {
                        return "ko";
                    }
                    if !val.trim().is_empty() && val != "C" && val != "POSIX" {
                        return "en";
                    }
                }
            }
            "en"
        }
    }
}

fn build_tray_menu(app: &AppHandle, lang: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let (open_lbl, refresh_lbl, quit_lbl) = match lang {
        "ko" => ("OpenCodex Bar 열기", "지금 새로고침", "종료"),
        _ => ("Open OpenCodex Bar", "Refresh now", "Quit"),
    };
    let open_item = MenuItem::with_id(app, "open", open_lbl, true, None::<&str>)?;
    let refresh_item = MenuItem::with_id(app, "refresh", refresh_lbl, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", quit_lbl, true, None::<&str>)?;
    Menu::with_items(app, &[&open_item, &refresh_item, &quit_item])
}

fn brand_rgb(pid: &str) -> (u8, u8, u8) {
    match pid {
        "google-antigravity" => (66, 133, 244),
        "xai" => (56, 189, 248),
        "anthropic" => (217, 119, 87),
        "openai" => (16, 163, 127),
        "cursor" => (168, 85, 247),
        "local-llm" => (245, 158, 11),
        _ => (142, 142, 147),
    }
}

fn provider_display_name(pid: &str) -> &'static str {
    match pid {
        "google-antigravity" => "Antigravity",
        "xai" => "Grok",
        "anthropic" => "Claude",
        "openai" => "Codex",
        "cursor" => "Cursor",
        "local-llm" => "Local LLM",
        _ => "Provider",
    }
}

fn update_tray(app: &AppHandle, cfg: &AppConfig, snap: Option<&HubSnapshot>) {
    let mut slots = Vec::new();
    let mut tip_parts = Vec::new();
    for pid in &cfg.pinned {
        let rgb = brand_rgb(pid);
        if let Some(s) = snap {
            let accs = s.providers.get(pid).map(|v| v.as_slice()).unwrap_or(&[]);
            let usable = accs.iter().filter(|a| is_usable(a)).count();
            let active = accs.iter().find(|a| a.active).or_else(|| accs.first());
            let (rem, reauth) = match active {
                Some(a) => (primary_remaining(&a.quota), a.needs_reauth),
                None => (None, false),
            };
            let pct_txt = if reauth {
                "re-auth".to_string()
            } else if let Some(p) = rem {
                format!("{}%", p)
            } else {
                "N/A".to_string()
            };
            tip_parts.push(format!("{} {} ({}/{})", provider_display_name(pid), pct_txt, usable, accs.len()));
            slots.push(BarSlot {
                remaining_pct: rem,
                needs_reauth: reauth,
                usable_count: usable,
                brand_rgb: rgb,
            });
        } else {
            slots.push(BarSlot {
                remaining_pct: Some(0),
                needs_reauth: false,
                usable_count: 0,
                brand_rgb: rgb,
            });
        }
    }
    let stale = snap.map(|s| s.error.is_some()).unwrap_or(true);
    let img = render_tray_image(&slots, stale);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(img));
        let tooltip = if tip_parts.is_empty() {
            "OpenCodex Bar".to_string()
        } else {
            format!("OpenCodex Bar — {}", tip_parts.join(" · "))
        };
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

async fn refresh_inner(app: &AppHandle, state: &AppState) -> HubSnapshot {
    let (cfg, creds) = {
        let mut guard = state.lock().await;
        if guard.creds.is_none() {
            guard.creds = resolve_creds(&guard.config);
        }
        (guard.config.clone(), guard.creds.clone())
    };
    let snap = fetch_hub_snapshot(&cfg, creds.as_ref()).await;
    {
        let mut guard = state.lock().await;
        guard.snapshot = Some(snap.clone());
    }
    update_tray(app, &cfg, Some(&snap));
    let _ = app.emit("snapshot-updated", &snap);
    snap
}

#[tauri::command]
async fn reload_config_and_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let cfg = load_config();
    let creds = resolve_creds(&cfg);
    {
        let mut guard = state.lock().await;
        guard.config = cfg.clone();
        guard.creds = creds.clone();
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(&app, resolve_lang(&cfg.language)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    let snap = if creds.is_some() {
        Some(refresh_inner(&app, &state).await)
    } else {
        None
    };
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
    Ok(refresh_inner(&app, &state).await)
}

#[tauri::command]
async fn switch_account(
    app: AppHandle,
    state: State<'_, AppState>,
    provider: String,
    id_suffix: String,
) -> Result<HubSnapshot, String> {
    let (cfg, creds) = {
        let mut guard = state.lock().await;
        if guard.creds.is_none() {
            guard.creds = resolve_creds(&guard.config);
        }
        (guard.config.clone(), guard.creds.clone())
    };
    let creds = creds.ok_or_else(|| "err:no_auth_key".to_string())?;
    switch_hub_account(&cfg, &creds, &provider, &id_suffix).await?;
    Ok(refresh_inner(&app, &state).await)
}

#[tauri::command]
async fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<HubSnapshot, String> {
    save_config(&config)?;
    {
        let mut guard = state.lock().await;
        guard.config = config.clone();
        guard.creds = resolve_creds(&config);
    }
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(&app, resolve_lang(&config.language)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    Ok(refresh_inner(&app, &state).await)
}

#[tauri::command]
async fn open_onboarding(app: AppHandle) -> Result<(), String> {
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.center();
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    Ok(())
}

#[tauri::command]
async fn close_onboarding(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("onboarding") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
async fn resize_popover(app: AppHandle, height: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("popover") {
        let clamped = height.clamp(220.0, 780.0);
        let old_pos = win.outer_position().ok();
        let old_size = win.outer_size().ok();
        let scale = win.scale_factor().unwrap_or(1.0);
        let _ = win.set_size(tauri::LogicalSize::new(470.0, clamped));
        // If anchored in the lower half of the monitor (e.g. Windows bottom taskbar), keep bottom edge stable.
        if let (Some(pos), Some(sz)) = (old_pos, old_size) {
            if let Ok(Some(mon)) = win.current_monitor().or_else(|_| win.primary_monitor()) {
                let mp = mon.position();
                let ms = mon.size();
                let mid_y = mp.y as f64 + ms.height as f64 / 2.0;
                let center_y = pos.y as f64 + sz.height as f64 / 2.0;
                if center_y > mid_y {
                    let new_h = (clamped * scale).round() as i32;
                    let bottom = pos.y + sz.height as i32;
                    let margin = (8.0 * scale).round() as i32;
                    let min_y = mp.y + margin;
                    let max_y = (mp.y + ms.height as i32 - new_h - margin).max(min_y);
                    let new_y = (bottom - new_h).clamp(min_y, max_y);
                    let _ = win.set_position(PhysicalPosition::new(pos.x, new_y));
                }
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
        save_config(&guard.config)?;
        (guard.config.clone(), guard.snapshot.clone())
    };
    update_tray(&app, &cfg, snap.as_ref());
    Ok(cfg)
}

fn toggle_popover(app: &AppHandle, click_pos: Option<PhysicalPosition<f64>>) {
    if let Some(win) = app.get_webview_window("popover") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            if let Some(pos) = click_pos {
                let scale = win.scale_factor().unwrap_or(1.0);
                let sz = win.outer_size().ok();
                let win_w = sz.map(|s| s.width as f64).unwrap_or(470.0 * scale);
                let win_h = sz.map(|s| s.height as f64).unwrap_or(480.0 * scale);
                let gap = 8.0 * scale;
                let margin = 8.0 * scale;

                let mon_bounds = win
                    .available_monitors()
                    .ok()
                    .and_then(|mons| {
                        mons.into_iter().find(|m| {
                            let mp = m.position();
                            let ms = m.size();
                            pos.x >= mp.x as f64
                                && pos.x <= (mp.x as f64 + ms.width as f64)
                                && pos.y >= mp.y as f64
                                && pos.y <= (mp.y as f64 + ms.height as f64)
                        })
                    })
                    .or_else(|| win.current_monitor().ok().flatten())
                    .or_else(|| win.primary_monitor().ok().flatten());

                let (x, y) = if let Some(mon) = mon_bounds {
                    let mp = mon.position();
                    let ms = mon.size();
                    let min_x = mp.x as f64 + margin;
                    let max_x = (mp.x as f64 + ms.width as f64 - win_w - margin).max(min_x);
                    let min_y = mp.y as f64 + margin;
                    let max_y = (mp.y as f64 + ms.height as f64 - win_h - margin).max(min_y);

                    let raw_x = pos.x - win_w / 2.0;
                    let is_bottom_tray = pos.y > (mp.y as f64 + ms.height as f64 / 2.0);
                    let raw_y = if is_bottom_tray {
                        pos.y - win_h - gap
                    } else {
                        pos.y + gap
                    };
                    (raw_x.clamp(min_x, max_x) as i32, raw_y.clamp(min_y, max_y) as i32)
                } else {
                    ((pos.x - win_w / 2.0).max(margin) as i32, (pos.y + gap) as i32)
                };
                let _ = win.set_position(PhysicalPosition::new(x, y));
            }
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Some(code) = cli::maybe_run_cli() {
        std::process::exit(code);
    }
    let cfg = load_config();
    let shared: AppState = Arc::new(Mutex::new(SharedState {
        config: cfg.clone(),
        creds: None,
        snapshot: None,
    }));

    let shared_setup = shared.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(shared)
        .invoke_handler(tauri::generate_handler![
            get_state,
            reload_config_and_refresh,
            refresh_now,
            switch_account,
            update_config,
            toggle_pin,
            resize_popover,
            open_onboarding,
            close_onboarding,
        ])
        .on_window_event(|window, event| {
            if window.label() == "popover" {
                if let WindowEvent::Focused(false) = event {
                    let _ = window.hide();
                }
            } else if window.label() == "onboarding" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let menu = build_tray_menu(app.handle(), resolve_lang(&cfg.language))?;

            let init_slots: Vec<BarSlot> = cfg
                .pinned
                .iter()
                .map(|p| BarSlot {
                    remaining_pct: Some(0),
                    needs_reauth: false,
                    usable_count: 0,
                    brand_rgb: brand_rgb(p),
                })
                .collect();
            let init_img = render_tray_image(&init_slots, true);

            let state_menu = shared_setup.clone();
            let _tray = TrayIconBuilder::with_id(TRAY_ID)
                .icon(init_img)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => toggle_popover(app, None),
                    "refresh" => {
                        let app_h = app.clone();
                        let st = state_menu.clone();
                        tauri::async_runtime::spawn(async move {
                            refresh_inner(&app_h, &st).await;
                        });
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } = event
                    {
                        toggle_popover(tray.app_handle(), Some(position));
                    }
                })
                .build(app)?;

            // First-run onboarding: if not yet completed and no credentials exist, open dedicated native onboarding window.
            if !cfg.onboarding_completed && resolve_creds(&cfg).is_none() {
                if let Some(win) = app.get_webview_window("onboarding") {
                    let _ = win.center();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }

            // Initial refresh + background polling loop
            let app_bg = app.handle().clone();
            let st_bg = shared_setup.clone();
            tauri::async_runtime::spawn(async move {
                refresh_inner(&app_bg, &st_bg).await;
                loop {
                    let secs = {
                        let guard = st_bg.lock().await;
                        guard.config.refresh_interval_sec.max(15)
                    };
                    tokio::time::sleep(std::time::Duration::from_secs(secs)).await;
                    refresh_inner(&app_bg, &st_bg).await;
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running OpenCodex Bar");
}

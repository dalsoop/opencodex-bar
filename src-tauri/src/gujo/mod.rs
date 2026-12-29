//! The native host owns Sparkle and Gujo sign-in. Neither is exposed to the webview.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{menu::MenuItem, AppHandle, Wry};

extern "C" {
    fn ocb_gujo_setup(korean: bool) -> bool;
    fn ocb_gujo_action(account: bool, korean: bool);
    fn ocb_gujo_updated_without_window() -> bool;
}

// Config changes rebuild the menu on async workers. Do not touch AppKit there.
static AVAILABLE: AtomicBool = AtomicBool::new(false);
static KOREAN: AtomicBool = AtomicBool::new(false);

pub fn setup(lang: &str) {
    // SAFETY: Tauri runs setup on the macOS main thread.
    AVAILABLE.store(unsafe { ocb_gujo_setup(lang == "ko") }, Ordering::Release);
}

/// This start follows an update that the app made itself while none of its windows was open. True once.
pub fn updated_without_window() -> bool {
    // SAFETY: reads and clears a value of this app's own preferences.
    unsafe { ocb_gujo_updated_without_window() }
}

pub fn menu_items(app: &AppHandle, lang: &str) -> tauri::Result<Option<[MenuItem<Wry>; 2]>> {
    if !AVAILABLE.load(Ordering::Acquire) {
        return Ok(None);
    }
    KOREAN.store(lang == "ko", Ordering::Relaxed);
    let (check, account) = match lang {
        "ko" => ("업데이트 확인…", "Gujo 업데이트 계정…"),
        _ => ("Check for Updates…", "Gujo Update Account…"),
    };
    Ok(Some([
        MenuItem::with_id(app, "gujo-check", check, true, None::<&str>)?,
        MenuItem::with_id(app, "gujo-account", account, true, None::<&str>)?,
    ]))
}

pub fn handle(app: &AppHandle, id: &str) {
    let account = id == "gujo-account";
    // SAFETY: the retained host and its delegate are accessed only on the main thread.
    let _ = app.run_on_main_thread(move || unsafe {
        ocb_gujo_action(account, KOREAN.load(Ordering::Relaxed));
    });
}

//! The admin token of an opencodex on another computer, in this Mac's Keychain. It opens everything there, so no file of
//! this app ever holds it.

/// The item's name is the address, so another opencodex has its own.
#[cfg(target_os = "macos")]
const SERVICE: &str = "com.dalsoop.opencodex-bar.opencodex";

/// An item that this copy of the app may not read counts as none: macOS must not ask the person for it.
#[cfg(target_os = "macos")]
fn silently<T>(ask: impl FnOnce() -> Result<T, security_framework::base::Error>) -> Option<T> {
    let _quiet = security_framework::os::macos::keychain::SecKeychain::disable_user_interaction().ok()?;
    ask().ok()
}

#[cfg(target_os = "macos")]
pub fn read(address: &str) -> Option<String> {
    let key = silently(|| security_framework::passwords::get_generic_password(SERVICE, address))?;
    String::from_utf8(key).ok().filter(|key| !key.is_empty())
}

#[cfg(target_os = "macos")]
pub fn keep(address: &str, key: &str) -> Result<(), String> {
    silently(|| security_framework::passwords::set_generic_password(SERVICE, address, key.as_bytes()))
        .ok_or_else(|| "err:key_not_kept".to_string())
}

#[cfg(not(target_os = "macos"))]
pub fn read(_address: &str) -> Option<String> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn keep(_address: &str, _key: &str) -> Result<(), String> {
    Err("err:key_not_kept".to_string())
}

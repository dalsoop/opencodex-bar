//! Whether a start of the app asks for its window. A start by a person does; one at login or after an update does not.
//! What cannot be told counts as a person's: a missing window is worse than one too many.
use objc2::{class, msg_send, runtime::AnyObject};

/// The mark of a start that is to show no window. A login item passes `background`, a program that starts the app again
/// after an update `update`.
const MARK: &str = "GUJO_START";

/// Takes the mark away, so that no program this app starts inherits it. Call it before any other thread runs.
pub fn take_background_mark() -> bool {
    let marked = std::env::var(MARK).is_ok_and(|value| ["background", "update"].contains(&value.as_str()));
    std::env::remove_var(MARK);
    marked
}

/// The first start was not made by the system as a login item. Ask inside `applicationDidFinishLaunching`: macOS hands the
/// event out only while it calls the delegate.
pub fn is_no_login_item() -> bool {
    // SAFETY: a descriptor's `enumCodeValue` is an OSType.
    let code = |value: &AnyObject| -> u32 { unsafe { msg_send![value, enumCodeValue] } };
    current_event(b"oapp").and_then(|event| parameter(event, b"prdt")).map(code) != Some(four(b"lgit"))
}

/// A start while the app runs wants it in front, as with `open` and a double click and not with `open -g`. Ask inside
/// `applicationShouldHandleReopen`. Before macOS 15 the event does not say it, and the app's being active has to do.
pub fn wants_front() -> bool {
    let Some(event) = current_event(b"rapp") else { return true };
    // SAFETY: a descriptor's `booleanValue` is a Boolean, one byte, and no BOOL.
    let byte = |value: &AnyObject| -> u8 { unsafe { msg_send![value, booleanValue] } };
    parameter(event, b"aapd").map(byte).is_some_and(|b| b != 0) || is_in_front()
}

/// The app has the front. macOS gives it to an app that a person starts, before the app has a window, and not to one that a
/// program starts with `open -g`. An app marked `LSUIElement` never gets it at a start, so this one has no such mark.
pub fn is_in_front() -> bool {
    // SAFETY: asked on the main thread, from the delegate's calls.
    unsafe {
        let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        msg_send![app, isActive]
    }
}

const fn four(code: &[u8; 4]) -> u32 {
    u32::from_be_bytes(*code)
}

/// The event that macOS handed over, if it is of this kind. It lives as long as the delegate's call.
fn current_event<'a>(kind: &[u8; 4]) -> Option<&'a AnyObject> {
    // SAFETY: both give an object or nil, and an event has an `eventID` of four bytes.
    unsafe {
        let manager: *mut AnyObject = msg_send![class!(NSAppleEventManager), sharedAppleEventManager];
        let event: *mut AnyObject = msg_send![manager, currentAppleEvent];
        let event = event.as_ref()?;
        let id: u32 = msg_send![event, eventID];
        (id == four(kind)).then_some(event)
    }
}

fn parameter<'a>(event: &'a AnyObject, key: &[u8; 4]) -> Option<&'a AnyObject> {
    // SAFETY: gives a descriptor that lives as long as the event, or nil.
    unsafe {
        let value: *mut AnyObject = msg_send![event, paramDescriptorForKeyword: four(key)];
        value.as_ref()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mark_is_read_once_and_a_start_without_a_trace_is_a_persons() {
        for mark in ["background", "update"] {
            std::env::set_var(MARK, mark);
            assert_eq!((take_background_mark(), take_background_mark()), (true, false));
        }
        std::env::set_var(MARK, "window");
        assert!(!take_background_mark());
        assert!(is_no_login_item() && wants_front());
    }
}

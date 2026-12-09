//! Dragging a window by its title bar, run by the app. On macOS 27 AppKit's
//! `performWindowDragWithEvent:` (what Tauri's drag regions call) no longer
//! moves the window: it logs "Window move completed without beginning", even
//! called from inside the mouse-down in a bare AppKit window. So the page
//! starts the drag (`begin_window_drag`), and the window follows the mouse
//! from the drag events `-[NSWindow sendEvent:]` already sees.
//! Elsewhere the command falls back to the platform's own drag.
// The helpers drive macOS only; elsewhere just their tests use them.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

/// Where a window goes when the mouse has moved from `start_mouse` to `mouse`
/// (screen points, origin bottom-left), kept so its top edge stays below
/// `top_limit` (the menu bar), as a native drag does.
pub(crate) fn dragged_origin(
    start_origin: (f64, f64),
    start_mouse: (f64, f64),
    mouse: (f64, f64),
    height: f64,
    top_limit: Option<f64>,
) -> (f64, f64) {
    let x = start_origin.0 + (mouse.0 - start_mouse.0);
    let mut y = start_origin.1 + (mouse.1 - start_mouse.1);
    if let Some(top) = top_limit {
        y = y.min(top - height);
    }
    (x.round(), y.round())
}

#[cfg(target_os = "macos")]
mod mac {
    use super::dragged_origin;
    use objc2::encode::{Encode, Encoding};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use std::sync::Mutex;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub(super) struct CGPoint {
        x: f64,
        y: f64,
    }
    unsafe impl Encode for CGPoint {
        const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }
    unsafe impl Encode for CGSize {
        const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }
    unsafe impl Encode for CGRect {
        const ENCODING: Encoding =
            Encoding::Struct("CGRect", &[CGPoint::ENCODING, CGSize::ENCODING]);
    }

    /// The press that may become a drag: its window, and where the mouse and
    /// the window were at the mouse-down. `active` once the page says it landed
    /// on a drag region.
    struct Press {
        window: usize,
        mouse: (f64, f64),
        origin: (f64, f64),
        active: bool,
    }

    // Touched only on the main thread (sendEvent: and run_on_main_thread).
    static PRESS: Mutex<Option<Press>> = Mutex::new(None);

    const LEFT_MOUSE_DOWN: usize = 1;
    const LEFT_MOUSE_UP: usize = 2;
    const LEFT_MOUSE_DRAGGED: usize = 6;

    unsafe fn mouse_location() -> (f64, f64) {
        let p: CGPoint = msg_send![class!(NSEvent), mouseLocation];
        (p.x, p.y)
    }

    unsafe fn move_window(window: *mut AnyObject, press: &Press) {
        let frame: CGRect = msg_send![window, frame];
        let screen: *mut AnyObject = msg_send![window, screen];
        let top_limit = if screen.is_null() {
            None
        } else {
            let visible: CGRect = msg_send![screen, visibleFrame];
            Some(visible.origin.y + visible.size.height)
        };
        let (x, y) = dragged_origin(
            press.origin,
            press.mouse,
            mouse_location(),
            frame.size.height,
            top_limit,
        );
        let _: () = msg_send![window, setFrameOrigin: CGPoint { x, y }];
    }

    /// From `-[NSWindow sendEvent:]`: remember each left press, move the window
    /// while a started drag is held, and end it on release. Returns true when
    /// the event moved the window, so the page doesn't also see it.
    pub(crate) unsafe fn on_window_event(window: *mut AnyObject, event: *mut AnyObject) -> bool {
        if window.is_null() || event.is_null() {
            return false;
        }
        let kind: usize = msg_send![event, type];
        let mut press = PRESS.lock().unwrap_or_else(|e| e.into_inner());
        match kind {
            LEFT_MOUSE_DOWN => {
                let frame: CGRect = msg_send![window, frame];
                *press = Some(Press {
                    window: window as usize,
                    mouse: mouse_location(),
                    origin: (frame.origin.x, frame.origin.y),
                    active: false,
                });
                false
            }
            LEFT_MOUSE_DRAGGED => match press.as_ref() {
                Some(p) if p.active && p.window == window as usize => {
                    move_window(window, p);
                    true
                }
                _ => false,
            },
            LEFT_MOUSE_UP => {
                if press.as_ref().is_some_and(|p| p.window == window as usize) {
                    *press = None;
                }
                false
            }
            _ => false,
        }
    }

    /// The page says the current press landed on a drag region: follow the
    /// mouse from where it went down. Main thread only.
    pub(super) unsafe fn begin(window: *mut AnyObject) {
        let held: usize = msg_send![class!(NSEvent), pressedMouseButtons];
        let mut press = PRESS.lock().unwrap_or_else(|e| e.into_inner());
        let Some(p) = press.as_mut() else {
            return;
        };
        if p.window != window as usize || held & 1 == 0 {
            return;
        }
        p.active = true;
        // The mouse may already have moved while the page answered.
        move_window(window, p);
    }
}

#[cfg(target_os = "macos")]
pub(crate) use mac::on_window_event;

/// Start dragging this window with the mouse that is down on its title bar.
#[tauri::command]
pub(crate) fn begin_window_drag(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ns) = target.ns_window() {
                    unsafe { mac::begin(ns.cast()) };
                }
            })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        window.start_dragging().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::dragged_origin;

    #[test]
    fn follows_the_mouse_from_where_it_went_down() {
        assert_eq!(
            dragged_origin((100.0, 200.0), (500.0, 600.0), (590.0, 540.0), 800.0, None),
            (190.0, 140.0)
        );
    }

    #[test]
    fn keeps_the_title_bar_below_the_menu_bar() {
        // Screen's usable top at 1130: an 800-tall window's origin stops at 330.
        assert_eq!(
            dragged_origin(
                (0.0, 300.0),
                (10.0, 10.0),
                (10.0, 400.0),
                800.0,
                Some(1130.0)
            ),
            (0.0, 330.0)
        );
    }
}

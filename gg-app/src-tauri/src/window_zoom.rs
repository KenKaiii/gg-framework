//! Title-bar double-click zoom, animated by the app. AppKit's own `zoom:`
//! animation keeps the webview from drawing until it ends (measured: one
//! resize event and a 353ms frame), so the layout snapped in afterwards.
//! Stepping the frame ourselves lets the page redraw at every size, like a
//! drag-resize. macOS only: elsewhere the command just toggles maximize.
// The helpers drive macOS only; elsewhere just their tests use them.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::collections::HashMap;
use std::sync::Mutex;

/// A window frame in AppKit screen points (origin bottom-left).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Frame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Per window: the frame to go back to, and which animation is current.
#[derive(Default)]
pub(crate) struct ZoomState(pub(crate) Mutex<HashMap<String, (Option<Frame>, u64)>>);

/// What the user's "Double-click a window's title bar to" setting asks for.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DoubleClickAction {
    Zoom,
    Minimize,
    Nothing,
}

/// `AppleActionOnDoubleClick`: unset means zoom, the macOS default.
pub(crate) fn double_click_action(value: Option<&str>) -> DoubleClickAction {
    match value {
        Some("Minimize") => DoubleClickAction::Minimize,
        Some("None") => DoubleClickAction::Nothing,
        _ => DoubleClickAction::Zoom,
    }
}

/// Whether `frame` already fills the screen's usable area (within a point).
pub(crate) fn fills(frame: Frame, visible: Frame) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() <= 1.5;
    near(frame.x, visible.x)
        && near(frame.y, visible.y)
        && near(frame.w, visible.w)
        && near(frame.h, visible.h)
}

/// Where a zoom goes, and the frame to remember for the way back: a window
/// filling the screen returns to its remembered frame (or the default size,
/// centred), any other grows to fill the screen and remembers where it was.
pub(crate) fn zoom_target(
    current: Frame,
    visible: Frame,
    restore: Option<Frame>,
) -> (Frame, Option<Frame>) {
    if fills(current, visible) {
        let back = restore.unwrap_or_else(|| {
            let w = 1280f64.min(visible.w);
            let h = 820f64.min(visible.h);
            Frame {
                x: visible.x + (visible.w - w) / 2.0,
                y: visible.y + (visible.h - h) / 2.0,
                w,
                h,
            }
        });
        (back, None)
    } else {
        (visible, Some(current))
    }
}

/// Ease-out cubic: quick to start, settling gently, like AppKit's zoom.
pub(crate) fn ease(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    1.0 - (1.0 - t).powi(3)
}

pub(crate) fn lerp(a: Frame, b: Frame, t: f64) -> Frame {
    let at = |p: f64, q: f64| (p + (q - p) * t).round();
    Frame {
        x: at(a.x, b.x),
        y: at(a.y, b.y),
        w: at(a.w, b.w),
        h: at(a.h, b.h),
    }
}

#[cfg(target_os = "macos")]
const ZOOM_MS: f64 = 260.0;

#[cfg(target_os = "macos")]
mod mac {
    use super::Frame;
    use objc2::encode::{Encode, Encoding};
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use std::ffi::{c_char, CStr};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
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

    fn to_frame(r: CGRect) -> Frame {
        Frame {
            x: r.origin.x,
            y: r.origin.y,
            w: r.size.width,
            h: r.size.height,
        }
    }

    const FULL_SCREEN_MASK: usize = 1 << 14;

    /// The window's frame and its screen's usable area, or None in full screen.
    /// Main thread only.
    pub(super) unsafe fn frames(ns_window: *mut AnyObject) -> Option<(Frame, Frame)> {
        let mask: usize = msg_send![ns_window, styleMask];
        if mask & FULL_SCREEN_MASK != 0 {
            return None;
        }
        let frame: CGRect = msg_send![ns_window, frame];
        let mut screen: *mut AnyObject = msg_send![ns_window, screen];
        if screen.is_null() {
            screen = msg_send![class!(NSScreen), mainScreen];
        }
        if screen.is_null() {
            return None;
        }
        let visible: CGRect = msg_send![screen, visibleFrame];
        Some((to_frame(frame), to_frame(visible)))
    }

    /// Main thread only.
    pub(super) unsafe fn set_frame(ns_window: *mut AnyObject, f: Frame) {
        let rect = CGRect {
            origin: CGPoint { x: f.x, y: f.y },
            size: CGSize {
                width: f.w,
                height: f.h,
            },
        };
        let _: () = msg_send![ns_window, setFrame: rect, display: true];
    }

    /// The "Double-click a window's title bar to" setting. Main thread only.
    pub(super) unsafe fn double_click_setting() -> Option<String> {
        let defaults: *mut AnyObject = msg_send![class!(NSUserDefaults), standardUserDefaults];
        let key: *mut AnyObject =
            msg_send![class!(NSString), stringWithUTF8String: c"AppleActionOnDoubleClick".as_ptr()];
        let value: *mut AnyObject = msg_send![defaults, stringForKey: key];
        if value.is_null() {
            return None;
        }
        let raw: *const c_char = msg_send![value, UTF8String];
        if raw.is_null() {
            return None;
        }
        CStr::from_ptr(raw).to_str().ok().map(str::to_owned)
    }
}

/// Run `f` on the main thread with the window's NSWindow and wait for its result.
#[cfg(target_os = "macos")]
fn on_main<T: Send + 'static>(
    window: &tauri::WebviewWindow,
    f: impl FnOnce(*mut objc2::runtime::AnyObject) -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let ns = target
                .ns_window()
                .ok()
                .map(|p| p.cast::<objc2::runtime::AnyObject>());
            let _ = tx.send(ns.map(f));
        })
        .ok()?;
    rx.recv_timeout(std::time::Duration::from_secs(1))
        .ok()
        .flatten()
}

/// Zoom the window the way a title-bar double-click does (see the module doc).
#[tauri::command]
pub(crate) async fn zoom_window(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        tauri::async_runtime::spawn_blocking(move || {
            let setting = on_main(&window, |_| unsafe { mac::double_click_setting() }).flatten();
            match double_click_action(setting.as_deref()) {
                DoubleClickAction::Nothing => return,
                DoubleClickAction::Minimize => {
                    let _ = window.minimize();
                    return;
                }
                DoubleClickAction::Zoom => {}
            }
            let Some(Some((current, visible))) = on_main(&window, |ns| unsafe { mac::frames(ns) })
            else {
                return;
            };
            let label = window.label().to_string();
            let state = window.app_handle().state::<ZoomState>();
            let (target, generation) = {
                let mut map = state.0.lock().unwrap_or_else(|e| e.into_inner());
                let entry = map.entry(label.clone()).or_insert((None, 0));
                let (target, restore) = zoom_target(current, visible, entry.0);
                entry.0 = restore;
                entry.1 += 1;
                (target, entry.1)
            };
            let start = std::time::Instant::now();
            loop {
                // A newer zoom of this window takes over.
                let current_gen = state
                    .0
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get(&label)
                    .map(|e| e.1);
                if current_gen != Some(generation) {
                    return;
                }
                let t = (start.elapsed().as_secs_f64() * 1000.0 / ZOOM_MS).min(1.0);
                let step = lerp(current, target, ease(t));
                // Waiting for each step keeps the steps from queueing up behind
                // a busy main thread and then playing out all at once.
                if on_main(&window, move |ns| unsafe { mac::set_frame(ns, step) }).is_none() {
                    return;
                }
                if t >= 1.0 {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(6));
            }
        })
        .await
        .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let maximized = window.is_maximized().map_err(|e| e.to_string())?;
        if maximized {
            window.unmaximize().map_err(|e| e.to_string())
        } else {
            window.maximize().map_err(|e| e.to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Frame = Frame {
        x: 0.0,
        y: 0.0,
        w: 1800.0,
        h: 1130.0,
    };

    #[test]
    fn reads_the_double_click_setting_with_zoom_as_the_default() {
        assert_eq!(double_click_action(None), DoubleClickAction::Zoom);
        assert_eq!(
            double_click_action(Some("Maximize")),
            DoubleClickAction::Zoom
        );
        assert_eq!(double_click_action(Some("Fill")), DoubleClickAction::Zoom);
        assert_eq!(
            double_click_action(Some("Minimize")),
            DoubleClickAction::Minimize
        );
        assert_eq!(
            double_click_action(Some("None")),
            DoubleClickAction::Nothing
        );
    }

    #[test]
    fn grows_to_fill_the_screen_and_remembers_where_it_was() {
        let small = Frame {
            x: 260.0,
            y: 200.0,
            w: 1280.0,
            h: 820.0,
        };
        let (target, restore) = zoom_target(small, SCREEN, None);
        assert_eq!(target, SCREEN);
        assert_eq!(restore, Some(small));
        let (back, cleared) = zoom_target(SCREEN, SCREEN, restore);
        assert_eq!(back, small);
        assert_eq!(cleared, None);
    }

    #[test]
    fn a_window_that_fills_with_nothing_remembered_returns_to_the_default_size_centred() {
        let (back, _) = zoom_target(SCREEN, SCREEN, None);
        assert_eq!(
            back,
            Frame {
                x: 260.0,
                y: 155.0,
                w: 1280.0,
                h: 820.0
            }
        );
    }

    #[test]
    fn eases_from_start_to_end_without_overshooting() {
        assert_eq!(ease(0.0), 0.0);
        assert_eq!(ease(1.0), 1.0);
        assert!(ease(0.5) > 0.5);
        let a = Frame {
            x: 0.0,
            y: 0.0,
            w: 100.0,
            h: 100.0,
        };
        let b = Frame {
            x: 10.0,
            y: 20.0,
            w: 300.0,
            h: 200.0,
        };
        assert_eq!(lerp(a, b, 0.0), a);
        assert_eq!(lerp(a, b, 1.0), b);
    }
}

//! macOS title-bar zoom: request the next webview size on each display tick,
//! then fit the window to the page WebKit actually painted.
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

#[derive(Default)]
pub(crate) struct ZoomState(pub(crate) Mutex<HashMap<String, Frame>>);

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

// Match the slow start and finish of AppKit's zoom in either direction.
fn ease(t: f64) -> f64 {
    0.5 - 0.5 * (std::f64::consts::PI * t.clamp(0.0, 1.0)).cos()
}

fn lerp(a: Frame, b: Frame, t: f64) -> Frame {
    if t <= 0.0 {
        return a;
    }
    if t >= 1.0 {
        return b;
    }
    let at = |p: f64, q: f64| (p + (q - p) * t).round();
    Frame {
        x: at(a.x, b.x),
        y: at(a.y, b.y),
        w: at(a.w, b.w),
        h: at(a.h, b.h),
    }
}

// Use the longer axis for progress so rounding on a nearly fixed edge can't jump the window.
fn painted_frame(from: Frame, to: Frame, w: f64, h: f64) -> Option<Frame> {
    let (dw, dh) = (to.w - from.w, to.h - from.h);
    let t = if dw.abs() > dh.abs() {
        (w - from.w) / dw
    } else {
        (h - from.h) / dh
    };
    if !t.is_finite() {
        return None;
    }
    let frame = lerp(from, to, t);
    if (w - frame.w).abs() > 1.5 || (h - frame.h).abs() > 1.5 {
        return None;
    }
    Some(Frame { w, h, ..frame })
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{
        double_click_action, ease, lerp, painted_frame, zoom_target, DoubleClickAction, Frame,
        ZoomState,
    };
    use crate::LockExt;
    use objc2::{
        available, define_class, msg_send, rc::Retained, runtime::AnyObject, sel, DefinedClass,
        MainThreadOnly,
    };
    use objc2_app_kit::{
        NSAutoresizingMaskOptions, NSScreen, NSView, NSWindow, NSWindowStyleMask, NSWorkspace,
    };
    use objc2_foundation::{
        ns_string, NSKeyValueObservingOptions, NSObject, NSObjectNSKeyValueObserverRegistration,
        NSPoint, NSRect, NSRunLoop, NSRunLoopCommonModes, NSSize, NSTimer, NSUserDefaults,
    };
    use objc2_quartz_core::{CADisplayLink, CAFrameRateRange, CALayer};
    use std::{cell::Cell, ffi::c_void, time::Instant};

    impl From<NSRect> for Frame {
        fn from(r: NSRect) -> Self {
            Self {
                x: r.origin.x,
                y: r.origin.y,
                w: r.size.width,
                h: r.size.height,
            }
        }
    }

    impl From<Frame> for NSRect {
        fn from(f: Frame) -> Self {
            Self::new(NSPoint::new(f.x, f.y), NSSize::new(f.w, f.h))
        }
    }

    // The host resizes on request; WebKit's viewport only resizes when the new page arrives.
    fn page_layers(view: &NSView) -> Option<(Retained<CALayer>, Retained<CALayer>)> {
        let first_child = |layer: &CALayer| unsafe { layer.sublayers()?.firstObject() };
        let host = first_child(&*view.layer()?)?;
        if host.bounds().size != view.frame().size {
            return None;
        }
        let mut layer = first_child(&host)?;
        for _ in 0..6 {
            if layer
                .name()
                .is_some_and(|n| n.isEqualToString(ns_string!("frame clipping")))
                && layer.bounds().size == host.bounds().size
            {
                return Some((host, layer));
            }
            layer = first_child(&layer)?;
        }
        None
    }

    struct Animation {
        window: Retained<NSWindow>,
        view: Retained<NSView>,
        host: Retained<CALayer>,
        viewport: Retained<CALayer>,
        mask: NSAutoresizingMaskOptions,
        clips: bool,
        from: Frame,
        to: Frame,
        last: Cell<NSRect>,
        start: Instant,
        duration: f64,
        finished: Cell<bool>,
    }

    define_class!(
        #[unsafe(super = NSObject)]
        #[thread_kind = MainThreadOnly]
        #[ivars = Animation]
        struct GGWindowZoom;

        impl GGWindowZoom {
            #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
            fn painted(&self, _key: *mut AnyObject, _object: *mut AnyObject, _change: *mut AnyObject, _context: *mut c_void) {
                let a = self.ivars();
                if a.finished.get() || a.interrupted() { return; }
                let size = a.viewport.bounds().size;
                if let Some(frame) = painted_frame(a.from, a.to, size.width, size.height) {
                    // Move in the same Core Animation transaction as the new content, not a tick later.
                    a.window.setFrame_display(frame.into(), false);
                    a.last.set(a.window.frame());
                }
            }

            #[unsafe(method(tick:))]
            fn tick(&self, link: &CADisplayLink) {
                let a = self.ivars();
                if a.finished.get() { return; }
                let t = a.start.elapsed().as_secs_f64() / a.duration;
                if a.interrupted() || (t >= 1.0 && a.window.frame() == a.to.into()) {
                    self.finish(link);
                    return;
                }
                let step = lerp(a.from, a.to, ease(t));
                let frame = a.view.frame();
                let size = NSSize::new(step.w, step.h);
                if frame.size != size {
                    let top = frame.origin.y + frame.size.height;
                    a.view.setFrame(NSRect::new(NSPoint::new(0.0, top - size.height), size));
                }
            }
        }
    );

    impl Animation {
        fn interrupted(&self) -> bool {
            !self.window.isVisible()
                || self.window.inLiveResize()
                || self
                    .window
                    .styleMask()
                    .contains(NSWindowStyleMask::FullScreen)
                || self.window.frame() != self.last.get()
        }
    }

    impl GGWindowZoom {
        fn finish(&self, link: &CADisplayLink) {
            let a = self.ivars();
            if a.finished.replace(true) {
                return;
            }
            link.invalidate();
            unsafe {
                a.viewport
                    .removeObserver_forKeyPath(self, ns_string!("bounds"));
            }
            if !a.interrupted() && a.window.frame() != a.to.into() {
                a.window.setFrame_display(a.to.into(), true);
            }
            if let Some(parent) = a.window.contentView() {
                a.view.setFrame(parent.bounds());
            }
            a.host.setMasksToBounds(a.clips);
            a.view.setAutoresizingMask(a.mask);
        }

        fn start(animation: Animation) {
            let mtm = animation.window.mtm();
            let driver: Retained<Self> =
                unsafe { msg_send![super(Self::alloc(mtm).set_ivars(animation)), init] };
            let a = driver.ivars();
            // Keep the top edge anchored and the last paint visible while a smaller page is pending.
            a.view
                .setAutoresizingMask(NSAutoresizingMaskOptions::ViewMinYMargin);
            a.host.setMasksToBounds(false);
            let timeout = a.duration + 0.15;
            unsafe {
                a.viewport.addObserver_forKeyPath_options_context(
                    &driver,
                    ns_string!("bounds"),
                    NSKeyValueObservingOptions::empty(),
                    std::ptr::null_mut(),
                );
                let link = a
                    .window
                    .displayLinkWithTarget_selector(&driver, sel!(tick:));
                // Request the display's fast cadence only for this zoom; WebKit still gates each step.
                if let Some(screen) = a.window.screen() {
                    let hz = screen.maximumFramesPerSecond() as f32;
                    if hz > 60.0 {
                        link.setPreferredFrameRateRange(CAFrameRateRange::new(60.0, hz, hz));
                    }
                }
                link.addToRunLoop_forMode(&NSRunLoop::mainRunLoop(), NSRunLoopCommonModes);
                // Hidden windows stop receiving display ticks; always undo observation and sizing overrides.
                let cleanup = block2::RcBlock::new(move |_| driver.finish(&link));
                NSTimer::scheduledTimerWithTimeInterval_repeats_block(timeout, false, &cleanup);
            }
        }
    }

    pub(super) fn zoom(view: Retained<NSView>, state: &ZoomState, label: &str) {
        let Some(window) = view.window() else {
            return;
        };
        let mask = view.autoresizingMask();
        if mask == NSAutoresizingMaskOptions::ViewMinYMargin
            || window.styleMask().contains(NSWindowStyleMask::FullScreen)
        {
            return;
        }
        let setting = NSUserDefaults::standardUserDefaults()
            .stringForKey(ns_string!("AppleActionOnDoubleClick"))
            .map(|s| s.to_string());
        match double_click_action(setting.as_deref()) {
            DoubleClickAction::Nothing => return,
            DoubleClickAction::Minimize => return window.miniaturize(None),
            DoubleClickAction::Zoom => {}
        }
        let Some(screen) = window
            .screen()
            .or_else(|| NSScreen::mainScreen(window.mtm()))
        else {
            return;
        };
        let from = Frame::from(window.frame());
        let visible = Frame::from(screen.visibleFrame());
        let to = {
            let mut restore = state.0.lock_or_recover();
            let (target, previous) = zoom_target(from, visible, restore.remove(label));
            if let Some(previous) = previous {
                restore.insert(label.to_owned(), previous);
            }
            target
        };
        let duration = window.animationResizeTime(to.into());
        if duration <= 0.0
            || NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
            || (from.w == to.w && from.h == to.h)
        {
            window.setFrame_display(to.into(), true);
            return;
        }
        // Older systems and unfamiliar WebKit layer trees keep AppKit's own zoom.
        if available!(macos = 14.0) && view.frame().size == window.frame().size {
            if let Some((host, viewport)) = page_layers(&view) {
                return GGWindowZoom::start(Animation {
                    last: Cell::new(window.frame()),
                    clips: host.masksToBounds(),
                    window,
                    view,
                    host,
                    viewport,
                    mask,
                    from,
                    to,
                    duration,
                    start: Instant::now(),
                    finished: Cell::new(false),
                });
            }
        }
        window.setFrame_display_animate(to.into(), true, true);
    }
}

#[tauri::command]
pub(crate) fn zoom_window(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        let target = window.clone();
        window
            .with_webview(move |webview| {
                // Tauri gives this main-thread closure a WKWebView, an NSView subclass.
                if let Some(view) = unsafe { objc2::rc::Retained::retain(webview.inner().cast()) } {
                    mac::zoom(view, &target.state::<ZoomState>(), target.label());
                }
            })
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
    fn window_follows_the_painted_page_even_when_webkit_skips_a_size() {
        let small = Frame {
            x: 260.0,
            y: 200.0,
            w: 1280.0,
            h: 820.0,
        };
        let painted = Frame {
            x: 130.0,
            y: 100.0,
            w: 1540.0,
            h: 975.0,
        };
        assert_eq!(painted_frame(small, SCREEN, 1540.0, 975.0), Some(painted));
        assert_eq!(painted_frame(SCREEN, small, 1540.0, 975.0), Some(painted));
        assert_eq!(painted_frame(SCREEN, small, 1280.0, 820.0), Some(small));
        assert_eq!(painted_frame(small, SCREEN, 0.0, 0.0), None);
        assert_eq!(painted_frame(small, SCREEN, 1540.0, 820.0), None);
    }

    #[test]
    fn vertical_zoom_uses_height_even_if_width_rounds_to_the_target_early() {
        let small = Frame {
            x: 1.0,
            y: 200.0,
            w: 1799.0,
            h: 820.0,
        };
        let mid = painted_frame(small, SCREEN, 1800.0, 975.0).unwrap();
        assert_eq!((mid.y, mid.w, mid.h), (100.0, 1800.0, 975.0));
    }

    #[test]
    fn eases_from_start_to_end_without_overshooting() {
        assert_eq!(ease(0.0), 0.0);
        assert_eq!(ease(1.0), 1.0);
        assert!(ease(0.1) < 0.1);
        assert!(ease(0.9) > 0.9);
        for i in 0..100 {
            let t = i as f64 / 100.0;
            assert!(ease(t) < ease(t + 0.01));
            assert!((ease(t) + ease(1.0 - t) - 1.0).abs() < 1e-12);
        }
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

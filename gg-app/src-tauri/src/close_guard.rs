//! Keeps ⌘Q, ⌘W and the close button from stopping a working agent by accident.
//! Quitting stays instant while nothing is running.

use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{Emitter, EventTarget, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::state::{AppExiting, RestoreEntry, WindowSession as DaemonWindow};
use crate::tray::{path_key, row_title, TrayBackground, TrayState};
use crate::window_sessions::{SessionStatus, WindowSession as WinEntry};
use crate::windows::is_workspace_window;
use crate::LockExt;

/// How many closed windows ⌘⇧T can bring back.
const MAX_CLOSED: usize = 10;

/// How long a webview gets to show its own prompt before the native one stands in.
const ACK_TIMEOUT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CloseAction {
    Allow,
    Hide,
    ConfirmWindow,
    ConfirmQuit(usize),
}

fn open_paths(background: &[TrayBackground]) -> HashSet<String> {
    background
        .iter()
        .filter_map(|b| b.session_path.as_deref().map(path_key))
        .collect()
}

/// Same rule as the tray: an idle window showing a background run is working.
fn window_running(w: &WinEntry, bg_keys: &HashSet<String>) -> bool {
    match w.status {
        SessionStatus::Run => true,
        SessionStatus::Idle => w
            .session_path
            .as_deref()
            .is_some_and(|p| bg_keys.contains(&path_key(p))),
        _ => false,
    }
}

/// Pure: titles of the working windows plus running background sessions no
/// window has open. With `only_label`, just that window's own.
pub(crate) fn running_titles(
    windows: &[WinEntry],
    background: &[TrayBackground],
    only_label: Option<&str>,
) -> Vec<String> {
    let bg_keys = open_paths(background);
    let mut titles: Vec<String> = windows
        .iter()
        .filter(|w| only_label.is_none_or(|l| w.label == l) && window_running(w, &bg_keys))
        .map(|w| row_title(w.title.as_deref(), w.cwd.as_deref()))
        .collect();
    if only_label.is_none() {
        let window_paths: HashSet<String> = windows
            .iter()
            .filter_map(|w| w.session_path.as_deref().map(path_key))
            .collect();
        titles.extend(
            background
                .iter()
                .filter(|b| {
                    !b.session_path
                        .as_deref()
                        .is_some_and(|p| window_paths.contains(&path_key(p)))
                })
                .map(|b| row_title(b.title.as_deref(), Some(&b.cwd))),
        );
    }
    titles
}

/// Pure: working windows plus running background sessions no window has open.
pub(crate) fn running_count(windows: &[WinEntry], background: &[TrayBackground]) -> usize {
    running_titles(windows, background, None).len()
}

/// Pure: what closing workspace window `label` should do.
pub(crate) fn close_action(
    label: &str,
    is_last_workspace_window: bool,
    is_macos: bool,
    windows: &[WinEntry],
    background: &[TrayBackground],
) -> CloseAction {
    if is_last_workspace_window {
        if is_macos {
            return CloseAction::Hide;
        }
        return match running_count(windows, background) {
            0 => CloseAction::Allow,
            n => CloseAction::ConfirmQuit(n),
        };
    }
    let bg_keys = open_paths(background);
    let own_running = windows
        .iter()
        .any(|w| w.label == label && window_running(w, &bg_keys));
    if own_running {
        CloseAction::ConfirmWindow
    } else {
        CloseAction::Allow
    }
}

/// Pure: where a closing window was, so ⌘⇧T can reopen it. `None` for a window
/// that never chose a workspace (still on Home).
pub(crate) fn closed_entry(
    target: Option<RestoreEntry>,
    window: Option<&DaemonWindow>,
    reported: Option<&WinEntry>,
) -> Option<RestoreEntry> {
    let mut entry = target?;
    if let Some(w) = window {
        entry.mode = w.mode;
        entry.chat_agent = w.chat_agent;
        if let Some(cwd) = &w.cwd {
            entry.cwd = cwd.to_string_lossy().into_owned();
        }
    }
    match reported {
        // The webview's own report is current; the window's remembered session
        // is stale after a new chat.
        Some(r) => {
            if let Some(cwd) = &r.cwd {
                entry.cwd = cwd.clone();
            }
            entry.session_path = r.session_path.clone();
        }
        None => {
            if let Some(path) = window.and_then(|w| w.session_path.clone()) {
                entry.session_path = Some(path);
            }
        }
    }
    Some(entry)
}

/// Recently closed windows, newest last.
#[derive(Default)]
pub(crate) struct ClosedWindows(pub(crate) Mutex<Vec<RestoreEntry>>);

impl ClosedWindows {
    pub(crate) fn push(&self, entry: RestoreEntry) {
        let mut list = self.0.lock_or_recover();
        list.push(entry);
        if list.len() > MAX_CLOSED {
            list.remove(0);
        }
    }

    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn pop(&self) -> Option<RestoreEntry> {
        self.0.lock_or_recover().pop()
    }
}

fn quit_message(n: usize) -> String {
    match n {
        1 => "An agent is still working. Quitting stops it.".into(),
        n => format!("{n} agents are still working. Quitting stops them."),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum PromptKind {
    Quit,
    Window,
}

/// What to ask, and in which window (`None` when no workspace window exists).
struct Request {
    label: Option<String>,
    kind: PromptKind,
    count: usize,
    titles: Vec<String>,
}

/// The one close prompt on screen, in a window's webview or natively.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Pending {
    id: u64,
    label: Option<String>,
    kind: PromptKind,
    count: usize,
    titles: Vec<String>,
    /// Bumped on every re-send so an older send's timeout can't fire the fallback.
    sent: u32,
    acked: bool,
    native: bool,
}

#[derive(Clone, serde::Serialize)]
struct PromptPayload<'a> {
    id: u64,
    kind: PromptKind,
    count: usize,
    titles: &'a [String],
}

#[derive(Default)]
pub(crate) struct CloseGuard {
    pending: Mutex<Option<Pending>>,
    next_id: AtomicU64,
}

/// Pure: the webview in `from` shows prompt `id`. False means it must not: the
/// prompt is stale, for another window, or already shown natively.
fn ack(pending: &mut Option<Pending>, id: u64, from: &str) -> bool {
    match pending {
        Some(p) if p.id == id && p.label.as_deref() == Some(from) && !p.native => {
            p.acked = true;
            true
        }
        _ => false,
    }
}

/// Pure: send `sent` of prompt `id` went unacknowledged, so it goes native.
fn fallback_due(pending: &mut Option<Pending>, id: u64, sent: u32) -> Option<Pending> {
    match pending {
        Some(p) if p.id == id && p.sent == sent && !p.acked && !p.native => {
            p.native = true;
            Some(p.clone())
        }
        _ => None,
    }
}

/// Pure: only an answer to the current prompt counts. `from` is the answering
/// webview; `None` for the native dialog.
fn take_answer(pending: &mut Option<Pending>, id: u64, from: Option<&str>) -> Option<Pending> {
    let current = pending
        .as_ref()
        .is_some_and(|p| p.id == id && from.is_none_or(|l| p.label.as_deref() == Some(l)));
    if current {
        pending.take()
    } else {
        None
    }
}

/// Ask before closing. A prompt already pending is sent again instead, so a
/// reloaded webview gets it back and nothing stacks.
fn prompt(app: &tauri::AppHandle, request: Option<Request>) {
    let guard = app.state::<CloseGuard>();
    let pending = {
        let mut slot = guard.pending.lock_or_recover();
        match (slot.as_mut(), request) {
            (Some(p), _) if p.native => return,
            (Some(p), _) => {
                p.sent += 1;
                p.acked = false;
                p.clone()
            }
            (None, None) => return,
            (None, Some(r)) => {
                let p = Pending {
                    id: guard.next_id.fetch_add(1, Ordering::Relaxed) + 1,
                    label: r.label,
                    kind: r.kind,
                    count: r.count,
                    titles: r.titles,
                    sent: 0,
                    acked: false,
                    native: false,
                };
                *slot = Some(p.clone());
                p
            }
        }
    };
    let Some(win) = pending
        .label
        .as_deref()
        .and_then(|l| app.get_webview_window(l))
    else {
        let due = fallback_due(
            &mut guard.pending.lock_or_recover(),
            pending.id,
            pending.sent,
        );
        if let Some(p) = due {
            ask_native(app, p);
        }
        return;
    };
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit_to(
        EventTarget::webview_window(win.label()),
        "close-guard",
        PromptPayload {
            id: pending.id,
            kind: pending.kind,
            count: pending.count,
            titles: &pending.titles,
        },
    );
    // A webview still loading or frozen never acks; ⌘Q must not go dead.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(ACK_TIMEOUT).await;
        let due = fallback_due(
            &mut app.state::<CloseGuard>().pending.lock_or_recover(),
            pending.id,
            pending.sent,
        );
        if let Some(p) = due {
            ask_native(&app, p);
        }
    });
}

fn ask_native(app: &tauri::AppHandle, p: Pending) {
    let (title, message, ok) = match p.kind {
        PromptKind::Quit => ("Quit GG Coder?", quit_message(p.count), "Quit"),
        PromptKind::Window => (
            "Close this window?",
            "This window's agent is still working. Close it and stop the agent?".into(),
            "Close",
        ),
    };
    let mut dialog = app
        .dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            ok.into(),
            "Cancel".into(),
        ));
    if let Some(parent) = p.label.as_deref().and_then(|l| app.get_webview_window(l)) {
        dialog = dialog.parent(&parent);
    }
    let app = app.clone();
    dialog.show(move |yes| answer(&app, p.id, None, yes));
}

fn answer(app: &tauri::AppHandle, id: u64, from: Option<&str>, confirm: bool) {
    let taken = take_answer(
        &mut app.state::<CloseGuard>().pending.lock_or_recover(),
        id,
        from,
    );
    let Some(p) = taken.filter(|_| confirm) else {
        return;
    };
    match p.kind {
        PromptKind::Quit => app.exit(0),
        PromptKind::Window => {
            if let Some(win) = p.label.as_deref().and_then(|l| app.get_webview_window(l)) {
                let _ = win.destroy();
            }
        }
    }
}

/// The webview got prompt `id`; true means it shows it.
#[tauri::command]
pub(crate) fn close_guard_ack(webview: WebviewWindow, guard: State<CloseGuard>, id: u64) -> bool {
    ack(&mut guard.pending.lock_or_recover(), id, webview.label())
}

#[tauri::command]
pub(crate) fn close_guard_answer(webview: WebviewWindow, id: u64, confirm: bool) {
    answer(webview.app_handle(), id, Some(webview.label()), confirm);
}

/// Held ⌘Q filled its bar: quit the same way the prompt's Quit does.
#[tauri::command]
pub(crate) fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// How many agents a quit would stop, for the hold-to-quit caption.
#[tauri::command]
pub(crate) fn running_agent_count(app: tauri::AppHandle) -> usize {
    let state = app.state::<TrayState>();
    let status = state.0.lock_or_recover();
    running_count(&status.windows, &status.background)
}

#[cfg(target_os = "macos")]
fn focused_window(app: &tauri::AppHandle) -> Option<tauri::Window> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
        .map(|w| w.as_ref().window())
}

/// ⌘Q or the tray's Quit: quit at once when nothing is working, otherwise ask first.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn request_quit(app: &tauri::AppHandle) {
    let titles = {
        let state = app.state::<TrayState>();
        let status = state.0.lock_or_recover();
        running_titles(&status.windows, &status.background, None)
    };
    if titles.is_empty() {
        app.exit(0);
        return;
    }
    prompt(
        app,
        Some(Request {
            label: crate::tray::tray_target_window(app),
            kind: PromptKind::Quit,
            count: titles.len(),
            titles,
        }),
    );
}

/// ⌘⇧T: reopen the most recently closed window at its session.
#[cfg(target_os = "macos")]
pub(crate) fn reopen_closed_window(app: &tauri::AppHandle) {
    let Some(entry) = app.state::<ClosedWindows>().pop() else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::windows::open_session_window(
            app,
            entry.mode,
            entry.chat_agent,
            entry.cwd,
            entry.session_path,
        )
        .await
        {
            log::warn!("reopen closed window failed: {e}");
        }
    });
}

/// App menu item ids routed by `on_app_menu_event`.
#[cfg(target_os = "macos")]
mod menu_id {
    pub const QUIT: &str = "app:quit";
    pub const CLOSE_WINDOW: &str = "app:close-window";
    pub const REOPEN_WINDOW: &str = "app:reopen-window";
}

/// Tauri's default macOS menu, except Quit, Close Window and the new Reopen
/// Closed Window are ours: the predefined Quit terminates without asking.
#[cfg(target_os = "macos")]
pub(crate) fn build_app_menu(
    app: &tauri::AppHandle,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{
        AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
        WINDOW_SUBMENU_ID,
    };
    let pkg = app.package_info();
    let config = app.config();
    let about = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let app_menu = Submenu::with_items(
        app,
        pkg.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                menu_id::QUIT,
                format!("Quit {}", pkg.name),
                true,
                Some("CmdOrCtrl+Q"),
            )?,
        ],
    )?;
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &MenuItem::with_id(
                app,
                menu_id::CLOSE_WINDOW,
                "Close Window",
                true,
                Some("CmdOrCtrl+W"),
            )?,
            &MenuItem::with_id(
                app,
                menu_id::REOPEN_WINDOW,
                "Reopen Closed Window",
                true,
                Some("CmdOrCtrl+Shift+T"),
            )?,
        ],
    )?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
        ],
    )?;
    let help_menu = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?;
    Menu::with_items(
        app,
        &[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ],
    )
}

#[cfg(target_os = "macos")]
pub(crate) fn on_app_menu_event(app: &tauri::AppHandle, event: tauri::menu::MenuEvent) {
    match event.id().as_ref() {
        menu_id::QUIT => request_quit(app),
        // Goes through `on_close_requested` like the close button.
        menu_id::CLOSE_WINDOW => {
            if let Some(win) = focused_window(app) {
                let _ = win.close();
            }
        }
        menu_id::REOPEN_WINDOW => reopen_closed_window(app),
        _ => {}
    }
}

/// A workspace window asked to close (⌘W, the close button, Alt+F4).
pub(crate) fn on_close_requested(window: &tauri::Window, api: &tauri::CloseRequestApi) {
    let app = window.app_handle();
    if !is_workspace_window(window.label()) || app.state::<AppExiting>().0.load(Ordering::SeqCst) {
        return;
    }
    if app
        .state::<CloseGuard>()
        .pending
        .lock_or_recover()
        .is_some()
    {
        api.prevent_close();
        prompt(app, None);
        return;
    }
    let is_last = !app
        .webview_windows()
        .keys()
        .any(|l| l != window.label() && is_workspace_window(l));
    let (action, titles) = {
        let state = app.state::<TrayState>();
        let status = state.0.lock_or_recover();
        let action = close_action(
            window.label(),
            is_last,
            cfg!(target_os = "macos"),
            &status.windows,
            &status.background,
        );
        let only = matches!(action, CloseAction::ConfirmWindow).then(|| window.label());
        let titles = running_titles(&status.windows, &status.background, only);
        (action, titles)
    };
    match action {
        CloseAction::Allow => {}
        CloseAction::Hide => {
            api.prevent_close();
            let _ = window.hide();
        }
        CloseAction::ConfirmWindow => {
            api.prevent_close();
            prompt(
                app,
                Some(Request {
                    label: Some(window.label().into()),
                    kind: PromptKind::Window,
                    count: 1,
                    titles,
                }),
            );
        }
        CloseAction::ConfirmQuit(n) => {
            api.prevent_close();
            prompt(
                app,
                Some(Request {
                    label: Some(window.label().into()),
                    kind: PromptKind::Quit,
                    count: n,
                    titles,
                }),
            );
        }
    }
}

/// Dock click with nothing on screen: bring back the windows ⌘W hid.
#[cfg(target_os = "macos")]
pub(crate) fn show_hidden_windows(app: &tauri::AppHandle) {
    let mut last = None;
    for (label, win) in app.webview_windows() {
        if is_workspace_window(&label) {
            let _ = win.unminimize();
            let _ = win.show();
            last = Some(win);
        }
    }
    if let Some(win) = last {
        let _ = win.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{ChatAgent, WorkspaceMode};

    fn win(label: &str, status: SessionStatus, path: Option<&str>) -> WinEntry {
        WinEntry {
            label: label.into(),
            mode: "code".into(),
            cwd: Some("/p/a".into()),
            session_path: path.map(Into::into),
            title: None,
            status,
            gg_worktree_of: None,
            request_at: None,
            caption: None,
            branch: None,
            unverified: false,
        }
    }

    fn bg(path: &str) -> TrayBackground {
        TrayBackground {
            session_path: Some(path.into()),
            cwd: "/p/b".into(),
            mode: WorkspaceMode::Code,
            chat_agent: ChatAgent::General,
            title: None,
        }
    }

    fn target(cwd: &str) -> RestoreEntry {
        RestoreEntry {
            mode: WorkspaceMode::Code,
            chat_agent: ChatAgent::General,
            cwd: cwd.into(),
            session_path: None,
        }
    }

    #[test]
    fn counts_working_windows_and_background_runs_once() {
        let windows = [
            win("main", SessionStatus::Run, Some("/s/a")),
            win("project-2", SessionStatus::Ok, Some("/s/b")),
            win("project-3", SessionStatus::Idle, Some("/S/C")),
        ];
        // /s/c is open in project-3, so it counts once, as that window.
        assert_eq!(running_count(&windows, &[bg("/s/c"), bg("/s/d")]), 3);
        assert_eq!(running_count(&windows[1..2], &[]), 0);
    }

    #[test]
    fn a_plan_or_limit_waits_like_a_question_and_does_not_count_as_working() {
        let windows = [
            win("main", SessionStatus::Ask, Some("/s/a")),
            win("project-2", SessionStatus::Plan, Some("/s/b")),
            win("project-3", SessionStatus::Limited, Some("/s/c")),
        ];
        assert_eq!(running_count(&windows, &[]), 0);
    }

    #[test]
    fn last_window_on_macos_hides() {
        let windows = [win("main", SessionStatus::Run, None)];
        assert_eq!(
            close_action("main", true, true, &windows, &[]),
            CloseAction::Hide
        );
    }

    #[test]
    fn last_window_elsewhere_asks_only_while_something_works() {
        let idle = [win("main", SessionStatus::Ok, None)];
        assert_eq!(
            close_action("main", true, false, &idle, &[]),
            CloseAction::Allow
        );
        assert_eq!(
            close_action("main", true, false, &idle, &[bg("/s/x"), bg("/s/y")]),
            CloseAction::ConfirmQuit(2)
        );
    }

    #[test]
    fn another_window_asks_only_when_its_own_agent_works() {
        let windows = [
            win("main", SessionStatus::Ok, None),
            win("project-2", SessionStatus::Run, None),
        ];
        assert_eq!(
            close_action("project-2", false, true, &windows, &[]),
            CloseAction::ConfirmWindow
        );
        assert_eq!(
            close_action("main", false, false, &windows, &[]),
            CloseAction::Allow
        );
    }

    #[test]
    fn closed_entry_prefers_the_webview_report() {
        let daemon = DaemonWindow {
            mode: WorkspaceMode::Chat,
            cwd: Some("/p/daemon".into()),
            session_path: Some("/s/stale".into()),
            ..Default::default()
        };
        let reported = win("main", SessionStatus::Ok, None);
        let entry = closed_entry(Some(target("/p/t")), Some(&daemon), Some(&reported)).unwrap();
        assert_eq!(entry.mode, WorkspaceMode::Chat);
        assert_eq!(entry.cwd, "/p/a");
        assert_eq!(entry.session_path, None);

        let entry = closed_entry(Some(target("/p/t")), Some(&daemon), None).unwrap();
        assert_eq!(entry.cwd, "/p/daemon");
        assert_eq!(entry.session_path.as_deref(), Some("/s/stale"));

        assert!(closed_entry(None, Some(&daemon), Some(&reported)).is_none());
    }

    #[test]
    fn closed_windows_keep_the_newest_ten() {
        let closed = ClosedWindows::default();
        for i in 0..12 {
            closed.push(target(&format!("/p/{i}")));
        }
        assert_eq!(closed.0.lock_or_recover().len(), MAX_CLOSED);
        assert_eq!(closed.pop().unwrap().cwd, "/p/11");
        assert_eq!(closed.0.lock_or_recover()[0].cwd, "/p/2");
    }

    fn titled(label: &str, status: SessionStatus, title: &str) -> WinEntry {
        WinEntry {
            title: Some(title.into()),
            ..win(label, status, None)
        }
    }

    fn pending(id: u64) -> Option<Pending> {
        Some(Pending {
            id,
            label: Some("main".into()),
            kind: PromptKind::Quit,
            count: 1,
            titles: vec![],
            sent: 0,
            acked: false,
            native: false,
        })
    }

    #[test]
    fn running_titles_list_what_would_stop() {
        let windows = [
            titled("main", SessionStatus::Run, "Fix login"),
            titled("project-2", SessionStatus::Ok, "Idle one"),
            win("project-3", SessionStatus::Run, Some("/s/c")),
        ];
        let background = [
            bg("/s/c"),
            TrayBackground {
                title: Some("Nightly".into()),
                ..bg("/s/d")
            },
        ];
        assert_eq!(
            running_titles(&windows, &background, None),
            ["Fix login", "a", "Nightly"]
        );
        assert_eq!(
            running_titles(&windows, &background, Some("main")),
            ["Fix login"]
        );
        assert!(running_titles(&windows, &background, Some("project-2")).is_empty());
    }

    #[test]
    fn only_an_answer_to_the_current_prompt_counts() {
        let mut slot = pending(2);
        assert_eq!(take_answer(&mut slot, 1, Some("main")), None);
        assert_eq!(take_answer(&mut slot, 2, Some("project-2")), None);
        assert!(slot.is_some());
        assert_eq!(take_answer(&mut slot, 2, Some("main")).unwrap().id, 2);
        assert!(slot.is_none());

        let mut slot = pending(3);
        assert_eq!(take_answer(&mut slot, 3, None).unwrap().id, 3);
        assert_eq!(take_answer(&mut slot, 3, None), None);
    }

    #[test]
    fn an_ack_beats_the_native_fallback_and_vice_versa() {
        let mut slot = pending(1);
        assert!(!ack(&mut slot, 1, "project-2"));
        assert!(ack(&mut slot, 1, "main"));
        assert_eq!(fallback_due(&mut slot, 1, 0), None);

        let mut slot = pending(1);
        assert!(fallback_due(&mut slot, 1, 0).unwrap().native);
        assert!(!ack(&mut slot, 1, "main"));
        assert_eq!(fallback_due(&mut slot, 1, 0), None);
    }

    #[test]
    fn an_older_send_cannot_fire_the_fallback() {
        let mut slot = pending(1);
        if let Some(p) = slot.as_mut() {
            p.sent = 1;
        }
        assert_eq!(fallback_due(&mut slot, 1, 0), None);
        assert!(fallback_due(&mut slot, 1, 1).is_some());
    }

    #[test]
    fn quit_message_counts_agents() {
        assert_eq!(
            quit_message(1),
            "An agent is still working. Quitting stops it."
        );
        assert_eq!(
            quit_message(3),
            "3 agents are still working. Quitting stops them."
        );
    }
}

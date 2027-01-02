//! System tray (macOS menu bar / Windows notification area).

use crate::window_sessions::WindowSession as WinEntry;
use crate::*;

// ── System tray (macOS menu bar / Windows notification area) ──────────────
// One status item giving the app a presence while its windows are hidden behind
// a fullscreen editor.
//
// The icon is platform-split, and the split is NOT cosmetic:
//   macOS   — a black-on-transparent Yaa face flagged as a TEMPLATE image, which the
//             system re-tints for light/dark menu bars. Feeding the rounded app
//             tile here would render as a solid blob.
//   Windows — the full-colour app icon. Windows has no template concept, so a
//             monochrome mark would vanish on either the light or the dark
//             taskbar; the tile carries its own background and reads on both.
// (Same split, same reasoning, as openclaw's Tauri tray.)
//
// Linux ships without a tray for now: it needs libayatana-appindicator at
// runtime, and stock GNOME hides tray icons unless an extension is installed.
//
// The menu has no per-item visibility API in muda, so "Update now" is added and
// removed by REBUILDING the menu whenever the webview reports a change
// (`set_update_available`).

/// Tray menu item ids. Kept as one list so the builder and the click handler
/// can never drift apart.
#[cfg(any(target_os = "macos", windows, test))]
// Linux compiles it only for the TRAY_MODES test, which leaves the other ids unused.
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub(crate) mod tray_id {
    pub const UPDATE: &str = "tray:update";
    pub const PLAY: &str = "tray:play";
    pub const NEW_CODE: &str = "tray:new-code";
    pub const NEW_CHAT: &str = "tray:new-chat";
    pub const NEW_GOAL: &str = "tray:new-goal";
    pub const NEW_MOTION: &str = "tray:new-motion";
    pub const SETTINGS: &str = "tray:settings";
    pub const QUIT: &str = "tray:quit";
    /// Followed by the row's index in `tray_sessions`.
    pub const SESSION_PREFIX: &str = "tray:session:";
}

/// One item per mode, in the icon rail's order: (menu id, label, webview intent).
#[cfg(any(target_os = "macos", windows, test))]
pub(crate) const TRAY_MODES: [(&str, &str, &str); 5] = [
    (tray_id::PLAY, "Open Play", "play"),
    (tray_id::NEW_CODE, "New code session", "new-code"),
    (tray_id::NEW_CHAT, "New chat", "new-chat"),
    (tray_id::NEW_GOAL, "New goal", "new-goal"),
    (tray_id::NEW_MOTION, "New Motion video", "new-motion"),
];

#[cfg(any(target_os = "macos", windows, test))]
/// How many live sessions the tray menu lists.
pub(crate) const TRAY_SESSION_ROWS: usize = 8;
const TRAY_TITLE_CHARS: usize = 48;

/// A session working with no window, as the webview reports it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrayBackground {
    pub(crate) session_path: Option<String>,
    pub(crate) cwd: String,
    pub(crate) mode: WorkspaceMode,
    #[serde(default)]
    pub(crate) chat_agent: ChatAgent,
    pub(crate) title: Option<String>,
}

#[cfg(any(target_os = "macos", windows, test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TrayLive {
    Run,
    Ask,
    Plan,
}

#[cfg(any(target_os = "macos", windows, test))]
/// Where clicking a row goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TrayTarget {
    Window(String),
    Background {
        mode: WorkspaceMode,
        chat_agent: ChatAgent,
        cwd: String,
        session_path: Option<String>,
    },
}

#[cfg(any(target_os = "macos", windows, test))]
/// One live session row in the tray menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TraySession {
    pub(crate) title: String,
    pub(crate) status: TrayLive,
    pub(crate) target: TrayTarget,
}

pub(crate) fn path_key(path: &str) -> String {
    // Windows paths compare case-insensitively, like the webview's sessionKey.
    path.replace('\\', "/").to_lowercase()
}

pub(crate) fn row_title(title: Option<&str>, cwd: Option<&str>) -> String {
    let fallback = cwd
        .and_then(|c| std::path::Path::new(c).file_name())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Untitled session".into());
    let title = title.map(str::trim).filter(|t| !t.is_empty());
    let text = title.map(str::to_string).unwrap_or(fallback);
    if text.chars().count() <= TRAY_TITLE_CHARS {
        return text;
    }
    let cut: String = text.chars().take(TRAY_TITLE_CHARS - 1).collect();
    format!("{}\u{2026}", cut.trim_end())
}

#[cfg(any(target_os = "macos", windows, test))]
/// Pure: the menu's live rows — sessions needing the user first, then working
/// ones; windows before background sessions. A background session a window has
/// open shows as that window (working until it reports otherwise).
pub(crate) fn tray_sessions(
    windows: &[WinEntry],
    background: &[TrayBackground],
) -> Vec<TraySession> {
    use crate::window_sessions::SessionStatus as WinStatus;
    let bg_keys: HashSet<String> = background
        .iter()
        .filter_map(|b| b.session_path.as_deref().map(path_key))
        .collect();
    let mut window_paths = HashSet::new();
    let mut rows = Vec::new();
    for w in windows {
        let in_bg = w
            .session_path
            .as_deref()
            .is_some_and(|p| bg_keys.contains(&path_key(p)));
        if let Some(p) = w.session_path.as_deref() {
            window_paths.insert(path_key(p));
        }
        let status = match w.status {
            WinStatus::Run => TrayLive::Run,
            WinStatus::Ask => TrayLive::Ask,
            WinStatus::Plan => TrayLive::Plan,
            WinStatus::Idle if in_bg => TrayLive::Run,
            _ => continue,
        };
        rows.push(TraySession {
            title: row_title(w.title.as_deref(), w.cwd.as_deref()),
            status,
            target: TrayTarget::Window(w.label.clone()),
        });
    }
    for b in background {
        if b.session_path
            .as_deref()
            .is_some_and(|p| window_paths.contains(&path_key(p)))
        {
            continue;
        }
        rows.push(TraySession {
            title: row_title(b.title.as_deref(), Some(&b.cwd)),
            status: TrayLive::Run,
            target: TrayTarget::Background {
                mode: b.mode,
                chat_agent: b.chat_agent,
                cwd: b.cwd.clone(),
                session_path: b.session_path.clone(),
            },
        });
    }
    // Stable: keeps windows-then-background order within each group.
    rows.sort_by_key(|r| r.status == TrayLive::Run);
    rows.truncate(TRAY_SESSION_ROWS);
    rows
}

#[cfg(any(target_os = "macos", windows, test))]
/// Pure: a row's menu label.
pub(crate) fn tray_row_label(row: &TraySession) -> String {
    match row.status {
        TrayLive::Ask => format!("Needs you \u{b7} {}", row.title),
        TrayLive::Plan => format!("Plan ready \u{b7} {}", row.title),
        TrayLive::Run => format!("Running \u{b7} {}", row.title),
    }
}

#[cfg(any(target_os = "macos", windows, test))]
/// Pure: the icon's hover text.
pub(crate) fn tray_tooltip(live: usize) -> String {
    match live {
        0 => "GG Coder".into(),
        1 => "GG Coder \u{b7} 1 session live".into(),
        n => format!("GG Coder \u{b7} {n} sessions live"),
    }
}

/// Everything the tray menu's labels depend on. The update field is pushed down
/// by the webview (Rust doesn't own the updater), and any change rebuilds the menu.
#[derive(Default, Clone, PartialEq, Eq)]
pub(crate) struct TrayStatus {
    /// Pending update version, or `None` when up to date. Drives whether the
    /// "Update now" item exists at all.
    pub(crate) update_version: Option<String>,
    /// Every window's entry (from `WindowSessions`).
    pub(crate) windows: Vec<WinEntry>,
    /// Sessions working with no window, pushed by the webview.
    pub(crate) background: Vec<TrayBackground>,
}

// Only the macOS/Windows tray reads it; tests call `tray_sessions` directly.
#[cfg(any(target_os = "macos", windows))]
impl TrayStatus {
    pub(crate) fn sessions(&self) -> Vec<TraySession> {
        tray_sessions(&self.windows, &self.background)
    }
}

#[derive(Default)]
pub(crate) struct TrayState(pub(crate) Mutex<TrayStatus>);

/// Tray actions handed to a window that does not exist yet. A freshly built
/// window's webview isn't listening when the menu is clicked, so the intent is
/// parked here and the webview claims it on mount via `window_tray_intent`.
#[derive(Default)]
pub(crate) struct TrayIntents(pub(crate) Mutex<HashMap<String, String>>);

/// True for the real app windows (`main`, `project-N`) — excludes transient
/// chrome like the borderless `whatsnew` dialog, which must never be treated as a place to route a tray action.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn is_app_window(label: &str) -> bool {
    is_workspace_window(label)
}

/// App-window labels in reading order (left-to-right, top-to-bottom).
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn app_window_labels(app: &tauri::AppHandle) -> Vec<String> {
    compute_window_order(app)
        .into_iter()
        .filter(|l| is_app_window(l))
        .collect()
}

/// The window a tray action should target: the focused app window when there is
/// one, else the first in reading order. `None` when no app window is open.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn tray_target_window(app: &tauri::AppHandle) -> Option<String> {
    let labels = app_window_labels(app);
    let focused = app.state::<FocusedWindow>().0.lock_or_recover().clone();
    focused
        .filter(|l| labels.iter().any(|x| x == l))
        .or_else(|| labels.first().cloned())
}

/// Build the tray menu for a given status. "Update now" is present ONLY while
/// `update_version` is `Some` — muda has no per-item visibility API, so the menu
/// is rebuilt instead.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn build_tray_menu(
    app: &tauri::AppHandle,
    status: &TrayStatus,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = Menu::new(app)?;
    let sessions = status.sessions();
    for (i, row) in sessions.iter().enumerate() {
        menu.append(&MenuItem::with_id(
            app,
            format!("{}{i}", tray_id::SESSION_PREFIX),
            tray_row_label(row),
            true,
            None::<&str>,
        )?)?;
    }
    if !sessions.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    if let Some(version) = status.update_version.as_deref() {
        menu.append(&MenuItem::with_id(
            app,
            tray_id::UPDATE,
            format!("Update now \u{2192} v{version}"),
            true,
            None::<&str>,
        )?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    for (id, label, _) in TRAY_MODES {
        menu.append(&MenuItem::with_id(app, id, label, true, None::<&str>)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        tray_id::SETTINGS,
        "Settings",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    // Not the predefined Quit: that exits without asking about running agents.
    menu.append(&MenuItem::with_id(
        app,
        tray_id::QUIT,
        "Quit GG Coder",
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

/// Install the status item. Called once from `setup`.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn init_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::image::Image;
    use tauri::tray::TrayIconBuilder;

    // Black-on-transparent 72x72 PNG, flagged as a template below so macOS
    // re-tints it per menu-bar appearance instead of us shipping two assets.
    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(include_bytes!("../icons/tray-mac.png"))?;
    // Windows: the full-colour app tile. `CreateIcon` uses the bitmap at its
    // native size, so this is the 32x32 asset (16pt at 200% DPI) rather than the
    // 72px mac one, which the shell would have to scale down.
    #[cfg(windows)]
    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id("gg")
        .icon(icon)
        // Template tinting is a macOS concept; on Windows it must stay off or the
        // colour tile would be flattened.
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("GG Coder")
        .menu(&build_tray_menu(app, &TrayStatus::default())?)
        // The icon has no action other than its menu, so a click that did nothing
        // would read as broken. Right-click opens it too (tray-icon defaults
        // `menu_on_right_click` to true and tracks the two independently), so
        // Windows still gets its expected right-click behaviour.
        //
        // Apps that ALSO open a window on left click must set this to `false` on
        // Windows or the click does two things at once (rustdesk #15215). That
        // does not apply here precisely because the menu is the only action — so
        // don't "fix" this by copying their `cfg(windows)` override.
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            if let Some(n) = event
                .id()
                .as_ref()
                .strip_prefix(tray_id::SESSION_PREFIX)
                .and_then(|n| n.parse::<usize>().ok())
            {
                open_tray_session(app.clone(), n);
                return;
            }
            if event.id().as_ref() == tray_id::QUIT {
                crate::close_guard::request_quit(app);
                return;
            }
            let id = event.id().as_ref();
            let action = match id {
                tray_id::UPDATE => "update",
                tray_id::SETTINGS => "settings",
                _ => match TRAY_MODES.iter().find(|(m, _, _)| *m == id) {
                    Some((_, _, intent)) => intent,
                    None => return,
                },
            };
            dispatch_tray_action(app.clone(), action);
        })
        .build(app)?;
    Ok(())
}

/// Route a tray action to a window and tell that window's webview what to do.
///
/// The mode items reuse the single open window when there is exactly one; with
/// several windows open there is no unambiguous "current" one, so a NEW window
/// is opened instead of hijacking someone's work. `update` / `settings` always
/// act on the existing target window (they're app-wide, not per-session) and
/// only open a window when none exists.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn dispatch_tray_action(app: tauri::AppHandle, action: &'static str) {
    let labels = app_window_labels(&app);
    let wants_new_window = if TRAY_MODES.iter().any(|(_, _, intent)| *intent == action) {
        labels.len() != 1
    } else {
        labels.is_empty()
    };

    if !wants_new_window {
        let Some(label) = tray_target_window(&app) else {
            return;
        };
        if let Some(win) = app.get_webview_window(&label) {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
        let _ = app.emit_to(EventTarget::webview_window(&label), "tray-intent", action);
        return;
    }

    // Window building must not run on the caller's thread (see `new_window`).
    tauri::async_runtime::spawn(async move {
        let label = next_window_label(&app);
        // Park the intent BEFORE the webview can mount, so the claim on mount
        // never races the window build.
        app.state::<TrayIntents>()
            .0
            .lock_or_recover()
            .insert(label.clone(), action.to_string());
        let Ok(win) = build_app_window(&app, &label) else {
            app.state::<TrayIntents>()
                .0
                .lock_or_recover()
                .remove(&label);
            return;
        };
        start_window_session(
            app.clone(),
            label,
            WorkspaceMode::Code,
            ChatAgent::General,
            default_cwd(),
            None,
        );
        let _ = win.set_focus();
        broadcast_window_order(&app);
    });
}

/// Open the live session at row `n`: focus its window, or open a window for a
/// background session.
#[cfg(any(target_os = "macos", windows))]
pub(crate) fn open_tray_session(app: tauri::AppHandle, n: usize) {
    let row = app
        .state::<TrayState>()
        .0
        .lock_or_recover()
        .sessions()
        .into_iter()
        .nth(n);
    let Some(row) = row else {
        return;
    };
    match row.target {
        TrayTarget::Window(label) => {
            if let Err(e) = crate::window_sessions::focus_window(app, label) {
                log::warn!("tray: focus window failed: {e}");
            }
        }
        TrayTarget::Background {
            mode,
            chat_agent,
            cwd,
            session_path,
        } => {
            tauri::async_runtime::spawn(async move {
                if let Err(e) =
                    crate::windows::open_session_window(app, mode, chat_agent, cwd, session_path)
                        .await
                {
                    log::warn!("tray: open session window failed: {e}");
                }
            });
        }
    }
}

/// Claim (once) the tray action this window was opened for. Returns `None` for
/// windows the user opened themselves.
#[tauri::command]
pub(crate) fn window_tray_intent(webview: WebviewWindow) -> Option<String> {
    let state: State<TrayIntents> = webview.state();
    let mut map = state.0.lock_or_recover();
    map.remove(webview.label())
}

/// Apply `edit` to the tray status and rebuild the menu IF anything changed.
/// The no-change guard matters: every window pushes status on a timer, so
/// without it the menu would be rebuilt constantly (and would collapse while
/// open).
pub(crate) fn update_tray_status(app: &tauri::AppHandle, edit: impl FnOnce(&mut TrayStatus)) {
    let next = {
        let state: State<TrayState> = app.state();
        let mut current = state.0.lock_or_recover();
        let mut next = current.clone();
        edit(&mut next);
        if next == *current {
            return;
        }
        *current = next.clone();
        next
    };
    let _ = &next;
    #[cfg(any(target_os = "macos", windows))]
    {
        use tauri::tray::TrayIconId;
        if let Some(tray) = app.tray_by_id(&TrayIconId::new("gg")) {
            match build_tray_menu(app, &next) {
                Ok(menu) => {
                    let _ = tray.set_menu(Some(menu));
                }
                Err(e) => log::warn!("tray menu rebuild failed: {e}"),
            }
            let live = next.sessions().len();
            let _ = tray.set_tooltip(Some(tray_tooltip(live)));
            // A count beside the menu-bar icon; Windows has no tray title.
            #[cfg(target_os = "macos")]
            let _ = tray.set_title((live > 0).then(|| live.to_string()));
        }
    }
}

/// Report update availability from the webview so the tray can show or hide
/// "Update now". `version` is `None` when up to date.
#[tauri::command]
pub(crate) fn set_update_available(app: tauri::AppHandle, version: Option<String>) {
    update_tray_status(&app, |s| s.update_version = version);
}

/// Every window pushes the background list it sees (the same daemon broadcast),
/// so duplicate pushes are dropped by the no-change guard.
#[tauri::command]
pub(crate) fn set_tray_background(app: tauri::AppHandle, sessions: Vec<TrayBackground>) {
    update_tray_status(&app, |s| s.background = sessions);
}

/// The window registry changed: refresh the tray's live rows.
pub(crate) fn set_tray_windows(app: &tauri::AppHandle, windows: Vec<WinEntry>) {
    update_tray_status(app, |s| s.windows = windows);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::window_sessions::SessionStatus as WinStatus;

    fn win(label: &str, status: WinStatus, path: Option<&str>, title: Option<&str>) -> WinEntry {
        WinEntry {
            label: label.into(),
            mode: "code".into(),
            cwd: Some("/Users/me/aurora-store".into()),
            session_path: path.map(Into::into),
            title: title.map(Into::into),
            status,
            gg_worktree_of: None,
            request_at: None,
            caption: None,
            branch: None,
            unverified: false,
        }
    }

    fn bg(path: &str, title: Option<&str>) -> TrayBackground {
        TrayBackground {
            session_path: Some(path.into()),
            cwd: "/Users/me/ledger".into(),
            mode: WorkspaceMode::Code,
            chat_agent: ChatAgent::General,
            title: title.map(Into::into),
        }
    }

    #[test]
    fn lists_live_sessions_with_questions_first() {
        let windows = [
            win("main", WinStatus::Run, Some("/s/a"), Some("Checkout")),
            win("project-2", WinStatus::Ok, Some("/s/b"), Some("Done one")),
            win(
                "project-3",
                WinStatus::Ask,
                Some("/s/c"),
                Some("Pick a plan"),
            ),
        ];
        let rows = tray_sessions(&windows, &[bg("/s/d", Some("Refactor"))]);
        let labels: Vec<String> = rows.iter().map(tray_row_label).collect();
        assert_eq!(
            labels,
            [
                "Needs you \u{b7} Pick a plan",
                "Running \u{b7} Checkout",
                "Running \u{b7} Refactor"
            ]
        );
        assert_eq!(rows[0].target, TrayTarget::Window("project-3".into()));
        assert!(matches!(rows[2].target, TrayTarget::Background { .. }));
    }

    #[test]
    fn a_plan_to_review_sits_with_the_questions_and_a_limit_is_not_live() {
        let windows = [
            win("main", WinStatus::Run, Some("/s/a"), Some("Checkout")),
            win(
                "project-2",
                WinStatus::Plan,
                Some("/s/b"),
                Some("New sidebar"),
            ),
            win(
                "project-3",
                WinStatus::Limited,
                Some("/s/c"),
                Some("Capped"),
            ),
        ];
        let labels: Vec<String> = tray_sessions(&windows, &[])
            .iter()
            .map(tray_row_label)
            .collect();
        assert_eq!(
            labels,
            ["Plan ready \u{b7} New sidebar", "Running \u{b7} Checkout"]
        );
    }

    #[test]
    fn a_background_session_open_in_a_window_shows_once_as_that_window() {
        let windows = [win("main", WinStatus::Idle, Some("/S/A"), Some("Resumed"))];
        let rows = tray_sessions(&windows, &[bg("/s/a", None)]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].status, TrayLive::Run);
        assert_eq!(rows[0].target, TrayTarget::Window("main".into()));
    }

    #[test]
    fn untitled_and_long_titles_are_tidied() {
        let rows = tray_sessions(&[], &[bg("/s/a", None), bg("/s/b", Some(&"x".repeat(90)))]);
        assert_eq!(rows[0].title, "ledger");
        assert_eq!(rows[1].title.chars().count(), TRAY_TITLE_CHARS);
        assert!(rows[1].title.ends_with('\u{2026}'));
    }

    #[test]
    fn lists_at_most_eight_rows() {
        let many: Vec<TrayBackground> = (0..12).map(|i| bg(&format!("/s/{i}"), None)).collect();
        assert_eq!(tray_sessions(&[], &many).len(), TRAY_SESSION_ROWS);
    }

    #[test]
    fn nothing_live_means_no_rows_and_a_plain_tooltip() {
        let windows = [win("main", WinStatus::Ok, None, None)];
        assert!(tray_sessions(&windows, &[]).is_empty());
        assert_eq!(tray_tooltip(0), "GG Coder");
        assert_eq!(tray_tooltip(3), "GG Coder \u{b7} 3 sessions live");
    }

    #[test]
    fn the_menu_starts_every_mode_in_rail_order() {
        let intents: Vec<&str> = TRAY_MODES.iter().map(|m| m.2).collect();
        assert_eq!(
            intents,
            ["play", "new-code", "new-chat", "new-goal", "new-motion"]
        );
    }

    #[test]
    fn background_lists_parse_from_the_webview_shape() {
        let parsed: Vec<TrayBackground> = serde_json::from_str(
            r#"[{"sessionId":"x","sessionPath":"/s/a","cwd":"/p","mode":"chat","chatAgent":"research","title":null}]"#,
        )
        .unwrap();
        assert_eq!(parsed[0].mode, WorkspaceMode::Chat);
        assert_eq!(parsed[0].chat_agent, ChatAgent::Research);
    }
}

//! What each workspace window is working on, so every window's sidebar can
//! show live status for sessions open anywhere. Each window reports its own
//! entry; the registry broadcasts the whole list on every change and drops a
//! window's entry when it closes, and keeps the tray's live rows current.
//! Nothing here touches disk or spawns.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, EventTarget, Manager};

use crate::windows::{is_workspace_window, label_rank};
use crate::LockExt;

/// A session's state as the sidebar shows it.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum SessionStatus {
    /// Working.
    Run,
    /// Needs the user's answer to a question.
    Ask,
    /// A plan waits for the user's review.
    Plan,
    /// The last run hit a usage or rate limit.
    Limited,
    /// The last run failed.
    Bad,
    /// The last run finished.
    Ok,
    /// The last run was stopped (the user cancelled it, or it was cut off).
    Stop,
    /// Nothing has run yet.
    Idle,
}

/// What a window reports about itself.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowSessionReport {
    pub mode: String,
    pub cwd: Option<String>,
    pub session_path: Option<String>,
    pub title: Option<String>,
    pub request_at: Option<u64>,
    pub caption: Option<String>,
    pub branch: Option<String>,
    pub status: SessionStatus,
    /// The project it belongs to when it works in a GG-made worktree of it.
    #[serde(default)]
    pub gg_worktree_of: Option<String>,
    /// Its finished run left checks or a plan open.
    #[serde(default)]
    pub unverified: bool,
    /// False while the window is on Home or a picker: no session chosen yet,
    /// so its daemon session's folder (the default one) isn't filled in.
    #[serde(default = "default_open")]
    pub open: bool,
}

fn default_open() -> bool {
    true
}

/// One window's entry, as broadcast.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WindowSession {
    pub label: String,
    pub mode: String,
    pub cwd: Option<String>,
    pub session_path: Option<String>,
    pub title: Option<String>,
    pub request_at: Option<u64>,
    pub caption: Option<String>,
    pub branch: Option<String>,
    pub status: SessionStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gg_worktree_of: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub unverified: bool,
}

#[derive(Default)]
pub(crate) struct WindowSessions(pub(crate) Mutex<HashMap<String, WindowSession>>);

// "play": a Play session; every mode's list skips it, so it shows only in Play.
const MODES: [&str; 5] = ["code", "chat", "goal", "motion", "play"];
const MAX_TITLE: usize = 200;
const MAX_PATH: usize = 4096;

fn clip(value: Option<String>, max: usize) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .map(|v| v.chars().take(max).collect())
}

/// Pure: check a report and turn it into the window's entry.
pub(crate) fn entry_for(label: &str, report: WindowSessionReport) -> Result<WindowSession, String> {
    if !is_workspace_window(label) {
        return Err("only workspace windows report sessions".into());
    }
    if !MODES.contains(&report.mode.as_str()) {
        return Err(format!("unknown mode: {}", report.mode));
    }
    Ok(WindowSession {
        label: label.to_string(),
        mode: report.mode,
        cwd: clip(report.cwd, MAX_PATH),
        session_path: clip(report.session_path, MAX_PATH),
        title: clip(report.title, MAX_TITLE),
        request_at: report.request_at,
        caption: clip(report.caption, 160),
        branch: clip(report.branch, MAX_TITLE),
        status: report.status,
        gg_worktree_of: clip(report.gg_worktree_of, MAX_PATH),
        unverified: report.unverified && report.status == SessionStatus::Ok,
    })
}

/// Pure: the webview doesn't always know its folder, but the window's daemon
/// session does; fill it in when the report left it out. The session file is
/// never filled: the webview reports its own, and the window's remembered one
/// is stale after a new session (it marked the old session as this window's).
pub(crate) fn fill_from_window(mut entry: WindowSession, cwd: Option<String>) -> WindowSession {
    if entry.cwd.is_none() {
        entry.cwd = cwd;
    }
    entry
}

/// Pure: store an entry; true when it changed anything.
pub(crate) fn upsert(map: &mut HashMap<String, WindowSession>, entry: WindowSession) -> bool {
    if map.get(&entry.label) == Some(&entry) {
        return false;
    }
    map.insert(entry.label.clone(), entry);
    true
}

/// Pure: every entry, `main` first, then `project-N` in order.
pub(crate) fn snapshot(map: &HashMap<String, WindowSession>) -> Vec<WindowSession> {
    let mut list: Vec<WindowSession> = map.values().cloned().collect();
    list.sort_by_key(|w| label_rank(&w.label));
    list
}

fn broadcast(app: &tauri::AppHandle) {
    let list = snapshot(&app.state::<WindowSessions>().0.lock_or_recover());
    crate::tray::set_tray_windows(app, list.clone());
    for label in app
        .webview_windows()
        .keys()
        .filter(|l| is_workspace_window(l))
    {
        let _ = app.emit_to(
            EventTarget::webview_window(label.clone()),
            "window-sessions",
            list.clone(),
        );
    }
}

/// A window tells the others what it's working on.
#[tauri::command]
pub(crate) fn report_window_session(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    report: WindowSessionReport,
) -> Result<(), String> {
    let open = report.open;
    let entry = entry_for(window.label(), report)?;
    let cwd = if !open {
        None
    } else {
        app.state::<crate::state::Windows>()
            .map
            .lock_or_recover()
            .get(window.label())
            .and_then(|w| w.cwd.as_ref().map(|c| c.to_string_lossy().into_owned()))
    };
    let entry = fill_from_window(entry, cwd);
    let changed = upsert(
        &mut app.state::<WindowSessions>().0.lock_or_recover(),
        entry,
    );
    if changed {
        broadcast(&app);
    }
    Ok(())
}

/// Every window's current entry.
#[tauri::command]
pub(crate) fn list_window_sessions(app: tauri::AppHandle) -> Vec<WindowSession> {
    snapshot(&app.state::<WindowSessions>().0.lock_or_recover())
}

/// Bring another workspace window to the front (a sidebar click on a session
/// that's already open there).
#[tauri::command]
pub(crate) fn focus_window(app: tauri::AppHandle, label: String) -> Result<(), String> {
    if !is_workspace_window(&label) {
        return Err("not a workspace window".into());
    }
    let win = app
        .get_webview_window(&label)
        .ok_or_else(|| "that window is closed".to_string())?;
    if win.is_minimized().unwrap_or(false) {
        let _ = win.unminimize();
    }
    let _ = win.show();
    win.set_focus().map_err(|e| e.to_string())
}

/// Whether any of the app's windows has focus (notifications skip it if so).
#[tauri::command]
pub(crate) fn app_focused(app: tauri::AppHandle) -> bool {
    app.webview_windows()
        .values()
        .any(|w| w.is_focused().unwrap_or(false))
}

/// A window closed: drop its entry and tell the rest.
pub(crate) fn remove_window_session(app: &tauri::AppHandle, label: &str) {
    let removed = app
        .state::<WindowSessions>()
        .0
        .lock_or_recover()
        .remove(label)
        .is_some();
    if removed {
        broadcast(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(mode: &str, status: SessionStatus) -> WindowSessionReport {
        WindowSessionReport {
            mode: mode.into(),
            cwd: Some("/Users/me/aurora-store".into()),
            session_path: Some("/Users/me/.gg/sessions/a.jsonl".into()),
            title: Some("  Checkout screens  ".into()),
            status,
            gg_worktree_of: None,
            request_at: None,
            caption: None,
            branch: None,
            unverified: false,
            open: true,
        }
    }

    #[test]
    fn workspace_windows_report_and_transient_ones_cannot() {
        let entry = entry_for("project-2", report("code", SessionStatus::Run)).unwrap();
        assert_eq!(entry.label, "project-2");
        assert_eq!(entry.title.as_deref(), Some("Checkout screens"));
        assert!(entry_for("whatsnew", report("code", SessionStatus::Run)).is_err());
    }

    #[test]
    fn a_gg_worktree_window_names_its_project() {
        let mut r = report("code", SessionStatus::Run);
        r.gg_worktree_of = Some(" /Users/me/aurora-store ".into());
        let entry = entry_for("main", r).unwrap();
        assert_eq!(
            entry.gg_worktree_of.as_deref(),
            Some("/Users/me/aurora-store")
        );
        let json = serde_json::to_value(&entry).unwrap();
        assert_eq!(json["ggWorktreeOf"], "/Users/me/aurora-store");
        let plain = entry_for("main", report("code", SessionStatus::Run)).unwrap();
        assert!(serde_json::to_value(&plain)
            .unwrap()
            .get("ggWorktreeOf")
            .is_none());
    }

    #[test]
    fn only_a_finished_run_reports_unverified() {
        let mut r = report("code", SessionStatus::Ok);
        r.unverified = true;
        assert!(entry_for("main", r.clone()).unwrap().unverified);
        r.status = SessionStatus::Run;
        assert!(!entry_for("main", r).unwrap().unverified);
    }

    #[test]
    fn unknown_modes_are_rejected() {
        assert!(entry_for("main", report("boss", SessionStatus::Ok)).is_err());
        for mode in MODES {
            assert!(entry_for("main", report(mode, SessionStatus::Ok)).is_ok());
        }
    }

    #[test]
    fn empty_and_long_fields_are_tidied() {
        let mut r = report("chat", SessionStatus::Idle);
        r.cwd = Some("   ".into());
        r.title = Some("x".repeat(500));
        let entry = entry_for("main", r).unwrap();
        assert_eq!(entry.cwd, None);
        assert_eq!(entry.title.map(|t| t.chars().count()), Some(MAX_TITLE));
    }

    #[test]
    fn the_daemon_session_fills_what_the_webview_left_out() {
        let mut r = report("code", SessionStatus::Run);
        r.session_path = None;
        r.cwd = None;
        let entry = entry_for("main", r).unwrap();
        let filled = fill_from_window(entry, Some("/p".into()));
        // A new session has no file yet: it stays unmatched, never borrowing one.
        assert_eq!(filled.session_path, None);
        assert_eq!(filled.cwd.as_deref(), Some("/p"));
        let own = entry_for("main", report("code", SessionStatus::Run)).unwrap();
        let kept = fill_from_window(own, None);
        assert_eq!(
            kept.session_path.as_deref(),
            Some("/Users/me/.gg/sessions/a.jsonl")
        );
    }

    #[test]
    fn upsert_reports_only_real_changes() {
        let mut map = HashMap::new();
        let entry = entry_for("main", report("code", SessionStatus::Run)).unwrap();
        assert!(upsert(&mut map, entry.clone()));
        assert!(!upsert(&mut map, entry.clone()));
        let done = entry_for("main", report("code", SessionStatus::Ok)).unwrap();
        assert!(upsert(&mut map, done));
        assert_eq!(map.len(), 1);
        assert_eq!(map["main"].status, SessionStatus::Ok);
    }

    #[test]
    fn snapshot_lists_windows_in_label_order() {
        let mut map = HashMap::new();
        for label in ["project-10", "project-2", "main"] {
            upsert(
                &mut map,
                entry_for(label, report("code", SessionStatus::Ok)).unwrap(),
            );
        }
        let labels: Vec<String> = snapshot(&map).into_iter().map(|w| w.label).collect();
        assert_eq!(labels, ["main", "project-2", "project-10"]);
    }

    #[test]
    fn status_serializes_as_the_sidebar_words() {
        assert_eq!(
            serde_json::to_string(&SessionStatus::Run).unwrap(),
            "\"run\""
        );
        assert_eq!(
            serde_json::to_string(&SessionStatus::Idle).unwrap(),
            "\"idle\""
        );
        let parsed: SessionStatus = serde_json::from_str("\"ask\"").unwrap();
        assert_eq!(parsed, SessionStatus::Ask);
        let stopped: SessionStatus = serde_json::from_str("\"stop\"").unwrap();
        assert_eq!(stopped, SessionStatus::Stop);
        let plan: SessionStatus = serde_json::from_str("\"plan\"").unwrap();
        assert_eq!(plan, SessionStatus::Plan);
        let limited: SessionStatus = serde_json::from_str("\"limited\"").unwrap();
        assert_eq!(limited, SessionStatus::Limited);
        assert!(serde_json::from_str::<SessionStatus>("\"sleeping\"").is_err());
    }
}

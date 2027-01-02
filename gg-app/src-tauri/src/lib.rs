use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;

/// Lock a mutex, recovering the guard if a previous holder panicked. A
/// poisoned lock must not cascade into crashing the whole desktop app.
pub(crate) trait LockExt<T> {
    fn lock_or_recover(&self) -> std::sync::MutexGuard<'_, T>;
}

impl<T> LockExt<T> for Mutex<T> {
    fn lock_or_recover(&self) -> std::sync::MutexGuard<'_, T> {
        self.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt as WindowsCommandExt;

/// `CREATE_NO_WINDOW` — spawn a console program without allocating a console.
///
/// The packaged app is a GUI (`windows_subsystem = "windows"`) process, so it
/// owns no console: every console child (the Node daemon, `taskkill`, the
/// PowerShell process snapshot) would otherwise pop its own black window. On
/// launch and quit that reads as the app flashing command prompts at the user.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Suppress the console window for a spawned child. No-op off Windows.
fn hide_console(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

use base64::Engine as _;
use futures_util::StreamExt;
use tauri::{
    Emitter, EventTarget, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

mod auth;
mod close_guard;
mod commands;
mod daemon;
mod events;
#[cfg(target_os = "macos")]
mod macos_event_guard;
mod paths;
mod process;
mod session_notifications;
mod settings;
mod sidecar_runtime;
mod state;
mod tray;
mod update_cleanup;
mod window_drag;
mod window_sessions;
mod window_zoom;
mod windows;

use commands::agent_admin::*;
use daemon::*;
use events::*;
use paths::*;
use process::*;
use settings::*;
use state::*;
use tray::*;
use windows::*;

/// Install the process-wide rustls crypto provider.
///
/// reqwest 0.13 is compiled with `rustls-no-provider` (tauri-plugin-updater
/// asks for it, and cargo unifies features across the one shared build), and in
/// that mode `ClientBuilder::build()` PANICS rather than returning an error if
/// no provider has been installed. `unwrap_or_else` cannot catch that, so a
/// missing provider takes the whole app down at startup.
///
/// The updater uses the installed provider, but its own fallback runs too late for startup.
fn install_rustls_provider() {
    // Fails only if a provider is already installed, which is the outcome we
    // want anyway — so the result is deliberately ignored.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
}

/// Record panics in gg-app.log: a GUI app's stderr goes nowhere, and a panic
/// on the AppKit main thread aborts with a crash report that omits the message.
fn install_panic_log_hook() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let backtrace = std::backtrace::Backtrace::force_capture();
        log::error!("[panic] {info}\n{backtrace}");
        default_hook(info);
    }));
}

/// The two clients every request to the daemon goes through: the shared one,
/// bounded by `SIDECAR_REQUEST_TIMEOUT` unless a call site bounds itself
/// tighter, and the SSE bridge's, which has no total deadline because its
/// stream is long-lived by design.
fn daemon_clients(daemon_token: &str) -> (reqwest::Client, EventStreamClient) {
    (
        sidecar_http_client(daemon_token, Some(SIDECAR_REQUEST_TIMEOUT)),
        EventStreamClient(sidecar_http_client(daemon_token, None)),
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    install_rustls_provider();
    install_panic_log_hook();
    #[cfg(target_os = "macos")]
    macos_event_guard::install();

    // Per-launch daemon auth token (see `Daemon::token`). The clients attach it
    // as a default header so all ~60 proxy call sites are authenticated without
    // per-site changes.
    let daemon_token = uuid::Uuid::new_v4().to_string();
    let (http_client, event_stream_client) = daemon_clients(&daemon_token);

    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(close_guard::build_app_menu)
        .on_menu_event(close_guard::on_app_menu_event);
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Stdout,
                ))
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("gg-app".into()),
                    },
                ))
                .build(),
        )
        .manage(Daemon {
            token: daemon_token,
            ..Default::default()
        })
        .manage(Windows::default())
        .manage(windows::PendingReveals::default())
        .manage(RestoreTargets::default())
        .manage(AppExiting::default())
        .manage(FocusedWindow::default())
        .manage(window_sessions::WindowSessions::default())
        .manage(window_zoom::ZoomState::default())
        .manage(MoveDebounce::default())
        .manage(TrayState::default())
        .manage(TrayIntents::default())
        .manage(close_guard::ClosedWindows::default())
        .manage(close_guard::CloseGuard::default())
        .manage(http_client)
        .manage(event_stream_client)
        .invoke_handler(tauri::generate_handler![
            daemon::sidecar_port,
            daemon::retry_window_session,
            commands::update::update_installs_rpm,
            commands::update::install_rpm_update,
            commands::files::dropped_path_info,
            paths::permissions_status,
            paths::open_permissions_settings,
            commands::files::read_dropped_file_attachment,
            commands::files::open_project_path,
            commands::files::read_chat_image,
            commands::files::save_chat_image,
            commands::files::open_url,
            commands::agent::agent_state,
            commands::agent::agent_memories,
            commands::agent::agent_delete_memory,
            commands::agent::agent_jiwa,
            commands::agent::agent_delete_jiwa,
            commands::agent::agent_background_sessions,
            commands::agent::agent_pr_status,
            commands::agent::agent_keep_awake_get,
            commands::agent::agent_keep_awake_set,
            commands::agent::agent_session_rename,
            commands::agent::agent_session_trash,
            commands::agent::agent_usage,
            commands::agent::agent_prompt,
            commands::agent::agent_cancel,
            commands::agent::agent_ken_prompt,
            commands::agent::agent_ken_cancel,
            commands::agent::agent_autopilot_set,
            commands::agent::agent_tldr_set,
            commands::agent::agent_shell_run,
            commands::agent::agent_add_dir,
            commands::agent::agent_remove_dir,
            commands::agent::agent_shell_cancel,
            commands::agent::agent_shell_trust,
            commands::agent::agent_shell_suggestions,
            commands::agent::agent_accept_plan,
            commands::agent::agent_new_session,
            commands::agent::agent_history,
            commands::agent::agent_history_preview,
            commands::agent::agent_export_transcript,
            commands::agent::agent_auth_oauth_start,
            commands::agent::agent_auth_oauth_code,
            commands::agent::agent_mcp_elicit,
            commands::agent::agent_ask_user,
            commands::agent::agent_kill_task,
            commands::agent::agent_import_transcript,
            commands::agent::agent_cancel_queued,
            commands::agent::agent_queued_mode,
            commands::agent::agent_queued_send_now,
            commands::agent::agent_radio_state,
            commands::agent::agent_radio_set,
            commands::agent::agent_radio_volume,
            commands::agent::agent_tasks,
            commands::agent::agent_next_steps,
            commands::agent::agent_checklist,
            commands::agent::agent_feature_map,
            commands::agent::agent_feature_map_act,
            commands::agent::agent_fix_all_state,
            commands::agent::agent_fix_all_start,
            commands::agent::agent_fix_all_control,
            commands::agent::agent_git_overview,
            commands::agent::agent_git_github_page,
            commands::agent::agent_git_investigate,
            commands::agent::agent_git_branches,
            commands::agent::agent_git_switch_branch,
            commands::agent::agent_git_undo,
            commands::agent::agent_git_review,
            commands::agent::agent_git_merge_impact,
            commands::agent::agent_git_ship_state,
            commands::agent::agent_git_ship_message,
            commands::agent::agent_git_ship,
            commands::agent_admin::agent_git_worktrees,
            commands::agent_admin::agent_git_remove_worktree,
            commands::agent::agent_run_tasks,
            commands::agent::agent_delete_task,
            commands::agent::agent_set_knowledge_off,
            commands::agent::agent_set_thinking,
            commands::agent::agent_prewarm,
            commands::agent::agent_models,
            commands::agent::agent_switch_model,
            commands::agent::agent_switch_ken_model,
            commands::agent::agent_enhance_prompt,
            commands::agent::agent_commands,
            commands::agent::agent_skills,
            commands::agent::agent_conversation_references,
            windows::setup_windows,
            windows::new_window,
            windows::open_session_window,
            windows::open_whatsnew_window,
            windows::reveal_whatsnew_window,
            windows::reveal_window,
            windows::finish_onboarding,
            windows::select_project,
            commands::agent_admin::agent_projects,
            commands::agent_admin::agent_goals,
            commands::agent_admin::agent_create_goal,
            commands::agent_admin::agent_goal_kickoff,
            commands::agent_admin::agent_update_goal,
            commands::agent_admin::agent_goal_pause,
            commands::agent_admin::agent_goal_resume,
            commands::agent_admin::agent_delete_goal,
            commands::agent_admin::agent_set_critter_model,
            commands::agent_admin::agent_play_state,
            commands::agent_admin::agent_play_channel_create,
            commands::agent_admin::agent_play_channel_update,
            commands::agent_admin::agent_play_channel_remove,
            commands::agent_admin::agent_play_folder_add,
            commands::agent_admin::agent_play_folder_remove,
            commands::agent_admin::agent_play_about_set,
            commands::agent_admin::agent_play_about_refresh,
            commands::agent_admin::agent_play_answer,
            commands::agent_admin::agent_play_memory,
            commands::agent_admin::agent_play_memory_delete,
            commands::agent_admin::agent_sessions,
            commands::agent_admin::agent_files,
            commands::agent_admin::agent_set_project_hidden,
            settings::app_settings_get,
            settings::app_settings_save,
            settings::app_create_project,
            auth::app_auth_status,
            auth::app_auth_apikey,
            auth::app_auth_baseurl,
            auth::app_auth_baseurl,
            auth::app_auth_logout,
            commands::agent_admin::agent_telegram_get,
            commands::agent_admin::agent_telegram_save,
            commands::agent_admin::agent_phone_status,
            commands::agent_admin::agent_phone_relay,
            commands::agent_admin::agent_phone_pair,
            commands::agent_admin::agent_phone_unpair,
            commands::agent_admin::agent_local,
            commands::agent_admin::agent_local_scan,
            commands::agent_admin::agent_provider_tools,
            commands::agent_admin::agent_openrouter_catalog,
            commands::agent_admin::agent_local_endpoint_add,
            commands::agent_admin::agent_local_endpoint_remove,
            commands::agent_admin::agent_hf_search,
            commands::agent_admin::agent_hf_pull,
            commands::agent_admin::agent_hf_pull_status,
            commands::agent_admin::agent_hf_pull_cancel,
            commands::agent_admin::agent_serve_status,
            commands::agent_admin::agent_serve_start,
            commands::agent_admin::agent_serve_stop,
            commands::proof::agent_share_review,
            commands::proof::agent_proofs,
            commands::proof::agent_proof,
            commands::proof::agent_proof_media,
            commands::proof::agent_stream_status,
            commands::proof::agent_stream_watch,
            commands::proof::agent_stream_input,
            commands::proof::agent_git_ship_proof,
            commands::live_preview::live_preview_start,
            commands::live_preview::live_preview_stop,
            commands::live_preview::live_preview_status,
            commands::live_preview::live_preview_pages,
            commands::agent_admin::agent_mcp_list,
            commands::agent_admin::agent_mcp_add,
            commands::agent_admin::agent_mcp_import_sources,
            commands::agent_admin::agent_mcp_import,
            commands::agent_admin::agent_mcp_remove,
            commands::agent_admin::agent_mcp_login,
            windows::focus_window_by_offset,
            windows::arrange_all,
            window_sessions::report_window_session,
            window_sessions::list_window_sessions,
            window_sessions::focus_window,
            session_notifications::show_session_notification,
            session_notifications::notification_permission,
            window_zoom::zoom_window,
            window_drag::begin_window_drag,
            settings::window_restore_target,
            tray::window_tray_intent,
            close_guard::close_guard_ack,
            close_guard::close_guard_answer,
            close_guard::quit_app,
            close_guard::running_agent_count,
            tray::set_update_available,
            tray::set_tray_background
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            session_notifications::mac::install(app.handle());
            // Windows-only: track per-window minimized state so restoring one
            // window can restore its siblings (macOS does this natively).
            #[cfg(target_os = "windows")]
            app.manage(MinimizeState::default());
            // Sweep orphaned sidecars from previous (crashed/force-quit) app
            // instances BEFORE spawning any new sidecars — they'd otherwise
            // accumulate forever across launches. Best-effort + logged.
            // Cross-platform: uses `ps` on Unix, PowerShell CIM on Windows.
            sweep_orphan_sidecars(None);
            // Installers the updater downloaded and never deleted (Windows).
            update_cleanup::spawn_updater_cleanup(app.package_info().name.clone());
            // macOS menu-bar / Windows notification-area presence. Built before
            // the windows so the status item is there even if window restore is
            // slow. Non-fatal: a tray failure must never stop the app launching.
            #[cfg(any(target_os = "macos", windows))]
            if let Err(e) = init_tray(&app.handle().clone()) {
                log::warn!("tray init failed: {e}");
            }
            // Spawn the ONE shared Node daemon before any window asks for a
            // session. Window session creation (in restore/setup) awaits its
            // `GG_APP_LISTENING` port via `await_daemon_port`.
            spawn_daemon(app.handle().clone(), false);
            // Restore the previous session's windows (each at its project +
            // session) when a workspace snapshot exists; otherwise build the
            // single default `main` window. Windows are built in code (not from
            // config) so macOS gets `hidden_title(true)` via the builder.
            restore_or_default_windows(&app.handle().clone())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                close_guard::on_close_requested(window, api);
            }
            tauri::WindowEvent::Destroyed => {
                let app = window.app_handle();
                app.state::<window_zoom::ZoomState>()
                    .0
                    .lock_or_recover()
                    .remove(window.label());
                // A target can remain pending when a webview closes before mount.
                let target = remove_restore_target(
                    &mut app.state::<RestoreTargets>().map.lock_or_recover(),
                    window.label(),
                );
                // A deliberate close (app NOT quitting) drops this window from the
                // workspace so it doesn't reopen next launch. During quit the
                // AppExiting flag is set, so the snapshot is preserved intact.
                let exiting = app.state::<AppExiting>().0.load(Ordering::SeqCst);
                if !exiting {
                    remove_window_from_workspace(app, window.label());
                    // Remembered (before its state goes) so ⌘⇧T can reopen it.
                    let daemon_window = window
                        .state::<Windows>()
                        .map
                        .lock_or_recover()
                        .get(window.label())
                        .cloned();
                    let reported = app
                        .state::<window_sessions::WindowSessions>()
                        .0
                        .lock_or_recover()
                        .get(window.label())
                        .cloned();
                    let entry = close_guard::closed_entry(
                        target,
                        daemon_window.as_ref(),
                        reported.as_ref(),
                    );
                    if let Some(entry) = entry {
                        app.state::<close_guard::ClosedWindows>().push(entry);
                    }
                }
                // Dispose only THIS window's session in the shared daemon so
                // other projects keep running. The daemon process itself is
                // never killed here (that happens only on app exit).
                let state: State<Windows> = window.state();
                let session_id = state
                    .map
                    .lock_or_recover()
                    .remove(window.label())
                    .and_then(|w| w.session_id);
                if let Some(id) = session_id {
                    if let Some(port) = *app.state::<Daemon>().port.lock_or_recover() {
                        let app2 = app.clone();
                        tauri::async_runtime::spawn(async move {
                            daemon_delete_session(&app2, port, &id).await;
                        });
                    }
                }
                // Update peers: the closed window is gone from the reading order
                // and from every sidebar's live status.
                broadcast_window_order(app);
                window_sessions::remove_window_session(app, window.label());
                // The last workspace window closed: transient windows (the
                // whatsnew) must not keep the app alive
                // on their own, so close them and let the normal quit run.
                if is_workspace_window(window.label())
                    && !app
                        .webview_windows()
                        .keys()
                        .any(|l| l != window.label() && is_workspace_window(l))
                {
                    if let Some(w) = app.get_webview_window("whatsnew") {
                        let _ = w.close();
                    }
                }
            }
            // Track which window holds keyboard focus and notify peers so each
            // can dim/brighten its position label + input border.
            tauri::WindowEvent::Focused(focused) if *focused => {
                let app = window.app_handle().clone();
                {
                    let state: State<FocusedWindow> = app.state();
                    *state.0.lock_or_recover() = Some(window.label().to_string());
                }
                broadcast_window_order(&app);
            }
            // Windows-only: a single taskbar click un-minimizes just the picked
            // window. Cascade the restore to its siblings so the whole workspace
            // reopens together, like macOS. Compiled out on macOS (falls to `_`).
            #[cfg(target_os = "windows")]
            tauri::WindowEvent::Resized(_) => {
                restore_sibling_windows(window);
            }
            // Debounced: native drag fires Moved per pixel. Only the last move's
            // deferred task fires (its captured Instant still matches), so peers
            // learn the new reading order ~150ms after the drag settles.
            tauri::WindowEvent::Moved(_) => {
                let app = window.app_handle().clone();
                let now = std::time::Instant::now();
                {
                    let state: State<MoveDebounce> = app.state();
                    *state.0.lock_or_recover() = Some(now);
                }
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
                    let fire = {
                        let state: State<MoveDebounce> = app.state();
                        let guard = state.0.lock_or_recover();
                        *guard == Some(now)
                    };
                    if fire {
                        broadcast_window_order(&app);
                    }
                });
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = event
            {
                close_guard::show_hidden_windows(app);
            }
            // macOS Cmd+Q ends the loop with `Exit` alone (no `ExitRequested`),
            // so the quit work runs on whichever arrives first.
            if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit)
                // Mark the quit BEFORE windows start tearing down, so the
                // Destroyed handlers preserve the snapshot, then write the final
                // snapshot (current geometry + each window's live cwd/session).
                && app.state::<AppExiting>().begin()
            {
                refresh_live_sessions(app);
                snapshot_workspace(app);
                // Terminate the daemon's process group once — reaps every
                // session's MCP/LSP children in one shot (no orphans).
                let child = app.state::<Daemon>().child.lock_or_recover().take();
                if let Some(child) = child {
                    terminate_child(child);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Guards the startup crash from the reqwest 0.13 bump: the shared client is
    /// built before anything else in `run()`, and without a rustls provider that
    /// build PANICS, so the packaged app died on launch with no error of its
    /// own. Asserting `build()` succeeds after `install_rustls_provider` catches
    /// a provider that stops covering the feature set reqwest is compiled with.
    ///
    /// It cannot see the CALL being dropped from `run()` — that ordering is only
    /// observable by launching the app, which is the Windows packaged smoke's job.
    #[test]
    fn shared_http_client_builds_after_provider_install() {
        install_rustls_provider();
        assert!(
            reqwest::Client::builder().build().is_ok(),
            "shared client must build once the rustls provider is installed",
        );
    }

    /// A loopback server that holds its connections open without ever
    /// answering: a wedged daemon. Dropping it ends the request.
    struct SilentDaemon {
        url: String,
        addr: std::net::SocketAddr,
        released: std::sync::Arc<std::sync::atomic::AtomicBool>,
        thread: Option<std::thread::JoinHandle<()>>,
    }

    impl SilentDaemon {
        fn start() -> Self {
            use std::sync::atomic::{AtomicBool, Ordering};
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind loopback");
            let addr = listener.local_addr().expect("address");
            let released = std::sync::Arc::new(AtomicBool::new(false));
            let flag = released.clone();
            let thread = std::thread::spawn(move || {
                if let Ok((conn, _)) = listener.accept() {
                    // Keep the connection open and unread until the test is done.
                    while !flag.load(Ordering::Acquire) {
                        std::thread::sleep(std::time::Duration::from_millis(2));
                    }
                    drop(conn);
                }
            });
            Self {
                url: format!("http://{addr}/state"),
                addr,
                released,
                thread: Some(thread),
            }
        }
    }

    impl Drop for SilentDaemon {
        fn drop(&mut self) {
            self.released
                .store(true, std::sync::atomic::Ordering::Release);
            // A connection of our own, so `accept` returns if no request came.
            let _ = std::net::TcpStream::connect(self.addr);
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }

    /// A proxy command whose handler never answers used to leave the webview
    /// awaiting for good (an endless spinner): nothing bounded the request.
    #[test]
    fn a_request_nobody_answers_fails_at_its_deadline() {
        install_rustls_provider();
        let daemon = SilentDaemon::start();
        let client = sidecar_http_client("token", Some(std::time::Duration::from_millis(300)));
        // `send` starts the deadline's timer itself, so it has to be called
        // inside the runtime, as every call site does.
        let outcome = tauri::async_runtime::block_on(async {
            tokio::time::timeout(
                std::time::Duration::from_secs(5),
                client.get(&daemon.url).send(),
            )
            .await
            .expect("the backstop ended the request")
        });
        let error = outcome.expect_err("a request nobody answers must fail");
        assert!(error.is_timeout(), "expected a timeout, got: {error}");
    }

    /// A call site's own deadline replaces the client's instead of racing it:
    /// the quit snapshot gives each window a fraction of a second, however long
    /// the backstop is.
    #[test]
    fn a_call_sites_own_deadline_wins_over_the_backstop() {
        install_rustls_provider();
        let daemon = SilentDaemon::start();
        let client = sidecar_http_client("token", Some(SIDECAR_REQUEST_TIMEOUT));
        let own = std::time::Duration::from_millis(300);
        let outcome = tauri::async_runtime::block_on(async {
            tokio::time::timeout(
                std::time::Duration::from_secs(5),
                client.get(&daemon.url).timeout(own).send(),
            )
            .await
            .expect("the request's own deadline ended it long before the backstop")
        });
        let error = outcome.expect_err("a request nobody answers must fail");
        assert!(error.is_timeout(), "expected a timeout, got: {error}");
    }

    /// A deadline on the stream client would cut the event stream off a few
    /// minutes into every session, which no unit test could afford to wait for.
    /// reqwest prints a client's total deadline in its debug output, so the
    /// pairing is checked the way `run` builds it.
    #[test]
    fn only_the_shared_client_carries_the_backstop() {
        install_rustls_provider();
        let (proxy, stream) = daemon_clients("token");
        let has_backstop =
            |client: &reqwest::Client| format!("{client:?}").contains("TotalTimeout");
        assert!(has_backstop(&proxy), "proxy requests are no longer bounded");
        assert!(
            !has_backstop(&stream.0),
            "the event stream would be cut off mid-stream"
        );
    }

    /// The event stream stays open for as long as the daemon keeps talking. A
    /// total deadline on its client would cut it off mid-stream instead.
    #[test]
    fn the_event_stream_client_carries_no_total_deadline() {
        install_rustls_provider();
        let daemon = SilentDaemon::start();
        let stream = sidecar_http_client("token", None);
        let url = daemon.url.clone();
        let still_waiting = tauri::async_runtime::block_on(async {
            tokio::time::timeout(
                std::time::Duration::from_millis(700),
                stream.get(&url).send(),
            )
            .await
            .is_err()
        });
        assert!(
            still_waiting,
            "the event stream would be cut off mid-stream"
        );
    }

    /// A loopback server that answers `200 {}` and hands back what each request
    /// put on the wire, as raw text.
    struct EchoDaemon {
        url: String,
        heads: std::sync::mpsc::Receiver<String>,
    }

    impl EchoDaemon {
        fn start(requests: usize) -> Self {
            use std::io::{Read, Write};
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind loopback");
            let url = format!("http://{}/state", listener.local_addr().expect("address"));
            let (heads, received) = std::sync::mpsc::channel();
            // Not joined: it ends once it has answered, or with the test process.
            std::thread::spawn(move || {
                for _ in 0..requests {
                    let Ok((mut conn, _)) = listener.accept() else {
                        break;
                    };
                    let _ = conn.set_read_timeout(Some(std::time::Duration::from_secs(10)));
                    let mut head = Vec::new();
                    let mut buf = [0u8; 1024];
                    loop {
                        match conn.read(&mut buf) {
                            Ok(0) | Err(_) => break,
                            Ok(n) => {
                                head.extend_from_slice(&buf[..n]);
                                if head.windows(4).any(|w| w == b"\r\n\r\n") {
                                    break;
                                }
                            }
                        }
                    }
                    let _ = conn.write_all(
                        b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\
                         content-length: 2\r\nconnection: close\r\n\r\n{}",
                    );
                    let _ = heads.send(String::from_utf8_lossy(&head).into_owned());
                }
            });
            Self {
                url,
                heads: received,
            }
        }
    }

    /// Every request to the daemon is authenticated by the client itself, so a
    /// call site cannot forget the launch token; the split into two clients
    /// must not lose it on either side.
    #[test]
    fn both_clients_send_the_launch_token() {
        install_rustls_provider();
        let daemon = EchoDaemon::start(2);
        let proxy = sidecar_http_client("token", Some(SIDECAR_REQUEST_TIMEOUT));
        let stream = sidecar_http_client("token", None);
        for client in [proxy, stream] {
            let response =
                tauri::async_runtime::block_on(async { client.get(&daemon.url).send().await })
                    .expect("the echo daemon answers");
            assert!(response.status().is_success());
            let head = daemon
                .heads
                .recv_timeout(std::time::Duration::from_secs(5))
                .expect("the request reached the daemon");
            assert!(
                head.lines()
                    .any(|line| line.eq_ignore_ascii_case("x-gg-token: token")),
                "the launch token is missing from:\n{head}"
            );
        }
    }
}

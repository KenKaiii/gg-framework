//! Bench-only remote control for `scripts/bench-resources.mjs`.
//!
//! Compiled only with the `bench-control` cargo feature, which no shipped
//! build turns on, and inert unless `GG_BENCH_CONTROL` names a directory
//! holding a `token` file. It listens on loopback, answers one JSON line per
//! connection, and lets the harness list windows (with their WebKit process
//! ids), run script in a window, show/hide/close windows and quit cleanly.

use crate::*;
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::time::Duration;
use tauri::Listener;

/// Counts timer and animation-frame callbacks by call site (GG_BENCH_TIMERS=1).
pub(crate) const INIT_SCRIPT: &str = include_str!("bench_init.js");

/// A WebKit data store of the bench's own, so its pages never read or write
/// the installed app's local storage.
pub(crate) const DATA_STORE: [u8; 16] = *b"gg-bench-store-1";

pub(crate) fn trace_timers() -> bool {
    std::env::var_os("GG_BENCH_TIMERS").is_some()
}

const REPLY_EVENT: &str = "gg-bench-reply";

#[derive(Default)]
struct Pending(Mutex<HashMap<String, mpsc::Sender<serde_json::Value>>>);

#[derive(serde::Deserialize)]
struct Request {
    token: String,
    op: String,
    label: Option<String>,
    js: Option<String>,
    #[serde(rename = "timeoutMs")]
    timeout_ms: Option<u64>,
}

pub(crate) fn start(app: &tauri::AppHandle) {
    let Some(dir) = std::env::var_os("GG_BENCH_CONTROL").map(PathBuf::from) else {
        return;
    };
    let Ok(token) = std::fs::read_to_string(dir.join("token")) else {
        log::warn!("bench control: no token file, not starting");
        return;
    };
    let token = token.trim().to_string();
    let Ok(listener) = TcpListener::bind("127.0.0.1:0") else {
        return;
    };
    let Ok(addr) = listener.local_addr() else {
        return;
    };
    app.manage(Pending::default());
    let replies = app.clone();
    app.listen_any(REPLY_EVENT, move |event| {
        let Ok(payload) = serde_json::from_str::<serde_json::Value>(event.payload()) else {
            return;
        };
        let Some(id) = payload.get("id").and_then(|v| v.as_str()) else {
            return;
        };
        let sender = replies.state::<Pending>().0.lock_or_recover().remove(id);
        if let Some(sender) = sender {
            let _ = sender.send(payload);
        }
    });
    let _ = std::fs::write(dir.join("control-port"), addr.port().to_string());
    log::info!("bench control listening on {addr}");
    let app = app.clone();
    std::thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let app = app.clone();
            let token = token.clone();
            std::thread::spawn(move || serve(&app, &token, conn));
        }
    });
}

fn serve(app: &tauri::AppHandle, token: &str, mut conn: TcpStream) {
    let mut line = String::new();
    let Ok(read_half) = conn.try_clone() else {
        return;
    };
    if BufReader::new(read_half).read_line(&mut line).is_err() {
        return;
    }
    let reply = match serde_json::from_str::<Request>(&line) {
        Ok(req) if req.token == token => match handle(app, req) {
            Ok(value) => serde_json::json!({ "ok": true, "value": value }),
            Err(error) => serde_json::json!({ "ok": false, "error": error }),
        },
        Ok(_) => serde_json::json!({ "ok": false, "error": "unauthorized" }),
        Err(error) => serde_json::json!({ "ok": false, "error": error.to_string() }),
    };
    let _ = writeln!(conn, "{reply}");
}

fn window(app: &tauri::AppHandle, label: Option<&str>) -> Result<WebviewWindow, String> {
    let label = label.ok_or("label is required")?;
    app.get_webview_window(label)
        .ok_or_else(|| format!("no window {label}"))
}

fn handle(app: &tauri::AppHandle, req: Request) -> Result<serde_json::Value, String> {
    let done = |r: tauri::Result<()>| {
        r.map(|_| serde_json::Value::Null)
            .map_err(|e| e.to_string())
    };
    match req.op.as_str() {
        "windows" => {
            let mut out = Vec::new();
            for (label, win) in app.webview_windows() {
                let pids = webkit_pids(&win);
                out.push(serde_json::json!({
                    "label": label,
                    "visible": win.is_visible().unwrap_or(false),
                    "focused": win.is_focused().unwrap_or(false),
                    "minimized": win.is_minimized().unwrap_or(false),
                    "webPid": pids.0,
                    "gpuPid": pids.1,
                    "netPid": pids.2,
                }));
            }
            Ok(serde_json::json!(out))
        }
        // Cheap enough to poll while a window is still loading.
        "visible" => Ok(serde_json::json!(app
            .webview_windows()
            .iter()
            .filter(|(_, win)| win.is_visible().unwrap_or(false))
            .map(|(label, _)| label.clone())
            .collect::<Vec<_>>())),
        "eval" => eval(app, &req),
        "show" => done(window(app, req.label.as_deref())?.show()),
        "hide" => done(window(app, req.label.as_deref())?.hide()),
        "minimize" => done(window(app, req.label.as_deref())?.minimize()),
        "unminimize" => done(window(app, req.label.as_deref())?.unminimize()),
        "focus" => done(window(app, req.label.as_deref())?.set_focus()),
        "close" => done(window(app, req.label.as_deref())?.close()),
        #[cfg(target_os = "macos")]
        "app_hide" => done(app.hide()),
        #[cfg(target_os = "macos")]
        "app_show" => done(app.show()),
        "quit" => {
            app.exit(0);
            Ok(serde_json::Value::Null)
        }
        other => Err(format!("unknown op {other}")),
    }
}

/// Run `js` (a function body; may await and return JSON) in a window.
fn eval(app: &tauri::AppHandle, req: &Request) -> Result<serde_json::Value, String> {
    let win = window(app, req.label.as_deref())?;
    let js = req.js.as_deref().ok_or("js is required")?;
    let id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = mpsc::channel();
    app.state::<Pending>()
        .0
        .lock_or_recover()
        .insert(id.clone(), tx);
    let script = format!(
        "(async () => {{ let out; try {{ out = {{ ok: true, value: await (async () => {{ {js}\n }})() }}; }} \
         catch (e) {{ out = {{ ok: false, error: String((e && e.stack) || e) }}; }} \
         window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {{ event: '{REPLY_EVENT}', payload: {{ id: '{id}', ...out }} }}); }})()"
    );
    let forget = || {
        app.state::<Pending>().0.lock_or_recover().remove(&id);
    };
    if let Err(error) = win.eval(script) {
        forget();
        return Err(error.to_string());
    }
    let timeout = Duration::from_millis(req.timeout_ms.unwrap_or(30_000));
    let Ok(reply) = rx.recv_timeout(timeout) else {
        forget();
        return Err("eval timed out".into());
    };
    if reply.get("ok").and_then(|v| v.as_bool()) == Some(true) {
        Ok(reply.get("value").cloned().unwrap_or_default())
    } else {
        Err(reply
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("eval failed")
            .to_string())
    }
}

/// The window's WebContent, GPU and Networking process ids (0 when unknown).
#[cfg(target_os = "macos")]
fn webkit_pids(win: &WebviewWindow) -> (i32, i32, i32) {
    use objc2::runtime::AnyObject;
    use objc2::{msg_send, sel};
    let (tx, rx) = mpsc::channel();
    let asked = win.with_webview(move |webview| {
        let wk = webview.inner().cast::<AnyObject>();
        // SAFETY: `wk` is this window's live WKWebView, used on the main
        // thread; each private selector is checked before it is sent.
        let pids = unsafe {
            let pid_of = |obj: *mut AnyObject, sel: objc2::runtime::Sel| -> i32 {
                if obj.is_null() {
                    return 0;
                }
                let responds: bool = msg_send![obj, respondsToSelector: sel];
                if !responds {
                    return 0;
                }
                objc2::runtime::MessageReceiver::send_message(obj, sel, ())
            };
            let config: *mut AnyObject = msg_send![wk, configuration];
            let store: *mut AnyObject = if config.is_null() {
                std::ptr::null_mut()
            } else {
                msg_send![config, websiteDataStore]
            };
            (
                pid_of(wk, sel!(_webProcessIdentifier)),
                pid_of(wk, sel!(_gpuProcessIdentifier)),
                pid_of(store, sel!(_networkProcessIdentifier)),
            )
        };
        let _ = tx.send(pids);
    });
    if asked.is_err() {
        return (0, 0, 0);
    }
    rx.recv_timeout(Duration::from_secs(5)).unwrap_or((0, 0, 0))
}

#[cfg(not(target_os = "macos"))]
fn webkit_pids(_win: &WebviewWindow) -> (i32, i32, i32) {
    (0, 0, 0)
}

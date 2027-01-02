//! Per-session agent proxy commands forwarded to the sidecar daemon.

use crate::*;

/// Proxy: current agent/session state.
#[tauri::command]
pub(crate) async fn agent_state(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/state", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: shared durable chat memories.
#[tauri::command]
pub(crate) async fn agent_memories(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/memories", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("failed to load memories")
            .to_string());
    }
    Ok(body)
}

/// Proxy: delete exactly one shared durable chat memory.
#[tauri::command]
pub(crate) async fn agent_delete_memory(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .delete(format!(
            "{}/memories/{}",
            sidecar_base(port),
            urlencoding(&id)
        ))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("failed to delete memory")
            .to_string());
    }
    Ok(body)
}

/// Proxy: shared chat behavior instructions (Jiwa).
#[tauri::command]
pub(crate) async fn agent_jiwa(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/jiwa", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("failed to load Jiwa")
            .to_string());
    }
    Ok(body)
}

/// Proxy: delete exactly one shared Jiwa instruction.
#[tauri::command]
pub(crate) async fn agent_delete_jiwa(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .delete(format!("{}/jiwa/{}", sidecar_base(port), urlencoding(&id)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("failed to delete Jiwa entry")
            .to_string());
    }
    Ok(body)
}

/// Proxy: sessions still working after their window switched away
/// (`GET /sessions/background`). Daemon-level, so no session header.
#[tauri::command]
pub(crate) async fn agent_background_sessions(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let res = client
        .get(format!("{}/sessions/background", sidecar_base(port)))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the app-wide "keep computer awake while the agent works" setting.
/// Daemon-level (one OS assertion for every window), so no session header.
#[tauri::command]
pub(crate) async fn agent_keep_awake_get(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let res = client
        .get(format!("{}/keep-awake", sidecar_base(port)))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: turn keep-awake on/off; applies live to in-flight runs.
#[tauri::command]
pub(crate) async fn agent_keep_awake_set(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let res = client
        .post(format!("{}/keep-awake", sidecar_base(port)))
        .json(&serde_json::json!({ "enabled": enabled }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: retitle a listed session (open in a window or not). Daemon-level:
/// the sidecar checks the path is a session file under `~/.gg`.
#[tauri::command]
pub(crate) async fn agent_session_rename(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
    title: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let res = client
        .post(format!("{}/sessions/rename", sidecar_base(port)))
        .json(&serde_json::json!({ "path": path, "title": title }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: move a listed session's conversation to `~/.gg/trash`. The sidecar
/// refuses one that is open in a window.
#[tauri::command]
pub(crate) async fn agent_session_trash(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let res = client
        .post(format!("{}/sessions/trash", sidecar_base(port)))
        .json(&serde_json::json!({ "path": path }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the active provider's subscription quota snapshot. Account-wide, so
/// no per-window session header is needed.
#[tauri::command]
pub(crate) async fn agent_usage(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    provider: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    if provider != "anthropic" && provider != "openai" && provider != "moonshot" {
        return Err("unsupported usage provider".into());
    }
    let res = client
        .get(format!(
            "{}/usage?provider={}",
            sidecar_base(port),
            provider
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("usage request failed")
            .to_string());
    }
    Ok(body)
}

/// Proxy: submit a prompt (optionally with attachments). The reply streams back
/// via the `agent-event` event. `attachments` is passed through opaquely.
#[tauri::command]
pub(crate) async fn agent_prompt(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    text: String,
    attachments: Option<serde_json::Value>,
    meta: Option<serde_json::Value>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/prompt", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({
            "text": text,
            "attachments": attachments.unwrap_or(serde_json::Value::Array(vec![])),
            "meta": meta.unwrap_or(serde_json::Value::Null),
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = if status.is_success() {
        None
    } else {
        res.json::<serde_json::Value>().await.ok()
    };
    prompt_result(status, body.as_ref())
}

/// A refused prompt (too large, empty, run still stopping) must reach the
/// webview as an error so it restores the draft instead of looking sent.
pub(crate) fn prompt_result(
    status: reqwest::StatusCode,
    body: Option<&serde_json::Value>,
) -> Result<(), String> {
    if status.is_success() {
        Ok(())
    } else {
        Err(sidecar_error_message(status, body))
    }
}

#[tauri::command]
pub(crate) async fn agent_next_steps(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/next-steps", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&request)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

pub(crate) async fn sidecar_get_json(
    webview: &WebviewWindow,
    client: &reqwest::Client,
    path: &str,
) -> Result<serde_json::Value, String> {
    let port = port_for(webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}{}", sidecar_base(port), path))
        .header("x-gg-session", &gg_sid)
        // Local reads (history, export) can only be slow on this machine, so
        // they are bounded far tighter than the client's default backstop.
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Decode a sidecar response: the JSON body on 2xx, otherwise an error taken
/// from the body's `message`, then `error`, then the HTTP status reason. A
/// non-JSON error body falls back to the status reason.
pub(crate) async fn sidecar_json(res: reqwest::Response) -> Result<serde_json::Value, String> {
    let status = res.status();
    if status.is_success() {
        return res
            .json::<serde_json::Value>()
            .await
            .map_err(|e| e.to_string());
    }
    let body = res.json::<serde_json::Value>().await.ok();
    Err(sidecar_error_message(status, body.as_ref()))
}

/// Pick the user-facing error for a non-2xx sidecar response.
pub(crate) fn sidecar_error_message(
    status: reqwest::StatusCode,
    body: Option<&serde_json::Value>,
) -> String {
    body.and_then(|b| b.get("message").or_else(|| b.get("error")))
        .and_then(|value| value.as_str())
        .unwrap_or_else(|| {
            status
                .canonical_reason()
                .unwrap_or("sidecar request failed")
        })
        .to_string()
}

fn legacy_history_route(before: Option<u64>, error: &str) -> bool {
    before.is_none() && error == "not found"
}

/// Proxy: a page of complete turns before the cursor, or the newest page on open.
#[tauri::command]
pub(crate) async fn agent_history(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    limit: u32,
    before: Option<u64>,
) -> Result<serde_json::Value, String> {
    let mut path = format!("/history?limit={limit}");
    if let Some(before) = before {
        path.push_str(&format!("&before={before}"));
    }
    match sidecar_get_json(&webview, &client, &path).await {
        Err(error) if legacy_history_route(before, &error) => {
            sidecar_get_json(&webview, &client, "/history").await
        }
        result => result,
    }
}

/// Proxy: a session's transcript before this window has opened it (a hovered or
/// just-clicked sidebar row), from the daemon's open session or else its file.
#[tauri::command]
pub(crate) async fn agent_history_preview(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
    cwd: String,
    limit: u32,
) -> Result<serde_json::Value, String> {
    // The daemon alone serves it, so a launching window can show its chat
    // before its own session has started.
    let port = await_daemon_port(webview.app_handle()).await?;
    let url = format!(
        "{}/history-preview?path={}&cwd={}&limit={limit}",
        sidecar_base(port),
        super::agent_admin::urlencoding(&path),
        super::agent_admin::urlencoding(&cwd)
    );
    let res = client
        .get(url)
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: export this window's session as Markdown.
///
/// Called twice per export, deliberately. With `path: None` it returns only the
/// suggested filename, so the webview can open the native save dialog without
/// ever carrying the transcript. With `path: Some(_)` it fetches the markdown
/// and writes it to disk here — a large transcript never crosses the IPC bridge.
#[tauri::command]
pub(crate) async fn agent_export_transcript(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: Option<String>,
) -> Result<serde_json::Value, String> {
    let Some(path) = path else {
        return sidecar_get_json(&webview, &client, "/export?name=1").await;
    };
    let body = sidecar_get_json(&webview, &client, "/export").await?;
    let markdown = body
        .get("markdown")
        .and_then(|v| v.as_str())
        .ok_or("sidecar returned no transcript")?;
    std::fs::write(&path, markdown).map_err(|e| format!("could not save transcript: {e}"))?;
    Ok(serde_json::json!({ "path": path, "bytes": markdown.len() }))
}

/// Proxy: start a fresh session (clears history) for this window's project.
#[tauri::command]
pub(crate) async fn agent_new_session(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/new-session", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    // Remember the new conversation, so a daemon respawn reopens it rather
    // than the one this window started with.
    let body = sidecar_json(res).await?;
    if let Some(path) = json_session_path(&body) {
        let windows: State<Windows> = webview.state();
        let mut map = windows.map.lock_or_recover();
        if let Some(entry) = map.get_mut(webview.label()) {
            if entry.session_id.as_deref() == Some(gg_sid.as_str()) {
                entry.session_path = Some(path);
            }
        }
    }
    Ok(())
}

/// Proxy: begin an OAuth login. Progress streams back via `agent-event`
/// (`auth_url`, `auth_status`, `auth_need_code`, `auth_done`, `auth_error`).
/// `account: "new"` registers another ChatGPT account or workspace.
#[tauri::command]
pub(crate) async fn agent_auth_oauth_start(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    provider: String,
    account: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let mut body = serde_json::json!({ "provider": provider });
    if let Some(account) = account {
        body["account"] = serde_json::Value::String(account);
    }
    let res = client
        .post(format!("{}/auth/oauth/start", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: submit a pasted OAuth code to an in-flight login.
#[tauri::command]
pub(crate) async fn agent_auth_oauth_code(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    code: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/auth/oauth/code", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "code": code }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: answer an MCP server's mid-tool-call request for user input.
///
/// `action` is `accept` | `decline` | `cancel`; `content` carries the filled
/// form and is only meaningful for `accept`.
#[tauri::command]
pub(crate) async fn agent_mcp_elicit(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
    action: String,
    content: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!(
            "{}/mcp/elicit/{}",
            sidecar_base(port),
            urlencoding(&id)
        ))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "action": action, "content": content }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: answer an `ask_user` question band.
///
/// `action` is `answer` | `cancel`; `answers` maps each question id to the
/// picked value (or values, for a multi-select). The turn is blocked on this,
/// so the webview must call it on every dismissal path too.
#[tauri::command]
pub(crate) async fn agent_ask_user(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
    action: String,
    answers: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/ask/{}", sidecar_base(port), urlencoding(&id)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "action": action, "answers": answers }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: cancel one pending queued message by id. Returns
/// `{ cancelled, queued }`. `cancelled: false` means it already drained into
/// the run between render and click, which is a normal race, not an error.
#[tauri::command]
pub(crate) async fn agent_cancel_queued(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/queued/cancel", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: switch a queued message between steering this turn (`steer`) and
/// waiting for the next one (`next`). Returns `{ changed, queued }`.
#[tauri::command]
pub(crate) async fn agent_queued_mode(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
    mode: String,
    edit: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let mut body = serde_json::json!({ "id": id, "mode": mode });
    if let Some(edit) = edit {
        body["edit"] = edit;
    }
    let res = client
        .post(format!("{}/queued/mode", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: stop the run and send this queued message as a fresh turn.
/// Returns `{ sent }`.
#[tauri::command]
pub(crate) async fn agent_queued_send_now(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/queued/send-now", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: stop a background task by id. Returns `{ message }`.
#[tauri::command]
pub(crate) async fn agent_kill_task(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/kill", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: import a Claude Code / Codex / Cursor transcript into a resumable
/// GG Coder session. Returns the importer's typed result (`{ ok, ... }`),
/// including the failure case, so the webview can show the reason verbatim.
#[tauri::command]
pub(crate) async fn agent_import_transcript(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
    cwd: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/import-transcript", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "path": path, "cwd": cwd }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: app-wide radio state — `{ stations, current, volume }`.
/// All windows share the daemon's single player, preventing duplicate audio.
#[tauri::command]
pub(crate) async fn agent_radio_state(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/radio", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: play a station by id, or stop with `station = "off"`. Returns
/// `{ current }` on success, an error message (e.g. no player installed) on 4xx.
#[tauri::command]
pub(crate) async fn agent_radio_set(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    station: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/radio", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "station": station }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("radio request failed")
            .to_string();
        return Err(msg);
    }
    Ok(body)
}

/// Proxy: set app-wide radio volume from 0 to 100.
#[tauri::command]
pub(crate) async fn agent_radio_volume(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    volume: f64,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/radio/volume", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "volume": volume }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("radio volume request failed")
            .to_string());
    }
    Ok(body)
}

/// Proxy: list this project's task list (the ~/.gg-tasks store for its cwd).
#[tauri::command]
pub(crate) async fn agent_tasks(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/tasks", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the Git panel's data. Open issues and PRs on the project's GitHub
/// repo (null when `gh` can't answer), and the changed files with line counts.
#[tauri::command]
pub(crate) async fn agent_git_overview(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/git/overview", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_git_investigate(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    repo: String,
    number: i32,
    confirm_extra_usage: bool,
) -> Result<serde_json::Value, String> {
    if number < 1
        || repo.len() > 140
        || repo.split('/').count() != 2
        || repo.split('/').any(|s| matches!(s, "" | "." | ".."))
        || !repo
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
    {
        return Err("Invalid GitHub issue".into());
    }
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/investigate", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({
            "repo": repo, "number": number, "confirmExtraUsage": confirm_extra_usage
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_git_github_page(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    kind: String,
    after: String,
) -> Result<serde_json::Value, String> {
    let path = format!(
        "/git/github-page?kind={}&after={}",
        urlencoding(&kind),
        urlencoding(&after)
    );
    sidecar_get_json(&webview, &client, &path).await
}

/// Proxy: the Git panel's branch picker list (local branches, the current one,
/// and whether other windows share this checkout).
#[tauri::command]
pub(crate) async fn agent_git_branches(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/git/branches", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: put this window on a branch. Switches in place, or (when other
/// windows share the checkout) answers with the worktree this window should
/// re-open in; the webview then re-points itself there.
#[tauri::command]
pub(crate) async fn agent_git_switch_branch(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    branch: String,
    create: bool,
    placement: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/branch", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "branch": branch, "create": create, "placement": placement }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: what the Git panel's ship button would do now (commit, push, PR, pull).
#[tauri::command]
pub(crate) async fn agent_git_ship_state(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/git/ship", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: a PR card's live title and state (`GET /pr-status`). The sidecar
/// only hands GitHub PR links to `gh`.
#[tauri::command]
pub(crate) async fn agent_pr_status(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    url: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/pr-status", sidecar_base(port)))
        .query(&[("url", url.as_str())])
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_git_undo(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    run_id: String,
    confirmation: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/undo", sidecar_base(port)))
        .header("x-gg-session", sid)
        .json(&serde_json::json!({"runId":run_id,"confirmation":confirmation}))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: an AI commit message for the working tree's changes (a plain
/// fallback when the model can't write one).
#[tauri::command]
pub(crate) async fn agent_git_review(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    scope: String,
    run_id: Option<String>,
    paths: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/review", sidecar_base(port)))
        .header("x-gg-session", sid)
        .json(&serde_json::json!({"scope":scope,"paths":paths,"runId":run_id}))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_git_merge_impact(
    webview: WebviewWindow,
    selection: serde_json::Value,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/merge-impact", sidecar_base(port)))
        .header("x-gg-session", sid)
        .json(&serde_json::json!({"selection": selection}))
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_git_ship_message(
    webview: WebviewWindow,
    selection: serde_json::Value,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/ship/message", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({"selection":selection}))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: run the ship action the user confirmed. Git's own output comes back
/// in the body (`ok: false`) so the modal can show it.
#[tauri::command]
pub(crate) async fn agent_git_ship(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    kind: String,
    message: String,
    new_branch: bool,
    expected: serde_json::Value,
    selection: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/git/ship", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({
            "kind": kind, "message": message, "newBranch": new_branch,
            "expected": expected, "selection": selection
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the window's Feature map (`GET /feature-map`): the project's features, each with
/// what's wrong and the requests that fix it.
#[tauri::command]
pub(crate) async fn agent_feature_map(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/feature-map", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: note that one of the Feature map's actions was sent to the agent.
#[tauri::command]
pub(crate) async fn agent_feature_map_act(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    feature_id: String,
    action_id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/feature-map/act", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "featureId": feature_id, "actionId": action_id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// The sidecar route for a Fix all control (`pause`, `resume`, `stop`); None for anything else.
pub(crate) fn fix_all_control_path(action: &str) -> Option<&'static str> {
    match action {
        "pause" => Some("/feature-map/fix-all/pause"),
        "resume" => Some("/feature-map/fix-all/resume"),
        "stop" => Some("/feature-map/fix-all/stop"),
        _ => None,
    }
}

/// The body a Fix all control sends: only resume carries `confirmRestructure`.
pub(crate) fn fix_all_control_body(
    action: &str,
    confirm_restructure: Option<bool>,
) -> serde_json::Value {
    match (action, confirm_restructure) {
        ("resume", Some(confirm)) => serde_json::json!({ "confirmRestructure": confirm }),
        _ => serde_json::json!({}),
    }
}

async fn sidecar_post_fix_all(
    webview: &WebviewWindow,
    client: &reqwest::Client,
    path: &str,
    body: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let port = port_for(webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}{}", sidecar_base(port), path))
        .header("x-gg-session", &gg_sid)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the Feature map's Fix all run (`GET /feature-map/fix-all`), or what one would do.
#[tauri::command]
pub(crate) async fn agent_fix_all_state(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    sidecar_get_json(&webview, &client, "/feature-map/fix-all").await
}

/// Proxy: start Fix all. A refused start comes back as Err with the reason.
#[tauri::command]
pub(crate) async fn agent_fix_all_start(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    sidecar_post_fix_all(
        &webview,
        &client,
        "/feature-map/fix-all/start",
        serde_json::json!({}),
    )
    .await
}

/// Proxy: pause, resume (optionally past the restructure pause) or stop the Fix all run.
#[tauri::command]
pub(crate) async fn agent_fix_all_control(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    action: String,
    confirm_restructure: Option<bool>,
) -> Result<serde_json::Value, String> {
    let path = fix_all_control_path(&action).ok_or("unknown Fix all action")?;
    let body = fix_all_control_body(&action, confirm_restructure);
    sidecar_post_fix_all(&webview, &client, path, body).await
}

/// Proxy: the project health checklist (`.gg-checklist.json` joined with the
/// built-in items and their current status). A corrupt record surfaces as Err.
#[tauri::command]
pub(crate) async fn agent_checklist(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/checklist", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("checklist request failed")
            .to_string());
    }
    Ok(body)
}

/// Proxy: run one task (`id`) or run-all (`all = true`, starting from the next
/// pending task). Progress streams back via `agent-event` (session_reset,
/// task_start, run_start/run_end, tasks_list, tasks_run_done).
#[tauri::command]
pub(crate) async fn agent_run_tasks(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: Option<String>,
    all: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/tasks/run", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id, "all": all }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: delete a task by id. Returns the remaining `{ tasks }`.
#[tauri::command]
pub(crate) async fn agent_delete_task(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/tasks/delete", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: switch project knowledge off (or back on) for this window's project.
/// Per user; the `.gg/knowledge/` files stay.
#[tauri::command]
pub(crate) async fn agent_set_knowledge_off(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    off: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/knowledge/switch", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "off": off }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: accept the pending plan — bakes its `## Steps` into the system prompt
/// so the agent emits `[DONE:n]` progress markers while implementing — then,
/// with `implement` (`{ text, meta }`), send the "implement it now" prompt to
/// the SAME session. Both go to the session the window had when Accept was
/// clicked: a separate prompt call after a tab switch reached the new one.
#[tauri::command]
pub(crate) async fn agent_accept_plan(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    plan_path: Option<String>,
    implement: Option<serde_json::Value>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/plan/accept", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "planPath": plan_path }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    // A refused accept (409 while a run is still finishing, 500 when the plan
    // can't be activated) must reach the webview; swallowing it made the app
    // send "implement it now" into the planning session as if it had worked.
    let status = res.status();
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(accept_plan_error(status, &body));
    }
    let Some(implement) = implement else {
        return Ok(());
    };
    let res = client
        .post(format!("{}/prompt", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({
            "text": implement.get("text").cloned().unwrap_or(serde_json::Value::Null),
            "attachments": [],
            "meta": implement.get("meta").cloned().unwrap_or(serde_json::Value::Null),
        }))
        .send()
        .await
        .map_err(|e| implement_error(&e.to_string()))?;
    let status = res.status();
    let body = if status.is_success() {
        None
    } else {
        res.json::<serde_json::Value>().await.ok()
    };
    prompt_result(status, body.as_ref()).map_err(|e| implement_error(&e))
}

/// The plan was accepted but its "implement it now" prompt didn't go through.
pub(crate) fn implement_error(reason: &str) -> String {
    format!("The plan was accepted, but GG couldn't start building it: {reason}")
}

/// Human-readable failure for a refused `/plan/accept`: the sidecar's
/// `{ "error": "..." }` message when present, else the HTTP status.
pub(crate) fn accept_plan_error(status: reqwest::StatusCode, body: &str) -> String {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|value| {
            value
                .get("error")
                .and_then(|e| e.as_str())
                .map(str::to_owned)
        })
        .filter(|message| !message.trim().is_empty())
        .unwrap_or_else(|| format!("plan accept failed (HTTP {})", status.as_u16()))
}

pub(crate) fn parse_cancel_response(
    status: reqwest::StatusCode,
    body: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if status.is_success() {
        return Ok(body);
    }
    // Preserve the typed sidecar payload (cancel_failed, reason, runState) so
    // the webview can recover honestly instead of seeing only an HTTP code.
    Err(body.to_string())
}

/// Proxy: cancel the in-flight run and reject non-2xx acknowledgements.
#[tauri::command]
pub(crate) async fn agent_cancel(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    source: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let response = client
        .post(format!("{}/cancel", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "source": source }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    let body = response
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    parse_cancel_response(status, body)
}

/// Proxy: ask Ken Kai (the read-only mentor agent). Reply streams back via the
/// `agent-event` event with `ken_`-prefixed types. Lazily boots Ken's session.
#[tauri::command]
pub(crate) async fn agent_ken_prompt(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    text: String,
    source: Option<serde_json::Value>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/ken/prompt", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "text": text, "source":source }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await?;
    Ok(())
}

/// Proxy: cancel Ken's in-flight run (leaves GG Coder's run untouched).
#[tauri::command]
pub(crate) async fn agent_ken_cancel(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    client
        .post(format!("{}/ken/cancel", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Proxy: toggle autopilot (auto-review) for THIS window's project. Persisted
/// server-side in ~/.gg/gg-app.json keyed by cwd; returns `{ autopilot }`.
#[tauri::command]
pub(crate) async fn agent_autopilot_set(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/autopilot", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "enabled": enabled }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: turn TLDR mode on or off. It is app-wide: the sidecar saves it and
/// applies it to every Code window.
#[tauri::command]
pub(crate) async fn agent_tldr_set(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/tldr", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "enabled": enabled }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: run a command the user typed as `!cmd` in this window's project.
/// `confirmed` is true only after the user approved this exact command; the
/// sidecar refuses unconfirmed runs unless the project is trusted.
#[tauri::command]
pub(crate) async fn agent_shell_run(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
    command: String,
    confirmed: bool,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/shell/run", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id, "command": command, "confirmed": confirmed }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: "Add folder" from the More panel. Returns `{ root, additionalRoots }`;
/// a folder that can't be added comes back as the sidecar's error message.
#[tauri::command]
pub(crate) async fn agent_add_dir(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/workspace/add-dir", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "path": path }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: "Remove folder" from the More panel. Returns `{ root, additionalRoots }`.
#[tauri::command]
pub(crate) async fn agent_remove_dir(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/workspace/remove-dir", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "path": path }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: stop a running `!cmd` and everything it started.
#[tauri::command]
pub(crate) async fn agent_shell_cancel(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/shell/cancel", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "id": id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: the `!` picker's commands for this project (history first, most used).
#[tauri::command]
pub(crate) async fn agent_shell_suggestions(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/shell/suggestions", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: read (`trusted: None`) or set whether this project runs the user's
/// `!` commands without asking. Returns `{ trusted }`.
#[tauri::command]
pub(crate) async fn agent_shell_trust(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    trusted: Option<bool>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let url = format!("{}/shell/trust", sidecar_base(port));
    let req = match trusted {
        Some(value) => client
            .post(url)
            .json(&serde_json::json!({ "trusted": value })),
        None => client.get(url),
    };
    let res = req
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: list workflow (prompt-template) slash commands.
#[tauri::command]
pub(crate) async fn agent_commands(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/commands", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[tauri::command]
pub(crate) async fn agent_conversation_references(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    source: Option<String>,
    turn: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = format!(
        "/conversation-references?source={}&turn={}",
        urlencoding(&source.unwrap_or_default()),
        urlencoding(&turn.unwrap_or_default())
    );
    sidecar_get_json(&webview, &client, &path).await
}

/// Proxy: list the skills the message box's `$` picker offers.
#[tauri::command]
pub(crate) async fn agent_skills(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/skills", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: list models available to the logged-in providers.
#[tauri::command]
pub(crate) async fn agent_models(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!("{}/models", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: switch the active model. Returns the new provider/model + thinking state.
/// `confirm_paid` carries the user's explicit "yes, spend real money" for a
/// model that bills usage credits; the sidecar refuses such a switch without it.
#[tauri::command]
pub(crate) async fn agent_switch_model(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    model: String,
    confirm_paid: Option<bool>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/model", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({
            "model": model,
            "confirmPaid": confirm_paid.unwrap_or(false),
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: pin Ken (mentor + autopilot) to a model, or clear the pin so he
/// follows GG Coder's model again. `model: None` clears. Returns
/// `{ kenProvider, kenModel, kenModelOverride }`.
#[tauri::command]
pub(crate) async fn agent_switch_ken_model(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    model: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/ken/model", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "model": model }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

/// Proxy: rewrite a draft prompt into a tighter, terminology-correct version
/// using the active model. Returns `{ enhanced, segments }`.
#[tauri::command]
pub(crate) async fn agent_enhance_prompt(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    text: String,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/enhance", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "text": text }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body
            .get("error")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("Couldn't enhance the prompt. Your original draft has been kept.")
            .to_owned());
    }
    Ok(body)
}

/// Proxy: best-effort Anthropic prompt-cache prewarm (fire-and-forget; 202).
#[tauri::command]
pub(crate) async fn agent_prewarm(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<(), String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    client
        .post(format!("{}/prewarm", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Proxy: set the reasoning level directly. `level: None` turns thinking off.
/// The sidecar refuses a level the current model doesn't support (400).
#[tauri::command]
pub(crate) async fn agent_set_thinking(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    level: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/thinking", sidecar_base(port)))
        .header("x-gg-session", &gg_sid)
        .json(&serde_json::json!({ "level": level }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    sidecar_json(res).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fix_all_controls_map_to_their_routes_only() {
        assert_eq!(
            fix_all_control_path("pause"),
            Some("/feature-map/fix-all/pause")
        );
        assert_eq!(
            fix_all_control_path("resume"),
            Some("/feature-map/fix-all/resume")
        );
        assert_eq!(
            fix_all_control_path("stop"),
            Some("/feature-map/fix-all/stop")
        );
        assert_eq!(fix_all_control_path("start"), None);
        assert_eq!(fix_all_control_path("../cancel"), None);
        assert_eq!(
            fix_all_control_body("resume", Some(true)),
            serde_json::json!({ "confirmRestructure": true })
        );
        assert_eq!(
            fix_all_control_body("pause", Some(true)),
            serde_json::json!({})
        );
        assert_eq!(fix_all_control_body("resume", None), serde_json::json!({}));
    }

    #[test]
    fn prompt_result_rejects_refused_prompts() {
        assert_eq!(prompt_result(reqwest::StatusCode::ACCEPTED, None), Ok(()));
        let too_large = serde_json::json!({ "error": "request body too large" });
        assert_eq!(
            prompt_result(reqwest::StatusCode::PAYLOAD_TOO_LARGE, Some(&too_large)),
            Err("request body too large".to_string())
        );
        let stopping = serde_json::json!({
            "error": "run_cancelling",
            "message": "The last run is still stopping.",
        });
        assert_eq!(
            prompt_result(reqwest::StatusCode::CONFLICT, Some(&stopping)),
            Err("The last run is still stopping.".to_string())
        );
    }

    #[test]
    fn cancel_response_accepts_acknowledged_success() {
        let body = serde_json::json!({ "cancelled": true, "runState": "idle" });
        assert_eq!(
            parse_cancel_response(reqwest::StatusCode::OK, body.clone()).unwrap(),
            body
        );
    }

    #[test]
    fn cancel_response_rejects_typed_non_success_body() {
        let body = serde_json::json!({
            "error": "cancel_failed",
            "reason": "timeout",
            "runState": "running"
        });
        let error = parse_cancel_response(reqwest::StatusCode::GATEWAY_TIMEOUT, body).unwrap_err();
        assert!(error.contains("cancel_failed"));
        assert!(error.contains("runState"));
        assert!(error.contains("running"));
    }

    #[test]
    fn implement_error_says_the_plan_was_accepted() {
        assert_eq!(
            implement_error("run_cancelling"),
            "The plan was accepted, but GG couldn't start building it: run_cancelling"
        );
    }

    #[test]
    fn accept_plan_error_surfaces_sidecar_message_or_status() {
        let body = r#"{"error":"cannot accept a plan while the agent is running"}"#;
        assert_eq!(
            accept_plan_error(reqwest::StatusCode::CONFLICT, body),
            "cannot accept a plan while the agent is running"
        );
        assert_eq!(
            accept_plan_error(reqwest::StatusCode::INTERNAL_SERVER_ERROR, "<html>"),
            "plan accept failed (HTTP 500)"
        );
    }

    #[test]
    fn only_retry_the_first_page_when_the_history_route_is_unknown() {
        assert!(legacy_history_route(None, "not found"));
        assert!(!legacy_history_route(Some(12), "not found"));
        assert!(!legacy_history_route(None, "unknown session"));
        assert!(!legacy_history_route(None, "invalid history page"));
    }

    #[test]
    fn sidecar_error_prefers_message_then_error_then_status() {
        let both = serde_json::json!({ "message": "m", "error": "e" });
        assert_eq!(
            sidecar_error_message(reqwest::StatusCode::CONFLICT, Some(&both)),
            "m"
        );
        let err = serde_json::json!({ "error": "a login is already in progress" });
        assert_eq!(
            sidecar_error_message(reqwest::StatusCode::CONFLICT, Some(&err)),
            "a login is already in progress"
        );
        let other = serde_json::json!({ "ok": false });
        assert_eq!(
            sidecar_error_message(reqwest::StatusCode::BAD_REQUEST, Some(&other)),
            "Bad Request"
        );
        assert_eq!(
            sidecar_error_message(reqwest::StatusCode::INTERNAL_SERVER_ERROR, None),
            "Internal Server Error"
        );
    }
}

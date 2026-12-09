//! Proofs and the live agent view: the window's Proof list, one Proof, its
//! media bytes (the webview can't fetch the sidecar, so videos come through
//! here as raw bytes), and the agent stream's watch and Take over input.

use super::agent::{sidecar_get_json, sidecar_json};
use super::agent_admin::urlencoding;
use crate::*;

/// Proxy: this window's project Proofs, newest first. Returns `{ proofs }`.
#[tauri::command]
pub(crate) async fn agent_proofs(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    sidecar_get_json(&webview, &client, "/proofs").await
}

/// Proxy: one Proof by id. Returns `{ proof }`.
#[tauri::command]
pub(crate) async fn agent_proof(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    id: String,
) -> Result<serde_json::Value, String> {
    sidecar_get_json(
        &webview,
        &client,
        &format!("/proofs/get?id={}", urlencoding(&id)),
    )
    .await
}

/// Proxy: a screenshot, recording or poster under the project's `.gg/proof`,
/// `.gg/browser` or `.gg/device`, as raw bytes (the sidecar checks the path).
#[tauri::command]
pub(crate) async fn agent_proof_media(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let gg_sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .get(format!(
            "{}/proofs/media?path={}",
            sidecar_base(port),
            urlencoding(&path)
        ))
        .header("x-gg-session", &gg_sid)
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("media unavailable ({})", res.status().as_u16()));
    }
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

/// Proxy: what the agent stream shows. Returns `{ source, owner, watching }`.
#[tauri::command]
pub(crate) async fn agent_stream_status(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
) -> Result<serde_json::Value, String> {
    sidecar_get_json(&webview, &client, "/agent-stream").await
}

async fn post_stream(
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

/// Proxy: start or stop live frames (`agent_stream` events) for this window.
#[tauri::command]
pub(crate) async fn agent_stream_watch(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    on: bool,
) -> Result<serde_json::Value, String> {
    post_stream(
        &webview,
        &client,
        "/agent-stream/watch",
        serde_json::json!({ "on": on }),
    )
    .await
}

/// Proxy: Take over / Give back, or the user's mouse and key input while in control.
#[tauri::command]
pub(crate) async fn agent_stream_input(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    input: serde_json::Value,
) -> Result<serde_json::Value, String> {
    post_stream(&webview, &client, "/agent-stream/input", input).await
}

/// Proxy: whether this project's new pull requests get its latest Proof.
#[tauri::command]
pub(crate) async fn agent_git_ship_proof(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    post_stream(
        &webview,
        &client,
        "/git/ship/proof",
        serde_json::json!({ "enabled": enabled }),
    )
    .await
}

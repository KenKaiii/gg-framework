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

#[tauri::command]
pub(crate) async fn agent_share_review(
    webview: WebviewWindow,
    client: State<'_, reqwest::Client>,
    request: serde_json::Value,
    save: bool,
) -> Result<serde_json::Value, String> {
    use std::io::Write;
    use tauri_plugin_dialog::DialogExt;
    let port = port_for(&webview).ok_or("daemon not ready")?;
    let sid = session_for(&webview).ok_or("session not ready")?;
    let res = client
        .post(format!("{}/proofs/share", sidecar_base(port)))
        .header("x-gg-session", &sid)
        .json(&request)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let mut data = sidecar_json(res).await?;
    if let Some(parts) = data.get_mut("parts") {
        let parts = parts.take();
        let html = parts
            .as_array()
            .ok_or("Invalid review")?
            .iter()
            .map(|s| s.as_str().ok_or("Invalid review"))
            .collect::<Result<String, _>>()?;
        data["html"] = serde_json::Value::String(html);
    }
    if !save {
        return Ok(data);
    }
    let html = data["html"].as_str().ok_or("Review unavailable")?;
    if !request["digest"].is_string()
        || data["digest"] != request["digest"]
        || session_for(&webview).as_ref() != Some(&sid)
    {
        return Err("Review changed".into());
    }
    let dialog = webview
        .dialog()
        .file()
        .set_title("Save review")
        .set_file_name("review.html")
        .add_filter("HTML", &["html"])
        .set_can_create_directories(true)
        .set_parent(&webview);
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|e| e.to_string())?;
    let Some(file) = picked else {
        return Ok(serde_json::Value::Bool(false));
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    if path.extension().and_then(|s| s.to_str()) != Some("html")
        || session_for(&webview).as_ref() != Some(&sid)
    {
        return Err("Choose a new HTML file in the same session".into());
    }
    let mut output = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| "Choose a new file name")?;
    output
        .write_all(html.as_bytes())
        .and_then(|_| output.sync_all())
        .map_err(|_| "Review not saved")?;
    Ok(serde_json::Value::Bool(true))
}

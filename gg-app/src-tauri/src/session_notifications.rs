use crate::window_sessions::{focus_window, list_window_sessions, WindowSession};
use crate::*;

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Target {
    label: Option<String>,
    session_path: Option<String>,
    cwd: Option<String>,
    mode: WorkspaceMode,
    #[serde(default)]
    chat_agent: ChatAgent,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Timing {
    Away,
    Other,
    Always,
}

fn should_show(timing: Timing, focused: Option<&str>, owner: Option<&str>) -> bool {
    match timing {
        Timing::Always => true,
        Timing::Away => focused.is_none(),
        Timing::Other => focused.is_none() || focused != owner,
    }
}

impl Target {
    fn matches(&self, window: &WindowSession) -> bool {
        match &self.session_path {
            Some(path) => window.session_path.as_ref().is_some_and(|p| p == path),
            None => self.label.as_ref() == Some(&window.label) && window.session_path.is_none(),
        }
    }

    async fn reply(&self, app: &tauri::AppHandle) -> Option<String> {
        let path = self.session_path.as_deref()?;
        let cwd = self.cwd.as_deref()?;
        let port = await_daemon_port(app).await.ok()?;
        let res = app
            .state::<reqwest::Client>()
            .get(format!("{}/history-preview", sidecar_base(port)))
            .query(&[("path", path), ("cwd", cwd), ("replyOnly", "1")])
            .timeout(std::time::Duration::from_secs(2))
            .send()
            .await
            .ok()?;
        let data = commands::agent::sidecar_json(res).await.ok()?;
        data.get("reply")?
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    }

    fn activate(self, app: tauri::AppHandle) {
        tauri::async_runtime::spawn(async move {
            // The original window may have switched sessions since delivery.
            if let Some(w) = list_window_sessions(app.clone())
                .into_iter()
                .find(|w| self.matches(w))
            {
                if focus_window(app.clone(), w.label).is_ok() {
                    return;
                }
            }
            if let (Some(cwd), Some(path)) = (self.cwd, self.session_path) {
                if let Err(e) =
                    open_session_window(app, self.mode, self.chat_agent, cwd, Some(path)).await
                {
                    log::warn!("notification: open session failed: {e}");
                }
            }
        });
    }
}

#[tauri::command]
pub(crate) async fn notification_permission() -> bool {
    #[cfg(target_os = "macos")]
    if mac::bundled() {
        return mac::authorize().await;
    }
    true
}

#[tauri::command]
pub(crate) async fn show_session_notification(
    app: tauri::AppHandle,
    title: String,
    body: String,
    mut target: Target,
    timing: Timing,
    preview: bool,
) -> Result<(), String> {
    let focused = app
        .webview_windows()
        .into_iter()
        .find(|(_, w)| w.is_focused().unwrap_or(false))
        .map(|(label, _)| label);
    let owner = list_window_sessions(app.clone())
        .into_iter()
        .find(|w| target.matches(w));
    if !should_show(
        timing,
        focused.as_deref(),
        owner.as_ref().map(|w| w.label.as_str()),
    ) {
        return Ok(());
    }
    if let Some(w) = owner {
        if let Some(session) = app.state::<Windows>().map.lock_or_recover().get(&w.label) {
            target.chat_agent = session.chat_agent;
        }
    }
    if !notification_permission().await {
        return Ok(());
    }
    let body = if preview {
        target.reply(&app).await.unwrap_or(body)
    } else {
        body
    };
    #[cfg(target_os = "macos")]
    if mac::bundled() {
        mac::show(title, body, target);
        return Ok(());
    }
    // A bare dev executable has no macOS notification center of its own.
    #[cfg(target_os = "macos")]
    let _ = notify_rust::set_application("com.apple.Terminal");
    let mut note = notify_rust::Notification::new();
    note.summary(&title)
        .body(&body)
        .auto_icon()
        .action("default", "Open");
    #[cfg(windows)]
    if !tauri::is_dev() {
        note.app_id(&app.config().identifier);
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    note.hint(notify_rust::Hint::SuppressSound(true));
    std::thread::Builder::new().name("session-notification".into()).spawn(move || {
        let result = note.show().and_then(|handle| {
            handle.wait_for_response(move |response: &notify_rust::NotificationResponse| {
                let opened = matches!(response, notify_rust::NotificationResponse::Action(key) if key == "default");
                if response.is_default_action() || opened {
                    target.activate(app);
                }
            })
        });
        if let Err(e) = result {
            log::warn!("notification delivery failed: {e}");
        }
    }).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(target_os = "macos")]
pub(crate) mod mac {
    use super::*;
    use block2::{DynBlock, RcBlock};
    use objc2::{
        define_class, msg_send,
        rc::Retained,
        runtime::{Bool, ProtocolObject},
        AnyThread, DefinedClass,
    };
    use objc2_foundation::{NSBundle, NSError, NSObject, NSObjectProtocol, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNMutableNotificationContent, UNNotification,
        UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions as Presentation,
        UNNotificationRequest, UNNotificationResponse, UNUserNotificationCenter as Center,
        UNUserNotificationCenterDelegate,
    };
    use std::collections::VecDeque;

    // Only an opaque id goes to Notification Center, never a path or routing payload.
    static TARGETS: Mutex<VecDeque<(String, Target)>> = Mutex::new(VecDeque::new());

    define_class!(
        #[unsafe(super = NSObject)]
        #[ivars = tauri::AppHandle]
        struct GGNotificationDelegate;

        unsafe impl NSObjectProtocol for GGNotificationDelegate {}
        unsafe impl UNUserNotificationCenterDelegate for GGNotificationDelegate {
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn present(
                &self,
                _: &Center,
                _: &UNNotification,
                done: &DynBlock<dyn Fn(Presentation)>,
            ) {
                done.call((Presentation::Banner | Presentation::List,));
            }

            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn respond(
                &self,
                _: &Center,
                response: &UNNotificationResponse,
                done: &DynBlock<dyn Fn()>,
            ) {
                let id = response.notification().request().identifier().to_string();
                let target = {
                    let mut targets = TARGETS.lock_or_recover();
                    targets
                        .iter()
                        .position(|(key, _)| key == &id)
                        .and_then(|i| targets.remove(i))
                };
                if *response.actionIdentifier() == *unsafe { UNNotificationDefaultActionIdentifier }
                {
                    if let Some((_, target)) = target {
                        target.activate(self.ivars().clone());
                    }
                }
                done.call(());
            }
        }
    );

    pub(super) fn bundled() -> bool {
        NSBundle::mainBundle().bundleIdentifier().is_some() && !tauri::is_dev()
    }

    pub(crate) fn install(app: &tauri::AppHandle) {
        if !bundled() {
            return;
        }
        let delegate = GGNotificationDelegate::alloc().set_ivars(app.clone());
        let delegate: Retained<GGNotificationDelegate> =
            unsafe { msg_send![super(delegate), init] };
        Center::currentNotificationCenter().setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The center holds a weak reference to this one process-lifetime delegate.
        std::mem::forget(delegate);
    }

    pub(super) async fn authorize() -> bool {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let sender = Mutex::new(Some(tx));
        Center::currentNotificationCenter().requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert,
            &RcBlock::new(move |ok: Bool, _: *mut NSError| {
                if let Some(tx) = sender.lock_or_recover().take() {
                    let _ = tx.send(ok.as_bool());
                }
            }),
        );
        rx.await.unwrap_or(false)
    }

    pub(super) fn show(title: String, body: String, target: Target) {
        let id = uuid::Uuid::new_v4().to_string();
        {
            let mut targets = TARGETS.lock_or_recover();
            if targets.len() >= 128 {
                targets.pop_front();
            }
            targets.push_back((id.clone(), target));
        }
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(&title));
        content.setBody(&NSString::from_str(&body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&id),
            &content,
            None,
        );
        Center::currentNotificationCenter().addNotificationRequest_withCompletionHandler(
            &request,
            Some(&RcBlock::new(move |error: *mut NSError| {
                if !error.is_null() {
                    TARGETS.lock_or_recover().retain(|(key, _)| key != &id);
                    log::warn!("Notification Center rejected a session alert");
                }
            })),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::window_sessions::SessionStatus;

    #[test]
    fn timing_compares_the_focused_window_with_the_owner() {
        assert!(should_show(Timing::Away, None, None));
        assert!(!should_show(Timing::Away, Some("main"), None));
        assert!(should_show(Timing::Other, Some("main"), None));
        assert!(should_show(Timing::Other, Some("main"), Some("project-2")));
        assert!(!should_show(Timing::Other, Some("main"), Some("main")));
        assert!(should_show(Timing::Always, Some("main"), Some("main")));
    }

    #[test]
    fn a_click_follows_the_session_not_its_old_window() {
        let target = Target {
            label: Some("main".into()),
            session_path: Some("a.jsonl".into()),
            mode: WorkspaceMode::Code,
            chat_agent: ChatAgent::General,
            cwd: None,
        };
        let mut w = WindowSession {
            label: "main".into(),
            mode: "code".into(),
            session_path: Some("b.jsonl".into()),
            cwd: None,
            title: None,
            request_at: None,
            caption: None,
            branch: None,
            gg_worktree_of: None,
            status: SessionStatus::Run,
            unverified: false,
        };
        assert!(!target.matches(&w));
        w.label = "project-2".into();
        w.session_path.clone_from(&target.session_path);
        assert!(target.matches(&w));
    }
}

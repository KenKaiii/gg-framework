use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
    let query = std::env::args().nth(1).expect("missing fixture query");
    assert!(query.starts_with("?scene="));
    let url: tauri::Url = format!("http://127.0.0.1:14723/{query}").parse().unwrap();
    let width = if query.starts_with("?scene=plain&") {
        780.0
    } else {
        1680.0
    };
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "com.ggcoder.interaction-pacing".into();
    assert!(context.config().app.windows.is_empty());
    tauri::Builder::default()
        .setup(move |app| {
            let builder =
                WebviewWindowBuilder::new(app, "pacing-fixture", WebviewUrl::External(url.clone()))
                    .title("Interaction pacing fixture")
                    .incognito(true)
                    .on_navigation(move |next| next == &url)
                    .inner_size(width, 900.0)
                    .center()
                    .background_color(tauri::window::Color(39, 40, 43, 255));
            // Match windows.rs without linking the app's daemon or command handlers.
            #[cfg(target_os = "macos")]
            let builder = {
                use tauri::window::{Effect, EffectState, EffectsBuilder};
                builder
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true)
                    .traffic_light_position(tauri::LogicalPosition::new(18.0, 22.0))
                    .transparent(true)
                    .background_color(tauri::window::Color(0, 0, 0, 0))
                    .effects(
                        EffectsBuilder::new()
                            .effect(Effect::UnderWindowBackground)
                            .state(EffectState::FollowsWindowActiveState)
                            .build(),
                    )
            };
            let window = builder.build()?;
            window.set_focus()?;
            std::thread::spawn(move || {
                // EOF also closes just this window if the parent exits mid-run.
                let _ = std::io::stdin().read_line(&mut String::new());
                let _ = window.destroy();
            });
            Ok(())
        })
        .run(context)
        .expect("interaction fixture failed");
}

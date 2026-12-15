#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod credentials;

use std::{
    io::{BufRead, BufReader, Read},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::Manager;

struct Backend {
    child: Child,
    stop: Option<mpsc::Sender<()>>,
}
impl Drop for Backend {
    fn drop(&mut self) {
        // Closing our pipe gracefully closes only the service this process created.
        self.stop.take();
        for _ in 0..40 {
            if self.child.try_wait().ok().flatten().is_some() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn options(args: impl Iterator<Item = String>) -> Result<(bool, Option<PathBuf>), String> {
    let mut mock = cfg!(feature = "offline-mock");
    let mut runtime = None;
    let mut args = args;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--mock" => mock = true,
            "--runtime-dir" => {
                let path = PathBuf::from(args.next().ok_or("Missing runtime directory")?);
                if !path.is_absolute() {
                    return Err("Runtime directory must be absolute".into());
                }
                runtime = Some(path);
            }
            _ => return Err("Only --mock and --runtime-dir are accepted; never pass a Key".into()),
        }
    }
    Ok((mock, runtime))
}

fn development_backend_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../backend")
}

fn start_backend(
    resources: PathBuf,
    mock: bool,
    runtime: Option<PathBuf>,
) -> Result<(Backend, tauri::Url, String), String> {
    let script = resources.join("server.py");
    if !script.is_file() {
        return Err("Bundled local service is missing. Run scripts/build-desktop.py.".into());
    }
    // -I deliberately omits script directory from sys.path; use a fixed module bootstrap below.
    // Isolated Python needs the bundled module directory explicitly, not inherited PYTHONPATH.
    let mut command = {
        let mut cmd = Command::new("/usr/bin/python3");
        cmd.env_clear().args(["-I", "-B", "-c",
            "import runpy,sys; from pathlib import Path; p=Path(sys.argv.pop(1)).resolve(); sys.path.insert(0,str(p.parent)); runpy.run_path(str(p),run_name='__main__')"])
            .arg(script).args(["--desktop", "--machine", "--port", "0"])
            .current_dir(resources).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        cmd
    };
    if mock {
        command.arg("--mock");
    }
    command.arg("--native");
    if let Some(path) = runtime {
        command.arg("--runtime-dir").arg(path);
    }
    let mut child = command
        .spawn()
        .map_err(|_| "Cannot start /usr/bin/python3; no software installed")?;
    let input = child.stdin.take().ok_or("No local input")?;
    let (stop, stopped) = mpsc::channel();
    let output = child.stdout.take().ok_or("No local service output")?;
    let mut backend = Backend {
        child,
        stop: Some(stop),
    };
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut line = String::new();
        let mut reader = BufReader::new(output);
        let _ = (&mut reader).take(2048).read_line(&mut line);
        let _ = tx.send(line);
        if mock {
            let _ = stopped.recv();
            drop(input);
        } else {
            // A separate owner closes the pipe on shutdown, even during a Keychain prompt.
            let writer = std::sync::Arc::new(Mutex::new(Some(input)));
            let closer = writer.clone();
            std::thread::spawn(move || {
                let _ = stopped.recv();
                closer.lock().unwrap().take();
            });
            credentials::serve(reader, writer);
        }
    });
    let line = rx
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "Local startup timed out")?;
    let data: serde_json::Value = serde_json::from_str(&line).map_err(|_| {
        "Local service refused startup; another instance or unsafe runtime directory"
    })?;
    let url = checked_url(data["url"].as_str().ok_or("Missing local URL")?)?;
    if backend.child.try_wait().ok().flatten().is_some() {
        return Err("Local service exited during startup".into());
    }
    let init = {
        let token = data["token"].as_str().ok_or("Missing startup token")?;
        format!(
            "if (location.origin === {}) {{ window.__voiceToken = {}; window.__voiceDev = {}; }}",
            serde_json::json!(&url.origin().ascii_serialization()),
            serde_json::json!(token),
            tauri::is_dev()
        )
    };
    Ok((backend, url, init))
}

fn checked_url(value: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(value).map_err(|_| "Invalid local URL")?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("Only a loopback service URL is allowed".into());
    }
    Ok(url)
}

fn show_settings(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn tray_icon() -> tauri::image::Image<'static> {
    let pixels: &[u8; 36 * 36 * 4] = include_bytes!("../icons/tray.rgba");
    tauri::image::Image::new(pixels, 36, 36)
}

extern "C" {
    fn sv_configure_window(view: *mut std::ffi::c_void);
}

fn window_effects() -> tauri::utils::config::WindowEffectsConfig {
    use tauri::window::{Effect, EffectsBuilder};
    EffectsBuilder::new()
        .effects([Effect::LiquidGlassRegular, Effect::UnderWindowBackground])
        .radius(18.0)
        .build()
}

fn main() {
    let (mock, runtime) = match options(std::env::args().skip(1)) {
        Ok(value) => value,
        Err(message) => {
            eprintln!("{message}");
            return;
        }
    };
    let app = tauri::Builder::default()
        .menu(|app| {
            use tauri::menu::{Menu, PredefinedMenuItem as Item, Submenu};
            let application = Submenu::with_items(
                app,
                &app.package_info().name,
                true,
                &[
                    &Item::about(app, None, None)?,
                    &Item::separator(app)?,
                    &Item::minimize(app, None)?,
                    &Item::close_window(app, None)?,
                    &Item::hide(app, None)?,
                    &Item::separator(app)?,
                    &Item::quit(app, None)?,
                ],
            )?;
            let edit = Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &Item::undo(app, None)?,
                    &Item::redo(app, None)?,
                    &Item::separator(app)?,
                    &Item::cut(app, None)?,
                    &Item::copy(app, None)?,
                    &Item::paste(app, None)?,
                    &Item::select_all(app, None)?,
                ],
            )?;
            Menu::with_items(app, &[&application, &edit])
        })
        .setup(move |app| {
            let resources = if tauri::is_dev() {
                development_backend_dir()
            } else {
                app.path().resource_dir()?.join("voice")
            };
            let runtime = if tauri::is_dev() && !mock && runtime.is_none() {
                Some(app.path().data_dir()?.join("SkydiveVoiceDev"))
            } else {
                runtime
            };
            let (backend, url, init) =
                start_backend(resources, mock, runtime).map_err(std::io::Error::other)?;
            let origin = url.origin();
            app.manage(Mutex::new(Some(backend)));
            use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
            let name = if mock {
                "Skydive Voice Mock"
            } else if tauri::is_dev() {
                "Skydive Voice Dev"
            } else {
                "Skydive Voice"
            };
            let settings = MenuItem::with_id(app, "settings-voice", name, true, None::<&str>)?;
            let quit = PredefinedMenuItem::quit(app, None)?;
            let menu = Menu::with_items(app, &[&settings, &quit])?;
            tauri::tray::TrayIconBuilder::new()
                .icon(tray_icon())
                .icon_as_template(true)
                .tooltip(name)
                .menu(&menu)
                .on_menu_event(|handle, event| {
                    if event.id().as_ref() == "settings-voice" {
                        show_settings(handle);
                    }
                })
                .build(app)?;
            let window =
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                    .title(if mock {
                        "Skydive Voice · OFFLINE MOCK"
                    } else {
                        name
                    })
                    .initialization_script(init)
                    .background_throttling(
                        tauri::utils::config::BackgroundThrottlingPolicy::Disabled,
                    )
                    .inner_size(508.0, 376.0)
                    .resizable(false)
                    .maximizable(false)
                    .fullscreen(false)
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true)
                    .transparent(true)
                    .effects(window_effects())
                    .center()
                    .incognito(true)
                    .on_navigation(move |next| next.origin() == origin)
                    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                    .build()?;
            window.with_webview(|web| {
                // Tauri lends the WKWebView on the main thread for this callback.
                unsafe { sv_configure_window(web.inner()) };
            })?;
            let main = window.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if main.hide().is_ok() {
                        api.prevent_close();
                    }
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Desktop startup failed; no Key or request details are logged");
    app.run(|handle, event| {
        if let tauri::RunEvent::Reopen { .. } = &event {
            show_settings(handle);
        }
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            if let Some(backend) = handle.try_state::<Mutex<Option<Backend>>>() {
                backend.lock().ok().and_then(|mut state| state.take());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn development_uses_the_source_service() {
        let backend = development_backend_dir();
        assert!(backend.join("server.py").is_file());
        assert!(backend.join("web_keychain.py").is_file());
        assert!(backend.join("../frontend/index.html").is_file());
    }

    #[test]
    fn only_loopback_startup_urls() {
        assert!(checked_url("http://127.0.0.1:8765/").is_ok());
        for url in [
            "https://example.com/",
            "http://0.0.0.0:8765/",
            "http://127.0.0.1:8765/?key=x",
            "http://user:password@127.0.0.1:8765/",
            "http://127.0.0.1:8765/elsewhere",
        ] {
            assert!(checked_url(url).is_err());
        }
    }
    #[test]
    fn no_credential_or_execution_arguments() {
        assert_eq!(
            options(std::iter::empty()).unwrap().0,
            cfg!(feature = "offline-mock")
        );
        assert!(options(["--mock".into()].into_iter()).unwrap().0);
        for args in [
            vec!["--key", "fake"],
            vec!["--execute", "echo"],
            vec!["--runtime-dir", "relative"],
        ] {
            assert!(options(args.into_iter().map(String::from)).is_err());
        }
    }
}

#[cfg(test)]
#[test]
fn template_icon_has_transparency_and_ink() {
    let icon = tray_icon();
    assert_eq!(icon.width(), 36);
    assert_eq!(icon.height(), 36);
    assert!(icon.rgba().chunks_exact(4).any(|px| px[3] == 255));
    assert!(icon.rgba().chunks_exact(4).any(|px| px[3] == 0));
}

#[cfg(test)]
#[test]
fn glass_has_an_older_macos_fallback() {
    use tauri::window::Effect;
    assert!(matches!(
        window_effects().effects.as_slice(),
        [Effect::LiquidGlassRegular, Effect::UnderWindowBackground]
    ));
}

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
            "if (location.origin === {}) window.__voiceToken = {};",
            serde_json::json!(&url.origin().ascii_serialization()),
            serde_json::json!(token)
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

fn main() {
    let (mock, runtime) = match options(std::env::args().skip(1)) {
        Ok(value) => value,
        Err(message) => {
            eprintln!("{message}");
            return;
        }
    };
    let app = tauri::Builder::default()
        .setup(move |app| {
            let resources = app.path().resource_dir()?.join("voice");
            let (backend, url, init) =
                start_backend(resources, mock, runtime).map_err(std::io::Error::other)?;
            let origin = url.origin();
            app.manage(Mutex::new(Some(backend)));
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                .title(if mock {
                    "Skydive Voice · OFFLINE MOCK"
                } else {
                    "Skydive Voice"
                })
                .initialization_script(init)
                .inner_size(540.0, 530.0)
                .min_inner_size(460.0, 470.0)
                .incognito(true)
                .on_navigation(move |next| next.origin() == origin)
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Desktop startup failed; no Key or request details are logged");
    app.run(|handle, event| {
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

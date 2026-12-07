use block_studio::{export_3mf, Project};
use std::{
    io::Read,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tiny_http::{Header, Method, Response, Server};

fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1);
    }
}
fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("validate") => {
            let p = Project::read(Path::new(
                args.get(2).ok_or("Usage: block-studio validate FILE")?,
            ))?;
            println!("Valid: {} ({} objects)", p.name, p.objects.len());
            Ok(())
        }
        Some("export") => {
            let p = Project::read(Path::new(
                args.get(2)
                    .ok_or("Usage: block-studio export FILE OUTPUT.3mf")?,
            ))?;
            std::fs::write(args.get(3).ok_or("Missing output path")?, export_3mf(&p)?)
                .map_err(|e| e.to_string())?;
            Ok(())
        }
        None => serve(true),
        Some("serve") => serve(false),
        _ => Err("Commands: serve | validate FILE | export FILE OUTPUT.3mf".into()),
    }
}
fn serve(open_browser: bool) -> Result<(), String> {
    let beside_exe = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|x| x.join("web")));
    let packaged_web = beside_exe.filter(|p| p.join("keychain/index.html").is_file());
    let root = std::env::var_os("BLOCK_STUDIO_PROJECTS")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            packaged_web
                .as_ref()
                .and_then(|p| p.parent())
                .map(|p| p.join("projects"))
                .unwrap_or_else(|| PathBuf::from("projects"))
        });
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let web = packaged_web.unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("web"));
    let server = match Server::http("127.0.0.1:4318") {
        Ok(server) => server,
        Err(error) => {
            // A second launch should reuse this application's running local service.
            if open_browser && existing_keychain_server() {
                open_keychain_browser();
                return Ok(());
            }
            return Err(error.to_string());
        }
    };
    println!(
        "Block Studio → http://127.0.0.1:4318\nProjects: {}",
        root.canonicalize().unwrap().display()
    );
    if open_browser {
        open_keychain_browser();
    }
    for mut req in server.incoming_requests() {
        let method = req.method().clone();
        let url = req.url().to_owned();
        let trusted = req
            .headers()
            .iter()
            .filter(|h| h.field.equiv("Host"))
            .all(|h| h.value.as_str() == "127.0.0.1:4318");
        let origin_ok = req
            .headers()
            .iter()
            .filter(|h| h.field.equiv("Origin"))
            .all(|h| h.value.as_str() == "http://127.0.0.1:4318");
        let result: Result<(Vec<u8>, &str), String> = (|| {
            if !trusted || !origin_ok {
                return Err("Untrusted request origin".into());
            }
            let mut body = Vec::new();
            req.as_reader()
                .take(4 * 1024 * 1024 + 1)
                .read_to_end(&mut body)
                .map_err(|e| e.to_string())?;
            if body.len() > 4 * 1024 * 1024 {
                return Err("Request exceeds 4 MB".into());
            }
            if url == "/api/projects" && method == Method::Get {
                let mut projects = vec![];
                for entry in std::fs::read_dir(&root).map_err(|e| e.to_string())? {
                    let path = entry.map_err(|e| e.to_string())?.path();
                    if path.extension().and_then(|s| s.to_str()) == Some("json") {
                        if let Ok(p) = Project::read(&path) {
                            projects.push(serde_json::json!({"id":path.file_stem().unwrap().to_string_lossy(),"name":p.name,"objects":p.objects.len()}));
                        }
                    }
                }
                return Ok((serde_json::to_vec(&projects).unwrap(), "application/json"));
            }
            if url == "/api/projects" && method == Method::Post {
                let p: Project = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
                p.validate()?;
                let id = format!(
                    "p-{}",
                    SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap()
                        .as_nanos()
                );
                save(&root.join(format!("{id}.json")), &p)?;
                return Ok((
                    serde_json::to_vec(&serde_json::json!({"id":id})).unwrap(),
                    "application/json",
                ));
            }
            if let Some(id) = url.strip_prefix("/api/projects/") {
                if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
                    return Err("Invalid project ID".into());
                }
                let path = root.join(format!("{id}.json"));
                if method == Method::Get {
                    return Ok((
                        serde_json::to_vec(&Project::read(&path)?).unwrap(),
                        "application/json",
                    ));
                }
                if method == Method::Put {
                    let p: Project = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
                    p.validate()?;
                    save(&path, &p)?;
                    return Ok((b"{}".to_vec(), "application/json"));
                }
            }
            if url == "/api/export" && method == Method::Post {
                let p: Project = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
                return Ok((export_3mf(&p)?, "model/3mf"));
            }
            if method != Method::Get {
                return Err("Unsupported route".into());
            }
            let relative = if url == "/" {
                "index.html"
            } else {
                url.trim_start_matches('/')
            };
            if !relative
                .split('/')
                .all(|c| !c.is_empty() && c != ".." && !c.contains(['\\', ':', '%', '?']))
            {
                return Err("Invalid asset path".into());
            }
            let mime = if relative.ends_with(".js") {
                "text/javascript"
            } else if relative.ends_with(".wasm") {
                "application/wasm"
            } else if relative.ends_with(".ttf") {
                "font/ttf"
            } else if relative.ends_with(".css") {
                "text/css"
            } else {
                "text/html"
            };
            Ok((
                std::fs::read(web.join(relative)).map_err(|e| e.to_string())?,
                mime,
            ))
        })();
        let (data, mime, status) = match result {
            Ok((d, m)) => (d, m, 200),
            Err(e) => (
                serde_json::json!({"error":e}).to_string().into_bytes(),
                "application/json",
                400,
            ),
        };
        let response = Response::from_data(data)
            .with_status_code(status)
            .with_header(Header::from_bytes("Content-Type", mime).unwrap())
            .with_header(Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap());
        let _ = req.respond(response);
    }
    Ok(())
}
fn existing_keychain_server() -> bool {
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::time::Duration;
    let Ok(mut stream) =
        TcpStream::connect_timeout(&"127.0.0.1:4318".parse().unwrap(), Duration::from_secs(1))
    else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    if stream
        .write_all(b"GET /keychain/index.html HTTP/1.0\r\nHost: 127.0.0.1:4318\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut response = String::new();
    stream.read_to_string(&mut response).is_ok() && response.contains("KEYCHAIN MAKER")
}
fn open_keychain_browser() {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe")
            .arg("http://127.0.0.1:4318/keychain/index.html")
            .spawn();
    }
}
fn save(path: &Path, p: &Project) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    std::fs::write(
        &tmp,
        serde_json::to_vec_pretty(p).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    std::fs::rename(tmp, path).map_err(|e| e.to_string())
}

use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, SystemTime},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use tauri_plugin_notification::NotificationExt;
use tiny_http::{Header, Response, Server};

#[derive(Default, Serialize, Deserialize, Clone)]
struct SavedConfig {
    server: String,
    token: String,
    #[serde(default)]
    myscript_app_key: String,
    #[serde(default)]
    myscript_hmac_key: String,
}

struct AppState {
    config: Mutex<SavedConfig>,
    timetable: Arc<Mutex<Option<Value>>>,
    quitting: Arc<AtomicBool>,
    update_path: Arc<Mutex<Option<PathBuf>>>,
}

#[derive(Deserialize)]
struct ApiRequest {
    server: String,
    path: String,
    #[serde(default)]
    method: String,
    body: Option<Value>,
    token: Option<String>,
    timeout: Option<u64>,
}

#[derive(Deserialize)]
struct UpdateFeed {
    version: String,
    url: String,
    #[serde(default)]
    sha256: String,
    #[serde(default)]
    notes: String,
}

#[derive(Serialize)]
struct ApiResponse {
    ok: bool,
    status: u16,
    data: Option<Value>,
    error: Option<String>,
}

fn normalize_server(value: &str) -> String {
    let mut raw = value.trim().to_string();
    if raw.is_empty() {
        return String::new();
    }
    if !raw.starts_with("http://") && !raw.starts_with("https://") {
        raw = format!("http://{raw}");
    }
    raw = raw.trim_end_matches('/').to_string();
    if raw.ends_with("/api") {
        raw.truncate(raw.len() - 4);
        raw = raw.trim_end_matches('/').to_string();
    }
    match url::Url::parse(&raw) {
        Ok(parsed) if parsed.scheme() == "http" || parsed.scheme() == "https" => {
            let mut out = parsed.origin().ascii_serialization();
            let path = parsed.path().trim_end_matches('/');
            out.push_str(path);
            out
        }
        _ => String::new(),
    }
}

fn config_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("client-config.json"))
}

fn read_config(app: &AppHandle) -> SavedConfig {
    let Some(path) = config_path(app) else { return SavedConfig::default(); };
    let Ok(text) = fs::read_to_string(path) else { return SavedConfig::default(); };
    let mut cfg: SavedConfig = serde_json::from_str(&text).unwrap_or_default();
    cfg.server = normalize_server(&cfg.server);
    cfg
}

fn write_config(app: &AppHandle, config: &SavedConfig) -> Result<(), String> {
    let path = config_path(app).ok_or_else(|| "无法获取应用配置目录".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let body = serde_json::to_string_pretty(config).map_err(|error| error.to_string())?;
    fs::write(&path, body).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    hide_floating_window(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_fullscreen(true);
        let _ = window.set_focus();
    }
}

fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    show_floating_window(app);
}

fn show_floating_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("floating") else { return; };
    let scale = window.scale_factor().unwrap_or(1.0);
    let collapsed = (72.0 * scale).round() as u32;
    let _ = window.set_size(PhysicalSize::new(collapsed, collapsed));
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        let width = (72.0 * scale).round() as i32;
        let height = (72.0 * scale).round() as i32;
        let side_margin = (24.0 * scale).round() as i32;
        let bottom_margin = (84.0 * scale).round() as i32;
        let x = size.width as i32 - width - side_margin;
        let y = size.height as i32 - height - bottom_margin;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    let _ = window.set_always_on_top(true);
    let _ = window.show();
}

fn hide_floating_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("floating") {
        let _ = window.hide();
    }
}

fn emit_update(app: &AppHandle, value: Value) {
    let _ = app.emit("update-status", value);
}

fn start_local_timetable_api(timetable: Arc<Mutex<Option<Value>>>) {
    thread::spawn(move || {
        let server = match Server::http("127.0.0.1:32123") {
            Ok(server) => server,
            Err(error) => {
                eprintln!("[large-screen] timetable API failed: {error}");
                return;
            }
        };
        for request in server.incoming_requests() {
            if request.method().as_str() == "OPTIONS" {
                let _ = request.respond(
                    Response::empty(204)
                        .with_header(Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap())
                        .with_header(Header::from_bytes("Access-Control-Allow-Methods", "GET, OPTIONS").unwrap()),
                );
                continue;
            }
            if request.method().as_str() != "GET" {
                let _ = request.respond(json_response(405, json!({"ok": false, "error": "method_not_allowed"})));
                continue;
            }
            let path = request.url().to_string();
            let payload = timetable.lock().ok().and_then(|guard| guard.clone());
            let body = if path == "/" || path == "/health" {
                json!({
                    "ok": true,
                    "service": "class-nest-bigscreen",
                    "hasTimetable": payload.is_some(),
                    "className": payload.as_ref().and_then(|v| v.get("className")).cloned(),
                    "updatedAt": payload.as_ref().and_then(|v| v.get("updatedAt")).cloned()
                })
            } else if path == "/timetable" {
                match payload {
                    Some(value) => {
                        let mut body = value;
                        if let Some(obj) = body.as_object_mut() {
                            obj.insert("ok".to_string(), Value::Bool(true));
                        }
                        body
                    }
                    None => json!({"ok": false, "error": "timetable_not_ready", "message": "大屏客户端还没有读取到课程表"}),
                }
            } else {
                json!({"ok": false, "error": "not_found"})
            };
            let status = if path == "/timetable" && timetable.lock().map(|v| v.is_none()).unwrap_or(true) { 503 } else if path == "/" || path == "/health" || path == "/timetable" { 200 } else { 404 };
            let _ = request.respond(json_response(status, body));
        }
    });
}

fn json_response(status: u16, value: Value) -> Response<std::io::Cursor<Vec<u8>>> {
    let body = value.to_string();
    Response::from_string(body)
        .with_status_code(status)
        .with_header(Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap())
        .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
        .with_header(Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap())
}

#[derive(Serialize)]
struct NativeFile {
    path: String,
    name: String,
    data: String,
}

#[tauri::command]
async fn open_file_dialog() -> Result<Option<NativeFile>, String> {
    let result = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("文档与图片", &["pdf", "docx", "pptx", "doc", "ppt", "png", "jpg", "jpeg", "webp", "bmp", "gif"])
            .pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(path) = result else { return Ok(None); };
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    let name = path.file_name().and_then(|value| value.to_str()).unwrap_or("未命名文件").to_string();
    Ok(Some(NativeFile {
        path: path.to_string_lossy().to_string(),
        name,
        data: BASE64.encode(bytes),
    }))
}

#[tauri::command]
async fn open_config_dialog() -> Result<Option<String>, String> {
    let result = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("配置文件", &["ini", "txt"])
            .pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(path) = result else { return Ok(None); };
    fs::read_to_string(&path).map(Some).map_err(|error| error.to_string())
}

#[tauri::command]
async fn save_file_dialog(suggested_name: String, data: String, filter_name: Option<String>, extensions: Option<Vec<String>>) -> Result<Option<String>, String> {
    let bytes = BASE64.decode(&data).map_err(|error| error.to_string())?;
    let mut dialog = rfd::FileDialog::new().set_file_name(&suggested_name);
    if let Some(name) = filter_name.as_deref() {
        let refs = extensions.unwrap_or_default();
        let list: Vec<&str> = refs.iter().map(String::as_str).collect();
        if !list.is_empty() {
            dialog = dialog.add_filter(name, &list);
        }
    }
    let result = tauri::async_runtime::spawn_blocking(move || dialog.save_file()).await.map_err(|error| error.to_string())?;
    let Some(path) = result else { return Ok(None); };
    fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn write_file_path(path: String, data: String) -> Result<bool, String> {
    let target = PathBuf::from(path);
    if target.as_os_str().is_empty() {
        return Err("文件路径为空".to_string());
    }
    let bytes = BASE64.decode(&data).map_err(|error| error.to_string())?;
    fs::write(&target, bytes).map_err(|error| error.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn capture_screen() -> Result<String, String> {
    let png = tauri::async_runtime::spawn_blocking(|| -> Result<Vec<u8>, String> {
        let monitors = xcap::Monitor::all().map_err(|error| error.to_string())?;
        let monitor = monitors
            .into_iter()
            .find(|monitor| monitor.is_primary().unwrap_or(false))
            .ok_or_else(|| "未找到显示器".to_string())?;
        let image = monitor.capture_image().map_err(|error| error.to_string())?;
        let dynamic = image::DynamicImage::ImageRgba8(image);
        let mut bytes: Vec<u8> = Vec::new();
        dynamic
            .write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Png)
            .map_err(|error| error.to_string())?;
        Ok(bytes)
    })
    .await
    .map_err(|error| error.to_string())??;
    Ok(BASE64.encode(png))
}

#[tauri::command]
async fn office_to_pdf(data: String, ext: String) -> Result<String, String> {
    let bytes = BASE64.decode(&data).map_err(|error| error.to_string())?;
    let ext = ext.trim().trim_start_matches('.').to_lowercase();
    if !["docx", "doc", "pptx", "ppt"].contains(&ext.as_str()) {
        return Err("不支持的 Office 文档格式".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || convert_office_to_pdf(&bytes, &ext))
        .await
        .map_err(|error| error.to_string())?
}

fn find_soffice() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["soffice.com", "soffice.exe", "libreoffice.com", "libreoffice.exe"]
    } else {
        &["soffice", "libreoffice"]
    };
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let install_dirs: &[&str] = if cfg!(windows) {
        &[
            r"C:\Program Files\LibreOffice\program",
            r"C:\Program Files (x86)\LibreOffice\program",
        ]
    } else {
        &["/usr/bin", "/usr/local/bin", "/opt/libreoffice/program"]
    };
    for dir in install_dirs {
        for name in names {
            let candidate = PathBuf::from(dir).join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn convert_office_to_pdf(bytes: &[u8], ext: &str) -> Result<String, String> {
    let stamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("xuewu_office_{}_{}", std::process::id(), stamp));
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let input_path = dir.join(format!("input.{ext}"));
    let cleanup = |dir: &PathBuf| { let _ = fs::remove_dir_all(dir); };

    fs::write(&input_path, bytes).map_err(|error| error.to_string())?;
    let soffice = match find_soffice() {
        Some(path) => path,
        None => {
            cleanup(&dir);
            return Err("未检测到 LibreOffice，无法将 Word/PPT 转换为 PDF".to_string());
        }
    };

    let status = Command::new(&soffice)
        .arg("--headless")
        .arg("--convert-to")
        .arg("pdf")
        .arg("--outdir")
        .arg(&dir)
        .arg(&input_path)
        .output()
        .map_err(|error| error.to_string())?;

    if !status.status.success() {
        let stderr = String::from_utf8_lossy(&status.stderr).to_string();
        cleanup(&dir);
        return Err(format!("Office 转换失败：{}", stderr.trim()));
    }

    let pdf_path = dir.join("input.pdf");
    let pdf = fs::read(&pdf_path).map_err(|error| error.to_string())?;
    cleanup(&dir);
    if pdf.is_empty() {
        return Err("转换结果为空".to_string());
    }
    Ok(BASE64.encode(pdf))
}

#[tauri::command]
fn get_config(app: AppHandle, state: State<'_, AppState>) -> Value {
    let cfg = state.config.lock().map(|v| v.clone()).unwrap_or_default();
    json!({
        "server": cfg.server,
        "token": cfg.token,
        "myscriptAppKey": cfg.myscript_app_key,
        "myscriptHmacKey": cfg.myscript_hmac_key,
        "version": app.package_info().version.to_string()
    })
}
#[tauri::command]
fn save_config(app: AppHandle, state: State<'_, AppState>, server: String, token: String) -> Result<Value, String> {
    let server = normalize_server(&server);
    let token = token.trim().to_string();
    if server.is_empty() || token.is_empty() {
        return Err("服务器地址和班级令牌不能为空".to_string());
    }
    let mut cfg = state.config.lock().map(|v| v.clone()).unwrap_or_default();
    cfg.server = server;
    cfg.token = token;
    write_config(&app, &cfg)?;
    if let Ok(mut guard) = state.config.lock() {
        *guard = cfg.clone();
    }
    Ok(json!({"ok": true, "server": cfg.server}))
}

#[tauri::command]
fn save_math_config(app: AppHandle, state: State<'_, AppState>, app_key: String, hmac_key: String) -> Result<Value, String> {
    let mut cfg = state.config.lock().map(|v| v.clone()).unwrap_or_default();
    cfg.myscript_app_key = app_key.trim().to_string();
    cfg.myscript_hmac_key = hmac_key.trim().to_string();
    write_config(&app, &cfg)?;
    if let Ok(mut guard) = state.config.lock() {
        *guard = cfg.clone();
    }
    Ok(json!({"ok": true}))
}

#[tauri::command]
fn clear_config(app: AppHandle, state: State<'_, AppState>) -> Value {
    if let Some(path) = config_path(&app) {
        let _ = fs::remove_file(path);
    }
    if let Ok(mut guard) = state.config.lock() {
        *guard = SavedConfig::default();
    }
    json!({"ok": true})
}

#[tauri::command]
async fn api_request(payload: ApiRequest) -> ApiResponse {
    let base = normalize_server(&payload.server);
    if base.is_empty() {
        return ApiResponse { ok: false, status: 0, data: None, error: Some("服务器地址无效".to_string()) };
    }
    if !payload.path.starts_with("/api/") || payload.path.contains("..") {
        return ApiResponse { ok: false, status: 0, data: None, error: Some("接口路径无效".to_string()) };
    }
    let timeout = Duration::from_millis(payload.timeout.unwrap_or(15000).clamp(1000, 60000));
    let client = match reqwest::Client::builder().timeout(timeout).build() {
        Ok(client) => client,
        Err(error) => return ApiResponse { ok: false, status: 0, data: None, error: Some(error.to_string()) },
    };
    let method = if payload.method.is_empty() { "GET".to_string() } else { payload.method.to_uppercase() };
    let method = match reqwest::Method::from_bytes(method.as_bytes()) {
        Ok(method) => method,
        Err(_) => return ApiResponse { ok: false, status: 0, data: None, error: Some("请求方法无效".to_string()) },
    };
    let mut request = client.request(method, format!("{base}{}", payload.path)).header("Accept", "application/json");
    if let Some(token) = payload.token.as_deref() {
        if !token.is_empty() {
            request = request.header("Authorization", format!("Bearer {token}"));
        }
    }
    if let Some(body) = payload.body {
        request = request.json(&body);
    }
    match request.send().await {
        Ok(response) => {
            let status = response.status().as_u16();
            let ok = response.status().is_success();
            let text = response.text().await.unwrap_or_default();
            let data = serde_json::from_str::<Value>(&text).unwrap_or_else(|_| Value::String(text));
            ApiResponse { ok, status, data: Some(data), error: None }
        }
        Err(error) => ApiResponse {
            ok: false,
            status: 0,
            data: None,
            error: Some(if error.is_timeout() { "连接超时".to_string() } else { error.to_string() }),
        },
    }
}

#[derive(Deserialize)]
struct MathStroke {
    x: Vec<f64>,
    y: Vec<f64>,
}

#[tauri::command]
async fn recognize_math(state: State<'_, AppState>, strokes: Vec<MathStroke>, width: u32, height: u32) -> Result<Value, String> {
    let cfg = state.config.lock().map(|v| v.clone()).unwrap_or_default();
    if cfg.myscript_app_key.is_empty() || cfg.myscript_hmac_key.is_empty() {
        return Err("尚未配置手写识别服务（MyScript）密钥".to_string());
    }
    if strokes.is_empty() {
        return Err("请先写下一个公式".to_string());
    }

    let strokes_json: Vec<Value> = strokes
        .into_iter()
        .map(|stroke| json!({ "x": stroke.x, "y": stroke.y, "pointerType": "PEN" }))
        .collect();
    let body = json!({
        "type": "Text",
        "textParameter": { "language": "en_US" },
        "resultDetail": { "text": true, "latex": true },
        "contentType": "Math",
        "strokes": strokes_json,
        "width": width.max(1),
        "height": height.max(1)
    });
    let body_string = body.to_string();

    let method = "POST";
    let path = "/api/v4.0/iink/batch";
    let content_type = "application/json";
    let date = httpdate::fmt_http_date(SystemTime::now());
    let to_sign = format!("{method}\n{path}\n{content_type}\n{date}\n{body_string}");
    type HmacSha256 = Hmac<Sha256>;
    let signature = match HmacSha256::new_from_slice(cfg.myscript_hmac_key.as_bytes()) {
        Ok(mut mac) => {
            mac.update(to_sign.as_bytes());
            BASE64.encode(mac.finalize().into_bytes())
        }
        Err(error) => return Err(format!("密钥格式错误：{error}")),
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| error.to_string())?;
    let result = client
        .post("https://cloud.myscript.com/api/v4.0/iink/batch")
        .header("Content-Type", content_type)
        .header("Accept", "application/json")
        .header("appKey", &cfg.myscript_app_key)
        .header("hmac", &signature)
        .header("Date", &date)
        .body(body_string)
        .send()
        .await;

    match result {
        Ok(response) => {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(format!("识别服务返回 {status}：{}", text.chars().take(300).collect::<String>()));
            }
            let parsed: Value = serde_json::from_str(&text).map_err(|_| "识别结果解析失败".to_string())?;
            let latex = parsed
                .pointer("/result/latex")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| parsed.pointer("/latex").and_then(|v| v.as_str()).map(|s| s.to_string()));
            let text_out = parsed
                .pointer("/result/text")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| parsed.get("label").and_then(|v| v.as_str()).map(|s| s.to_string()));
            Ok(json!({"ok": true, "latex": latex, "text": text_out}))
        }
        Err(error) => Err(if error.is_timeout() { "识别服务连接超时".to_string() } else { error.to_string() }),
    }
}

#[tauri::command]
fn publish_timetable(state: State<'_, AppState>, payload: Value) -> bool {
    if payload.get("week").is_none() {
        return false;
    }
    let value = json!({
        "className": payload.get("className").and_then(|v| v.as_str()).unwrap_or("班级"),
        "classId": payload.get("classId").cloned().unwrap_or(Value::Null),
        "updatedAt": payload.get("updatedAt").and_then(|v| v.as_str()).unwrap_or(""),
        "week": payload.get("week").cloned().unwrap_or(Value::Null)
    });
    if let Ok(mut guard) = state.timetable.lock() {
        *guard = Some(value);
    }
    true
}

#[tauri::command]
fn clear_timetable(state: State<'_, AppState>) -> bool {
    if let Ok(mut guard) = state.timetable.lock() {
        *guard = None;
    }
    true
}

#[tauri::command]
fn show_notification(app: AppHandle, payload: Value) -> bool {
    let title = payload.get("title").and_then(|v| v.as_str()).unwrap_or("通知");
    let body = payload.get("body").and_then(|v| v.as_str()).unwrap_or("");
    if body.trim().is_empty() {
        return false;
    }
    match app.notification().builder().title(title).body(body).show() {
        Ok(_) => true,
        Err(error) => {
            eprintln!("[large-screen] notification failed: {error}");
            false
        }
    }
}

#[tauri::command]
fn minimize_to_tray(app: AppHandle) {
    hide_main_window(&app);
}

#[tauri::command]
fn show_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn open_whiteboard(app: AppHandle) {
    show_main_window(&app);
    let _ = app.emit("open-whiteboard", ());
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.quitting.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
async fn confirm_quit_app(app: AppHandle) {
    let quitting = app.state::<AppState>().quitting.clone();
    let confirmed = tauri::async_runtime::spawn_blocking(|| {
        rfd::MessageDialog::new()
            .set_title("退出雪屋")
            .set_description("确定要关闭程序吗？")
            .set_buttons(rfd::MessageButtons::YesNo)
            .show()
            == rfd::MessageDialogResult::Yes
    })
    .await
    .unwrap_or(false);
    if confirmed {
        quitting.store(true, Ordering::SeqCst);
        app.exit(0);
    }
}

#[tauri::command]
fn expand_floating(app: AppHandle) {
    let Some(window) = app.get_webview_window("floating") else { return; };
    let scale = window.scale_factor().unwrap_or(1.0);
    let collapsed = (72.0 * scale).round() as i32;
    let expanded = (240.0 * scale).round() as i32;
    let delta = expanded - collapsed;
    if let Ok(pos) = window.outer_position() {
        let _ = window.set_position(PhysicalPosition::new(pos.x - delta, pos.y - delta));
    }
    let _ = window.set_size(PhysicalSize::new(expanded as u32, expanded as u32));
}

#[tauri::command]
fn collapse_floating(app: AppHandle) {
    let Some(window) = app.get_webview_window("floating") else { return; };
    let scale = window.scale_factor().unwrap_or(1.0);
    let collapsed = (72.0 * scale).round() as u32;
    let _ = window.set_size(PhysicalSize::new(collapsed, collapsed));
    show_floating_window(&app);
}

#[tauri::command]
fn open_overlay(app: AppHandle) {
    hide_floating_window(&app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    if let Some(window) = app.get_webview_window("overlay") {
        let _ = window.set_fullscreen(true);
        let _ = window.set_always_on_top(true);
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit("open-overlay", ());
}

#[tauri::command]
fn close_overlay(app: AppHandle) {
    if let Some(window) = app.get_webview_window("overlay") {
        let _ = window.hide();
    }
    show_floating_window(&app);
}

fn version_is_newer(remote: &str, current: &str) -> bool {
    let parse = |value: &str| value.split('.').map(|part| part.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    let a = parse(remote);
    let b = parse(current);
    for i in 0..a.len().max(b.len()) {
        let x = *a.get(i).unwrap_or(&0);
        let y = *b.get(i).unwrap_or(&0);
        if x != y { return x > y; }
    }
    false
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[tauri::command]
async fn check_updates(app: AppHandle, state: State<'_, AppState>) -> Result<bool, String> {
    let server = state.config.lock().ok().map(|config| normalize_server(&config.server)).unwrap_or_default();
    if server.is_empty() {
        emit_update(&app, json!({"state": "latest", "message": "已是最新版本"}));
        return Ok(true);
    }
    emit_update(&app, json!({"state": "checking", "message": "正在检查更新…"}));
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(30)).build() {
        Ok(client) => client,
        Err(error) => {
            emit_update(&app, json!({"state": "error", "message": error.to_string()}));
            return Ok(false);
        }
    };
    let feed_url = format!("{server}/client-updates/tauri-latest.json");
    let response = match client.get(&feed_url).send().await {
        Ok(response) if response.status().is_success() => response,
        Ok(_) => {
            emit_update(&app, json!({"state": "latest", "message": "暂无更新"}));
            return Ok(true);
        }
        Err(error) => {
            emit_update(&app, json!({"state": "error", "message": error.to_string()}));
            return Ok(false);
        }
    };
    let feed: UpdateFeed = match response.json().await {
        Ok(feed) => feed,
        Err(error) => {
            emit_update(&app, json!({"state": "error", "message": format!("更新信息格式错误：{}", error)}));
            return Ok(false);
        }
    };
    let current = app.package_info().version.to_string();
    if !version_is_newer(&feed.version, &current) {
        emit_update(&app, json!({"state": "latest", "message": "已是最新版本"}));
        return Ok(true);
    }
    emit_update(&app, json!({"state": "available", "version": feed.version, "message": "发现新版本，正在下载…"}));
    let file_url = if feed.url.starts_with("http://") || feed.url.starts_with("https://") {
        feed.url.clone()
    } else {
        format!("{server}{}", if feed.url.starts_with('/') { feed.url.clone() } else { format!("/{}", feed.url) })
    };
    let bytes = match client.get(&file_url).send().await {
        Ok(response) if response.status().is_success() => match response.bytes().await {
            Ok(bytes) => bytes,
            Err(error) => {
                emit_update(&app, json!({"state": "error", "message": error.to_string()}));
                return Ok(false);
            }
        },
        Ok(_) => {
            emit_update(&app, json!({"state": "error", "message": "更新安装包下载失败"}));
            return Ok(false);
        }
        Err(error) => {
            emit_update(&app, json!({"state": "error", "message": error.to_string()}));
            return Ok(false);
        }
    };
    if !feed.sha256.is_empty() && sha256_hex(&bytes) != feed.sha256.to_lowercase() {
        emit_update(&app, json!({"state": "error", "message": "更新安装包校验失败"}));
        return Ok(false);
    }
    let Some(dir) = app.path().app_cache_dir().ok() else {
        emit_update(&app, json!({"state": "error", "message": "无法获取更新缓存目录"}));
        return Ok(false);
    };
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("classpanel-large-screen-update.exe");
    if let Err(error) = fs::write(&path, &bytes) {
        emit_update(&app, json!({"state": "error", "message": error.to_string()}));
        return Ok(false);
    }
    if let Ok(mut guard) = state.update_path.lock() {
        *guard = Some(path);
    }
    emit_update(&app, json!({"state": "downloaded", "version": feed.version, "message": "新版本已下载，可立即重启安装"}));
    Ok(true)
}

#[tauri::command]
fn install_update(app: AppHandle, state: State<'_, AppState>) -> bool {
    let path = state.update_path.lock().ok().and_then(|mut guard| guard.take());
    let Some(path) = path else { return false; };
    let mut command = if cfg!(target_os = "windows") {
        Command::new(&path)
    } else {
        let mut command = Command::new("xdg-open");
        command.arg(&path);
        command
    };
    match command.spawn() {
        Ok(_) => {
            state.quitting.store(true, Ordering::SeqCst);
            app.exit(0);
            true
        }
        Err(error) => {
            eprintln!("[large-screen] failed to launch update: {error}");
            false
        }
    }
}

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id("show", "打开全屏总览").build(app)?;
    let hide = MenuItemBuilder::with_id("hide", "最小化到托盘").build(app)?;
    let check = MenuItemBuilder::with_id("check", "检查客户端更新").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "退出雪屋").build(app)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = MenuBuilder::new(app).items(&[&show, &hide, &sep1, &check, &sep2, &quit]).build()?;
    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().cloned().unwrap())
        .tooltip("雪屋")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main_window(app),
            "hide" => hide_main_window(app),
            "check" => emit_update(app, json!({"state": "latest", "message": "已是最新版本"})),
            "quit" => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.quitting.store(true, Ordering::SeqCst);
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, .. } = event {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    if window.is_visible().unwrap_or(false) {
                        hide_main_window(app);
                    } else {
                        show_main_window(app);
                    }
                }
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let timetable: Arc<Mutex<Option<Value>>> = Arc::new(Mutex::new(None));
    let timetable_for_state = timetable.clone();
    let timetable_for_api = timetable.clone();
    let quitting = Arc::new(AtomicBool::new(false));

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .manage(AppState {
            config: Mutex::new(SavedConfig::default()),
            timetable: timetable_for_state,
            quitting: quitting.clone(),
            update_path: Arc::new(Mutex::new(None)),
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(mut guard) = state.config.lock() {
                    *guard = read_config(&app_handle);
                }
            }
            start_local_timetable_api(timetable_for_api.clone());
            create_tray(&app_handle)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let app = window.app_handle();
                let quitting = app.try_state::<AppState>().map(|state| state.quitting.load(Ordering::SeqCst)).unwrap_or(false);
                if !quitting {
                    api.prevent_close();
                    let _ = window.hide();
                    show_floating_window(&app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            save_math_config,
            clear_config,
            api_request,
            recognize_math,
            publish_timetable,
            clear_timetable,
            show_notification,
            minimize_to_tray,
            show_window,
            open_whiteboard,
            expand_floating,
            collapse_floating,
            open_overlay,
            close_overlay,
            quit_app,
            confirm_quit_app,
            check_updates,
            install_update,
            open_file_dialog,
            open_config_dialog,
            save_file_dialog,
            write_file_path,
            capture_screen,
            office_to_pdf
        ])
        .run(tauri::generate_context!())
        .expect("error while running class nest large screen");
}

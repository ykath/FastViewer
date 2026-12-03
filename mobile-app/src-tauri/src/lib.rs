use serde::Serialize;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    env, fs,
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::UNIX_EPOCH,
};
use tauri::{Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_fs::FsExt;

mod archive;
mod open_preferences;
mod system_integration;
mod workspace;

use archive::{cancel_zip_import, import_zip_archive, remove_zip_archive, ArchiveImportState};
use open_preferences::{
    get_external_open_mode, set_external_open_mode, ExternalOpenMode, OpenPreferences,
};
use system_integration::{add_recent_document, get_html_open_with, set_html_open_with};
use workspace::{
    cancel_workspace_index, get_document_revision, list_workspace_children, prepare_workspace_open,
    register_workspace, remove_workspace, restore_workspaces, search_workspace,
    start_workspace_index, unwatch_document, watch_document, DesktopWorkspaceState,
};

const SUPPORTED_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "html", "htm", "xhtml", "zip"];
const SUPPORTED_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp"];
const SUPPORTED_VIDEO_EXTENSIONS: &[&str] = &["mp4", "webm", "ogg", "ogv", "mov", "m4v"];
const MAX_RELATIVE_RESOURCES: usize = 64;
const MAX_RELATIVE_VIDEOS: usize = 16;
const MAX_RELATIVE_RESOURCE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_RELATIVE_VIDEO_BYTES: u64 = 512 * 1024 * 1024;
const MAX_RELATIVE_RESOURCES_TOTAL_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopOpenRequest {
    path: String,
    file_name: String,
    size: u64,
    source: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDropClassification {
    files: Vec<DesktopOpenRequest>,
    directories: Vec<String>,
    rejected: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDirectoryDocument {
    path: String,
    file_name: String,
    size: u64,
    modified_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDirectoryListing {
    path: String,
    name: String,
    files: Vec<DesktopDirectoryDocument>,
}

#[derive(Default)]
struct PendingOpenRequests(Mutex<HashMap<String, VecDeque<DesktopOpenRequest>>>);

#[derive(Default)]
struct LastFocusedWindow(Mutex<Option<String>>);

#[derive(Default)]
struct WindowDocuments(Mutex<HashMap<String, String>>);

static READER_WINDOW_SEQ: AtomicU64 = AtomicU64::new(1);

fn normalize_document_key(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum AssociationAction {
    Focus(String),
    OpenNew,
}

fn association_action(documents: &HashMap<String, String>, path: &str) -> AssociationAction {
    let key = normalize_document_key(path);
    documents
        .iter()
        .find_map(|(label, open_path)| {
            (!open_path.is_empty() && normalize_document_key(open_path) == key)
                .then(|| label.clone())
        })
        .map_or(AssociationAction::OpenNew, AssociationAction::Focus)
}

fn split_launch_requests<T>(mut requests: Vec<T>, mode: ExternalOpenMode) -> (Vec<T>, Vec<T>) {
    if requests.is_empty() || mode == ExternalOpenMode::CurrentWindow {
        return (requests, Vec::new());
    }
    let extras = requests.split_off(1);
    (requests, extras)
}

fn present_webview_window(window: &tauri::WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    // Never call WebviewWindow::set_focus on Windows. tao injects a synthetic
    // Alt key when SetForegroundWindow fails, which sticks the shell in menu mode.
    activate_without_alt_hack(window);
}

#[cfg(windows)]
fn activate_without_alt_hack(window: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{BringWindowToTop, SetForegroundWindow};
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    unsafe {
        let _ = SetForegroundWindow(hwnd);
        let _ = BringWindowToTop(hwnd);
    }
}

#[cfg(not(windows))]
fn activate_without_alt_hack(window: &tauri::WebviewWindow) {
    let _ = window.set_focus();
}

#[cfg(windows)]
fn claim_foreground(window: &tauri::WebviewWindow) -> bool {
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, GetForegroundWindow, GetWindowThreadProcessId,
        SetForegroundWindow,
    };

    let Ok(target) = window.hwnd() else {
        return false;
    };
    const ASFW_ANY: u32 = u32::MAX;
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
        let foreground = GetForegroundWindow();
        let foreground_thread = if foreground.is_invalid() {
            0
        } else {
            GetWindowThreadProcessId(foreground, None)
        };
        let current_thread = GetCurrentThreadId();
        let attached = foreground_thread != 0
            && foreground_thread != current_thread
            && AttachThreadInput(current_thread, foreground_thread, true).as_bool();
        let claimed = SetForegroundWindow(target).as_bool();
        if attached {
            let _ = AttachThreadInput(current_thread, foreground_thread, false);
        }
        claimed
    }
}

#[cfg(windows)]
fn set_foreground_lock(lock: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{
        LockSetForegroundWindow, LSFW_LOCK, LSFW_UNLOCK,
    };
    unsafe {
        let _ = LockSetForegroundWindow(if lock { LSFW_LOCK } else { LSFW_UNLOCK });
    }
}

fn enqueue_open_request(app: &tauri::AppHandle, request: DesktopOpenRequest) -> bool {
    enqueue_window_request(app, "main", request)
}

fn drain_window_requests(
    queues: &mut HashMap<String, VecDeque<DesktopOpenRequest>>,
    label: &str,
) -> Vec<DesktopOpenRequest> {
    queues
        .remove(label)
        .unwrap_or_default()
        .into_iter()
        .collect()
}

fn enqueue_window_request(
    app: &tauri::AppHandle,
    label: &str,
    request: DesktopOpenRequest,
) -> bool {
    let state = app.state::<PendingOpenRequests>();
    let Ok(mut queue) = state.0.lock() else {
        return false;
    };
    queue
        .entry(label.to_string())
        .or_default()
        .push_back(request);
    true
}

fn select_current_window(last_focused: Option<&str>, labels: &[String]) -> Option<String> {
    last_focused
        .filter(|label| labels.iter().any(|candidate| candidate == label))
        .map(str::to_string)
        .or_else(|| {
            labels
                .iter()
                .find(|label| label.as_str() == "main")
                .cloned()
        })
        .or_else(|| labels.iter().min().cloned())
}

fn current_reader_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    let state = app.state::<LastFocusedWindow>();
    let last = state.0.lock().ok().and_then(|label| label.clone());
    let windows = app.webview_windows();
    let labels = windows.keys().cloned().collect::<Vec<_>>();
    select_current_window(last.as_deref(), &labels).and_then(|label| windows.get(&label).cloned())
}

fn open_reader_window_impl(
    app: &tauri::AppHandle,
    path: &Path,
    request: &DesktopOpenRequest,
    reuse_window: bool,
) -> Result<(), String> {
    allow_request(app, path)?;
    let documents = app.state::<WindowDocuments>();
    let existing_label = if reuse_window {
        let guard = documents
            .0
            .lock()
            .map_err(|_| "窗口文档映射不可用".to_string())?;
        match association_action(&guard, &request.path) {
            AssociationAction::Focus(label) => Some(label),
            AssociationAction::OpenNew => None,
        }
    } else {
        None
    };
    if let Some(label) = existing_label {
        if let Some(window) = app.get_webview_window(&label) {
            present_webview_window(&window);
            return Ok(());
        }
        if let Ok(mut guard) = documents.0.lock() {
            guard.remove(&label);
        }
    }

    let label = {
        let windows = app.webview_windows();
        loop {
            let candidate = format!(
                "reader-{}",
                READER_WINDOW_SEQ.fetch_add(1, Ordering::Relaxed)
            );
            if !windows.contains_key(&candidate) {
                break candidate;
            }
        }
    };
    let script = format!(
        "globalThis.__LIGHTPAGE_DOCUMENT_PATH__ = {};",
        serde_json::to_string(&request.path)
            .map_err(|error| format!("无法编码文件路径：{error}"))?
    );
    let reader_count = app
        .webview_windows()
        .keys()
        .filter(|existing| existing.starts_with("reader-"))
        .count()
        + 1;
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(&request.file_name)
        .inner_size(1100.0, 760.0)
        .min_inner_size(720.0, 520.0)
        .resizable(true)
        .center()
        .initialization_script(script)
        .build()
        .map_err(|error| format!("无法创建阅读窗口：{error}"))?;
    if let Ok(mut guard) = documents.0.lock() {
        guard.insert(label.clone(), request.path.clone());
    }
    // A minimized window reports (-32000, -32000); cascading from it puts the
    // new window off-screen, so only cascade from a window that is on screen.
    let anchor = app
        .get_webview_window("main")
        .into_iter()
        .chain(app.webview_windows().into_values())
        .find(|candidate| {
            candidate.label() != label
                && candidate.is_visible().unwrap_or(false)
                && !candidate.is_minimized().unwrap_or(true)
        });
    if let Some(position) = anchor.and_then(|anchor| anchor.outer_position().ok()) {
        let offset = 28 * reader_count as i32;
        let target = PhysicalPosition::new(position.x + offset, position.y + offset);
        let on_screen = app
            .monitor_from_point(target.x as f64, target.y as f64)
            .ok()
            .flatten()
            .is_some();
        if on_screen {
            let _ = window.set_position(target);
        }
    }
    present_webview_window(&window);
    Ok(())
}

fn open_association_requests(app: tauri::AppHandle, requests: Vec<(PathBuf, DesktopOpenRequest)>) {
    let mode = app
        .state::<OpenPreferences>()
        .0
        .lock()
        .map(|mode| *mode)
        .unwrap_or_default();
    let target = current_reader_window(&app);
    // Runs on the UI thread inside WM_COPYDATA, while Explorer's second process
    // still owns the foreground. Take it before SendMessage returns. Creating
    // the WebView here deadlocks WebView2, so that happens after the handler.
    #[cfg(windows)]
    let claimed = target.as_ref().is_some_and(claim_foreground);
    #[cfg(windows)]
    if claimed {
        set_foreground_lock(true);
    }
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(100));
        #[cfg(windows)]
        set_foreground_lock(false);
        for (path, request) in requests {
            if allow_request(&app, &path).is_err() {
                continue;
            }
            if mode == ExternalOpenMode::NewWindow
                && open_reader_window_impl(&app, &path, &request, true).is_ok()
            {
                continue;
            }
            // Re-resolve if the selected window was closed during launch.
            let window = target
                .as_ref()
                .and_then(|window| app.get_webview_window(window.label()))
                .or_else(|| current_reader_window(&app));
            if let Some(window) = window {
                if enqueue_window_request(&app, window.label(), request) {
                    let _ = app.emit_to(window.label(), "desktop-open-requested", ());
                    present_webview_window(&window);
                }
            } else {
                let _ = open_reader_window_impl(&app, &path, &request, true);
            }
        }
    });
}

fn validate_source(source: &str) -> Result<&str, String> {
    match source {
        "launch" | "association" | "picker" | "workspace" | "drop" => Ok(source),
        _ => Err("不支持的文件来源".to_string()),
    }
}

pub(crate) fn validate_open_path(
    path: impl AsRef<Path>,
    source: &str,
) -> Result<(PathBuf, DesktopOpenRequest), String> {
    validate_source(source)?;
    let canonical =
        fs::canonicalize(path.as_ref()).map_err(|_| "文件不存在或无法访问".to_string())?;
    let metadata = fs::metadata(&canonical).map_err(|_| "无法读取文件信息".to_string())?;
    if !metadata.is_file() {
        return Err("所选路径不是普通文件".to_string());
    }

    let extension = canonical
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| "文件缺少受支持的扩展名".to_string())?;
    if extension == "rar" {
        return Err("请转换为 ZIP".to_string());
    }
    if !SUPPORTED_EXTENSIONS.contains(&extension.as_str()) {
        return Err("当前仅支持 Markdown 和 HTML 文件".to_string());
    }

    let file_name = canonical
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "文件名无法识别".to_string())?
        .to_string();
    let path_string = canonical.to_string_lossy().into_owned();
    Ok((
        canonical,
        DesktopOpenRequest {
            path: path_string,
            file_name,
            size: metadata.len(),
            source: source.to_string(),
        },
    ))
}

fn requests_from_args<I, S>(args: I, source: &str) -> Vec<(PathBuf, DesktopOpenRequest)>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut seen = HashSet::new();
    args.into_iter()
        .filter_map(|arg| validate_open_path(arg.as_ref(), source).ok())
        .filter(|(path, _)| seen.insert(path.clone()))
        .collect()
}

pub(crate) fn allow_request(app: &tauri::AppHandle, path: &Path) -> Result<(), String> {
    app.fs_scope()
        .allow_file(path)
        .map_err(|error| format!("无法授权文件访问：{error}"))
}

fn resolve_relative_resource_paths(
    document_path: impl AsRef<Path>,
    relative_paths: Vec<String>,
    archive_cache: Option<&Path>,
) -> Result<HashMap<String, PathBuf>, String> {
    let document = fs::canonicalize(document_path.as_ref())
        .map_err(|_| "Markdown 文件不存在或无法访问".to_string())?;
    let document_dir = document
        .parent()
        .ok_or_else(|| "无法确定 Markdown 文件所在目录".to_string())?;
    let in_archive = archive_cache.is_some_and(|cache| document_dir.starts_with(cache));
    let mut total_bytes = 0_u64;
    let mut resolved = HashMap::new();
    let mut video_count = 0_usize;

    for relative_path in relative_paths.into_iter().take(MAX_RELATIVE_RESOURCES) {
        let candidate = Path::new(&relative_path);
        if relative_path.contains('\0') {
            continue;
        }
        let Some(relative_root) = relative_resource_root(document_dir, candidate) else {
            continue;
        };
        let Ok(canonical) = fs::canonicalize(document_dir.join(candidate)) else {
            continue;
        };
        let extension = canonical
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase);
        let extension = extension.as_deref();
        let is_image = extension.is_some_and(|value| SUPPORTED_IMAGE_EXTENSIONS.contains(&value));
        let is_video = extension.is_some_and(|value| SUPPORTED_VIDEO_EXTENSIONS.contains(&value));
        if !is_image && !is_video {
            continue;
        }
        let allowed_root = if is_image && !in_archive {
            relative_root
        } else {
            document_dir
        };
        if !canonical.starts_with(allowed_root) {
            continue;
        }
        if is_video && video_count >= MAX_RELATIVE_VIDEOS {
            continue;
        }
        let Ok(metadata) = fs::metadata(&canonical) else {
            continue;
        };
        let max_bytes = if is_video {
            MAX_RELATIVE_VIDEO_BYTES
        } else {
            MAX_RELATIVE_RESOURCE_BYTES
        };
        if !metadata.is_file() || metadata.len() > max_bytes {
            continue;
        }
        if is_image {
            if total_bytes.saturating_add(metadata.len()) > MAX_RELATIVE_RESOURCES_TOTAL_BYTES {
                break;
            }
            total_bytes += metadata.len();
        }
        if is_video {
            video_count += 1;
        }
        resolved.insert(relative_path, canonical);
    }

    Ok(resolved)
}

fn relative_resource_root<'a>(mut root: &'a Path, candidate: &Path) -> Option<&'a Path> {
    let mut depth = 0;
    for component in candidate.components() {
        match component {
            Component::Normal(_) => depth += 1,
            Component::ParentDir if depth == 0 => root = root.parent()?,
            Component::ParentDir => depth -= 1,
            Component::CurDir => (),
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(root)
}

#[tauri::command]
fn prepare_open_request(
    app: tauri::AppHandle,
    path: String,
    source: String,
) -> Result<DesktopOpenRequest, String> {
    let (canonical, request) = validate_open_path(path, &source)?;
    allow_request(&app, &canonical)?;
    Ok(request)
}

#[tauri::command]
fn resolve_relative_resources(
    app: tauri::AppHandle,
    document_path: String,
    relative_paths: Vec<String>,
) -> Result<HashMap<String, String>, String> {
    let archive_cache = app
        .path()
        .app_cache_dir()
        .ok()
        .and_then(|cache| fs::canonicalize(cache.join("archives")).ok());
    let resources =
        resolve_relative_resource_paths(document_path, relative_paths, archive_cache.as_deref())?;
    let mut allowed = HashMap::new();
    for (source, path) in resources {
        allow_request(&app, &path)?;
        let is_video = path
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase)
            .is_some_and(|value| SUPPORTED_VIDEO_EXTENSIONS.contains(&value.as_str()));
        if is_video {
            app.asset_protocol_scope()
                .allow_file(&path)
                .map_err(|error| format!("无法授权视频资源访问：{error}"))?;
        }
        allowed.insert(source, path.to_string_lossy().into_owned());
    }
    Ok(allowed)
}

#[tauri::command]
fn take_pending_open_requests(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, PendingOpenRequests>,
) -> Result<Vec<DesktopOpenRequest>, String> {
    let mut queue = state
        .0
        .lock()
        .map_err(|_| "打开文件队列不可用".to_string())?;
    Ok(drain_window_requests(&mut queue, window.label()))
}

#[tauri::command]
fn classify_drop_paths(
    app: tauri::AppHandle,
    paths: Vec<String>,
) -> Result<DesktopDropClassification, String> {
    let mut seen = HashSet::new();
    let mut files = Vec::new();
    let mut directories = Vec::new();
    let mut rejected = 0usize;
    let mut message = None;
    for path in paths.into_iter().take(100) {
        let Ok(canonical) = fs::canonicalize(path) else {
            rejected += 1;
            continue;
        };
        if !seen.insert(canonical.clone()) {
            continue;
        }
        if canonical.is_dir() {
            directories.push(canonical.to_string_lossy().into_owned());
            continue;
        }
        match validate_open_path(&canonical, "drop") {
            Ok((approved, request)) if allow_request(&app, &approved).is_ok() => {
                files.push(request)
            }
            Err(error) if error == "请转换为 ZIP" => {
                rejected += 1;
                message = Some(error);
            }
            _ => rejected += 1,
        }
    }
    Ok(DesktopDropClassification {
        files,
        directories,
        rejected,
        message,
    })
}

fn list_directory_documents_impl(
    path: impl AsRef<Path>,
) -> Result<DesktopDirectoryListing, String> {
    let canonical =
        fs::canonicalize(path.as_ref()).map_err(|_| "目录不存在或无法访问".to_string())?;
    let directory = if canonical.is_file() {
        canonical
            .parent()
            .ok_or_else(|| "无法确定文件所在目录".to_string())?
            .to_path_buf()
    } else if canonical.is_dir() {
        canonical
    } else {
        return Err("所选路径不是目录或普通文件".to_string());
    };

    let mut files = Vec::new();
    let entries = fs::read_dir(&directory).map_err(|_| "无法读取当前目录".to_string())?;
    for entry in entries.flatten().take(2_000) {
        if entry.file_type().is_ok_and(|kind| kind.is_symlink()) {
            continue;
        }
        let Ok((canonical_file, request)) = validate_open_path(entry.path(), "picker") else {
            continue;
        };
        if canonical_file.parent() != Some(directory.as_path()) {
            continue;
        }
        files.push(DesktopDirectoryDocument {
            path: request.path,
            file_name: request.file_name,
            size: request.size,
            modified_at: fs::metadata(&canonical_file)
                .ok()
                .and_then(|metadata| metadata.modified().ok())
                .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis().min(u64::MAX as u128) as u64),
        });
    }
    files.sort_by(|left, right| {
        left.file_name
            .to_lowercase()
            .cmp(&right.file_name.to_lowercase())
    });
    let name = directory
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("目录")
        .to_string();
    Ok(DesktopDirectoryListing {
        path: directory.to_string_lossy().into_owned(),
        name,
        files,
    })
}

#[tauri::command]
fn list_directory_documents(path: String) -> Result<DesktopDirectoryListing, String> {
    list_directory_documents_impl(path)
}

#[tauri::command]
async fn open_reader_window(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let (canonical, request) = validate_open_path(path, "picker")?;
    open_reader_window_impl(&app, &canonical, &request, false)
}

#[tauri::command]
fn set_window_document(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, WindowDocuments>,
    path: Option<String>,
    title: String,
) -> Result<(), String> {
    let _ = window.set_title(&title);
    let mut documents = state
        .0
        .lock()
        .map_err(|_| "窗口文档映射不可用".to_string())?;
    let label = window.label().to_string();
    match path {
        Some(path) if !path.is_empty() => {
            documents.insert(label, path);
        }
        _ => {
            documents.insert(label, String::new());
        }
    }
    Ok(())
}

#[tauri::command]
fn current_window_document(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, WindowDocuments>,
) -> Result<Option<String>, String> {
    let documents = state
        .0
        .lock()
        .map_err(|_| "窗口文档映射不可用".to_string())?;
    Ok(documents.get(window.label()).cloned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let requests = requests_from_args(args.into_iter().skip(1), "association");
            if requests.is_empty() {
                if let Some(window) = app.get_webview_window("main") {
                    #[cfg(windows)]
                    {
                        let _ = claim_foreground(&window);
                    }
                    present_webview_window(&window);
                }
                return;
            }
            open_association_requests(app.clone(), requests);
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_filter(|label| label == "main")
                .build(),
        )
        .manage(PendingOpenRequests::default())
        .manage(OpenPreferences::default())
        .manage(LastFocusedWindow::default())
        .manage(WindowDocuments::default())
        .manage(DesktopWorkspaceState::default())
        .manage(ArchiveImportState::default())
        .setup(|app| {
            let config = app.path().app_config_dir()?.join("external-open-mode.json");
            let mode = open_preferences::load_mode(&config);
            *app.state::<OpenPreferences>()
                .0
                .lock()
                .map_err(|_| "打开方式配置不可用")? = mode;
            let requests = requests_from_args(
                env::args_os()
                    .skip(1)
                    .map(|value| value.to_string_lossy().into_owned()),
                "launch",
            );
            let allowed = requests
                .into_iter()
                .filter(|(path, _)| allow_request(app.handle(), path).is_ok())
                .collect::<Vec<_>>();
            let (main_requests, extra_requests) = split_launch_requests(allowed, mode);
            {
                let state = app.state::<PendingOpenRequests>();
                let mut queue = state.0.lock().map_err(|_| "打开文件队列不可用")?;
                queue
                    .entry("main".to_string())
                    .or_default()
                    .extend(main_requests.into_iter().map(|(_, request)| request));
            }
            for (path, request) in extra_requests {
                if open_reader_window_impl(app.handle(), &path, &request, true).is_err() {
                    let _ = enqueue_open_request(app.handle(), request);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                if let Ok(mut last) = app.state::<LastFocusedWindow>().0.lock() {
                    *last = Some(window.label().to_string());
                }
            } else if matches!(event, tauri::WindowEvent::Destroyed) {
                app.state::<DesktopWorkspaceState>()
                    .close_document_watches(window.label());
                if let Ok(mut documents) = app.state::<WindowDocuments>().0.lock() {
                    documents.remove(window.label());
                }
                if let Ok(mut queue) = app.state::<PendingOpenRequests>().0.lock() {
                    queue.remove(window.label());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_external_open_mode,
            set_external_open_mode,
            prepare_open_request,
            resolve_relative_resources,
            take_pending_open_requests,
            classify_drop_paths,
            list_directory_documents,
            open_reader_window,
            set_window_document,
            current_window_document,
            register_workspace,
            restore_workspaces,
            remove_workspace,
            list_workspace_children,
            prepare_workspace_open,
            get_document_revision,
            watch_document,
            unwatch_document,
            start_workspace_index,
            cancel_workspace_index,
            search_workspace,
            set_html_open_with,
            get_html_open_with,
            add_recent_document,
            import_zip_archive,
            cancel_zip_import,
            remove_zip_archive
        ]);

    builder
        .run(tauri::generate_context!())
        .expect("LightPage failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root() -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = env::temp_dir().join(format!("lightpage-tests-{suffix}"));
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn accepts_supported_extensions_case_insensitively_and_unicode_paths() {
        let root = temp_root();
        let markdown = root.join("中文 文件.MD");
        let html = root.join("report.HTML");
        fs::write(&markdown, b"# test").unwrap();
        fs::write(&html, b"<h1>test</h1>").unwrap();

        let (_, md_request) = validate_open_path(&markdown, "picker").unwrap();
        let (_, html_request) = validate_open_path(&html, "launch").unwrap();
        assert_eq!(md_request.file_name, "中文 文件.MD");
        assert_eq!(html_request.file_name, "report.HTML");

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_missing_directories_and_unsupported_files() {
        let root = temp_root();
        let unsupported = root.join("notes.txt");
        fs::write(&unsupported, b"test").unwrap();

        assert!(validate_open_path(root.join("missing.md"), "picker").is_err());
        assert!(validate_open_path(&root, "picker").is_err());
        assert!(validate_open_path(&unsupported, "picker").is_err());
        assert!(validate_open_path(&unsupported, "unknown").is_err());

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn argument_requests_are_deduplicated_and_ignore_invalid_entries() {
        let root = temp_root();
        let markdown = root.join("notes.markdown");
        let unsupported = root.join("notes.txt");
        fs::write(&markdown, b"# test").unwrap();
        fs::write(&unsupported, b"test").unwrap();

        let args = vec![
            markdown.to_string_lossy().into_owned(),
            markdown.to_string_lossy().into_owned(),
            unsupported.to_string_lossy().into_owned(),
        ];
        let requests = requests_from_args(args, "association");
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].1.source, "association");

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn resolves_relative_images_from_the_document_and_explicit_parent_directories() {
        let root = temp_root();
        let package_dir = root.join("package");
        let article_dir = package_dir.join("article");
        let image_dir = article_dir.join("windows");
        fs::create_dir_all(&image_dir).unwrap();
        let markdown = article_dir.join("guide.md");
        let cover = article_dir.join("首页.jpg");
        let screenshot = image_dir.join("Windows-首页.png");
        let unsupported = article_dir.join("notes.txt");
        let parent_image = package_dir.join("首页.jpg");
        let ancestor_image = root.join("outside.png");
        fs::write(&markdown, b"# guide").unwrap();
        fs::write(&cover, b"jpg").unwrap();
        fs::write(&screenshot, b"png").unwrap();
        fs::write(&unsupported, b"text").unwrap();
        fs::write(&parent_image, b"parent jpg").unwrap();
        fs::write(&ancestor_image, b"ancestor png").unwrap();

        let resources = resolve_relative_resource_paths(
            &markdown,
            vec![
                "首页.jpg".to_string(),
                "windows/Windows-首页.png".to_string(),
                "notes.txt".to_string(),
                "../首页.jpg".to_string(),
                "./../../outside.png".to_string(),
                ancestor_image.to_string_lossy().into_owned(),
                "missing.png".to_string(),
            ],
            None,
        )
        .unwrap();

        assert_eq!(resources.len(), 4);
        assert_eq!(resources["首页.jpg"], fs::canonicalize(cover).unwrap());
        assert_eq!(
            resources["windows/Windows-首页.png"],
            fs::canonicalize(screenshot).unwrap()
        );
        assert_eq!(
            resources["../首页.jpg"],
            fs::canonicalize(parent_image).unwrap()
        );
        assert_eq!(
            resources["./../../outside.png"],
            fs::canonicalize(ancestor_image).unwrap()
        );

        let archive_cache = fs::canonicalize(&root).unwrap();
        let archive_resources = resolve_relative_resource_paths(
            &markdown,
            vec!["首页.jpg".to_string(), "../首页.jpg".to_string()],
            Some(&archive_cache),
        )
        .unwrap();
        assert_eq!(
            archive_resources.keys().collect::<Vec<_>>(),
            vec!["首页.jpg"]
        );

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn resolves_only_safe_relative_videos_below_the_document_directory() {
        let root = temp_root();
        let article_dir = root.join("renders");
        fs::create_dir_all(&article_dir).unwrap();
        let markdown = article_dir.join("article.md");
        let promo = article_dir.join("LightPage-v1.5.2-promo.mp4");
        fs::write(&markdown, b"# article").unwrap();
        fs::write(&promo, b"mp4").unwrap();
        fs::write(root.join("outside.mp4"), b"mp4").unwrap();

        let resources = resolve_relative_resource_paths(
            &markdown,
            vec![
                "./LightPage-v1.5.2-promo.mp4".to_string(),
                "../outside.mp4".to_string(),
            ],
            None,
        )
        .unwrap();

        assert_eq!(resources.len(), 1);
        assert_eq!(
            resources["./LightPage-v1.5.2-promo.mp4"],
            fs::canonicalize(promo).unwrap()
        );

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn lists_only_supported_documents_in_the_current_directory() {
        let root = temp_root();
        fs::write(root.join("B.html"), b"<p>b</p>").unwrap();
        fs::write(root.join("a.md"), b"# a").unwrap();
        fs::write(root.join("ignored.txt"), b"ignored").unwrap();
        fs::create_dir(root.join("nested")).unwrap();
        fs::write(root.join("nested").join("nested.md"), b"# nested").unwrap();

        let listing = list_directory_documents_impl(root.join("a.md")).unwrap();
        let names = listing
            .files
            .iter()
            .map(|item| item.file_name.as_str())
            .collect::<Vec<_>>();
        assert_eq!(names, vec!["a.md", "B.html"]);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn same_path_focuses_the_existing_window() {
        let mut documents = HashMap::new();
        documents.insert("main".to_string(), r"C:\Docs\Notes.MD".to_string());
        documents.insert("reader-1".to_string(), String::new());
        assert_eq!(
            association_action(&documents, "C:/docs/notes.md"),
            AssociationAction::Focus("main".to_string())
        );
        assert_eq!(
            association_action(&documents, "C:/docs/other.md"),
            AssociationAction::OpenNew
        );
    }

    #[test]
    fn current_window_uses_last_active_window_and_handles_closed_windows() {
        let labels = vec!["main".to_string(), "reader-1".to_string()];
        assert_eq!(
            select_current_window(Some("reader-1"), &labels).as_deref(),
            Some("reader-1")
        );
        assert_eq!(
            select_current_window(Some("closed"), &labels).as_deref(),
            Some("main")
        );
        assert_eq!(
            select_current_window(None, &labels).as_deref(),
            Some("main")
        );
        assert_eq!(
            select_current_window(Some("main"), &labels[1..]).as_deref(),
            Some("reader-1")
        );
        assert_eq!(select_current_window(None, &[]), None);
    }

    #[test]
    fn launch_keeps_only_the_first_file_on_the_main_window() {
        let (main, extras) =
            split_launch_requests(vec!["a.md", "b.md", "c.md"], ExternalOpenMode::NewWindow);
        assert_eq!(main, vec!["a.md"]);
        assert_eq!(extras, vec!["b.md", "c.md"]);
        let (empty_main, empty_extras) =
            split_launch_requests::<String>(Vec::new(), ExternalOpenMode::NewWindow);
        assert!(empty_main.is_empty());
        assert!(empty_extras.is_empty());
    }

    #[test]
    fn default_launch_queues_all_files_without_creating_extra_windows() {
        let (current, extra) =
            split_launch_requests(vec!["a.md", "b.md"], ExternalOpenMode::default());
        assert_eq!(current, vec!["a.md", "b.md"]);
        assert!(extra.is_empty());
    }

    #[test]
    fn pending_requests_stay_ordered_and_are_consumed_only_by_the_target_window() {
        let request = |path: &str| DesktopOpenRequest {
            path: path.to_string(),
            file_name: path.to_string(),
            size: 1,
            source: "association".to_string(),
        };
        let mut queues = HashMap::from([
            (
                "reader-1".to_string(),
                VecDeque::from([request("first.md"), request("second.md")]),
            ),
            ("main".to_string(), VecDeque::from([request("main.md")])),
        ]);
        assert!(drain_window_requests(&mut queues, "reader-2").is_empty());
        assert_eq!(
            drain_window_requests(&mut queues, "main"),
            vec![request("main.md")]
        );
        assert_eq!(
            drain_window_requests(&mut queues, "reader-1"),
            vec![request("first.md"), request("second.md")]
        );
        assert!(drain_window_requests(&mut queues, "reader-1").is_empty());
    }
}

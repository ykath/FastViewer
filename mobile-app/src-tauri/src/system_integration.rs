use std::{fs, path::Path};

#[cfg(windows)]
use std::{ffi::c_void, os::windows::ffi::OsStrExt};
#[cfg(windows)]
use windows::Win32::UI::Shell::{SHAddToRecentDocs, SHARD_PATHW};
#[cfg(windows)]
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

use crate::validate_open_path;

#[cfg(windows)]
const HTML_PROG_ID: &str = "LightPage.HTML";

#[tauri::command]
pub fn add_recent_document(path: String) -> Result<(), String> {
    let (canonical, _) = validate_open_path(path, "workspace")?;
    add_recent_document_impl(&canonical)
}

#[cfg(windows)]
pub fn remove_legacy_html_open_with() -> std::io::Result<()> {
    use std::io::ErrorKind::NotFound;
    use winreg::enums::{KEY_READ, KEY_WRITE};

    let current_user = RegKey::predef(HKEY_CURRENT_USER);
    let classes = match current_user.open_subkey_with_flags("Software\\Classes", KEY_READ | KEY_WRITE) {
        Ok(key) => key,
        Err(error) if error.kind() == NotFound => return Ok(()),
        Err(error) => return Err(error),
    };

    remove_html_entries(&classes)
}

#[cfg(windows)]
fn remove_html_entries(classes: &RegKey) -> std::io::Result<()> {
    use std::io::ErrorKind::NotFound;
    use winreg::enums::KEY_WRITE;

    for extension in [".html", ".htm", ".xhtml"] {
        match classes.open_subkey_with_flags(format!("{extension}\\OpenWithProgids"), KEY_WRITE) {
            Ok(key) => match key.delete_value(HTML_PROG_ID) {
                Err(error) if error.kind() != NotFound => return Err(error),
                _ => {}
            },
            Err(error) if error.kind() != NotFound => return Err(error),
            _ => {}
        }
    }
    match classes.delete_subkey_all(HTML_PROG_ID) {
        Err(error) if error.kind() != NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(windows)]
fn add_recent_document_impl(path: &Path) -> Result<(), String> {
    if !fs::metadata(path).is_ok_and(|metadata| metadata.is_file()) {
        return Err("最近文档不存在或无法访问".to_string());
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        SHAddToRecentDocs(SHARD_PATHW.0 as u32, Some(wide.as_ptr() as *const c_void));
    }
    Ok(())
}

#[cfg(not(windows))]
fn add_recent_document_impl(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use winreg::enums::{KEY_READ, KEY_WRITE};

    #[test]
    fn removes_only_lightpage_entries_and_can_run_twice() {
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let name = format!("Software\\FastViewerHtmlMigrationTest-{}", std::process::id());
        let (test_key, _) = root.create_subkey(&name).unwrap();
        let association = ".html\\OpenWithProgids";
        let (open_with, _) = test_key.create_subkey(association).unwrap();
        open_with.set_value(HTML_PROG_ID, &"old").unwrap();
        open_with.set_value("AnotherViewer.HTML", &"keep").unwrap();
        test_key.create_subkey("LightPage.HTML\\shell\\open\\command").unwrap().0.set_value("", &"old").unwrap();
        let classes = root.open_subkey_with_flags(&name, KEY_READ | KEY_WRITE).unwrap();

        let first = remove_html_entries(&classes);
        let second = remove_html_entries(&classes);
        let lightpage = classes.open_subkey(HTML_PROG_ID);
        let old_value = open_with.get_value::<String, _>(HTML_PROG_ID);
        let other = open_with.get_value::<String, _>("AnotherViewer.HTML");
        root.delete_subkey_all(&name).unwrap();

        first.unwrap();
        second.unwrap();
        assert!(lightpage.is_err());
        assert!(old_value.is_err());
        assert_eq!(other.unwrap(), "keep");
    }
}

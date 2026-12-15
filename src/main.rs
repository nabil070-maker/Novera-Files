#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::{
    fs,
    io::Read,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
    time::UNIX_EPOCH,
};

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    modified: u64,
    ext: String,
}

#[derive(Serialize)]
struct Place {
    name: String,
    path: String,
}

fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

#[tauri::command]
fn list_dir(path: String, show_hidden: bool) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for item in fs::read_dir(&path).map_err(|e| e.to_string())?.flatten() {
        let Ok(md) = item.metadata() else { continue };
        // 0x2 = hidden, 0x4 = system
        if !show_hidden && md.file_attributes() & 0x6 != 0 {
            continue;
        }
        let p = item.path();
        out.push(Entry {
            name: item.file_name().to_string_lossy().into_owned(),
            path: p.to_string_lossy().into_owned(),
            is_dir: md.is_dir(),
            size: md.len(),
            modified: md
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
            ext: p
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default(),
        });
    }
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

#[tauri::command]
fn drives() -> Vec<Place> {
    (b'A'..=b'Z')
        .map(|c| format!("{}:\\", c as char))
        .filter(|p| Path::new(p).exists())
        .map(|p| Place { name: format!("Local Disk ({}:)", &p[..1]), path: p })
        .collect()
}

#[tauri::command]
fn places() -> Vec<Place> {
    let home = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"]
        .iter()
        .map(|n| (*n, home.join(n)))
        .filter(|(_, p)| p.exists())
        .map(|(n, p)| Place { name: n.to_string(), path: p.to_string_lossy().into_owned() })
        .collect()
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    let mut buf = Vec::new();
    fs::File::open(&path)
        .map_err(|e| e.to_string())?
        .take(256 * 1024)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    Command::new("explorer").arg(&path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            // Portable: all WebView2 data lives next to the exe
            let data = exe_dir().join("data").join("webview");
            let _ = fs::create_dir_all(&data);
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                .title("Novera Files")
                .inner_size(1200.0, 760.0)
                .min_inner_size(820.0, 520.0)
                .decorations(false)
                .theme(Some(tauri::Theme::Dark))
                .center()
                .data_directory(data)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_dir, drives, places, read_text, open_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running Novera Files");
}

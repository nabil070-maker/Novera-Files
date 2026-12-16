#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Emitter;

const REPO: &str = "nabil070-maker/Novera-Files";

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    modified: u64,
    created: u64,
    ext: String,
}

#[derive(Serialize)]
struct Place {
    name: String,
    path: String,
}

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    notes: String,
}

fn ms(t: std::io::Result<SystemTime>) -> u64 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| name.to_string());
    let ext = p
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let mut n = 2;
    loop {
        let cand = dir.join(format!("{stem} ({n}){ext}"));
        if !cand.exists() {
            return cand;
        }
        n += 1;
    }
}

fn copy_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if src.is_dir() {
        fs::create_dir_all(dst)?;
        for e in fs::read_dir(src)? {
            let e = e?;
            copy_recursive(&e.path(), &dst.join(e.file_name()))?;
        }
    } else {
        fs::copy(src, dst)?;
    }
    Ok(())
}

/* ---------------- file system ---------------- */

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
            modified: ms(md.modified()),
            created: ms(md.created()),
            ext: p
                .extension()
                .map(|e| e.to_string_lossy().to_lowercase())
                .unwrap_or_default(),
        });
    }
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
    let mut out = vec![Place { name: "Home".into(), path: home.to_string_lossy().into_owned() }];
    for n in ["Desktop", "Documents", "Downloads", "Pictures", "Music", "Videos"] {
        let p = home.join(n);
        if p.exists() {
            out.push(Place { name: n.into(), path: p.to_string_lossy().into_owned() });
        }
    }
    out
}

#[tauri::command]
fn initial_path() -> Option<String> {
    std::env::args().nth(1).filter(|p| Path::new(p).is_dir())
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

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    Command::new("explorer")
        .arg(format!("/select,{path}"))
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn new_folder(parent: String, name: String) -> Result<String, String> {
    let p = unique_path(Path::new(&parent), &name);
    fs::create_dir(&p).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
fn rename_path(path: String, new_name: String) -> Result<String, String> {
    if new_name.trim().is_empty()
        || new_name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
    {
        return Err("That name isn't valid for Windows.".into());
    }
    let src = PathBuf::from(&path);
    let parent = src.parent().ok_or("Bad path")?;
    let target = parent.join(&new_name);
    let same = src.to_string_lossy().to_lowercase() == target.to_string_lossy().to_lowercase();
    if target.exists() && !same {
        return Err("An item with that name already exists.".into());
    }
    fs::rename(&src, &target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
fn trash_paths(paths: Vec<String>) -> Result<(), String> {
    trash::delete_all(paths).map_err(|e| e.to_string())
}

#[tauri::command]
fn paste_items(paths: Vec<String>, dest: String, cut: bool) -> Result<Vec<String>, String> {
    let dest = PathBuf::from(dest);
    let mut made = Vec::new();
    for p in paths {
        let src = PathBuf::from(&p);
        let name = src.file_name().ok_or("Bad path")?.to_string_lossy().into_owned();
        if src.is_dir() && dest.starts_with(&src) {
            return Err("Can't copy a folder into itself.".into());
        }
        if cut && src.parent() == Some(dest.as_path()) {
            made.push(p);
            continue;
        }
        let target = unique_path(&dest, &name);
        if cut {
            if fs::rename(&src, &target).is_err() {
                // different drive: copy then delete
                copy_recursive(&src, &target).map_err(|e| e.to_string())?;
                let r = if src.is_dir() { fs::remove_dir_all(&src) } else { fs::remove_file(&src) };
                r.map_err(|e| e.to_string())?;
            }
        } else {
            copy_recursive(&src, &target).map_err(|e| e.to_string())?;
        }
        made.push(target.to_string_lossy().into_owned());
    }
    Ok(made)
}

/* ---------------- auto-updater (public GitHub Releases, no keys) ---------------- */

struct Latest {
    version: String,
    notes: String,
    url: String,
    sha256: Option<String>,
}

fn newer(remote: &str, local: &str) -> bool {
    let parse = |v: &str| -> Vec<u64> {
        v.trim_start_matches('v')
            .split('.')
            .map(|p| {
                p.chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u64>()
                    .unwrap_or(0)
            })
            .collect()
    };
    let (r, l) = (parse(remote), parse(local));
    for i in 0..r.len().max(l.len()) {
        let a = r.get(i).copied().unwrap_or(0);
        let b = l.get(i).copied().unwrap_or(0);
        if a != b {
            return a > b;
        }
    }
    false
}

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Novera-Files-Updater")
        .build()
        .map_err(|e| e.to_string())
}

async fn fetch_latest() -> Result<Option<Latest>, String> {
    let json: serde_json::Value = http()?
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let tag = json["tag_name"].as_str().unwrap_or_default().to_string();
    if !newer(&tag, env!("CARGO_PKG_VERSION")) {
        return Ok(None);
    }
    let asset = json["assets"].as_array().and_then(|list| {
        list.iter()
            .find(|a| a["name"].as_str().map_or(false, |n| n.ends_with("setup.exe")))
    });
    let Some(asset) = asset else { return Ok(None) };
    Ok(Some(Latest {
        version: tag.trim_start_matches('v').to_string(),
        notes: json["body"].as_str().unwrap_or_default().to_string(),
        url: asset["browser_download_url"].as_str().unwrap_or_default().to_string(),
        sha256: asset["digest"]
            .as_str()
            .and_then(|d| d.strip_prefix("sha256:"))
            .map(str::to_string),
    }))
}

#[tauri::command]
async fn check_update() -> Result<Option<UpdateInfo>, String> {
    Ok(fetch_latest().await?.map(|l| UpdateInfo { version: l.version, notes: l.notes }))
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let latest = fetch_latest().await?.ok_or("You're already up to date.")?;
    let mut resp = http()?
        .get(&latest.url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let total = resp.content_length();

    let dir = std::env::temp_dir().join("NoveraFilesUpdate");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file_path = dir.join("Novera-Files-setup.exe");
    let mut file = fs::File::create(&file_path).map_err(|e| e.to_string())?;

    let mut hasher = Sha256::new();
    let mut done: usize = 0;
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        done += chunk.len();
        let _ = app.emit("update-progress", (done, total));
    }
    drop(file);

    if let Some(want) = latest.sha256 {
        let got: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !got.eq_ignore_ascii_case(&want) {
            let _ = fs::remove_file(&file_path);
            return Err("The download was corrupted. Please try again.".into());
        }
    }

    // Run the installer (per-user, shows a small progress bar, relaunches the app), then quit.
    Command::new(&file_path)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
        .map_err(|e| e.to_string())?;
    std::thread::sleep(std::time::Duration::from_millis(800));
    app.exit(0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            list_dir, drives, places, initial_path, read_text, open_path, reveal_path,
            new_folder, rename_path, trash_paths, paste_items, check_update, install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running Novera Files");
}

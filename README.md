# Novera Files

A fast, minimal, macOS-inspired file explorer for Windows 11. Rust + Tauri 2, Vercel Dark theme, Spacebar Quick Look.
Installs per-user (no admin) and updates itself from GitHub Releases.

## One-time setup (auto-updater signing)

Updates are cryptographically signed, so you generate a key pair once:

1. `cargo install tauri-cli --version "^2" --locked`
2. `cargo tauri signer generate -w novera.key`  (choose a password)
3. Open `novera.key.pub`, copy its whole contents into `src-tauri/tauri.conf.json` -> `plugins.updater.pubkey`.
4. In the same file replace `OWNER/REPO` in `endpoints` with your GitHub user and repo (the repo must be public).
5. GitHub repo -> Settings -> Secrets and variables -> Actions, add:
   - `TAURI_SIGNING_PRIVATE_KEY`  = full contents of `novera.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = the password you chose
6. Never commit `novera.key` (it is in .gitignore). If you lose it, existing installs can't be updated.

## Releasing (first release and every update)

1. Bump `version` in `src-tauri/Cargo.toml` (e.g. 0.1.0 -> 0.2.0).
2. `git commit -am "v0.2.0" && git tag v0.2.0 && git push && git push --tags`
3. GitHub Actions builds the NSIS installer, signs it, and publishes a Release with `latest.json`.
4. Installed apps check on launch and every 6 hours, show "Update available", and on click download, install and restart.

Users install once from the release's `Novera Files_x64-setup.exe`.

## Shortcuts

Space Quick Look | Enter open | Backspace up | Alt+Left/Right back/forward | F2 rename | Del recycle
Ctrl+C/X/V copy/cut/paste | Ctrl+A select all | Ctrl+Shift+N new folder | Ctrl+Shift+P preview pane
Ctrl+F search | Ctrl+H hidden files | F5 refresh

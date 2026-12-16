const { invoke, convertFileSrc } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const win = window.__TAURI__.window.getCurrentWindow();
const $ = (s) => document.querySelector(s);

const state = {
  path: "", entries: [], shown: [], sel: new Set(), cur: -1, anchor: -1,
  back: [], fwd: [], view: "list", filter: "", hidden: false,
  sort: { k: "name", dir: 1 }, clip: null, dismissed: "",
};

const IMG = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif", "ico"];
const VID = ["mp4", "webm", "mov", "m4v", "mkv"];
const AUD = ["mp3", "wav", "flac", "ogg", "m4a", "aac"];
const TXT = ["txt", "md", "json", "toml", "yaml", "yml", "rs", "js", "ts", "tsx", "jsx", "css", "html", "xml",
  "csv", "log", "ini", "py", "go", "c", "cpp", "h", "cs", "java", "sh", "ps1", "bat", "lock"];
const KIND = { png: "PNG image", jpg: "JPEG image", jpeg: "JPEG image", gif: "GIF image", webp: "WebP image", svg: "SVG image",
  bmp: "Bitmap image", ico: "Icon", pdf: "PDF document", txt: "Plain text", md: "Markdown", json: "JSON", csv: "CSV",
  mp4: "MPEG-4 video", mkv: "Matroska video", mov: "QuickTime video", webm: "WebM video", mp3: "MP3 audio", wav: "WAV audio",
  flac: "FLAC audio", zip: "ZIP archive", rar: "RAR archive", "7z": "7-Zip archive", exe: "Application", msi: "Installer",
  dll: "Library", rs: "Rust source", js: "JavaScript", ts: "TypeScript", html: "HTML", css: "CSS",
  docx: "Word document", xlsx: "Excel spreadsheet", pptx: "PowerPoint" };
const kind = (e) => (e.is_dir ? "Folder" : KIND[e.ext] || (e.ext ? e.ext.toUpperCase() + " file" : "Document"));

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtSize = (b) => {
  if (b < 1024) return b + " B";
  const u = ["KB", "MB", "GB", "TB"]; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < 3);
  return b.toFixed(b < 10 ? 1 : 0) + " " + u[i];
};
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const parentOf = (p) => { const t = p.replace(/\\+$/, ""); const i = t.lastIndexOf("\\"); return i < 0 ? p : t.slice(0, i) + (i === 2 ? "\\" : ""); };
const baseName = (p) => p.replace(/\\+$/, "").split("\\").pop() || p;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

const P = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  documents: '<path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM14 2v5h5"/>',
  downloads: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14"/>',
  pictures: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  videos: '<rect x="2" y="5" width="14" height="14" rx="2"/><path d="M22 8l-6 4 6 4z"/>',
  drive: '<rect x="2" y="13" width="20" height="8" rx="2"/><path d="M5 17h.01M2 13l3-8h14l3 8"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pane: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  newfolder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  chevl: '<path d="M15 18l-6-6 6-6"/>', chevr: '<path d="M9 18l6-6-6-6"/>', up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[n] || P.documents}</svg>`;

const folderSVG = `<svg viewBox="0 0 64 64"><path d="M6 16a5 5 0 0 1 5-5h14l6 7h22a5 5 0 0 1 5 5v26a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z" fill="#1f5fd1"/><path d="M6 24h52v26a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z" fill="#2d7bff"/></svg>`;
const fileSVG = (ext) => `<svg viewBox="0 0 64 64"><path d="M14 6h25l13 13v33a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6z" fill="#161616" stroke="#3a3a3a" stroke-width="2"/><path d="M39 6v13h13" fill="#2a2a2a"/><text x="30" y="46" text-anchor="middle" font-size="12" font-weight="600" fill="#2d7bff" font-family="Segoe UI, sans-serif">${esc((ext || "").slice(0, 4).toUpperCase())}</text></svg>`;
function icon(e) {
  if (e.is_dir) return folderSVG;
  if (state.view === "grid" && IMG.includes(e.ext) && e.size < 25_000_000) return `<img loading="lazy" src="${convertFileSrc(e.path)}">`;
  return fileSVG(e.ext);
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.id); toast.id = setTimeout(() => (t.hidden = true), 3000);
}

/* ---------- loading & navigation ---------- */
async function load(path) {
  state.entries = await invoke("list_dir", { path, showHidden: state.hidden });
  state.path = path;
  render(); crumbs(); markSide();
  $("#title").textContent = baseName(path);
}
async function go(path, push = true) {
  try {
    const prev = state.path;
    state.filter = ""; $("#search").value = "";
    state.sel = new Set(); state.cur = -1; state.anchor = -1;
    await load(path);
    if (push && prev && prev !== path) { state.back.push(prev); state.fwd = []; }
  } catch (e) { toast(String(e)); }
}
async function refresh(selectPaths = []) {
  try {
    await load(state.path);
    const idx = state.shown.map((e, i) => (selectPaths.includes(e.path) ? i : -1)).filter((i) => i >= 0);
    setSel(idx);
  } catch (e) { toast(String(e)); }
}
const goBack = () => { if (state.back.length) { state.fwd.push(state.path); go(state.back.pop(), false); } };
const goFwd = () => { if (state.fwd.length) { state.back.push(state.path); go(state.fwd.pop(), false); } };
const goUp = () => { const p = parentOf(state.path); if (p !== state.path) go(p); };
const openEntry = (e) => (e.is_dir ? go(e.path) : invoke("open_path", { path: e.path }).catch((x) => toast(String(x))));

/* ---------- rendering ---------- */
function sorted(list) {
  const { k, dir } = state.sort;
  const f = {
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
    modified: (a, b) => a.modified - b.modified,
    size: (a, b) => a.size - b.size,
    kind: (a, b) => kind(a).localeCompare(kind(b)),
  }[k];
  return [...list].sort((a, b) => (b.is_dir - a.is_dir) || dir * f(a, b));
}

function render() {
  const q = state.filter.toLowerCase();
  state.shown = sorted(state.entries.filter((e) => e.name.toLowerCase().includes(q)));
  const box = $("#files");
  box.className = state.view;
  $("#colhead").hidden = state.view !== "list";
  document.querySelectorAll("#colhead span").forEach((s) => {
    const on = s.dataset.k === state.sort.k;
    s.classList.toggle("sorted", on);
    s.dataset.arrow = state.sort.dir === 1 ? "▲" : "▼";
  });
  const cutSet = state.clip?.cut ? new Set(state.clip.paths) : null;
  box.innerHTML = state.shown.map((e, i) => `
    <div class="item row${cutSet?.has(e.path) ? " cut" : ""}" data-i="${i}">
      <div class="namecell"><span class="ico">${icon(e)}</span><span class="name">${esc(e.name)}</span></div>
      <span class="dim">${fmtDate(e.modified)}</span>
      <span class="dim">${e.is_dir ? "--" : fmtSize(e.size)}</span>
      <span class="dim">${esc(kind(e))}</span>
    </div>`).join("");
  $("#v-grid").classList.toggle("on", state.view === "grid");
  $("#v-list").classList.toggle("on", state.view === "list");
  paintSel(false);
}

function crumbs() {
  const parts = state.path.split("\\").filter(Boolean); let acc = "";
  $("#crumbs").innerHTML = parts.map((s, i) => {
    acc += (i ? "\\" : "") + s;
    return `<button data-p="${esc(i === 0 ? s + "\\" : acc)}">${esc(s)}</button>`;
  }).join('<span class="sep">›</span>');
}
function markSide() {
  document.querySelectorAll("#side button").forEach((b) => b.classList.toggle("active", b.dataset.p === state.path));
}
function status() {
  const n = state.shown.length, k = state.sel.size;
  $("#status").textContent = k ? `${k} of ${n} selected` : `${n} items`;
}

/* ---------- selection ---------- */
const selected = () => [...state.sel].sort((a, b) => a - b).map((i) => state.shown[i]).filter(Boolean);
const primary = () => state.shown[state.cur] || selected()[0];
function setSel(idxs, cur) {
  state.sel = new Set(idxs);
  state.cur = cur ?? idxs[idxs.length - 1] ?? -1;
  paintSel(true);
}
function paintSel(scroll) {
  document.querySelectorAll(".item").forEach((el) => el.classList.toggle("sel", state.sel.has(+el.dataset.i)));
  if (scroll) document.querySelector(`.item[data-i="${state.cur}"]`)?.scrollIntoView({ block: "nearest" });
  status(); pane();
  if (!$("#ql").hidden) quickLook(true);
}
function clickItem(i, ev) {
  if (ev.shiftKey && state.anchor >= 0) { const [a, b] = [state.anchor, i].sort((x, y) => x - y); setSel(range(a, b), i); }
  else if (ev.ctrlKey) { const s = new Set(state.sel); s.has(i) ? s.delete(i) : s.add(i); state.anchor = i; setSel([...s], i); }
  else { state.anchor = i; setSel([i], i); }
}
function moveSel(d, extend) {
  if (!state.shown.length) return;
  const i = state.cur < 0 ? 0 : Math.max(0, Math.min(state.shown.length - 1, state.cur + d));
  if (extend && state.anchor >= 0) { const [a, b] = [state.anchor, i].sort((x, y) => x - y); setSel(range(a, b), i); }
  else { state.anchor = i; setSel([i], i); }
}
const cols = () => {
  if (state.view === "list") return 1;
  const it = [...document.querySelectorAll(".item")]; if (!it.length) return 1;
  return it.filter((x) => x.offsetTop === it[0].offsetTop).length || 1;
};

/* ---------- preview pane ---------- */
function pane() {
  const el = $("#pane"); if (el.hidden) return;
  const sel = selected();
  if (sel.length !== 1) {
    el.innerHTML = `<div class="pane-empty">${sel.length ? sel.length + " items selected" : state.shown.length + " items"}</div>`;
    return;
  }
  const e = sel[0];
  const thumb = e.is_dir ? folderSVG : IMG.includes(e.ext) ? `<img src="${convertFileSrc(e.path)}">` : fileSVG(e.ext);
  el.innerHTML = `<div class="pane-thumb">${thumb}</div>
    <h3>${esc(e.name)}</h3><p class="dim">${esc(kind(e))}${e.is_dir ? "" : " — " + fmtSize(e.size)}</p>
    <h5>Information</h5>
    <dl><dt>Created</dt><dd>${fmtDate(e.created)}</dd><dt>Modified</dt><dd>${fmtDate(e.modified)}</dd>
    <dt>Kind</dt><dd>${esc(kind(e))}</dd><dt>Where</dt><dd>${esc(parentOf(e.path))}</dd></dl>`;
}

/* ---------- Quick Look (Spacebar) ---------- */
let qlToken = 0;
async function quickLook(show) {
  const ql = $("#ql"), body = $("#ql-body");
  if (show === false || (show === undefined && !ql.hidden)) { ql.hidden = true; body.innerHTML = ""; return; }
  const e = primary(); if (!e) return;
  const token = ++qlToken, url = convertFileSrc(e.path);
  ql.hidden = false; $("#ql-title").textContent = e.name;
  const info = `<p>${e.is_dir ? "Folder" : fmtSize(e.size)} · ${fmtDate(e.modified)}</p>`;
  if (e.is_dir) body.innerHTML = `<div><div class="ql-icon">${folderSVG}</div>${info}</div>`;
  else if (IMG.includes(e.ext)) body.innerHTML = `<img src="${url}">`;
  else if (VID.includes(e.ext)) body.innerHTML = `<video src="${url}" controls autoplay></video>`;
  else if (AUD.includes(e.ext)) body.innerHTML = `<div><div class="ql-icon">${fileSVG(e.ext)}</div><audio src="${url}" controls autoplay></audio></div>`;
  else if (e.ext === "pdf") body.innerHTML = `<iframe src="${url}"></iframe>`;
  else if (TXT.includes(e.ext)) {
    try {
      const text = await invoke("read_text", { path: e.path });
      if (token === qlToken) body.innerHTML = `<pre>${esc(text)}</pre>`;
    } catch (x) { body.innerHTML = `<p>${esc(String(x))}</p>`; }
  } else body.innerHTML = `<div><div class="ql-icon">${fileSVG(e.ext)}</div>${info}</div>`;
}

/* ---------- file operations ---------- */
function copySel(cut) {
  const s = selected(); if (!s.length) return;
  state.clip = { paths: s.map((e) => e.path), cut };
  toast(`${cut ? "Cut" : "Copied"} ${s.length} item${s.length > 1 ? "s" : ""}`);
  if (cut) render();
}
async function pasteHere() {
  if (!state.clip) return;
  const { paths, cut } = state.clip;
  try {
    const made = await invoke("paste_items", { paths, dest: state.path, cut });
    if (cut) state.clip = null;
    await refresh(made);
  } catch (e) { toast(String(e)); }
}
async function trashSel() {
  const s = selected(); if (!s.length) return;
  try { await invoke("trash_paths", { paths: s.map((e) => e.path) }); await refresh(); toast("Moved to Recycle Bin"); }
  catch (e) { toast(String(e)); }
}
async function makeFolder() {
  try {
    const p = await invoke("new_folder", { parent: state.path, name: "untitled folder" });
    await refresh([p]);
    startRename(state.cur);
  } catch (e) { toast(String(e)); }
}
function startRename(i = state.cur) {
  const e = state.shown[i];
  const el = document.querySelector(`.item[data-i="${i}"] .name`);
  if (!e || !el) return;
  const inp = document.createElement("input");
  inp.className = "rename"; inp.value = e.name;
  el.replaceChildren(inp); inp.focus();
  const dot = e.is_dir ? -1 : e.name.lastIndexOf(".");
  inp.setSelectionRange(0, dot > 0 ? dot : e.name.length);
  let done = false;
  const finish = async (ok) => {
    if (done) return; done = true;
    if (ok && inp.value && inp.value !== e.name) {
      try { const np = await invoke("rename_path", { path: e.path, newName: inp.value }); await refresh([np]); }
      catch (x) { toast(String(x)); await refresh([e.path]); }
    } else render();
  };
  inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Enter") finish(true); if (ev.key === "Escape") finish(false); };
  inp.onblur = () => finish(true);
  inp.onclick = inp.ondblclick = (ev) => ev.stopPropagation();
}

/* ---------- context menu ---------- */
const ACTIONS = {
  open: () => { const e = primary(); if (e) openEntry(e); },
  ql: () => quickLook(true),
  copy: () => copySel(false), cut: () => copySel(true), paste: pasteHere,
  rename: () => startRename(), trash: trashSel, newfolder: makeFolder,
  reveal: () => { const e = primary(); if (e) invoke("reveal_path", { path: e.path }); },
  refresh: () => refresh([...selected().map((e) => e.path)]),
};
function showMenu(x, y, items) {
  const m = $("#menu");
  m.innerHTML = items.map((it) => it === "-" ? "<hr>" :
    `<button data-a="${it.a}"${it.off ? " disabled" : ""}>${it.t}<kbd>${it.k || ""}</kbd></button>`).join("");
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 6) + "px";
  m.style.top = Math.min(y, innerHeight - r.height - 6) + "px";
}
const hideMenu = () => ($("#menu").hidden = true);

/* ---------- updater ---------- */
async function checkUpdate(manual) {
  try {
    const u = await invoke("check_update");
    if (u) { if (manual || u.version !== state.dismissed) showUpdate(u); }
    else if (manual) toast("Novera Files is up to date");
  } catch (e) { if (manual) toast("Couldn't check for updates: " + e); }
}
function showUpdate(u) {
  const b = $("#update"); b.hidden = false;
  b.innerHTML = `<div class="u-title">Update available</div>
    <div class="u-sub">Novera Files ${esc(u.version)} is ready. It will download, install and restart automatically.</div>
    <div class="u-bar" hidden><i></i></div>
    <div class="u-actions"><button id="u-later">Later</button><button id="u-now" class="primary">Update now</button></div>`;
  $("#u-later").onclick = () => { state.dismissed = u.version; b.hidden = true; };
  $("#u-now").onclick = async () => {
    $("#u-now").disabled = true; $("#u-later").disabled = true; $("#u-now").textContent = "Updating…";
    const bar = b.querySelector(".u-bar"); bar.hidden = false;
    await listen("update-progress", (ev) => {
      const [done, total] = ev.payload;
      if (total) bar.firstElementChild.style.width = Math.min(100, (done / total) * 100) + "%";
    });
    try { await invoke("install_update"); }
    catch (e) { toast("Update failed: " + e); $("#u-now").disabled = false; $("#u-later").disabled = false; $("#u-now").textContent = "Retry"; }
  };
}

/* ---------- events ---------- */
const files = $("#files");
files.addEventListener("click", (ev) => { const it = ev.target.closest(".item"); if (it) clickItem(+it.dataset.i, ev); else setSel([]); });
files.addEventListener("dblclick", (ev) => { const it = ev.target.closest(".item"); if (it) openEntry(state.shown[+it.dataset.i]); });
files.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  const it = ev.target.closest(".item");
  if (it) { const i = +it.dataset.i; if (!state.sel.has(i)) { state.anchor = i; setSel([i], i); } }
  else setSel([]);
  const has = state.sel.size > 0, one = state.sel.size === 1;
  showMenu(ev.clientX, ev.clientY, has ? [
    { t: "Open", a: "open", k: "Enter" }, { t: "Quick Look", a: "ql", k: "Space", off: !one }, "-",
    { t: "Copy", a: "copy", k: "Ctrl+C" }, { t: "Cut", a: "cut", k: "Ctrl+X" }, { t: "Paste", a: "paste", k: "Ctrl+V", off: !state.clip }, "-",
    { t: "Rename", a: "rename", k: "F2", off: !one }, { t: "Show in File Explorer", a: "reveal", off: !one },
    { t: "Move to Recycle Bin", a: "trash", k: "Del" },
  ] : [
    { t: "New Folder", a: "newfolder", k: "Ctrl+Shift+N" }, { t: "Paste", a: "paste", k: "Ctrl+V", off: !state.clip }, "-",
    { t: "Refresh", a: "refresh", k: "F5" },
  ]);
});
$("#menu").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b && !b.disabled) { hideMenu(); ACTIONS[b.dataset.a]?.(); } });
addEventListener("click", (ev) => { if (!ev.target.closest("#menu")) hideMenu(); });
addEventListener("blur", hideMenu);

for (const sel of ["#side", "#crumbs"])
  $(sel).addEventListener("click", (ev) => { const b = ev.target.closest("[data-p]"); if (b) go(b.dataset.p); });
$("#colhead").addEventListener("click", (ev) => {
  const k = ev.target.closest("[data-k]")?.dataset.k; if (!k) return;
  state.sort = { k, dir: state.sort.k === k ? -state.sort.dir : 1 };
  render();
});
$("#ql").addEventListener("click", (ev) => { if (ev.target.id === "ql") quickLook(false); });
$("#search").addEventListener("input", (ev) => { state.filter = ev.target.value; state.sel = new Set(); state.cur = -1; render(); });
$("#back").onclick = goBack; $("#fwd").onclick = goFwd; $("#up").onclick = goUp;
$("#v-grid").onclick = () => { state.view = "grid"; render(); };
$("#v-list").onclick = () => { state.view = "list"; render(); };
$("#tog-side").onclick = () => $("#side").classList.toggle("hide");
const togglePane = () => { const p = $("#pane"); p.hidden = !p.hidden; $("#tog-pane").classList.toggle("on", !p.hidden); pane(); };
$("#tog-pane").onclick = togglePane;
$("#new-folder").onclick = makeFolder;
$("#ver").onclick = () => checkUpdate(true);
$("#w-close").onclick = () => win.close();
$("#w-min").onclick = () => win.minimize();
$("#w-max").onclick = () => win.toggleMaximize();

addEventListener("keydown", (ev) => {
  const typing = document.activeElement?.tagName === "INPUT";
  if (ev.key === "Escape") { hideMenu(); if (!$("#ql").hidden) quickLook(false); else if (typing) document.activeElement.blur(); return; }
  if (ev.ctrlKey && ev.key.toLowerCase() === "f") { ev.preventDefault(); $("#search").focus(); return; }
  if (typing) return;
  const k = ev.key.toLowerCase();
  if (ev.ctrlKey && ev.shiftKey && k === "n") { ev.preventDefault(); return makeFolder(); }
  if (ev.ctrlKey && ev.shiftKey && k === "p") { ev.preventDefault(); return togglePane(); }
  if (ev.ctrlKey && k === "h") { ev.preventDefault(); state.hidden = !state.hidden; return refresh(selected().map((e) => e.path)); }
  if (ev.ctrlKey && k === "a") { ev.preventDefault(); return setSel(range(0, state.shown.length - 1), 0); }
  if (ev.ctrlKey && k === "c") { ev.preventDefault(); return copySel(false); }
  if (ev.ctrlKey && k === "x") { ev.preventDefault(); return copySel(true); }
  if (ev.ctrlKey && k === "v") { ev.preventDefault(); return pasteHere(); }
  if (ev.altKey && ev.key === "ArrowLeft") return goBack();
  if (ev.altKey && ev.key === "ArrowRight") return goFwd();
  switch (ev.key) {
    case " ": ev.preventDefault(); if (primary()) quickLook(); break;
    case "Enter": if (primary()) openEntry(primary()); break;
    case "Backspace": goUp(); break;
    case "F2": startRename(); break;
    case "F5": refresh(selected().map((e) => e.path)); break;
    case "Delete": trashSel(); break;
    case "ArrowRight": ev.preventDefault(); moveSel(1, ev.shiftKey); break;
    case "ArrowLeft": ev.preventDefault(); moveSel(-1, ev.shiftKey); break;
    case "ArrowDown": ev.preventDefault(); moveSel(cols(), ev.shiftKey); break;
    case "ArrowUp": ev.preventDefault(); moveSel(-cols(), ev.shiftKey); break;
  }
});

/* ---------- init ---------- */
(async function init() {
  document.querySelectorAll("[data-ic]").forEach((el) => (el.innerHTML = ic(el.dataset.ic)));
  const [places, drives, initial] = await Promise.all([invoke("places"), invoke("drives"), invoke("initial_path")]);
  const section = (t, list, fallback) => `<h4>${t}</h4>` + list.map((p) =>
    `<button data-p="${esc(p.path)}">${ic(fallback || p.name.toLowerCase())}<span>${esc(p.name)}</span></button>`).join("");
  $("#side").insertAdjacentHTML("beforeend", section("Favorites", places) + section("Locations", drives, "drive"));
  go(initial ?? places[1]?.path ?? places[0]?.path ?? drives[0].path);
  try { $("#ver").textContent = "v" + (await window.__TAURI__.app.getVersion()); } catch {}
  setTimeout(() => checkUpdate(false), 4000);
  setInterval(() => checkUpdate(false), 6 * 3600 * 1000);
})();

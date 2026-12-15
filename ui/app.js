const { invoke, convertFileSrc } = window.__TAURI__.core;
const win = window.__TAURI__.window.getCurrentWindow();
const $ = (s) => document.querySelector(s);

const state = { path: "", entries: [], shown: [], sel: -1, back: [], fwd: [], view: "grid", filter: "", hidden: false };
const IMG = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif", "ico"];
const VID = ["mp4", "webm", "mov", "m4v", "mkv"];
const AUD = ["mp3", "wav", "flac", "ogg", "m4a", "aac"];
const TXT = ["txt", "md", "json", "toml", "yaml", "yml", "rs", "js", "ts", "tsx", "jsx", "css", "html", "xml",
  "csv", "log", "ini", "py", "go", "c", "cpp", "h", "cs", "java", "sh", "ps1", "bat", "lock"];

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtSize = (b) => {
  if (b < 1024) return b + " B";
  const u = ["KB", "MB", "GB", "TB"]; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < 3);
  return b.toFixed(b < 10 ? 1 : 0) + " " + u[i];
};
const fmtDate = (ms) => ms ? new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
const parentOf = (p) => {
  const t = p.replace(/\\+$/, ""); const i = t.lastIndexOf("\\");
  return i < 0 ? p : t.slice(0, i) + (i === 2 ? "\\" : "");
};

const folderSVG = `<svg viewBox="0 0 64 64"><path d="M6 16a5 5 0 0 1 5-5h14l6 7h22a5 5 0 0 1 5 5v26a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z" fill="#1f5fd1"/><path d="M6 24h52v26a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z" fill="#2d7bff"/></svg>`;
const fileSVG = (ext) => `<svg viewBox="0 0 64 64"><path d="M14 6h25l13 13v33a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6z" fill="#161616" stroke="#3a3a3a" stroke-width="2"/><path d="M39 6v13h13" fill="#2a2a2a"/><text x="30" y="46" text-anchor="middle" font-size="12" font-weight="600" fill="#2d7bff" font-family="Segoe UI, sans-serif">${esc((ext || "").slice(0, 4).toUpperCase())}</text></svg>`;

function icon(e) {
  if (e.is_dir) return folderSVG;
  if (IMG.includes(e.ext) && e.size < 25_000_000) return `<img loading="lazy" src="${convertFileSrc(e.path)}">`;
  return fileSVG(e.ext);
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.id); toast.id = setTimeout(() => (t.hidden = true), 2500);
}

/* ---------- navigation ---------- */
async function go(path, push = true) {
  try {
    const entries = await invoke("list_dir", { path, showHidden: state.hidden });
    if (push && state.path) { state.back.push(state.path); state.fwd = []; }
    Object.assign(state, { path, entries, sel: -1, filter: "" });
    $("#search").value = "";
    render(); crumbs(); markSide();
  } catch (e) { toast(String(e)); }
}
const goBack = () => { if (state.back.length) { state.fwd.push(state.path); go(state.back.pop(), false); } };
const goFwd = () => { if (state.fwd.length) { state.back.push(state.path); go(state.fwd.pop(), false); } };
const goUp = () => { const p = parentOf(state.path); if (p !== state.path) go(p); };
const openEntry = (e) => (e.is_dir ? go(e.path) : invoke("open_path", { path: e.path }).catch((x) => toast(String(x))));

/* ---------- rendering ---------- */
function crumbs() {
  const parts = state.path.split("\\").filter(Boolean); let acc = "";
  $("#crumbs").innerHTML = parts.map((s, i) => {
    acc += (i ? "\\" : "") + s;
    return `<button data-p="${esc(i === 0 ? s + "\\" : acc)}">${esc(s)}</button>`;
  }).join('<span class="sep">›</span>');
}

function render() {
  const q = state.filter.toLowerCase();
  state.shown = state.entries.filter((e) => e.name.toLowerCase().includes(q));
  const box = $("#files"); box.className = state.view;
  box.innerHTML = state.shown.map((e, i) => `
    <div class="item" data-i="${i}">
      <div class="ico">${icon(e)}</div>
      <div class="name">${esc(e.name)}</div>
      <div class="meta">${e.is_dir ? "—" : fmtSize(e.size)}</div>
      <div class="meta">${fmtDate(e.modified)}</div>
    </div>`).join("");
  status();
}
const status = () => {
  const s = state.shown[state.sel];
  $("#status").textContent = `${state.shown.length} items` + (s ? `  ·  ${s.name}` : "");
};
function markSide() {
  document.querySelectorAll("#side button").forEach((b) => b.classList.toggle("active", b.dataset.p === state.path));
}

function select(i) {
  if (i < 0 || i >= state.shown.length) return;
  state.sel = i;
  document.querySelectorAll(".item.sel").forEach((x) => x.classList.remove("sel"));
  const el = document.querySelector(`.item[data-i="${i}"]`);
  el.classList.add("sel"); el.scrollIntoView({ block: "nearest" });
  status();
  if (!$("#ql").hidden) quickLook(true);
}
const move = (d) => (state.sel < 0 ? select(0) : select(Math.max(0, Math.min(state.shown.length - 1, state.sel + d))));
const cols = () => {
  if (state.view === "list") return 1;
  const it = [...document.querySelectorAll(".item")]; if (!it.length) return 1;
  return it.filter((x) => x.offsetTop === it[0].offsetTop).length || 1;
};

/* ---------- Quick Look (Spacebar) ---------- */
let qlToken = 0;
async function quickLook(show) {
  const ql = $("#ql"), body = $("#ql-body");
  if (show === false || (show === undefined && !ql.hidden)) { ql.hidden = true; body.innerHTML = ""; return; }
  const e = state.shown[state.sel]; if (!e) return;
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

/* ---------- events ---------- */
$("#files").addEventListener("click", (ev) => { const it = ev.target.closest(".item"); if (it) select(+it.dataset.i); });
$("#files").addEventListener("dblclick", (ev) => { const it = ev.target.closest(".item"); if (it) openEntry(state.shown[+it.dataset.i]); });
for (const sel of ["#side", "#crumbs"])
  $(sel).addEventListener("click", (ev) => { const b = ev.target.closest("[data-p]"); if (b) go(b.dataset.p); });
$("#ql").addEventListener("click", (ev) => { if (ev.target.id === "ql") quickLook(false); });
$("#search").addEventListener("input", (ev) => { state.filter = ev.target.value; state.sel = -1; render(); });
$("#back").onclick = goBack; $("#fwd").onclick = goFwd; $("#up").onclick = goUp;
$("#view").onclick = () => { state.view = state.view === "grid" ? "list" : "grid"; $("#view").textContent = state.view === "grid" ? "▦" : "☰"; render(); };
$("#w-close").onclick = () => win.close();
$("#w-min").onclick = () => win.minimize();
$("#w-max").onclick = () => win.toggleMaximize();

addEventListener("keydown", (ev) => {
  const typing = document.activeElement === $("#search");
  if (ev.key === "Escape") { if (!$("#ql").hidden) quickLook(false); else if (typing) $("#search").blur(); return; }
  if (ev.ctrlKey && ev.key === "f") { ev.preventDefault(); $("#search").focus(); return; }
  if (typing) return;
  if (ev.ctrlKey && ev.key === "h") { ev.preventDefault(); state.hidden = !state.hidden; go(state.path, false); return; }
  if (ev.altKey && ev.key === "ArrowLeft") return goBack();
  if (ev.altKey && ev.key === "ArrowRight") return goFwd();
  switch (ev.key) {
    case " ": ev.preventDefault(); if (state.sel >= 0) quickLook(); break;
    case "Enter": if (state.shown[state.sel]) openEntry(state.shown[state.sel]); break;
    case "Backspace": goUp(); break;
    case "ArrowRight": ev.preventDefault(); move(1); break;
    case "ArrowLeft": ev.preventDefault(); move(-1); break;
    case "ArrowDown": ev.preventDefault(); move(cols()); break;
    case "ArrowUp": ev.preventDefault(); move(-cols()); break;
  }
});

/* ---------- init ---------- */
(async function init() {
  const [places, drives] = await Promise.all([invoke("places"), invoke("drives")]);
  const section = (t, l) => `<h4>${t}</h4>` + l.map((p) => `<button data-p="${esc(p.path)}">${esc(p.name)}</button>`).join("");
  $("#side").insertAdjacentHTML("beforeend", section("Favorites", places) + section("Drives", drives));
  go(places[0]?.path ?? drives[0].path);
})();

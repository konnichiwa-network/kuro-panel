let activeServer = "proxy";
let cachedPlugins = [];
let cachedLogs = [];

async function api(path, options = {}) {
  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (res.status === 401) {
    window.location.href = "/auth/login";
    throw new Error("Redirecting to Google login...");
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

document.querySelectorAll(".srv-card").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".srv-card").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeServer = btn.dataset.server;
    document.getElementById("activeServerLabel").textContent = activeServer.toUpperCase();
    refreshLogs();
    refreshPlugins();
  });
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add("active");
  });
});

async function refreshStatus() {
  try {
    const data = await api("/status");
    updateCard("proxy", data.proxy);
    for (const srv of ["lobby", "survival", "creative"]) updateCard(srv, data.backends?.[srv]);
  } catch (e) { console.error(e); }
}

function updateCard(id, info) {
  const dot = document.getElementById(`dot-${id}`);
  const meta = document.getElementById(`meta-${id}`);
  if (!info || !info.online) { dot.classList.remove("online"); meta.textContent = "Offline"; return; }
  dot.classList.add("online");
  meta.textContent = `Online • ${info.ramMb}MB RAM`;
}

async function refreshLogs() {
  try {
    const data = await api(`/logs?server=${activeServer}&lines=120`);
    cachedLogs = data.lines || [];
    renderLogs();
  } catch (e) { document.getElementById("logWindow").textContent = `Error: ${e.message}`; }
}

function renderLogs() {
  const filter = document.getElementById("logFilter").value;
  const win = document.getElementById("logWindow");
  const filtered = cachedLogs.filter((l) => filter === "KURO" ? l.toLowerCase().includes("kuro") : filter === "WARN" ? (l.includes("WARN") || l.includes("ERROR")) : true);
  win.innerHTML = filtered.map((l) => `<div class="log-line ${l.includes("ERROR") ? "err" : l.includes("WARN") ? "warn" : l.toLowerCase().includes("kuro") ? "kuro" : ""}">${escapeHtml(l)}</div>`).join("");
  win.scrollTop = win.scrollHeight;
}

document.getElementById("logFilter").addEventListener("change", renderLogs);
document.getElementById("refreshLogsBtn").addEventListener("click", refreshLogs);
document.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => { document.getElementById("consoleInput").value = c.dataset.cmd; document.getElementById("consoleInput").focus(); }));

document.getElementById("consoleForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("consoleInput");
  const status = document.getElementById("consoleStatus");
  const command = input.value.trim();
  if (!command) return;
  status.textContent = `Sending "${command}" to ${activeServer}...`;
  try {
    const res = await api("/console", { method: "POST", body: JSON.stringify({ server: activeServer, command }) });
    input.value = "";
    status.textContent = res.output;
    setTimeout(refreshLogs, 400);
  } catch (err) { status.textContent = `Blocked/Error: ${err.message}`; }
});

async function refreshPlugins() {
  try { cachedPlugins = await api(`/plugins?server=${activeServer}`); renderPlugins(); }
  catch (e) { document.getElementById("pluginTableBody").innerHTML = `<tr><td colspan="3">${escapeHtml(e.message)}</td></tr>`; }
}

function renderPlugins() {
  const q = document.getElementById("pluginSearch").value.toLowerCase();
  const rows = cachedPlugins.filter((p) => p.name.toLowerCase().includes(q)).map((p) => `<tr><td><strong>${escapeHtml(p.name)}</strong></td><td>${escapeHtml(p.version)}</td><td><span class="${p.enabled ? "badge-on" : "badge-off"}">${p.enabled ? "Enabled" : "Disabled"}</span></td></tr>`).join("");
  document.getElementById("pluginTableBody").innerHTML = rows || `<tr><td colspan="3">No plugins found.</td></tr>`;
}
document.getElementById("pluginSearch").addEventListener("input", renderPlugins);

async function loadConfig() {
  const editor = document.getElementById("configEditor");
  const status = document.getElementById("configStatus");
  try { editor.value = (await api("/kuro/config")).raw; status.textContent = "Loaded config.toml"; }
  catch (e) { status.textContent = `Error: ${e.message}`; }
}

document.getElementById("loadConfigBtn").addEventListener("click", loadConfig);
document.getElementById("saveConfigBtn").addEventListener("click", async () => {
  const status = document.getElementById("configStatus");
  status.textContent = "Saving & reloading Kuro...";
  try { await api("/kuro/config", { method: "PUT", body: JSON.stringify({ raw: document.getElementById("configEditor").value }) }); status.textContent = "Saved and reloaded!"; }
  catch (e) { status.textContent = `Save failed: ${e.message}`; }
});

function escapeHtml(str) { return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])); }

refreshStatus(); refreshLogs(); refreshPlugins(); loadConfig();
setInterval(() => { refreshStatus(); refreshLogs(); }, 5000);

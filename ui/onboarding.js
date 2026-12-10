const { invoke } = window.__TAURI__.core;
const { t, setLocale, getLocale, translateBackendError } = window.I18N;

const DEFAULT_HUB = "http://127.0.0.1:10100";
const DEFAULT_PINNED = ["google-antigravity", "xai"];
const ADVANCE_DELAY_MS = 650;

// `sample` stands in for hub data in the preview until a hub is connected.
const PROVIDERS = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4", sample: [2, 78] },
  { id: "xai", name: "Grok", color: "#38BDF8", sample: [2, 95] },
  { id: "anthropic", name: "Claude", color: "#D97757", sample: [1, 64] },
  { id: "openai", name: "Codex", color: "#10A37F", sample: [1, 88] },
  { id: "cursor", name: "Cursor", color: "#A855F7", sample: [1, 92] },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B", sample: [1, 100] },
];

const CONNECTION_FIELDS = ["ob-hub", "ob-read-key", "ob-cf-id", "ob-cf-secret"];

const $ = (id) => document.getElementById(id);

let currentConfig = null;
let snapshot = null;
let configPathStr = "";
let exePathStr = "";
let step = 1;
let setupMode = "agent";
let agentPollTimer = null;
let agentPolling = false;
// "pending" | "busy" | "done" | "error"
let hubState = "pending";
// Kept as a function so the message follows a language change.
let hubMessage = null;
// Bumped whenever a connection field changes, so a test result that
// arrives for values no longer on screen is not shown as theirs.
let fieldsRevision = 0;
let advanceTimer = null;
let closing = false;

function applyAriaI18n() {
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAria));
  });
  $("ob-progress").setAttribute("aria-label", t("onboarding.stepLabel", { step }));
}

function renderLang() {
  const active = getLocale();
  document.querySelectorAll(".ob-lang button").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === active));
  });
}

function buildAgentPrompt() {
  const bin = exePathStr || "/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar";
  if (getLocale() === "ko") {
    return `OpenCodex Bar 공식 CLI로 내 OpenCodex Hub에 연결해줘 (config.json 직접 수정 금지).\n1) "${bin}" capabilities --json\n2) 내 Hub 주소와 Read Key(필요시 --cf-id/--cf-secret)를 찾아 실행:\n   "${bin}" setup --hub "<URL>" --read-key "<KEY>" --json\n3) "${bin}" doctor --json 으로 연결 확인`;
  }
  return `Connect OpenCodex Bar to my OpenCodex Hub using its official CLI (do not edit config.json directly).\n1) "${bin}" capabilities --json\n2) Find my Hub URL and Read Key (plus --cf-id/--cf-secret if used) and run:\n   "${bin}" setup --hub "<URL>" --read-key "<KEY>" --json\n3) Verify with "${bin}" doctor --json`;
}

function renderAgentPane() {
  const pre = $("ob-agent-prompt");
  if (pre) pre.textContent = buildAgentPrompt();
  const st = $("ob-agent-status");
  const msg = $("ob-agent-msg");
  if (!st || !msg) return;
  if (hubState === "done") {
    st.dataset.state = "done";
    msg.textContent = hubMessage ? hubMessage() : t("onboarding.connectedCount", { count: countAccounts(snapshot) });
  } else if (hubState === "error") {
    st.dataset.state = "error";
    msg.textContent = hubMessage ? hubMessage() : "";
  } else {
    st.dataset.state = "pending";
    msg.textContent = t("onboarding.agentWaiting");
  }
}

function stopAgentPoll() {
  if (agentPollTimer) {
    clearInterval(agentPollTimer);
    agentPollTimer = null;
  }
}

async function pollAgentConfig(manualTrigger = false) {
  if (agentPolling || closing || step !== 2 || setupMode !== "agent") return;
  agentPolling = true;
  if (manualTrigger) {
    $("ob-agent-msg").textContent = t("settings.testing");
  }
  try {
    const res = await invoke("reload_config_and_refresh");
    if (res?.configPath) configPathStr = res.configPath;
    if (res?.exePath) exePathStr = res.exePath;
    if (res?.config) currentConfig = res.config;
    const snap = res?.snapshot;
    if (snap && !snap.error) {
      snapshot = snap;
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
      renderAgentPane();
      stopAgentPoll();
      advanceTimer = setTimeout(() => {
        if (step === 2) goTo(3);
      }, ADVANCE_DELAY_MS);
    } else if (snap && snap.error && manualTrigger) {
      setHubState("error", () => t("settings.errorPrefix", { err: translateBackendError(snap.error) }));
      renderAgentPane();
    } else {
      renderAgentPane();
    }
  } catch (_) {
    renderAgentPane();
  } finally {
    agentPolling = false;
  }
}

function startAgentPoll() {
  stopAgentPoll();
  if (step === 2 && setupMode === "agent" && hubState !== "done") {
    agentPollTimer = setInterval(() => pollAgentConfig(false), 2000);
  }
}

function setSetupMode(mode) {
  setupMode = mode === "manual" ? "manual" : "agent";
  $("tab-agent").setAttribute("aria-selected", String(setupMode === "agent"));
  $("tab-manual").setAttribute("aria-selected", String(setupMode === "manual"));
  $("pane-agent").hidden = setupMode !== "agent";
  $("pane-manual").hidden = setupMode !== "manual";
  $("btn-connect").hidden = setupMode !== "manual";
  if (setupMode === "agent") {
    renderAgentPane();
    startAgentPoll();
  } else {
    stopAgentPoll();
  }
}

function goTo(next) {
  clearTimeout(advanceTimer);
  stopAgentPoll();
  step = next;
  document.body.dataset.step = String(step);
  document.querySelectorAll(".ob-step").forEach((el) => {
    el.hidden = Number(el.dataset.step) !== step;
  });
  $("ob-progress").setAttribute("aria-label", t("onboarding.stepLabel", { step }));
  if (step === 2) {
    setSetupMode(setupMode);
  }
  if (step === 3) renderHud();
  const focusTarget = {
    1: $("chk-consent").checked ? "btn-start" : "chk-consent",
    2: setupMode === "agent" ? "btn-copy-prompt" : "ob-hub",
    3: "btn-finish",
  }[step];
  $(focusTarget).focus({ preventScroll: true });
}

function renderHubState() {
  const box = $("ob-conn");
  const text = hubMessage ? hubMessage() : t("onboarding.connIdle");
  box.dataset.state = hubState;
  $("ob-conn-msg").textContent = text;
  box.title = hubState === "error" ? text : "";

  const connect = $("btn-connect");
  connect.textContent = hubState === "done" ? t("onboarding.next") : t("onboarding.connectNext");
  connect.disabled = hubState === "busy" || closing;
  $("btn-skip").disabled = closing;
  $("btn-finish").disabled = closing;
}

function setHubState(state, message) {
  hubState = state;
  hubMessage = message || null;
  renderHubState();
}

function countAccounts(snap) {
  return Object.values(snap?.providers || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
}

function setCfOpen(open) {
  $("btn-cf-toggle").setAttribute("aria-expanded", String(open));
  $("ob-cf-fields").hidden = !open;
}

// Mirrors the tray: remaining share of the account's primary quota window.
function primaryRemaining(q) {
  if (!q) return null;
  const custom = (Array.isArray(q.customWindows) ? q.customWindows : []).filter((w) => w && w.percent != null);
  const weekly = custom.find((w) => String(w.label || "").toLowerCase().includes("weekly"));
  const used = q.fiveHourPercent ?? q.weeklyPercent ?? q.monthlyPercent ?? (weekly || custom[0])?.percent;
  if (used == null) return null;
  return Math.max(0, Math.min(100, Math.round(100 - Number(used))));
}

function isUsable(a) {
  if (a.paused || a.needsReauth) return false;
  const h = String(a.health || "").toLowerCase();
  if (h.includes("fail") || h.includes("rate") || h.includes("limit")) return false;
  const rem = primaryRemaining(a.quota);
  return rem === null || rem > 0;
}

// [usable account count, remaining %] as the menu bar would show it.
function hudSlot(prov) {
  if (!snapshot || snapshot.error) return prov.sample;
  const accs = snapshot.providers?.[prov.id] || [];
  const usable = accs.filter(isUsable).length;
  const active = accs.find((a) => a.active) || accs[0];
  const rem = active ? primaryRemaining(active.quota) : null;
  return [usable, usable ? rem ?? 100 : 0];
}

function selectedPins() {
  return [...document.querySelectorAll("#ob-pin-toggles input:checked")].map((el) => el.value);
}

function renderHud() {
  const selected = selectedPins();
  const hud = $("ob-hud");
  hud.innerHTML = "";
  for (const prov of PROVIDERS.filter((p) => selected.includes(p.id))) {
    const [count, pct] = hudSlot(prov);

    const num = document.createElement("span");
    num.className = "ob-hud-num";
    num.style.color = prov.color;
    num.textContent = count > 9 ? "9+" : String(count);

    const fill = document.createElement("span");
    fill.className = "ob-hud-fill";
    fill.style.width = `${pct}%`;
    fill.style.background = prov.color;

    const bar = document.createElement("span");
    bar.className = "ob-hud-bar";
    bar.appendChild(fill);

    const slot = document.createElement("span");
    slot.className = "ob-hud-slot";
    slot.append(num, bar);
    hud.appendChild(slot);
  }
}

function renderClock() {
  $("ob-clock").textContent = new Date().toLocaleString(getLocale(), {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function renderPins(pinned) {
  const grid = $("ob-pin-toggles");
  grid.innerHTML = "";
  for (const prov of PROVIDERS) {
    const label = document.createElement("label");
    label.className = "ob-pin";
    label.style.setProperty("--c", prov.color);

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = pinned.includes(prov.id);
    cb.onchange = () => {
      // The menu bar always shows at least one provider.
      if (!selectedPins().length) cb.checked = true;
      renderHud();
    };

    const chip = document.createElement("span");
    chip.className = "ob-chip";
    const dot = document.createElement("span");
    dot.className = "ob-chip-dot";
    const name = document.createElement("span");
    name.className = "ob-chip-name";
    name.textContent = prov.name;
    chip.append(dot, name);

    label.append(cb, chip);
    grid.appendChild(label);
  }
  renderHud();
}

function buildConfig(completed) {
  const checked = selectedPins();
  return {
    hubBase: $("ob-hub").value.trim() || DEFAULT_HUB,
    pinned: checked.length ? checked : DEFAULT_PINNED,
    refreshIntervalSec: currentConfig?.refreshIntervalSec || 60,
    language: currentConfig?.language || "auto",
    onboardingCompleted: completed,
    readKey: $("ob-read-key").value.trim(),
    cfAccessClientId: $("ob-cf-id").value.trim(),
    cfAccessClientSecret: $("ob-cf-secret").value.trim(),
  };
}

// A passed test speaks for the values that were tested. Once any of them
// changes, the step goes back to waiting until it is tested again.
function invalidateConnection() {
  fieldsRevision += 1;
  clearTimeout(advanceTimer);
  snapshot = null;
  if (hubState !== "pending") setHubState("pending");
}

async function connectAndNext() {
  if (hubState === "busy" || closing) return;
  if (hubState === "done") {
    goTo(3);
    return;
  }
  const nextCfg = buildConfig(false);
  const revision = fieldsRevision;
  setHubState("busy", () => t("settings.testing"));
  try {
    const snap = await invoke("update_config", { config: nextCfg });
    currentConfig = nextCfg;
    if (revision !== fieldsRevision) {
      setHubState("pending");
    } else if (snap && snap.error) {
      const raw = snap.error;
      setHubState("error", () => t("settings.errorPrefix", { err: translateBackendError(raw) }));
    } else {
      snapshot = snap || null;
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
      // Leave the result on screen for a beat before moving on.
      advanceTimer = setTimeout(() => {
        if (step === 2 && hubState === "done") goTo(3);
      }, ADVANCE_DELAY_MS);
    }
  } catch (e) {
    if (revision !== fieldsRevision) setHubState("pending");
    else setHubState("error", () => translateBackendError(e));
  }
}

async function saveAndClose() {
  if (closing) return;
  closing = true;
  renderHubState();
  const nextCfg = buildConfig(true);
  try {
    await invoke("update_config", { config: nextCfg });
  } catch (_) {}
  try {
    await invoke("close_onboarding");
  } finally {
    closing = false;
    renderHubState();
  }
}

async function applyLocale(pref) {
  await setLocale(pref);
  applyAriaI18n();
  renderLang();
  renderHubState();
  renderAgentPane();
  renderClock();
}

document.querySelectorAll(".ob-lang button").forEach((btn) => {
  btn.onclick = () => {
    if (currentConfig) currentConfig.language = btn.dataset.lang;
    applyLocale(btn.dataset.lang);
  };
});

document.querySelectorAll("[data-go]").forEach((btn) => {
  btn.onclick = () => goTo(Number(btn.dataset.go));
});

$("tab-agent").onclick = () => setSetupMode("agent");
$("tab-manual").onclick = () => setSetupMode("manual");
$("btn-check-now").onclick = () => pollAgentConfig(true);
$("btn-copy-prompt").onclick = async () => {
  const txt = buildAgentPrompt();
  try {
    await navigator.clipboard.writeText(txt);
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = txt;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  const btn = $("btn-copy-prompt");
  btn.textContent = t("onboarding.copied");
  setTimeout(() => {
    btn.textContent = t("onboarding.copyPrompt");
  }, 1600);
};

$("chk-consent").addEventListener("change", (e) => {
  $("btn-start").disabled = !e.target.checked;
});
$("btn-start").onclick = () => {
  if ($("chk-consent").checked) goTo(2);
};
$("btn-skip").onclick = () => goTo(3);
$("btn-connect").onclick = connectAndNext;
$("btn-finish").onclick = saveAndClose;

$("btn-local-preset").onclick = () => {
  const input = $("ob-hub");
  if (input.value !== DEFAULT_HUB) {
    input.value = DEFAULT_HUB;
    invalidateConnection();
  }
  input.focus();
};

$("btn-cf-toggle").onclick = () => {
  const open = $("btn-cf-toggle").getAttribute("aria-expanded") !== "true";
  setCfOpen(open);
  if (open) $("ob-cf-id").focus();
};

for (const id of CONNECTION_FIELDS) {
  const input = $(id);
  input.addEventListener("input", invalidateConnection);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      connectAndNext();
    }
  });
}

async function init() {
  let st = {};
  let initError = null;
  try {
    st = (await invoke("get_state")) || {};
  } catch (e) {
    initError = e;
  }
  currentConfig = st.config || {};
  if (st.configPath) configPathStr = st.configPath;
  if (st.exePath) exePathStr = st.exePath;
  if (st.snapshot && !st.snapshot.error) snapshot = st.snapshot;

  await applyLocale(currentConfig.language || "auto");
  setInterval(renderClock, 15000);

  $("ob-hub").value = currentConfig.hubBase || DEFAULT_HUB;
  $("ob-read-key").value = currentConfig.readKey || "";
  $("ob-cf-id").value = currentConfig.cfAccessClientId || "";
  $("ob-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  setCfOpen(Boolean(currentConfig.cfAccessClientId || currentConfig.cfAccessClientSecret));
  renderPins(currentConfig.pinned?.length ? currentConfig.pinned : DEFAULT_PINNED);

  if (initError) {
    setHubState("error", () => translateBackendError(initError));
  } else if (snapshot) {
    const count = countAccounts(snapshot);
    setHubState("done", () => t("onboarding.connectedCount", { count }));
  } else {
    setHubState("pending");
  }
  goTo(1);
}

init();

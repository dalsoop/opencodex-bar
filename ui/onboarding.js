const { invoke } = window.__TAURI__.core;
const { t, setLocale, translateBackendError } = window.I18N;

const DEFAULT_HUB = "http://127.0.0.1:10100";
const DEFAULT_PINNED = ["google-antigravity", "xai"];

const PROVIDERS = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4" },
  { id: "xai", name: "Grok", color: "#38BDF8" },
  { id: "anthropic", name: "Claude", color: "#D97757" },
  { id: "openai", name: "Codex", color: "#10A37F" },
  { id: "cursor", name: "Cursor", color: "#A855F7" },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B" },
];

const CONNECTION_FIELDS = ["ob-hub", "ob-read-key", "ob-cf-id", "ob-cf-secret"];

const $ = (id) => document.getElementById(id);

let currentConfig = null;
// "pending" | "busy" | "done" | "error"
let hubState = "pending";
// Kept as a function so the message follows a language change.
let hubMessage = () => "";
// Bumped whenever a connection field changes, so a test result that
// arrives for values no longer on screen is not shown as theirs.
let fieldsRevision = 0;
let closing = false;

function applyAriaI18n() {
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAria));
  });
}

function renderHubState() {
  const connected = hubState === "done";
  $("hub-check-icon").dataset.state = hubState;

  const msg = $("ob-conn-msg");
  const text = hubMessage();
  msg.dataset.state = hubState;
  msg.textContent = text;
  msg.title = text;

  $("btn-test-hub").disabled = hubState === "busy" || closing;

  const finish = $("btn-finish");
  finish.disabled = !connected || closing;
  $("btn-finish-label").textContent = connected ? t("onboarding.finish") : t("onboarding.requiredDisabled");
  $("btn-skip").disabled = closing;
}

function setHubState(state, message) {
  hubState = state;
  hubMessage = message || (() => "");
  renderHubState();
}

function countAccounts(snapshot) {
  return Object.values(snapshot?.providers || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
}

function setCfOpen(open) {
  $("btn-cf-toggle").setAttribute("aria-expanded", String(open));
  $("ob-cf-fields").hidden = !open;
}

function renderPins(pinned) {
  const grid = $("ob-pin-toggles");
  grid.innerHTML = "";
  for (const prov of PROVIDERS) {
    const label = document.createElement("label");
    label.className = "ob-pin";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = pinned.includes(prov.id);

    const dot = document.createElement("span");
    dot.className = "ob-pin-dot";
    dot.style.background = prov.color;

    const name = document.createElement("span");
    name.className = "ob-pin-name";
    name.textContent = prov.name;

    label.append(cb, dot, name);
    grid.appendChild(label);
  }
}

function buildConfig(completed) {
  const checked = [...document.querySelectorAll("#ob-pin-toggles input:checked")].map((el) => el.value);
  return {
    hubBase: $("ob-hub").value.trim() || DEFAULT_HUB,
    pinned: checked.length ? checked : DEFAULT_PINNED,
    refreshIntervalSec: currentConfig?.refreshIntervalSec || 60,
    language: $("ob-language").value || "auto",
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
  if (hubState !== "pending") setHubState("pending");
}

async function testConnection() {
  if (hubState === "busy" || closing) return;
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
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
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

$("ob-language").onchange = async (e) => {
  if (currentConfig) currentConfig.language = e.target.value;
  await setLocale(e.target.value);
  applyAriaI18n();
  renderHubState();
};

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
      testConnection();
    }
  });
}

$("btn-test-hub").onclick = testConnection;
$("btn-skip").onclick = saveAndClose;
$("btn-finish").onclick = saveAndClose;

async function init() {
  let st = {};
  let initError = null;
  try {
    st = (await invoke("get_state")) || {};
  } catch (e) {
    initError = e;
  }
  currentConfig = st.config || {};

  await setLocale(currentConfig.language || "auto");
  applyAriaI18n();

  $("ob-language").value = currentConfig.language || "auto";
  $("ob-hub").value = currentConfig.hubBase || DEFAULT_HUB;
  $("ob-read-key").value = currentConfig.readKey || "";
  $("ob-cf-id").value = currentConfig.cfAccessClientId || "";
  $("ob-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  setCfOpen(Boolean(currentConfig.cfAccessClientId || currentConfig.cfAccessClientSecret));
  renderPins(currentConfig.pinned || DEFAULT_PINNED);

  if (initError) {
    setHubState("error", () => translateBackendError(initError));
  } else if (st.snapshot && !st.snapshot.error) {
    const count = countAccounts(st.snapshot);
    setHubState("done", () => t("onboarding.connectedCount", { count }));
  } else {
    setHubState("pending");
  }
}

init();

const { invoke } = window.__TAURI__.core;
const { t, setLocale, translateBackendError } = window.I18N;

const PROVIDERS = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4" },
  { id: "xai", name: "Grok", color: "#38BDF8" },
  { id: "anthropic", name: "Claude", color: "#D97757" },
  { id: "openai", name: "Codex", color: "#10A37F" },
  { id: "cursor", name: "Cursor", color: "#A855F7" },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B" },
];

let currentConfig = null;
let hubConnected = false;

function updateFinishButton() {
  const btn = document.getElementById("btn-finish");
  btn.disabled = !hubConnected;
  btn.textContent = hubConnected ? t("onboarding.finish") : t("onboarding.requiredDisabled");
}

function setHubCheckState(state, msgText) {
  const icon = document.getElementById("hub-check-icon");
  const msg = document.getElementById("ob-conn-msg");
  icon.className = `ob-check ${state}`;
  icon.textContent = state === "done" ? "✓" : state === "error" ? "!" : "○";
  msg.className = `ob-msg ${state === "done" ? "ok" : state === "error" ? "err" : ""}`;
  msg.textContent = msgText || "";
  hubConnected = state === "done";
  updateFinishButton();
}

function renderPins(pinned) {
  const grid = document.getElementById("ob-pin-toggles");
  grid.innerHTML = "";
  for (const prov of PROVIDERS) {
    const lbl = document.createElement("label");
    lbl.className = "ob-pin-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = pinned.includes(prov.id);
    const span = document.createElement("span");
    span.style.color = prov.color;
    span.textContent = prov.name;
    lbl.appendChild(cb);
    lbl.appendChild(span);
    grid.appendChild(lbl);
  }
}

function buildConfig(completed) {
  const checked = [...document.querySelectorAll("#ob-pin-toggles input:checked")].map((el) => el.value);
  return {
    hubBase: document.getElementById("ob-hub").value.trim() || "http://127.0.0.1:10100",
    pinned: checked.length ? checked : ["google-antigravity", "xai"],
    refreshIntervalSec: currentConfig?.refreshIntervalSec || 60,
    language: document.getElementById("ob-language").value || "auto",
    onboardingCompleted: completed,
    readKey: document.getElementById("ob-read-key").value.trim(),
    cfAccessClientId: document.getElementById("ob-cf-id").value.trim(),
    cfAccessClientSecret: document.getElementById("ob-cf-secret").value.trim(),
  };
}

document.getElementById("ob-language").onchange = async (e) => {
  if (currentConfig) currentConfig.language = e.target.value;
  await setLocale(e.target.value);
  updateFinishButton();
};

document.getElementById("btn-local-preset").onclick = () => {
  document.getElementById("ob-hub").value = "http://127.0.0.1:10100";
};

document.getElementById("btn-test-hub").onclick = async () => {
  const nextCfg = buildConfig(false);
  setHubCheckState("pending", t("settings.testing"));
  try {
    const snap = await invoke("update_config", { config: nextCfg });
    currentConfig = nextCfg;
    if (snap && snap.error) {
      setHubCheckState("error", t("settings.errorPrefix", { err: translateBackendError(snap.error) }));
    } else {
      const totalAccs = Object.values(snap?.providers || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
      setHubCheckState("done", t("onboarding.connectedCount", { count: totalAccs }));
    }
  } catch (e) {
    setHubCheckState("error", translateBackendError(e));
  }
};

document.getElementById("btn-skip").onclick = async () => {
  const nextCfg = buildConfig(true);
  try { await invoke("update_config", { config: nextCfg }); } catch (_) {}
  await invoke("close_onboarding");
};

document.getElementById("btn-finish").onclick = async () => {
  const nextCfg = buildConfig(true);
  try { await invoke("update_config", { config: nextCfg }); } catch (_) {}
  await invoke("close_onboarding");
};

async function init() {
  const st = await invoke("get_state");
  currentConfig = st.config || {};
  await setLocale(currentConfig.language || "auto");
  document.getElementById("ob-language").value = currentConfig.language || "auto";
  document.getElementById("ob-hub").value = currentConfig.hubBase || "http://127.0.0.1:10100";
  document.getElementById("ob-read-key").value = currentConfig.readKey || "";
  document.getElementById("ob-cf-id").value = currentConfig.cfAccessClientId || "";
  document.getElementById("ob-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  renderPins(currentConfig.pinned || ["google-antigravity", "xai"]);
  if (st.snapshot && !st.snapshot.error) {
    const totalAccs = Object.values(st.snapshot.providers || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
    setHubCheckState("done", t("onboarding.connectedCount", { count: totalAccs }));
  } else {
    setHubCheckState("pending", "");
  }
}

init();

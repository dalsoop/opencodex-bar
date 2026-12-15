import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  countAccounts,
  isUsable,
  primaryRemaining,
  resolveProviders,
} from "./providers";
import {
  closeOnboarding,
  getState,
  reloadConfigAndRefresh,
  updateConfig,
} from "./tauri";
import type {
  AppConfig,
  HubSnapshot,
  LanguagePref,
  LocaleCode,
  ProviderDef,
  ProviderId,
} from "./types";

const ADVANCE_DELAY_MS = 650;
const CONNECTION_FIELDS = ["ob-hub", "ob-read-key", "ob-cf-id", "ob-cf-secret"] as const;

type SetupStep = 1 | 2 | 3;
type SetupMode = "agent" | "manual";
type HubState = "pending" | "busy" | "done" | "error";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

let currentConfig: Partial<AppConfig> = {};
let snapshot: HubSnapshot | null = null;
let exePathStr = "";
let step: SetupStep = 1;
let setupMode: SetupMode = "agent";
let agentPollTimer: ReturnType<typeof setInterval> | null = null;
let agentPolling = false;
let hubState: HubState = "pending";
let hubMessage: (() => string) | null = null;
let fieldsRevision = 0;
let advanceTimer: ReturnType<typeof setTimeout> | null = null;
let closing = false;

function applyAriaI18n(): void {
  document.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => {
    const key = el.dataset.i18nAria;
    if (key) el.setAttribute("aria-label", t(key));
  });
  byId("ob-progress").setAttribute("aria-label", t("onboarding.stepLabel", { step }));
}

function renderLang(): void {
  const active = getLocale();
  document.querySelectorAll<HTMLButtonElement>(".ob-lang button").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === active));
  });
}

function buildAgentPrompt(): string {
  const bin = exePathStr || "/Applications/OpenCodex Bar.app/Contents/MacOS/opencodex-bar";
  if (getLocale() === "ko") {
    return `GUJO OpenCodex Bar 공식 CLI로 내 OpenCodex Hub에 연결해줘 (config.json 직접 수정 금지).\n1) "${bin}" capabilities --json\n2) 내 Hub 주소와 Read Key(필요시 --cf-id/--cf-secret)를 찾아 실행:\n   "${bin}" setup --hub "<URL>" --read-key "<KEY>" --json\n3) "${bin}" doctor --json 으로 연결 확인`;
  }
  return `Connect GUJO OpenCodex Bar to my OpenCodex Hub using its official CLI (do not edit config.json directly).\n1) "${bin}" capabilities --json\n2) Find my Hub URL and Read Key (plus --cf-id/--cf-secret if used) and run:\n   "${bin}" setup --hub "<URL>" --read-key "<KEY>" --json\n3) Verify with "${bin}" doctor --json`;
}

function renderAgentPane(): void {
  const pre = document.getElementById("ob-agent-prompt");
  if (pre) pre.textContent = buildAgentPrompt();
  const st = document.getElementById("ob-agent-status");
  const msg = document.getElementById("ob-agent-msg");
  if (!st || !msg) return;

  if (hubState === "done") {
    st.dataset.state = "done";
    msg.textContent = hubMessage
      ? hubMessage()
      : t("onboarding.connectedCount", { count: countAccounts(snapshot) });
  } else if (hubState === "error") {
    st.dataset.state = "error";
    msg.textContent = hubMessage ? hubMessage() : "";
  } else {
    st.dataset.state = "pending";
    msg.textContent = t("onboarding.agentWaiting");
  }
}

function stopAgentPoll(): void {
  if (agentPollTimer !== null) {
    clearInterval(agentPollTimer);
    agentPollTimer = null;
  }
}

async function pollAgentConfig(manualTrigger = false): Promise<void> {
  if (agentPolling || closing || step !== 2 || setupMode !== "agent") return;
  agentPolling = true;
  if (manualTrigger) {
    byId("ob-agent-msg").textContent = t("settings.testing");
  }
  try {
    const res = await reloadConfigAndRefresh();
    if (res?.exePath) exePathStr = res.exePath;
    if (res?.config) currentConfig = res.config;
    const snap = res?.snapshot ?? null;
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
      const errRaw = snap.error;
      setHubState("error", () => t("settings.errorPrefix", { err: translateBackendError(errRaw) }));
      renderAgentPane();
    } else {
      renderAgentPane();
    }
  } catch {
    renderAgentPane();
  } finally {
    agentPolling = false;
  }
}

function startAgentPoll(): void {
  stopAgentPoll();
  if (step === 2 && setupMode === "agent" && hubState !== "done") {
    agentPollTimer = setInterval(() => {
      void pollAgentConfig(false);
    }, 2000);
  }
}

function setSetupMode(mode: SetupMode): void {
  setupMode = mode;
  byId("tab-agent").setAttribute("aria-selected", String(setupMode === "agent"));
  byId("tab-manual").setAttribute("aria-selected", String(setupMode === "manual"));
  byId("pane-agent").hidden = setupMode !== "agent";
  byId("pane-manual").hidden = setupMode !== "manual";
  byId("btn-connect").hidden = setupMode !== "manual";
  if (setupMode === "agent") {
    renderAgentPane();
    startAgentPoll();
  } else {
    stopAgentPoll();
  }
}

function goTo(next: SetupStep): void {
  if (advanceTimer !== null) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }
  stopAgentPoll();
  step = next;
  document.body.dataset.step = String(step);
  document.querySelectorAll<HTMLElement>(".ob-step").forEach((el) => {
    el.hidden = Number(el.dataset.step) !== step;
  });
  byId("ob-progress").setAttribute("aria-label", t("onboarding.stepLabel", { step }));
  if (step === 2) {
    setSetupMode(setupMode);
  }
  if (step === 3) {
    renderPins(selectedPins().length ? selectedPins() : (currentConfig.pinned?.length ? currentConfig.pinned : DEFAULT_PINNED));
  }

  const focusMap: Record<SetupStep, string> = {
    1: byId<HTMLInputElement>("chk-consent").checked ? "btn-start" : "chk-consent",
    2: setupMode === "agent" ? "btn-copy-prompt" : "ob-hub",
    3: "btn-finish",
  };
  byId(focusMap[step]).focus({ preventScroll: true });
}

function renderHubState(): void {
  const box = byId("ob-conn");
  const text = hubMessage ? hubMessage() : t("onboarding.connIdle");
  box.dataset.state = hubState;
  byId("ob-conn-msg").textContent = text;
  box.title = hubState === "error" ? text : "";

  const connect = byId<HTMLButtonElement>("btn-connect");
  connect.textContent = hubState === "done" ? t("onboarding.next") : t("onboarding.connectNext");
  connect.disabled = hubState === "busy" || closing;
  byId<HTMLButtonElement>("btn-skip").disabled = closing;
  byId<HTMLButtonElement>("btn-finish").disabled = closing;
}

function setHubState(state: HubState, message?: () => string): void {
  hubState = state;
  hubMessage = message ?? null;
  renderHubState();
}

function setCfOpen(open: boolean): void {
  byId("btn-cf-toggle").setAttribute("aria-expanded", String(open));
  byId("ob-cf-fields").hidden = !open;
}

function hudSlot(prov: ProviderDef): readonly [number, number] {
  if (!snapshot || snapshot.error) return prov.sample;
  const accs = snapshot.providers?.[prov.id] ?? [];
  const usable = accs.filter(isUsable).length;
  const active = accs.find((a) => a.active) ?? accs[0];
  const rem = active ? primaryRemaining(active.quota) : null;
  return [usable, usable ? (rem ?? 100) : 0];
}

function selectedPins(): ProviderId[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>("#ob-pin-toggles input:checked")
  ).map((el) => el.value as ProviderId);
}

function renderHud(): void {
  const selected = selectedPins();
  const hud = byId("ob-hud");
  hud.innerHTML = "";
  for (const prov of resolveProviders(snapshot, selected).filter((p) => selected.includes(p.id))) {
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

function renderClock(): void {
  byId("ob-clock").textContent = new Date().toLocaleString(getLocale(), {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function renderPins(pinned: readonly ProviderId[]): void {
  const grid = byId("ob-pin-toggles");
  grid.innerHTML = "";
  for (const prov of resolveProviders(snapshot, pinned)) {
    const label = document.createElement("label");
    label.className = "ob-pin";
    label.style.setProperty("--c", prov.color);

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = pinned.includes(prov.id);
    cb.onchange = () => {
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

function buildConfig(completed: boolean): AppConfig {
  const checked = selectedPins();
  return {
    ...currentConfig,
    hubBase: byId<HTMLInputElement>("ob-hub").value.trim() || DEFAULT_HUB,
    pinned: checked.length ? checked : [...DEFAULT_PINNED],
    refreshIntervalSec: currentConfig.refreshIntervalSec || 60,
    language: (currentConfig.language as LanguagePref) || "auto",
    onboardingCompleted: completed,
    readKey: byId<HTMLInputElement>("ob-read-key").value.trim(),
    cfAccessClientId: byId<HTMLInputElement>("ob-cf-id").value.trim(),
    cfAccessClientSecret: byId<HTMLInputElement>("ob-cf-secret").value.trim(),
  };
}

function invalidateConnection(): void {
  fieldsRevision += 1;
  if (advanceTimer !== null) {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }
  snapshot = null;
  if (hubState !== "pending") setHubState("pending");
}

async function connectAndNext(): Promise<void> {
  if (hubState === "busy" || closing) return;
  if (hubState === "done") {
    goTo(3);
    return;
  }
  const nextCfg = buildConfig(false);
  const revision = fieldsRevision;
  setHubState("busy", () => t("settings.testing"));
  try {
    const snap = await updateConfig(nextCfg);
    currentConfig = nextCfg;
    if (revision !== fieldsRevision) {
      setHubState("pending");
    } else if (snap && snap.error) {
      const raw = snap.error;
      setHubState("error", () => t("settings.errorPrefix", { err: translateBackendError(raw) }));
    } else {
      snapshot = snap ?? null;
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
      advanceTimer = setTimeout(() => {
        if (step === 2 && hubState === "done") goTo(3);
      }, ADVANCE_DELAY_MS);
    }
  } catch (e) {
    if (revision !== fieldsRevision) setHubState("pending");
    else setHubState("error", () => translateBackendError(e));
  }
}

async function saveAndClose(): Promise<void> {
  if (closing) return;
  closing = true;
  renderHubState();
  const nextCfg = buildConfig(true);
  try {
    await updateConfig(nextCfg);
  } catch {
    // Allow closing even if the final refresh fails.
  }
  try {
    await closeOnboarding();
  } finally {
    closing = false;
    renderHubState();
  }
}

async function applyLocale(pref: LanguagePref): Promise<void> {
  await setLocale(pref);
  applyAriaI18n();
  renderLang();
  renderHubState();
  renderAgentPane();
  renderClock();
}

document.querySelectorAll<HTMLButtonElement>(".ob-lang button").forEach((btn) => {
  btn.onclick = () => {
    const lang = (btn.dataset.lang as LocaleCode | undefined) ?? "en";
    currentConfig.language = lang;
    void applyLocale(lang);
  };
});

document.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((btn) => {
  btn.onclick = () => {
    const target = Number(btn.dataset.go) as SetupStep;
    if (target === 1 || target === 2 || target === 3) goTo(target);
  };
});

byId<HTMLButtonElement>("tab-agent").onclick = () => setSetupMode("agent");
byId<HTMLButtonElement>("tab-manual").onclick = () => setSetupMode("manual");
byId<HTMLButtonElement>("btn-check-now").onclick = () => {
  void pollAgentConfig(true);
};

byId<HTMLButtonElement>("btn-copy-prompt").onclick = async () => {
  const txt = buildAgentPrompt();
  try {
    await navigator.clipboard.writeText(txt);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = txt;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  const btn = byId<HTMLButtonElement>("btn-copy-prompt");
  btn.textContent = t("onboarding.copied");
  setTimeout(() => {
    btn.textContent = t("onboarding.copyPrompt");
  }, 1600);
};

byId<HTMLInputElement>("chk-consent").addEventListener("change", (e) => {
  const target = e.currentTarget as HTMLInputElement;
  byId<HTMLButtonElement>("btn-start").disabled = !target.checked;
});

byId<HTMLButtonElement>("btn-start").onclick = () => {
  if (byId<HTMLInputElement>("chk-consent").checked) goTo(2);
};

byId<HTMLButtonElement>("btn-skip").onclick = () => goTo(3);
byId<HTMLButtonElement>("btn-connect").onclick = () => {
  void connectAndNext();
};
byId<HTMLButtonElement>("btn-finish").onclick = () => {
  void saveAndClose();
};

byId<HTMLButtonElement>("btn-local-preset").onclick = () => {
  const input = byId<HTMLInputElement>("ob-hub");
  if (input.value !== DEFAULT_HUB) {
    input.value = DEFAULT_HUB;
    invalidateConnection();
  }
  input.focus();
};

byId<HTMLButtonElement>("btn-cf-toggle").onclick = () => {
  const open = byId("btn-cf-toggle").getAttribute("aria-expanded") !== "true";
  setCfOpen(open);
  if (open) byId<HTMLInputElement>("ob-cf-id").focus();
};

for (const id of CONNECTION_FIELDS) {
  const input = byId<HTMLInputElement>(id);
  input.addEventListener("input", invalidateConnection);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      void connectAndNext();
    }
  });
}

async function init(): Promise<void> {
  let initError: unknown = null;
  try {
    const st = await getState();
    currentConfig = st.config ?? {};
    if (st.exePath) exePathStr = st.exePath;
    if (st.snapshot && !st.snapshot.error) snapshot = st.snapshot;
  } catch (e) {
    initError = e;
  }

  await applyLocale((currentConfig.language as LanguagePref) || "auto");
  setInterval(renderClock, 15000);

  byId<HTMLInputElement>("ob-hub").value = currentConfig.hubBase || DEFAULT_HUB;
  byId<HTMLInputElement>("ob-read-key").value = currentConfig.readKey || "";
  byId<HTMLInputElement>("ob-cf-id").value = currentConfig.cfAccessClientId || "";
  byId<HTMLInputElement>("ob-cf-secret").value = currentConfig.cfAccessClientSecret || "";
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

void init();

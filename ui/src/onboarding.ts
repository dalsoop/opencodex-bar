import { NO_OPENCODEX, getLocale, setLocale, t, translateBackendError } from "./i18n";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  accountWindows,
  countAccounts,
  firstPins,
  quotaTone,
  resolveProviders,
} from "./providers";
import {
  OPENCODEX_SITE,
  closeOnboarding,
  getState,
  openExternalUrl,
  reloadConfigAndRefresh,
  setWindowTitle,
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
let hubError = "";
let fieldsRevision = 0;
/** Fields were typed and not saved: what the app reads then is about other settings. */
let isTyped = false;
let pickedLanguage: LanguagePref | null = null;
/** The person has chosen the menu bar's providers here: from then on that choice stays. */
let isPinsPicked = false;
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
    return `GUJO OpenCodex Bar를 내 OpenCodex에 연결해줘. config.json은 직접 고치지 마.\n1) OpenCodex가 없으면 ${OPENCODEX_SITE} 안내대로 설치하고 켜줘.\n2) 이 컴퓨터의 OpenCodex: "${bin}" setup --hub ${DEFAULT_HUB} --json\n   다른 컴퓨터의 OpenCodex: 그 컴퓨터의 ~/.opencodex/admin-api-token 파일을 화면에 띄우지 말고 바로 넘겨줘:\n   … | "${bin}" setup --hub "<주소>" --read-key - --json\n3) "${bin}" doctor --json 으로 확인`;
  }
  return `Connect GUJO OpenCodex Bar to my OpenCodex. Do not edit config.json yourself.\n1) If OpenCodex is missing, install and start it as ${OPENCODEX_SITE} says.\n2) OpenCodex on this computer: "${bin}" setup --hub ${DEFAULT_HUB} --json\n   OpenCodex on another computer: pipe that computer's ~/.opencodex/admin-api-token without printing it:\n   … | "${bin}" setup --hub "<address>" --read-key - --json\n3) Verify with "${bin}" doctor --json`;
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
  if (agentPolling || closing || step !== 2 || hubState === "busy" || isTyped) return;
  agentPolling = true;
  if (manualTrigger) {
    byId("ob-agent-msg").textContent = t("settings.testing");
  }
  const revision = fieldsRevision;
  try {
    const res = await reloadConfigAndRefresh();
    if (res?.exePath) exePathStr = res.exePath;
    if (res?.config) currentConfig = res.config;
    const snap = res?.snapshot ?? null;
    // Typed or pressed meanwhile: this answer is about the settings before that.
    if (revision !== fieldsRevision || (hubState as HubState) === "busy") return;
    if (snap && !snap.error) {
      snapshot = snap;
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
      stopAgentPoll();
      advanceTimer = setTimeout(() => {
        if (step === 2) goTo(3);
      }, ADVANCE_DELAY_MS);
    } else if (snap?.error) {
      showError(snap.error);
    }
  } catch (e) {
    showError(e);
  } finally {
    agentPolling = false;
  }
}

function startAgentPoll(): void {
  stopAgentPoll();
  if (step === 2 && hubState !== "done") {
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
  renderHubState();
  if (hubState !== "done") void pollAgentConfig(false);
  startAgentPoll();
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
    renderPins(isPinsPicked ? selectedPins() : firstPins(currentConfig, snapshot));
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

  byId("btn-get").hidden = hubError !== NO_OPENCODEX;
  renderAgentPane();

  const connect = byId<HTMLButtonElement>("btn-connect");
  connect.hidden = setupMode !== "manual" && hubState !== "done";
  connect.textContent = hubState === "done" ? t("onboarding.next") : t("onboarding.connectNext");
  connect.disabled = hubState === "busy" || closing;
  byId<HTMLButtonElement>("btn-skip").disabled = closing;
  byId<HTMLButtonElement>("btn-finish").disabled = closing;
}

function setHubState(state: HubState, message?: () => string): void {
  hubState = state;
  hubMessage = message ?? null;
  if (state !== "error") hubError = "";
  renderHubState();
}

function showError(error: unknown): void {
  hubError = String(error);
  setHubState("error", () => translateBackendError(error));
}

function setCfOpen(open: boolean): void {
  byId("btn-cf-toggle").setAttribute("aria-expanded", String(open));
  byId("ob-cf-fields").hidden = !open;
}

/** The number of usable accounts, what the one in use has used of its windows and the colour of both, as the menu bar shows them. */
function hudSlot(prov: ProviderDef): readonly [number, number[], string] {
  if (!snapshot || snapshot.error) return [prov.sample[0], [prov.sample[1]], prov.color];
  const accs = snapshot.providers?.[prov.id] ?? [];
  const active = accs.find((a) => a.active) ?? accs[0];
  const used = active ? accountWindows(active).map((w) => w.used) : [];
  const out = active && quotaTone(active, Math.max(0, ...used)) === "off";
  return [accs.filter((a) => a.usable).length, used.length ? used : [0], out ? "var(--quiet)" : prov.color];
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
    const [count, shares, color] = hudSlot(prov);

    const num = document.createElement("span");
    num.className = "ob-hud-num";
    num.style.color = color;
    num.textContent = count > 9 ? "9+" : String(count);

    const bars = document.createElement("span");
    bars.className = "ob-hud-bars";
    for (const used of shares) {
      const fill = document.createElement("span");
      fill.className = "ob-hud-fill";
      fill.style.width = `${used}%`;
      fill.style.background = color;

      const bar = document.createElement("span");
      bar.className = "ob-hud-bar";
      bar.appendChild(fill);
      bars.appendChild(bar);
    }

    const slot = document.createElement("span");
    slot.className = "ob-hud-slot";
    slot.append(num, bars);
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
      isPinsPicked = true;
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
    language: pickedLanguage || currentConfig.language || "auto",
    onboardingCompleted: completed,
    readKey: byId<HTMLInputElement>("ob-read-key").value.trim(),
    cfAccessClientId: byId<HTMLInputElement>("ob-cf-id").value.trim(),
    cfAccessClientSecret: byId<HTMLInputElement>("ob-cf-secret").value.trim(),
  };
}

function invalidateConnection(): void {
  fieldsRevision += 1;
  isTyped = true;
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
    if (revision === fieldsRevision) isTyped = false;
    currentConfig = nextCfg;
    if (revision !== fieldsRevision) {
      setHubState("pending");
    } else if (snap && snap.error) {
      showError(snap.error);
    } else {
      // A key that the Keychain took is no longer in the settings.
      currentConfig = (await getState()).config ?? nextCfg;
      byId<HTMLInputElement>("ob-read-key").value = currentConfig.readKey || "";
      snapshot = snap ?? null;
      const count = countAccounts(snap);
      setHubState("done", () => t("onboarding.connectedCount", { count }));
      advanceTimer = setTimeout(() => {
        if (step === 2 && hubState === "done") goTo(3);
      }, ADVANCE_DELAY_MS);
    }
  } catch (e) {
    if (revision !== fieldsRevision) setHubState("pending");
    else showError(e);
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
    // OpenCodex did not take the key. The rest is saved without it, and the window closes in any case.
    await updateConfig({ ...nextCfg, readKey: currentConfig.readKey ?? "" }).catch(() => {});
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
  void setWindowTitle(t("onboarding.windowTitle")).catch(() => {});
  applyAriaI18n();
  renderLang();
  renderHubState();
  renderClock();
}

document.querySelectorAll<HTMLButtonElement>(".ob-lang button").forEach((btn) => {
  btn.onclick = () => {
    const lang = (btn.dataset.lang as LocaleCode | undefined) ?? "en";
    pickedLanguage = lang;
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
byId<HTMLButtonElement>("btn-get").onclick = () => {
  openExternalUrl(OPENCODEX_SITE).catch(() => {});
};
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
  renderPins(firstPins(currentConfig, snapshot));

  if (initError) {
    showError(initError);
  } else if (snapshot) {
    const count = countAccounts(snapshot);
    setHubState("done", () => t("onboarding.connectedCount", { count }));
  } else {
    setHubState("pending");
  }
  goTo(1);
}

void init();

import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import { getProviderIconSvg } from "./icons";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  displayName,
  fmtPlan,
  fmtReset,
  formatSubWindowLabel,
  isUsable,
  primaryWindow,
  resolveProviders,
  toRemaining,
} from "./providers";
import {
  getState,
  onSnapshotUpdated,
  openDashboard,
  openExternalUrl,
  openOnboarding,
  refreshNow,
  resizePopover,
  switchAccount,
  togglePin,
  updateConfig,
} from "./tauri";
import type {
  AppConfig,
  CustomWindow,
  HubAccount,
  HubSnapshot,
  LanguagePref,
  ProviderDef,
  ProviderId,
} from "./types";

let currentConfig: AppConfig | null = null;
let currentSnapshot: HubSnapshot | null = null;
let settingsOpen = false;
/** Provider shown in the detail pane. Set by a rail click, or latched from the first real snapshot. */
let selectedProviderId: ProviderId | null = null;

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.85 3.86 4.2.57-3.07 2.94.76 4.2L8 11.42l-3.74 2.05.76-4.2L1.95 6.33l4.2-.57z"/></svg>';
const TICKET_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.2c0-.7.5-1.2 1.2-1.2h9.6c.7 0 1.2.5 1.2 1.2v1.3a1.5 1.5 0 000 3v1.3c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V9.5a1.5 1.5 0 000-3z"/><path d="M9.8 4.6v6.8" stroke-dasharray="1.4 1.4"/></svg>';
const CHECK_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l3 3 6-6.6"/></svg>';

type AccountStatus = "ok" | "paused" | "exhausted" | "reauth";
/** Bar fill tone: `brand` is the provider's own color (usable quota), `bad` re-auth red, `off` muted gray. */
type Tone = "brand" | "bad" | "off";

interface AccountView {
  account: HubAccount;
  name: string;
  planTxt: string;
  rem: number | null;
  resetAt: number | null;
  label: string;
  usedCwIdx: number;
  status: AccountStatus;
  idSuffix: string;
  canSwitch: boolean;
}

interface SubWindowEntry extends CustomWindow {
  displayLabel?: string;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Inline SVG wrapper. Only static markup from this bundle is ever passed in. */
function svgSpan(className: string, svg: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = svg;
  return span;
}

/** Monochrome provider mark: inherits the text color, muted when `live` is false. */
function providerIcon(id: ProviderId, live = true): HTMLSpanElement {
  return svgSpan(live ? "prov-ico" : "prov-ico off", getProviderIconSvg(id));
}

/** Progress bar. The fill is the only place a provider's brand color appears. */
function bar(pct: number, tone: Tone, brand: string, className = ""): HTMLDivElement {
  const track = el("div", className ? `bar ${tone} ${className}` : `bar ${tone}`);
  if (tone === "brand") track.style.setProperty("--brand", brand);
  const fill = el("i");
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  track.appendChild(fill);
  return track;
}

function quotaTone(rem: number | null): Tone {
  if (rem === null || rem <= 0) return "off";
  return "brand";
}

/** Fill width and tone of an account's primary bar. Re-auth is a full red bar; unknown quota a full gray one. */
function accountBar(view: AccountView): { pct: number; tone: Tone } {
  if (view.status === "reauth") return { pct: 100, tone: "bad" };
  if (view.status === "paused") return { pct: view.rem ?? 100, tone: "off" };
  if (view.rem === null) return { pct: 100, tone: "off" };
  return { pct: view.rem, tone: quotaTone(view.rem) };
}

function fitHeight(): void {
  requestAnimationFrame(() => {
    const shell = document.getElementById("shell");
    if (!shell) return;
    const h = Math.ceil(shell.getBoundingClientRect().height) + 2;
    resizePopover(h).catch(() => {});
  });
}

function viewAccounts(accs: readonly HubAccount[]): AccountView[] {
  return accs.map((account, i) => {
    const planTxt = fmtPlan(account.plan);
    const { rem, resetAt, label, usedCwIdx } = primaryWindow(account.quota);
    const status: AccountStatus = account.needsReauth
      ? "reauth"
      : account.paused
        ? "paused"
        : rem !== null && rem <= 0
          ? "exhausted"
          : "ok";
    const idSuffix = account.idSuffix ?? "";
    return {
      account,
      name: displayName(account, i + 1, planTxt),
      planTxt,
      rem,
      resetAt,
      label,
      usedCwIdx,
      status,
      idSuffix,
      canSwitch: accs.length > 1 && !account.active && status === "ok" && idSuffix.length >= 4,
    };
  });
}

function accountsOf(id: ProviderId): HubAccount[] {
  return currentSnapshot?.providers?.[id] ?? [];
}

function orderedProviders(): ProviderDef[] {
  const pinned = currentConfig?.pinned ?? [];
  const all = resolveProviders(currentSnapshot, pinned);
  return [...all.filter((p) => pinned.includes(p.id)), ...all.filter((p) => !pinned.includes(p.id))];
}

function resolveSelection(ordered: readonly ProviderDef[]): ProviderDef | undefined {
  const kept = ordered.find((p) => p.id === selectedProviderId);
  if (kept) return kept;
  // Pinned providers lead `ordered`, so this is the first pinned provider with accounts,
  // then the first provider with accounts, then simply the first one.
  const fallback = ordered.find((p) => accountsOf(p.id).length > 0) ?? ordered[0];
  // Latch only once real Hub data is in, so the placeholder list cannot pin the choice.
  const hasHubData = Object.keys(currentSnapshot?.providers ?? {}).length > 0;
  selectedProviderId = hasHubData && fallback ? fallback.id : null;
  return fallback;
}

function selectProvider(id: ProviderId): void {
  selectedProviderId = id;
  settingsOpen = false;
  renderMain();
}

function renderRail(ordered: readonly ProviderDef[], selected: ProviderDef | undefined): void {
  const list = byId<HTMLElement>("rail-list");
  const focusedId =
    document.activeElement instanceof HTMLElement && list.contains(document.activeElement)
      ? document.activeElement.dataset.prov
      : undefined;
  list.innerHTML = "";

  for (const prov of ordered) {
    const accs = accountsOf(prov.id);
    const views = viewAccounts(accs);
    const usable = accs.filter(isUsable).length;
    const isOn = !settingsOpen && prov.id === selected?.id;

    const item = el("button", isOn ? "ri on" : "ri");
    item.type = "button";
    item.dataset.prov = prov.id;
    item.title = `${prov.name} · ${t("status.usableCount", { usable, total: accs.length })}`;
    if (isOn) item.setAttribute("aria-current", "true");

    const top = el("div", "ri-top");
    top.append(
      providerIcon(prov.id, usable > 0),
      el("span", "ri-name ell", prov.name),
      el("b", "ri-ratio", `${usable}/${accs.length}`)
    );
    // One mini bar per account; a provider without accounts keeps a single empty track.
    const bars = el("div", "ri-bars");
    if (!views.length) bars.appendChild(bar(0, "off", prov.color));
    for (const view of views) {
      const { pct, tone } = accountBar(view);
      bars.appendChild(bar(pct, tone, prov.color, view.account.active ? "cur" : ""));
    }
    item.append(top, bars);

    item.onclick = () => selectProvider(prov.id);
    item.onkeydown = (ev) => {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      ev.preventDefault();
      const sibling = ev.key === "ArrowDown" ? item.nextElementSibling : item.previousElementSibling;
      if (sibling instanceof HTMLElement) sibling.focus();
    };
    list.appendChild(item);
    if (focusedId === prov.id) item.focus();
  }
  // On phones the rail is a horizontal strip: keep the selected provider in view
  // without moving the page itself (scrollIntoView would also scroll vertically).
  const on = list.querySelector<HTMLElement>(".ri.on");
  if (on && list.scrollWidth > list.clientWidth) {
    const left = on.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft) list.scrollLeft = left;
    else if (left + on.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + on.offsetWidth - list.clientWidth;
  }
}

function subWindowsOf(view: AccountView): SubWindowEntry[] {
  const quota = view.account.quota;
  const allCw = quota?.customWindows ?? [];
  const out: SubWindowEntry[] = [];
  if (quota?.fiveHourPercent != null && quota?.weeklyPercent != null) {
    out.push({
      label: t("window.weekly"),
      percent: quota.weeklyPercent,
      resetAt: quota.weeklyResetAt ?? null,
    });
  }
  allCw.forEach((cw, cwIdx) => {
    if (cwIdx === view.usedCwIdx) return;
    out.push({ ...cw, displayLabel: formatSubWindowLabel(cw, allCw) });
  });
  return out;
}

function renderSubWindows(view: AccountView, prov: ProviderDef): HTMLElement | null {
  const subs = subWindowsOf(view);
  if (!subs.length) return null;
  const grid = el("div", "wins");
  for (const cw of subs) {
    const rem = cw.percent != null ? toRemaining(cw.percent) : null;
    const dim = view.status === "paused" || (rem !== null && rem <= 0);
    const label = cw.displayLabel || cw.label || t("window.quota");
    const cells = [
      el("span", "win-label ell", label),
      bar(rem ?? 0, view.status === "paused" ? "off" : quotaTone(rem), prov.color),
      el("b", "win-pct", rem !== null ? `${rem}%` : "–"),
      el("em", "win-reset", cw.resetAt ? fmtReset(cw.resetAt) : ""),
    ];
    cells[0].title = label;
    for (const cell of cells) {
      if (dim) cell.classList.add("dim");
      grid.appendChild(cell);
    }
  }
  return grid;
}

async function doSwitch(prov: ProviderId, idSuffix: string): Promise<void> {
  byId<HTMLElement>("footer-status").textContent = t("status.switching");
  try {
    currentSnapshot = await switchAccount(prov, idSuffix);
    renderAll();
  } catch (e) {
    byId<HTMLElement>("footer-status").textContent = translateBackendError(e);
  }
}

function ticketCount(account: HubAccount): number | null {
  const n = account.quota?.resetCredits;
  return typeof n === "number" && n >= 0 ? n : null;
}

/**
 * Reset tickets left, or "unknown" when the Hub did not say. Tickets are used in the Hub
 * dashboard, which confirms the account first, so the badge opens that provider's accounts
 * there, in the app's own dashboard window.
 */
function ticketBadge(account: HubAccount, provider: ProviderId): HTMLButtonElement {
  const n = ticketCount(account);
  const tix = el("button", n ? "badge tix" : "badge tix none");
  tix.type = "button";
  tix.innerHTML = TICKET_SVG;
  tix.append(n === null ? t("status.unknown") : String(n));
  const count = n === null ? t("quota.resetTicketsUnknown") : t("quota.resetTickets", { n });
  tix.title = `${count} · ${t("action.useTicketsInDashboard")}`;
  tix.setAttribute("aria-label", tix.title);
  tix.onclick = (ev) => {
    // The card behind it switches accounts on click.
    ev.stopPropagation();
    const route = `providers?${new URLSearchParams({ provider, tab: "accounts" })}`;
    openDashboard(`${hubBaseUrl()}/#${route}`).catch(() => {});
  };
  return tix;
}

function renderAccountCard(view: AccountView, prov: ProviderDef, ticketsShown: boolean): HTMLElement {
  const isCur = Boolean(view.account.active);
  const card = el(
    "div",
    ["card", isCur ? "cur" : "", view.status !== "ok" ? "dis" : "", view.canSwitch ? "can" : ""]
      .filter(Boolean)
      .join(" ")
  );

  const top = el("div", "card-top");
  const dot = el("span", isCur ? "dot on" : "dot");
  dot.setAttribute("aria-hidden", "true");
  const name = el("span", "card-name ell", view.name);
  name.title = isCur ? `${view.name} · ${t("status.active")}` : view.name;
  top.append(dot, name);
  if (view.planTxt) top.append(el("span", "badge", view.planTxt));
  if (ticketsShown) top.append(ticketBadge(view.account, prov.id));
  top.append(el("span", "card-sp"));

  const reset = view.resetAt ? fmtReset(view.resetAt) : "";
  if (view.status === "ok") {
    const pct = el("b", "card-pct", view.rem !== null ? `${view.rem}%` : t("status.unknown"));
    if (view.rem === null) pct.classList.add("muted");
    if (view.label) pct.title = view.label;
    top.append(pct);
    if (reset) top.append(el("span", "card-reset", reset));
  } else if (view.status === "exhausted") {
    top.append(el("b", "card-pct bad", t("status.exhausted")));
    if (reset) top.append(el("span", "card-reset", reset));
  } else if (view.status === "reauth") {
    top.append(el("b", "card-pct bad", t("status.reauth")));
  } else {
    top.append(el("b", "card-pct muted", t("status.paused")));
  }

  if (isCur) {
    const check = svgSpan("check", CHECK_SVG);
    check.title = t("status.active");
    top.append(check);
  } else if (view.canSwitch) {
    // A real <button> keeps the switch reachable by Tab / Enter / Space; its click
    // bubbles to the card, so the whole card is the pointer target.
    const go = el("button", "go", t("action.switch"));
    go.type = "button";
    go.title = t("action.switchAccount");
    card.title = t("action.switchAccount");
    card.onclick = () => void doSwitch(prov.id, view.idSuffix);
    top.append(go);
  }

  const { pct, tone } = accountBar(view);
  const main = bar(pct, tone, prov.color, "main");
  if (view.label) main.title = view.label;
  card.append(top, main);
  const wins = renderSubWindows(view, prov);
  if (wins) card.appendChild(wins);
  const age = checkedAgo(view.account.quota?.updatedAt);
  if (age) card.appendChild(age);
  return card;
}

/** Quota older than this is labelled with its age: the Hub only refreshes the active account of some providers. */
const STALE_AFTER_MS = 10 * 60 * 1000;

function checkedAgo(updatedAt: number | null | undefined): HTMLElement | null {
  if (typeof updatedAt !== "number" || updatedAt <= 0) return null;
  const at = updatedAt < 100_000_000_000 ? updatedAt * 1000 : updatedAt;
  const ms = Date.now() - at;
  if (ms < STALE_AFTER_MS) return null;
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const ago = d > 0 ? t("time.dh", { d, h }) : h > 0 ? t("time.hm", { h, m: mins % 60 }) : t("time.m", { m: mins });
  const line = el("div", "card-age", t("quota.checkedAgo", { ago }));
  line.title = t("quota.checkedAt", { ts: new Date(at).toLocaleString() });
  return line;
}

function renderDetail(prov: ProviderDef | undefined): void {
  const root = byId<HTMLElement>("view-main");
  root.innerHTML = "";

  if (currentSnapshot?.error) {
    root.appendChild(el("div", "error-banner", translateBackendError(currentSnapshot.error)));
  }
  if (!prov) {
    root.appendChild(el("div", "hint", t("status.noAccounts")));
    return;
  }

  const accs = accountsOf(prov.id);
  const views = viewAccounts(accs);
  const usable = accs.filter(isUsable).length;
  const isPinned = (currentConfig?.pinned ?? []).includes(prov.id);

  const idrow = el("div", "idrow");
  idrow.append(
    providerIcon(prov.id, usable > 0),
    el("span", "id-name ell", prov.name),
    el("span", "id-count", t("status.usableCount", { usable, total: accs.length })),
    el("span", "card-sp")
  );
  const star = el("button", isPinned ? "pin-star pinned" : "pin-star");
  star.type = "button";
  star.innerHTML = STAR_SVG;
  star.title = isPinned ? t("action.pinHide") : t("action.pinShow");
  star.setAttribute("aria-label", star.title);
  star.setAttribute("aria-pressed", String(isPinned));
  star.onclick = async () => {
    currentConfig = await togglePin(prov.id);
    renderAll();
  };
  idrow.append(star);
  root.appendChild(idrow);

  if (!views.length) {
    root.appendChild(el("div", "empty", t("status.noAccounts")));
    return;
  }

  // A provider whose Hub reports reset tickets for any account shows the count on every account.
  const ticketsShown = accs.some((a) => ticketCount(a) !== null);
  const list = el("div", "cards");
  for (const view of views) list.appendChild(renderAccountCard(view, prov, ticketsShown));
  root.appendChild(list);
}

function renderMain(): void {
  byId<HTMLElement>("view-main").classList.toggle("hidden", settingsOpen);
  byId<HTMLElement>("view-settings").classList.toggle("hidden", !settingsOpen);
  const settingsBtn = byId<HTMLButtonElement>("btn-settings");
  settingsBtn.classList.toggle("active", settingsOpen);
  settingsBtn.setAttribute("aria-pressed", String(settingsOpen));

  const ordered = orderedProviders();
  const selected = resolveSelection(ordered);
  renderRail(ordered, selected);
  if (!settingsOpen) renderDetail(selected);

  const ts = currentSnapshot?.fetchedAt
    ? new Date(currentSnapshot.fetchedAt).toLocaleTimeString(getLocale())
    : "-";
  const status = byId<HTMLElement>("footer-status");
  status.textContent = t("status.updated", { ts, src: currentSnapshot?.authSource || "-" });
  status.title = status.textContent;
  fitHeight();
}

function renderSettings(): void {
  if (!currentConfig) return;
  byId<HTMLInputElement>("inp-hub").value = currentConfig.hubBase || "";
  byId<HTMLSelectElement>("inp-interval").value = String(currentConfig.refreshIntervalSec || 60);
  byId<HTMLSelectElement>("inp-language").value = currentConfig.language || "auto";
  byId<HTMLInputElement>("inp-read-key").value = currentConfig.readKey || "";
  byId<HTMLInputElement>("inp-cf-id").value = currentConfig.cfAccessClientId || "";
  byId<HTMLInputElement>("inp-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  byId<HTMLElement>("auth-source-badge").textContent =
    currentSnapshot?.authSource || t("settings.authAuto");

  const grid = byId<HTMLElement>("pin-toggles");
  grid.innerHTML = "";
  for (const prov of resolveProviders(currentSnapshot, currentConfig.pinned)) {
    const lbl = el("label", "pin-item");
    const cb = el("input");
    cb.type = "checkbox";
    cb.value = prov.id;
    cb.checked = (currentConfig.pinned ?? []).includes(prov.id);
    lbl.append(cb, providerIcon(prov.id), el("span", "ell", prov.name));
    grid.appendChild(lbl);
  }
}

function renderAll(): void {
  renderSettings();
  renderMain();
}

byId<HTMLButtonElement>("btn-settings").onclick = () => {
  settingsOpen = !settingsOpen;
  renderMain();
};

byId<HTMLButtonElement>("btn-run-wizard").onclick = () => {
  openOnboarding().catch(() => {});
};

byId<HTMLButtonElement>("btn-refresh").onclick = async () => {
  const btn = byId<HTMLButtonElement>("btn-refresh");
  byId<HTMLElement>("footer-status").textContent = t("status.refreshing");
  btn.classList.add("busy");
  try {
    currentSnapshot = await refreshNow();
    renderAll();
  } catch (e) {
    byId<HTMLElement>("footer-status").textContent = translateBackendError(e);
  } finally {
    btn.classList.remove("busy");
  }
};

byId<HTMLSelectElement>("inp-language").onchange = async (e) => {
  const target = e.currentTarget as HTMLSelectElement;
  await setLocale(target.value as LanguagePref);
  renderMain();
};

document.querySelectorAll<HTMLButtonElement>("[data-hub]").forEach((btn) => {
  btn.onclick = () => {
    byId<HTMLInputElement>("inp-hub").value = btn.dataset.hub ?? DEFAULT_HUB;
  };
});

byId<HTMLButtonElement>("btn-save-settings").onclick = async () => {
  const checked = Array.from(
    document.querySelectorAll<HTMLInputElement>("#pin-toggles input:checked")
  ).map((el) => el.value as ProviderId);

  const nextCfg: AppConfig = {
    ...currentConfig,
    hubBase: byId<HTMLInputElement>("inp-hub").value.trim() || DEFAULT_HUB,
    pinned: checked.length ? checked : [...DEFAULT_PINNED],
    refreshIntervalSec: Number(byId<HTMLSelectElement>("inp-interval").value) || 60,
    language: (byId<HTMLSelectElement>("inp-language").value as LanguagePref) || "auto",
    onboardingCompleted: true,
    readKey: byId<HTMLInputElement>("inp-read-key").value.trim(),
    cfAccessClientId: byId<HTMLInputElement>("inp-cf-id").value.trim(),
    cfAccessClientSecret: byId<HTMLInputElement>("inp-cf-secret").value.trim(),
  };

  await setLocale(nextCfg.language);
  const msg = byId<HTMLElement>("settings-msg");
  msg.textContent = t("settings.testing");
  try {
    currentSnapshot = await updateConfig(nextCfg);
    currentConfig = nextCfg;
    msg.textContent = currentSnapshot.error
      ? t("settings.errorPrefix", { err: translateBackendError(currentSnapshot.error) })
      : t("settings.savedOk");
    renderAll();
  } catch (e) {
    msg.textContent = translateBackendError(e);
  }
};

function hubBaseUrl(): string {
  return (currentConfig?.hubBase || DEFAULT_HUB).replace(/\/$/, "");
}

document.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((btn) => {
  btn.onclick = () => {
    const hash = btn.dataset.open ?? "";
    openExternalUrl(`${hubBaseUrl()}/#${hash}`).catch(() => {});
  };
});

byId<HTMLButtonElement>("btn-open-usage").onclick = () => {
  openExternalUrl(`${hubBaseUrl()}/#usage`).catch(() => {});
};

byId<HTMLButtonElement>("btn-open-adv").onclick = () => {
  openExternalUrl(`${hubBaseUrl()}/#advanced`).catch(() => {});
};

async function init(): Promise<void> {
  const st = await getState();
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  renderAll();
  if (!currentSnapshot) {
    currentSnapshot = await refreshNow();
    renderAll();
  }
  await onSnapshotUpdated((snap) => {
    currentSnapshot = snap;
    renderAll();
  });
}

void init();

import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import { APP_LOGO_SVG, getProviderIconSvg } from "./icons";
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

const NEUTRAL_GRAY = "#8E8E93";
const DANGER_RED = "#FF3B30";

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.85 3.86 4.2.57-3.07 2.94.76 4.2L8 11.42l-3.74 2.05.76-4.2L1.95 6.33l4.2-.57z"/></svg>';
const CHECK_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4l3 3 6-6.6"/></svg>';

type AccountStatus = "ok" | "paused" | "exhausted" | "reauth";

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
function svgSpan(className: string, svg: string, color?: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = svg;
  if (color) span.style.color = color;
  return span;
}

function providerIcon(id: ProviderId, color: string): HTMLSpanElement {
  return svgSpan("prov-ico", getProviderIconSvg(id), color);
}

function bar(pct: number, color: string, className = ""): HTMLDivElement {
  const track = el("div", className ? `bar ${className}` : "bar");
  const fill = el("i");
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  fill.style.background = color;
  track.appendChild(fill);
  return track;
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

/** The account a provider is summarized by: the active one, else the first usable, else the first. */
function featuredAccount(views: readonly AccountView[]): AccountView | undefined {
  return (
    views.find((v) => v.account.active) ?? views.find((v) => isUsable(v.account)) ?? views[0]
  );
}

function fillColor(view: AccountView | undefined, brand: string): string {
  if (!view) return NEUTRAL_GRAY;
  if (view.status === "reauth") return DANGER_RED;
  return view.status === "ok" ? brand : NEUTRAL_GRAY;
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
    const featured = featuredAccount(views);
    const isOn = !settingsOpen && prov.id === selected?.id;

    const item = el("button", isOn ? "ri on" : "ri");
    item.type = "button";
    item.dataset.prov = prov.id;
    item.title = `${prov.name} · ${t("status.usableCount", { usable, total: accs.length })}`;
    if (isOn) item.setAttribute("aria-current", "true");

    const top = el("div", "ri-top");
    top.append(
      providerIcon(prov.id, usable > 0 ? prov.color : NEUTRAL_GRAY),
      el("span", "ri-name ell", prov.name),
      el("b", "ri-ratio", `${usable}/${accs.length}`)
    );
    const pct = featured?.status === "reauth" ? 100 : (featured?.rem ?? 0);
    item.append(top, bar(pct, usable > 0 ? fillColor(featured, prov.color) : NEUTRAL_GRAY, "ri-bar"));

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

function renderHero(view: AccountView, prov: ProviderDef): HTMLElement[] {
  const hero = el("div", "hero");
  const big = el("strong", "hero-num");
  if (view.status === "reauth") {
    big.classList.add("txt", "bad");
    big.textContent = t("status.reauth");
  } else if (view.rem === null) {
    big.classList.add("txt", "muted");
    big.textContent = t("status.unknown");
  } else {
    big.append(String(view.rem), el("small", "", "%"));
    if (view.status !== "ok") big.classList.add("muted");
  }

  const reset = view.resetAt ? fmtReset(view.resetAt) : "";
  const state =
    view.status === "paused"
      ? t("status.paused")
      : view.status === "exhausted"
        ? t("status.exhausted")
        : "";
  const lines = [state, reset, view.label].filter(Boolean);
  const side = el("div", "hero-reset");
  if (lines.length) {
    side.append(el("b", "", lines[0]));
    if (lines.length > 1) side.append(lines.slice(1).join(" · "));
  }
  hero.append(big, side);

  const pct = view.status === "reauth" ? 100 : (view.rem ?? 0);
  return [hero, bar(pct, fillColor(view, prov.color), "main")];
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
      bar(rem ?? 0, dim ? NEUTRAL_GRAY : prov.color),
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

function renderAccountRow(view: AccountView, prov: ProviderDef): HTMLElement {
  const isCur = Boolean(view.account.active);
  const row = el(
    "div",
    ["acct", isCur ? "cur" : "", view.status !== "ok" ? "dis" : "", view.canSwitch ? "can" : ""]
      .filter(Boolean)
      .join(" ")
  );

  const initial = (view.name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  const who = el("span", "who");
  who.append(el("span", "em ell", view.name));
  const reset = view.status === "paused" || view.status === "reauth" ? "" : view.resetAt ? fmtReset(view.resetAt) : view.label;
  const meta = [view.planTxt, isCur ? t("status.active") : "", reset].filter(Boolean).join(" · ");
  if (meta) who.append(el("span", "meta ell", meta));
  row.append(el("span", "av", initial), who);

  if (view.status === "ok") {
    const pct = el("span", "pct", view.rem !== null ? `${view.rem}%` : t("status.unknown"));
    if (view.rem === null) pct.classList.add("unknown");
    row.append(pct);
  } else {
    const key =
      view.status === "reauth"
        ? "status.reauth"
        : view.status === "paused"
          ? "status.paused"
          : "status.exhausted";
    row.append(el("span", view.status === "paused" ? "badge off" : "badge bad", t(key)));
  }

  if (isCur) {
    row.append(svgSpan("check", CHECK_SVG));
  } else if (view.canSwitch) {
    // A real <button> keeps the switch reachable by Tab / Enter / Space; its click
    // bubbles to the row, so the whole row is the pointer target.
    const go = el("button", "go", t("action.switch"));
    go.type = "button";
    go.title = t("action.switchAccount");
    row.title = t("action.switchAccount");
    row.onclick = () => void doSwitch(prov.id, view.idSuffix);
    row.append(go);
  }
  return row;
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
  const featured = featuredAccount(views);
  const isPinned = (currentConfig?.pinned ?? []).includes(prov.id);

  const idrow = el("div", "idrow");
  idrow.append(
    providerIcon(prov.id, usable > 0 ? prov.color : NEUTRAL_GRAY),
    el("span", "id-name ell", featured?.name ?? prov.name)
  );
  if (featured) idrow.lastElementChild?.setAttribute("title", `${prov.name} · ${featured.name}`);
  if (featured?.planTxt) {
    idrow.append(el("span", featured.status === "ok" ? "badge plan" : "badge off", featured.planTxt));
  }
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

  if (!featured) {
    root.appendChild(el("div", "empty", t("status.noAccounts")));
    return;
  }

  root.append(...renderHero(featured, prov));
  const wins = renderSubWindows(featured, prov);
  if (wins) root.appendChild(wins);

  root.appendChild(el("hr"));
  root.appendChild(
    el(
      "span",
      "cap",
      `${t("section.accounts")} · ${t("status.usableCount", { usable, total: accs.length })}`
    )
  );
  const list = el("div", "acct-list");
  for (const view of views) list.appendChild(renderAccountRow(view, prov));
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
    lbl.append(cb, providerIcon(prov.id, prov.color), el("span", "ell", prov.name));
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
  byId<HTMLElement>("brand-logo").innerHTML = APP_LOGO_SVG;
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

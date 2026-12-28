import { couponText } from "./coupons";
import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import { getProviderIconSvg } from "./icons";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  ago,
  displayName,
  fmtPlan,
  quotaPools,
  quotaTone,
  resetText,
  resolveProviders,
  type Tone,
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
  AccountFlag,
  AppConfig,
  HubAccount,
  HubSnapshot,
  LanguagePref,
  ProviderDef,
  ProviderId,
} from "./types";

let currentConfig: AppConfig | null = null;
let currentSnapshot: HubSnapshot | null = null;
let settingsOpen = false;
let switching = false;
/** Provider shown in the detail pane. Set by a rail click, or latched from the first real snapshot. */
let selectedProviderId: ProviderId | null = null;

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.85 3.86 4.2.57-3.07 2.94.76 4.2L8 11.42l-3.74 2.05.76-4.2L1.95 6.33l4.2-.57z"/></svg>';
const TICKET_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.2c0-.7.5-1.2 1.2-1.2h9.6c.7 0 1.2.5 1.2 1.2v1.3a1.5 1.5 0 000 3v1.3c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V9.5a1.5 1.5 0 000-3z"/><path d="M9.8 4.6v6.8" stroke-dasharray="1.4 1.4"/></svg>';

/** opencodex's colour for each state of an account; the ones it calls usable or merely used up can be switched to. */
const FLAG_TONE: Record<AccountFlag, Tone> = {
  ok: "ok",
  warning: "warn",
  stale: "off",
  quotaExhausted: "bad",
  quotaFull: "warn",
  rateLimited: "warn",
  quotaLimited: "warn",
  verify: "warn",
  reauth: "warn",
  paused: "off",
};
const SWITCHABLE: ReadonlySet<AccountFlag> = new Set(["ok", "warning", "stale", "quotaExhausted", "quotaFull"]);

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

/** A meter of the used share. A little use still shows, as in opencodex; none stays empty. */
function bar(used: number, tone: Tone, className = ""): HTMLDivElement {
  const track = el("div", `bar ${tone} ${className}`.trim());
  const fill = el("i");
  fill.style.width = used > 0 ? `${Math.min(100, Math.max(4, Math.round(used)))}%` : "0";
  track.appendChild(fill);
  return track;
}

/** An account's meter in the provider list. One that needs a sign-in counts as used up; an unknown quota is an empty track. */
function accountBar(account: HubAccount): HTMLDivElement {
  const used = account.flag === "reauth" ? 100 : (account.usedPercent ?? 0);
  return bar(used, account.flag === "paused" ? "off" : quotaTone(used), account.active ? "cur" : "");
}

function fitHeight(): void {
  requestAnimationFrame(() => {
    const shell = document.getElementById("shell");
    if (!shell) return;
    const h = Math.ceil(shell.getBoundingClientRect().height) + 2;
    resizePopover(h).catch(() => {});
  });
}

function accountsOf(id: ProviderId): HubAccount[] {
  return currentSnapshot?.providers?.[id] ?? [];
}

function hasHubData(): boolean {
  return Object.keys(currentSnapshot?.providers ?? {}).length > 0;
}

function resolveSelection(ordered: readonly ProviderDef[]): ProviderDef | undefined {
  const kept = ordered.find((p) => p.id === selectedProviderId);
  if (kept) return kept;
  // The first pinned provider with accounts, then the first with accounts, then simply the first one.
  const filled = ordered.filter((p) => accountsOf(p.id).length > 0);
  const fallback = filled.find((p) => currentConfig?.pinned.includes(p.id)) ?? filled[0] ?? ordered[0];
  // Latch only once real Hub data is in, so the placeholder list cannot pin the choice.
  selectedProviderId = hasHubData() && fallback ? fallback.id : null;
  return fallback;
}

function selectProvider(id: ProviderId): void {
  selectedProviderId = id;
  settingsOpen = false;
  setRefreshResult(null);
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
    const usable = accs.filter((a) => a.usable).length;
    const isOn = !settingsOpen && prov.id === selected?.id;

    const item = el("button", isOn ? "ri on" : "ri");
    item.type = "button";
    item.dataset.prov = prov.id;
    item.title = `${prov.title ?? prov.name} · ${t("status.usableCount", { usable, total: accs.length })}`;
    if (isOn) item.setAttribute("aria-current", "true");

    const top = el("div", "ri-top");
    top.append(
      providerIcon(prov.id, usable > 0),
      el("span", "ri-name ell", prov.name),
      el("b", "ri-ratio", hasHubData() ? `${usable}/${accs.length}` : "–")
    );
    // One mini bar per account; a provider without accounts keeps a single empty track.
    const bars = el("div", "ri-bars");
    if (accs.length) bars.append(...accs.map(accountBar));
    else bars.appendChild(bar(0, "off"));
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

async function doSwitch(prov: ProviderId, idSuffix: string): Promise<void> {
  if (switching) return;
  switching = true;
  renderMain();
  let failure = "";
  try {
    currentSnapshot = await switchAccount(prov, idSuffix);
  } catch (e) {
    failure = translateBackendError(e);
  }
  switching = false;
  renderMain();
  if (failure) byId<HTMLElement>("footer-status").textContent = failure;
}

/** The providers whose accounts can hold reset tickets in opencodex, with its words for a count it could not read. */
const TICKET_UNREAD: Readonly<Record<ProviderId, string>> = {
  anthropic: "anthropicGrant.badgeErrorAria",
  openai: "coupon.unknown",
  xai: "grokCoupon.badgeErrorAria",
};

/**
 * Tickets are used in the Hub dashboard, which asks a person signed in there to confirm, so the line only
 * opens that provider's accounts there, in the app's own dashboard window.
 */
function ticketLine(account: HubAccount, provider: ProviderId): HTMLButtonElement {
  const line = el("button", account.quota?.resetCredits ? "coupons have" : "coupons");
  line.type = "button";
  line.innerHTML = TICKET_SVG;
  line.append(couponText(account.quota, t(TICKET_UNREAD[provider] ?? "coupon.unknown")));
  line.title = t("action.useCouponsInDashboard");
  line.onclick = (ev) => {
    // The card behind it switches accounts on click.
    ev.stopPropagation();
    const route = `providers?${new URLSearchParams({ provider, tab: "accounts" })}`;
    openDashboard(`${hubBaseUrl()}/#${route}`).catch(() => {});
  };
  return line;
}

function quotaRows(account: HubAccount, provider: ProviderId): HTMLElement[] {
  return quotaPools(account.quota, provider).map((pool) => {
    const box = el("div", "pool");
    if (pool.name) box.appendChild(el("div", "pool-name", pool.name));
    for (const { label, used, resetAt } of pool.rows) {
      const row = el("div", "win");
      const name = el("span", "win-label ell", label);
      name.title = label;
      row.append(
        name,
        bar(used, quotaTone(used)),
        el("b", "win-pct", t("quota.usedPercent", { pct: Math.round(used) })),
        el("span", "win-reset", resetText(resetAt, Boolean(pool.name)))
      );
      box.appendChild(row);
    }
    return box;
  });
}

/** A quota older than this shows when it was read: the Hub does not ask for accounts whose sign-in that could cost. */
const STALE_AFTER_MS = 10 * 60 * 1000;

/** What opencodex says below an account: no quota, or that or why the last reading failed and how old this one is. */
function accountNotes(account: HubAccount): string[] {
  const { quota, quotaFailure } = account;
  const notes: string[] = [];
  if (quotaFailure) {
    const key = `pws.quotaFailure.${quotaFailure}`;
    notes.push(t(key) === key ? t("pws.accountQuotaUnavailable") : t(key));
  } else if (!quotaPools(quota).length) {
    notes.push(t(account.flag === "ok" ? "pws.quotaUnavailable" : "pws.accountQuotaUnavailable"));
  }
  const readAt = quota?.updatedAt;
  if (readAt && quotaPools(quota).length && (quotaFailure || Date.now() - readAt > STALE_AFTER_MS)) {
    notes.push(`${t("pws.stats.quotaUpdated")}: ${ago(readAt)}`);
  }
  return notes;
}

function renderAccountCard(account: HubAccount, index: number, prov: ProviderDef, several: boolean): HTMLElement {
  const isCur = Boolean(account.active);
  const idSuffix = account.idSuffix ?? "";
  const canSwitch = several && !isCur && SWITCHABLE.has(account.flag) && idSuffix.length >= 4;
  const card = el("div", ["card", isCur ? "cur" : "", canSwitch ? "can" : ""].filter(Boolean).join(" "));

  const top = el("div", "card-top");
  const quotaTrouble = ["reauth", "quotaExhausted", "quotaFull", "quotaLimited", "rateLimited"].includes(account.flag);
  const dot = el("span", `dot ${quotaTrouble ? "warn" : isCur && account.flag !== "paused" ? "ok" : "off"}`);
  dot.setAttribute("aria-hidden", "true");
  const name = el("span", "card-name ell", displayName(account, index));
  name.title = account.email ?? name.textContent ?? "";
  top.append(dot, name);
  if (isCur && account.flag !== "paused") top.append(el("span", "badge active", t("prov.accountActive")));
  const plan = fmtPlan(account.plan);
  top.append(
    el("span", "card-sp"),
    el("span", plan ? "badge ok ell" : "badge", plan || t("acctTable.unknownPlan")),
    el("span", `flag ${FLAG_TONE[account.flag]}`, t(`acctTable.flag.${account.flag}`))
  );
  card.append(top, ...quotaRows(account, prov.id));

  const foot = el("div", "card-foot");
  if (prov.id in TICKET_UNREAD) foot.append(ticketLine(account, prov.id));
  if (canSwitch) {
    // A real <button> keeps the switch reachable by Tab / Enter / Space; its click
    // bubbles to the card, so the whole card is the pointer target.
    const go = el("button", "go", t("prov.accountSwitchTitle"));
    go.type = "button";
    card.title = t("prov.accountSwitchTitle");
    card.onclick = () => void doSwitch(prov.id, idSuffix);
    foot.append(go);
  }
  if (foot.childElementCount) card.append(foot);
  for (const note of accountNotes(account)) card.append(el("p", "card-note", note));
  return card;
}

function renderDetail(prov: ProviderDef | undefined): void {
  const top = byId<HTMLElement>("detail-top");
  const list = byId<HTMLElement>("detail-accounts");
  top.innerHTML = "";
  list.innerHTML = "";

  if (currentSnapshot?.error) {
    const reason = translateBackendError(currentSnapshot.error);
    const banner = el("div", "error-banner", hasHubData() ? t("quotaSummary.refreshFailed") : reason);
    banner.setAttribute("role", "alert");
    banner.title = reason;
    top.appendChild(banner);
  }
  if (!prov) return;

  const isPinned = (currentConfig?.pinned ?? []).includes(prov.id);
  const accs = accountsOf(prov.id);
  const idrow = el("div", "idrow");
  idrow.append(
    providerIcon(prov.id, accs.some((a) => a.usable)),
    el("span", "id-name ell", prov.title ?? prov.name),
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
    renderMain();
  };
  idrow.append(star);
  top.appendChild(idrow);

  if (accs.length) {
    list.className = "cards";
    list.append(...accs.map((account, i) => renderAccountCard(account, i, prov, accs.length > 1)));
    return;
  }
  list.className = "";
  const missing = !currentSnapshot
    ? "pws.accountsLoading"
    : hasHubData()
      ? "pws.noAccounts"
      : "pws.accountsLoadFailed";
  list.appendChild(el("div", "empty", t(missing)));
}

function renderMain(): void {
  byId<HTMLElement>("view-main").classList.toggle("hidden", settingsOpen);
  byId<HTMLElement>("view-settings").classList.toggle("hidden", !settingsOpen);
  const settingsBtn = byId<HTMLButtonElement>("btn-settings");
  settingsBtn.classList.toggle("active", settingsOpen);
  settingsBtn.setAttribute("aria-pressed", String(settingsOpen));

  const ordered = resolveProviders(currentSnapshot, currentConfig?.pinned);
  const selected = resolveSelection(ordered);
  renderRail(ordered, selected);
  if (!settingsOpen) renderDetail(selected);

  const readAt = hasHubData() && currentSnapshot?.fetchedAt ? new Date(currentSnapshot.fetchedAt) : null;
  const time = readAt?.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
  const status = byId<HTMLElement>("footer-status");
  status.textContent = switching ? t("pws.accountSwitching") : time ? t("quotaSummary.updated", { time }) : "";
  status.title = readAt?.toLocaleString(getLocale()) ?? "";
  byId<HTMLElement>("auth-source-badge").textContent =
    currentSnapshot?.authSource || t("settings.authAuto");
  fitHeight();
}

/** Fills the form from the saved settings. Only on opening it: a poll must not overwrite what is being typed. */
function renderSettings(): void {
  if (!currentConfig) return;
  byId<HTMLInputElement>("inp-hub").value = currentConfig.hubBase || "";
  byId<HTMLSelectElement>("inp-interval").value = String(currentConfig.refreshIntervalSec || 60);
  byId<HTMLSelectElement>("inp-language").value = currentConfig.language || "auto";
  byId<HTMLInputElement>("inp-read-key").value = currentConfig.readKey || "";
  byId<HTMLInputElement>("inp-cf-id").value = currentConfig.cfAccessClientId || "";
  byId<HTMLInputElement>("inp-cf-secret").value = currentConfig.cfAccessClientSecret || "";
  byId<HTMLElement>("settings-msg").textContent = "";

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

byId<HTMLButtonElement>("btn-settings").onclick = async () => {
  settingsOpen = !settingsOpen;
  if (settingsOpen) {
    // The setup window saves settings too.
    currentConfig = (await getState()).config;
    renderSettings();
  }
  renderMain();
};

byId<HTMLButtonElement>("btn-run-wizard").onclick = () => {
  openOnboarding().catch(() => {});
};

function setRefreshResult(ok: boolean | null): void {
  const result = byId<HTMLElement>("refresh-result");
  result.className = ok === false ? "refresh-result warn" : "refresh-result ok";
  result.textContent = ok === null ? "" : t(ok ? "pws.quotaCheckCompleted" : "codexAuth.quotaRefreshFailed");
}

byId<HTMLButtonElement>("btn-refresh").onclick = async () => {
  const btn = byId<HTMLButtonElement>("btn-refresh");
  const label = byId<HTMLElement>("refresh-label");
  btn.disabled = true;
  label.textContent = t("codexAuth.refreshingQuota");
  setRefreshResult(null);
  let ok = false;
  try {
    currentSnapshot = await refreshNow();
    renderMain();
    // As in opencodex: done only when every account shown was read, except those that are paused.
    const shown = accountsOf(selectedProviderId ?? "");
    ok = !currentSnapshot.error && !shown.some((a) => a.flag !== "paused" && a.quotaFailure);
  } catch {
    // Said below, in opencodex's words.
  }
  btn.disabled = false;
  label.textContent = t("codexAuth.refreshQuota");
  setRefreshResult(ok);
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
    renderMain();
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
  // Listening comes first: the app's own first reading may end at any moment.
  await onSnapshotUpdated((snap) => {
    // The result of an earlier refresh says nothing about a later reading.
    if (snap.fetchedAt !== currentSnapshot?.fetchedAt && !byId<HTMLButtonElement>("btn-refresh").disabled) {
      setRefreshResult(null);
    }
    currentSnapshot = snap;
    renderMain();
  });
  const st = await getState();
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  renderMain();
}

void init();

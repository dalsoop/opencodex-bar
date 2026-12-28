import { renderCoupons, ticketCount } from "./couponPane";
import { ticketLines } from "./coupons";
import { TICKET_SVG, bar, byId, el, providerIcon, svgSpan } from "./dom";
import { getLocale, setLocale, t, translateBackendError } from "./i18n";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  countdown,
  displayName,
  fmtPlan,
  headline,
  quotaPools,
  quotaTone,
  resetText,
  resolveProviders,
} from "./providers";
import {
  hasPrograms,
  leavePrograms,
  programsMark,
  readPrograms,
  renderProgramRail,
  renderPrograms,
  type Host,
} from "./programs";
import {
  accountState,
  canSwitchTo,
  hubNotice,
  isBlocked,
  isOldReading,
  providerNotice,
  readingNote,
  refreshResult,
  type Notice,
} from "./state";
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
  HubAccount,
  HubSnapshot,
  LanguagePref,
  ProviderDef,
  ProviderId,
} from "./types";

let currentConfig: AppConfig | null = null;
let currentSnapshot: HubSnapshot | null = null;
type Tab = "accounts" | "programs" | "coupons";
let tab: Tab = "accounts";
let settingsOpen = false;
let switching = false;
/** What the last refresh or switch brought, shown in the footer until the next reading. */
let notice: Notice | null = null;
/** Provider shown in the detail pane. Set by a rail click, or latched from the first real snapshot. */
let selectedProviderId: ProviderId | null = null;

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.85 3.86 4.2.57-3.07 2.94.76 4.2L8 11.42l-3.74 2.05.76-4.2L1.95 6.33l4.2-.57z"/></svg>';
const CHECK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>';

/** An account's meter. One whose requests cannot go through counts as used up; an unknown quota is an empty track. */
function accountBar(account: HubAccount, className = account.active ? "cur" : ""): HTMLDivElement {
  const used = account.flag === "reauth" || account.flag === "refused" ? 100 : (account.usedPercent ?? 0);
  const tone = account.flag === "paused" ? "off" : isBlocked(account) ? accountState(account).tone : quotaTone(used);
  return bar(used, tone, className);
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
  // The settings over the coupons show this list too.
  showTab("accounts");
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
    if (accs.length) bars.append(...accs.map((a) => accountBar(a)));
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

async function doSwitch(prov: ProviderId, account: HubAccount, name: string): Promise<void> {
  if (switching) return;
  switching = true;
  notice = null;
  renderMain();
  try {
    currentSnapshot = await switchAccount(prov, account.idSuffix ?? "");
    notice = currentSnapshot.error ? null : { text: t("notice.switched", { name }), tone: "ok" };
  } catch (e) {
    notice = { text: translateBackendError(e), tone: "warn" };
  }
  switching = false;
  renderMain();
}

/**
 * That provider's accounts on opencodex's own page, in the app's dashboard window. Signing in, resuming and using a
 * reset ticket stay there: it asks the person signed in there to confirm.
 */
function openAccountsPage(provider: ProviderId): void {
  const route = `providers?${new URLSearchParams({ provider, tab: "accounts" })}`;
  openDashboard(`${hubBaseUrl()}/#${route}`).catch(() => {});
}

function wayButton(label: string, provider: ProviderId): HTMLButtonElement {
  const way = el("button", "way", label);
  way.type = "button";
  way.onclick = (ev) => {
    // The card behind it switches accounts on click.
    ev.stopPropagation();
    openAccountsPage(provider);
  };
  return way;
}

function ticketRows(account: HubAccount, provider: ProviderId): HTMLElement[] {
  return ticketLines(account, provider).map(({ text, have }) => {
    const line = el("div", have ? "coupons have" : "coupons");
    line.innerHTML = TICKET_SVG;
    line.append(el("span", "", text));
    if (have) line.append(wayButton(t("way.useTicket"), provider));
    return line;
  });
}

/** The windows beside the one the card's large bar shows. */
function windowGrid(account: HubAccount, provider: ProviderId, shown: string | undefined): HTMLElement | null {
  const rows = quotaPools(account.quota, provider).flatMap((pool) =>
    pool.rows.map((row) => ({ ...row, name: pool.named ? `${pool.name} ${row.label}` : row.label }))
  );
  const others = rows.filter((row) => row.name !== shown);
  if (!others.length) return null;
  const grid = el("div", "wins");
  for (const { name, used, resetAt } of others) {
    const label = el("span", "win-label ell", name);
    label.title = name;
    const reset = el("em", "win-reset", countdown(resetAt));
    reset.title = resetText(resetAt, false);
    grid.append(label, bar(used, quotaTone(used)), el("b", "win-pct", t("quota.usedPercent", { pct: Math.round(used) })), reset);
  }
  return grid;
}

function renderAccountCard(account: HubAccount, index: number, prov: ProviderDef, several: boolean): HTMLElement {
  const isCur = Boolean(account.active);
  const canSwitch = canSwitchTo(account, several);
  const state = accountState(account);
  const blocked = isBlocked(account);
  const old = isOldReading(account);
  const accountName = displayName(account, index);
  const card = el("div", ["card", isCur ? "cur" : "", canSwitch ? "can" : "", blocked ? "out" : "", old ? "old" : ""].filter(Boolean).join(" "));

  const top = el("div", "card-top");
  const dot = el("span", isCur ? "dot on" : "dot");
  dot.setAttribute("aria-hidden", "true");
  const name = el("span", "card-name ell", accountName);
  name.title = [account.email ?? accountName, isCur ? t("prov.accountActive") : ""].filter(Boolean).join(" · ");
  top.append(dot, name);
  const plan = fmtPlan(account.plan);
  if (plan) top.append(el("span", "badge ell", plan));
  top.append(el("span", "card-sp"));

  const lead = headline(account, prov.id);
  if (blocked) {
    top.append(el("b", `card-pct ${state.tone}`, state.word));
  } else if (lead) {
    const pct = el("b", `card-pct num ${quotaTone(lead.used) === "warn" ? "warn" : ""}`, t("quota.usedPercent", { pct: Math.round(lead.used) }));
    pct.title = lead.label;
    top.append(pct);
  } else {
    top.append(el("b", "card-pct off", t("acctTable.flag.stale")));
  }
  if (!blocked && countdown(lead?.resetAt)) {
    const reset = el("span", "card-reset", countdown(lead?.resetAt));
    reset.title = resetText(lead?.resetAt, false);
    top.append(reset);
  }
  if (isCur) {
    const check = svgSpan("check", CHECK_SVG);
    check.title = t("prov.accountActive");
    top.append(check);
  } else if (canSwitch) {
    // A real <button> keeps the switch reachable by Tab / Enter / Space; its click
    // bubbles to the card, so the whole card is the pointer target.
    const go = el("button", "go", t("action.switch"));
    go.type = "button";
    go.title = card.title = t("prov.accountSwitchTitle");
    go.disabled = switching;
    card.onclick = () => void doSwitch(prov.id, account, accountName);
    top.append(go);
  }

  const main = accountBar(account, "main");
  if (lead) main.title = lead.label;
  card.append(top, main);
  if (state.why) {
    const why = el("p", `card-why ${state.tone}`, state.why);
    why.title = account.hub?.pauseEvidence?.message ?? "";
    why.append(" ", wayButton(state.way, prov.id));
    card.append(why);
  }
  // A blocked account's card says its state in the large bar, so every window has its own row there.
  const wins = windowGrid(account, prov.id, blocked ? undefined : lead?.label);
  if (wins) card.append(wins);
  card.append(...ticketRows(account, prov.id));
  const note = readingNote(account);
  if (note) card.append(el("p", "card-note", note));
  return card;
}

function banner({ text, tone }: Notice, ...more: HTMLElement[]): HTMLElement {
  const box = el("div", `notice ${tone}`);
  box.setAttribute("role", "alert");
  box.append(el("span", "", text), ...more);
  return box;
}

function renderDetail(prov: ProviderDef | undefined): void {
  const root = byId<HTMLElement>("view-main");
  root.innerHTML = "";

  if (currentSnapshot?.error) {
    const reason = translateBackendError(currentSnapshot.error);
    const box = banner({ text: hubNotice(currentSnapshot.error, hasHubData() ? currentSnapshot.fetchedAt : null) || reason, tone: "warn" });
    box.title = reason;
    if (currentSnapshot.error !== "err:no_auth_key") {
      const open = el("button", "way", t("way.open"));
      open.type = "button";
      open.onclick = () => openExternalUrl(`${hubBaseUrl()}/`).catch(() => {});
      box.append(open);
    }
    root.appendChild(box);
  }
  if (!prov) return;

  const isPinned = (currentConfig?.pinned ?? []).includes(prov.id);
  const accs = accountsOf(prov.id);
  const usable = accs.filter((a) => a.usable).length;
  const idrow = el("div", "idrow");
  idrow.append(providerIcon(prov.id, usable > 0), el("span", "id-name ell", prov.title ?? prov.name));
  if (accs.length) idrow.append(el("span", "id-count", t("status.usableCount", { usable, total: accs.length })));
  idrow.append(el("span", "card-sp"));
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
  root.appendChild(idrow);

  if (!accs.length) {
    const missing = !currentSnapshot ? "pws.accountsLoading" : hasHubData() ? "pws.noAccounts" : "pws.accountsLoadFailed";
    root.appendChild(el("div", "empty", t(missing)));
    return;
  }
  const line = currentSnapshot && providerNotice(prov, currentSnapshot, accs);
  if (line) root.appendChild(banner(line));
  const list = el("div", "cards");
  list.append(...accs.map((account, i) => renderAccountCard(account, i, prov, accs.length > 1)));
  root.appendChild(list);
}

const host: Host = {
  snapshot: () => currentSnapshot,
  setSnapshot: (snapshot) => {
    currentSnapshot = snapshot;
  },
  redraw: () => renderMain(),
  showPrograms: () => showTab("programs"),
  showAccounts: selectProvider,
  showCoupons: () => showTab("coupons"),
  openAccountsPage,
  switchAccount: doSwitch,
};

function showTab(next: Tab): void {
  tab = next;
  settingsOpen = false;
  notice = null;
  leavePrograms();
  renderMain();
}

function renderTabs(): void {
  const list = byId<HTMLElement>("tabs");
  const focused = list.contains(document.activeElement);
  const tickets = ticketCount(currentSnapshot);
  const extra: Record<Tab, HTMLElement | null> = {
    accounts: null,
    programs: programsMark(currentSnapshot),
    coupons: tickets ? el("span", "cnt", String(tickets)) : null,
  };
  const tabs = (["accounts", "programs", "coupons"] as const).filter((name) => name !== "programs" || hasPrograms());
  list.replaceChildren(
    ...tabs.map((name, i) => {
      const on = name === tab;
      const node = el("button", on ? "tab on" : "tab", t(`tab.${name}`));
      node.type = "button";
      node.setAttribute("role", "tab");
      node.setAttribute("aria-selected", String(on));
      node.tabIndex = on ? 0 : -1;
      if (extra[name]) node.append(extra[name]);
      node.onclick = () => showTab(name);
      node.onkeydown = (ev) => {
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (step) showTab(tabs[(i + step + tabs.length) % tabs.length]);
      };
      return node;
    })
  );
  if (focused) list.querySelector<HTMLElement>(".on")?.focus();
}

function renderMain(): void {
  const views: Record<Tab, string> = { accounts: "view-main", programs: "view-programs", coupons: "view-coupons" };
  for (const [name, id] of Object.entries(views)) byId<HTMLElement>(id).classList.toggle("hidden", settingsOpen || name !== tab);
  byId<HTMLElement>("view-settings").classList.toggle("hidden", !settingsOpen);
  // The coupons are one list over all accounts: no rail beside it.
  byId<HTMLElement>("shell").classList.toggle("one", tab === "coupons" && !settingsOpen);
  renderTabs();
  const settingsBtn = byId<HTMLButtonElement>("btn-settings");
  settingsBtn.classList.toggle("active", settingsOpen);
  settingsBtn.setAttribute("aria-pressed", String(settingsOpen));

  if (tab === "programs") {
    renderProgramRail(host);
    if (!settingsOpen) renderPrograms(host);
  } else {
    const ordered = resolveProviders(currentSnapshot, currentConfig?.pinned);
    const selected = resolveSelection(ordered);
    renderRail(ordered, selected);
    if (!settingsOpen && tab === "accounts") renderDetail(selected);
    if (!settingsOpen && tab === "coupons") renderCoupons(currentSnapshot, openAccountsPage);
  }

  const readAt = hasHubData() && currentSnapshot?.fetchedAt ? new Date(currentSnapshot.fetchedAt) : null;
  const time = readAt?.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
  const status = byId<HTMLElement>("footer-status");
  const read = time ? t("quotaSummary.updated", { time }) : "";
  status.className = switching ? "" : (notice?.tone ?? "");
  status.textContent = switching ? t("pws.accountSwitching") : (notice?.text ?? read);
  status.title = notice?.text ?? readAt?.toLocaleString(getLocale()) ?? "";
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

byId<HTMLButtonElement>("btn-refresh").onclick = async () => {
  const btn = byId<HTMLButtonElement>("btn-refresh");
  const label = byId<HTMLElement>("refresh-label");
  const since = Date.now();
  btn.disabled = true;
  label.textContent = t("codexAuth.refreshingQuota");
  notice = null;
  renderMain();
  try {
    currentSnapshot = await refreshNow();
    notice = refreshResult(currentSnapshot, accountsOf(selectedProviderId ?? ""), since);
  } catch {
    notice = { text: t("codexAuth.quotaRefreshFailed"), tone: "warn" };
  }
  btn.disabled = false;
  label.textContent = t("codexAuth.refreshQuota");
  renderMain();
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

async function rereadPrograms(): Promise<void> {
  await readPrograms();
  renderMain();
}

async function init(): Promise<void> {
  // Listening comes first: the app's own first reading may end at any moment.
  await onSnapshotUpdated((snap) => {
    // The result of an earlier refresh or switch says nothing about a later reading.
    if (snap.fetchedAt !== currentSnapshot?.fetchedAt) notice = null;
    currentSnapshot = snap;
    renderMain();
    void rereadPrograms();
  });
  // The window comes to the front each time it is opened.
  window.addEventListener("focus", () => void rereadPrograms());
  const [st] = await Promise.all([getState(), readPrograms()]);
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  renderMain();
}

void init();

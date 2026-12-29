import { accountActs, pause } from "./accountActs";
import { renderCoupons, ticketCount } from "./couponPane";
import { ticketLines } from "./coupons";
import { TICKET_SVG, bar, byId, el, providerIcon, redraw, tabStop } from "./dom";
import { NO_OPENCODEX, getLocale, setLocale, setupError, t, translateBackendError } from "./i18n";
import {
  DEFAULT_HUB,
  DEFAULT_PINNED,
  accountWindows,
  clock,
  countdown,
  displayName,
  planOf,
  quotaPools,
  quotaTone,
  resetText,
  resolveProviders,
} from "./providers";
import { isListLate, leaveModels, modelsMark, readModels, renderModels } from "./modelPane";
import { button, forgetProblem, type Host } from "./parts";
import { isEnteringPlanDate, planDateLine } from "./planDateLine";
import { planDateMark, planDateOf, planDateText, readPlanDates } from "./planDates";
import { askOwn, leavePrograms, programs, programsMark, readPrograms, renderProgramRail, renderPrograms } from "./programs";
import { focusCode, forgetFailedSignIns, isSigningIn, signIn, signInLine } from "./signIn";
import {
  accountState,
  can,
  canSwitchTo,
  figure,
  gapLine,
  isBlocked,
  isPlain,
  isOldReading,
  isUnread,
  mayBePaid,
  needsPerson,
  providerNotice,
  readingNote,
  refreshResult,
  rowFigure,
} from "./state";
import {
  OPENCODEX_SITE,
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
import { keepOpen, withTip } from "./tip";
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
type Tab = "accounts" | "programs" | "models" | "coupons";
let tab: Tab = "accounts";
let settingsOpen = false;
/** What the footer says while a change of the accounts runs; empty while none does. */
let changing = "";
/** What the last refresh or switch brought, shown in the footer until the next reading. */
let notice = "";
/** Provider shown in the detail pane. Set by a rail click, or latched from the first real snapshot. */
let selectedProviderId: ProviderId | null = null;

const STAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.85 3.86 4.2.57-3.07 2.94.76 4.2L8 11.42l-3.74 2.05.76-4.2L1.95 6.33l4.2-.57z"/></svg>';

/** The sign of a lost sign-in, and of nothing else. */
function cross(): HTMLElement {
  const mark = el("i", "cross");
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<svg viewBox="0 0 8 8"><path d="M1.1 1.1l5.8 5.8M6.9 1.1l-5.8 5.8"/></svg>';
  return mark;
}

/** An account's meters, one for each of its windows. An unknown quota is an empty track, a lost sign-in one with the X on it. */
function accountBars(account: HubAccount): HTMLElement {
  const windows = accountWindows(account);
  const cell = el("div", "ri-acc");
  if (account.flag === "reauth") cell.append(bar(0, "off"), cross());
  else if (!windows.length) cell.append(bar(0, "off"));
  else cell.append(...windows.map((w) => bar(w.used, quotaTone(account, w.used))));
  return cell;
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
  // Latch only once real Hub data is in and the setup is done, so that neither the placeholder list nor the pins from
  // before the person's own choice pin it.
  selectedProviderId = hasHubData() && currentConfig?.onboardingCompleted && fallback ? fallback.id : null;
  return fallback;
}

function selectProvider(id: ProviderId): void {
  selectedProviderId = id;
  // The settings over the coupons show this list too.
  showTab("accounts");
}

function showAccount(provider: ProviderId, account: HubAccount): void {
  keepOpen(rowKey(provider, account));
  selectProvider(provider);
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
    item.style.setProperty("--brand", prov.color);
    item.title = [`${prov.title ?? prov.name} · ${t("status.usableCount", { usable, total: accs.length })}`, ...accs.map((a) => `${displayName(a)}: ${figure(a)}`)].join("\n");
    if (isOn) item.setAttribute("aria-current", "true");

    const top = el("div", "ri-top");
    top.append(
      providerIcon(prov.id, usable > 0),
      el("span", "ri-name ell", prov.name),
      el("b", "ri-ratio", hasHubData() ? `${usable}/${accs.length}` : "–")
    );
    // One place per account; a provider without accounts keeps a single empty track.
    const bars = el("div", "ri-bars");
    bars.style.setProperty("--per-line", String(accs.length === 4 ? 2 : Math.min(3, accs.length || 1)));
    if (accs.length) bars.append(...accs.map(accountBars));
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

async function changeAccounts(change: () => Promise<HubSnapshot>, done: string, running = t("act.changing")): Promise<void> {
  if (changing) return;
  changing = running;
  notice = "";
  renderMain();
  try {
    currentSnapshot = await change();
    notice = currentSnapshot.error ? t("notice.changedUnread") : done;
  } catch (e) {
    notice = translateBackendError(e);
  }
  changing = "";
  renderMain();
}

function doSwitch(prov: ProviderId, account: HubAccount, name: string): Promise<void> {
  return changeAccounts(() => switchAccount(prov, account.idSuffix ?? ""), t("notice.switched", { name }), t("pws.accountSwitching"));
}

/**
 * That provider's accounts on opencodex's own page, in the app's dashboard window. Using a reset ticket and removing an
 * account stay there: it asks the person signed in there to confirm.
 */
function openAccountsPage(provider: ProviderId): void {
  const route = `providers?${new URLSearchParams({ provider, tab: "accounts" })}`;
  openDashboard(`${hubBaseUrl()}/#${route}`).catch(() => {});
}

function wayButton(label: string, provider: ProviderId): HTMLButtonElement {
  const way = el("button", "way", label);
  way.type = "button";
  way.onclick = () => openAccountsPage(provider);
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

/** Every window of an account's quota. */
function windowGrid(account: HubAccount): HTMLElement | null {
  const rows = quotaPools(account.quota).flatMap((pool) =>
    pool.rows.map((row) => ({ ...row, name: pool.named ? `${pool.name} ${row.label}` : row.label }))
  );
  if (!rows.length) return null;
  const grid = el("div", isOldReading(account) ? "wins old" : "wins");
  for (const { name, used, resetAt } of rows) {
    // The account's line counts down to the end of a full window, so here stands the hour.
    const reset = el("em", "win-reset", used >= 100 && resetAt && countdown(resetAt) ? t("quota.resetsAt", { when: clock(resetAt) }) : resetText(resetAt, false));
    reset.title = countdown(resetAt);
    grid.append(el("span", "win-label ell", name), bar(used, quotaTone(account, used)), el("b", "win-pct", t("quota.usedPercent", { pct: Math.round(used) })), reset);
  }
  return grid;
}

/** What an account's line leaves out. */
function accountDetail(account: HubAccount, prov: ProviderDef, key: string): HTMLElement[] {
  const { why, way } = accountState(account);
  const head = el("div", "tip-head");
  head.append(el("b", "ell", displayName(account)));
  const plan = planOf(account);
  if (plan) {
    const badge = el("span", "badge ell", plan.label);
    badge.title = plan.checked;
    head.append(badge);
  }
  const parts: (HTMLElement | null)[] = [head, plan?.note ? el("p", "note", plan.note) : null];
  if (why) {
    const said = el("p", "note", why);
    said.title = account.hub?.pauseEvidence?.message ?? "";
    if (!ownWay(account)) said.append(" ", wayButton(way, prov.id));
    parts.push(said);
  }
  const note = readingNote(account);
  parts.push(windowGrid(account), ...ticketRows(account, prov.id), note ? el("p", "note", note) : null, ...planDateLine(account, prov.id, key, renderMain));
  parts.push(...accountActs(host, prov.id, account, key, accountsOf(prov.id)));
  return parts.filter((part) => part !== null);
}

/** What helps an account that waits for a person, where this window can do it. */
function ownWay(account: HubAccount): { label: string; stays: boolean; act: (provider: ProviderId) => void } | null {
  if (account.flag === "reauth" && can(account, "signIn")) return { label: t("act.signIn"), stays: true, act: (provider) => void signIn(host, provider, account) };
  if (account.flag === "paused" && can(account, "pause")) return { label: t("act.resume"), stays: false, act: (provider) => void pause(host, provider, account, false) };
  if (mayBePaid(account)) return { label: t("act.refresh"), stays: true, act: () => byId<HTMLButtonElement>("btn-refresh").click() };
  return null;
}

/** The time left until a reset, which `countOn` keeps up to date; an empty place where none is known. */
function timeLeft(resetAt: number | null | undefined, className: string): HTMLElement {
  const time = el("span", className, countdown(resetAt));
  if (countdown(resetAt)) time.dataset.resetAt = String(resetAt);
  return time;
}

const rowKey = (prov: ProviderId, account: HubAccount): string => `${prov}-${account.idSuffix ?? account.ordinal}`;

/** One account: its turn, name and plan, and beside them its windows, one under the other, or a word. */
function accountRow(account: HubAccount, prov: ProviderDef, several: boolean, tall: boolean): HTMLElement {
  const name = displayName(account);
  const plan = planOf(account)?.label;
  const date = planDateOf(account);
  const due = date ? planDateMark(date) : "";
  const { windows, word, resetAt } = rowFigure(account);
  const blocked = isBlocked(account);
  const key = rowKey(prov.id, account);
  const row = el("div", ["row", account.active ? "cur" : "", blocked ? "out" : "", tall ? "two" : "", isOldReading(account) && !blocked ? "old" : ""].filter(Boolean).join(" "));

  const open = el("button", "row-main");
  open.type = "button";
  open.dataset.key = key;
  const who = el("span", "who");
  who.append(el("span", "row-name ell", name));
  if (plan) who.append(el("span", "badge ell", plan));
  open.append(el("span", account.active ? "turn on" : "turn", several && account.turn ? String(account.turn) : ""), who);
  if (due) open.append(el("span", "due", due));
  const figures = el("span", "figs");
  const line = (...parts: (HTMLElement | null)[]): void => figures.append(...parts.filter((part) => part !== null));
  for (const w of windows) {
    const part = (name: string): string => (w.aside ? `${name} aside` : name);
    // With a third word in the line the name needs the room; the figure says the same as the bar.
    line(el("span", part("win ell"), w.label), due ? null : bar(w.used, quotaTone(account, w.used), part("mini")), el("b", part("fig"), w.said), timeLeft(w.resetAt, part("left")));
  }
  const said = el("b", account.flag === "reauth" ? "fig bad" : "fig", word);
  if (account.flag === "reauth") said.prepend(cross());
  if (word) line(said, resetAt ? timeLeft(resetAt, "left") : null);
  if (due && windows.length) figures.classList.add("narrow");
  if (word) figures.classList.add("word");
  open.append(figures);
  const spoken = windows.map((w) => [w.label, w.said, countdown(w.resetAt) && t("quota.resetsIn", { time: countdown(w.resetAt) })].filter(Boolean).join(" "));
  const turn = account.active ? t("prov.accountActive") : account.turn ? t("row.turnShort", { n: account.turn }) : "";
  open.setAttribute("aria-label", [turn, name, date && due ? planDateText(date) : "", plan, ...spoken, word, word && countdown(resetAt) && t("quota.resetsIn", { time: countdown(resetAt) })].filter(Boolean).join(", "));
  row.append(open);

  const own = ownWay(account);
  if (isSigningIn(prov.id, account)) {
    // The line under it says how that stands.
  } else if (own) {
    const go = button(own.stays ? "go stays" : "go", own.label, `${key}-go`, () => own.act(prov.id));
    row.append(go);
  } else if (needsPerson(account)) {
    const way = wayButton(accountState(account).way, prov.id);
    way.classList.add("go");
    row.append(way);
  } else if (canSwitchTo(account, several)) {
    const go = el("button", "go", t("action.switch"));
    go.type = "button";
    go.title = t("prov.accountSwitchTitle");
    go.disabled = Boolean(changing);
    go.onclick = () => void doSwitch(prov.id, account, name);
    row.append(go);
  }
  withTip(row, open, key, ...accountDetail(account, prov, key));
  return row;
}

/** A line above the accounts; `more` is what it leaves out. */
function banner(text: string, more = "", ...ways: HTMLElement[]): HTMLElement {
  const box = el("div", "notice");
  box.setAttribute("role", "alert");
  const line = el(more ? "button" : "span", "ell", text);
  box.append(line, ...ways);
  if (more) withTip(box, line, "notice", el("p", "note", `${text}. ${more}`));
  else line.title = text;
  return box;
}

/** Why there are no fresh accounts. A short gap has no line: the time in the footer tells the age of what is shown. */
function hubBanner(snap: HubSnapshot): HTMLElement | null {
  if (!snap.trouble) return null;
  const error = snap.error ?? "";
  const reason = translateBackendError(error);
  if (snap.trouble !== "error") {
    const box = banner(gapLine(snap), "", ...[snap.trouble === "off" ? askOwn(host) : null].filter((way) => way !== null));
    if (snap.trouble === "off") box.classList.add("bad");
    else box.setAttribute("role", "status");
    if (reason) box.title = reason;
    return box;
  }
  const [line, ...rest] = reason.split(/(?<=\.)\s/);
  const more = rest.join(" ");
  const isMissing = error === NO_OPENCODEX;
  if (setupError(error) && !isMissing) return badBanner(line, more);
  const open = el("button", "way", t(isMissing ? "way.get" : "way.open"));
  open.type = "button";
  open.onclick = () => openExternalUrl(isMissing ? OPENCODEX_SITE : `${hubBaseUrl()}/`).catch(() => {});
  return badBanner(line, more, open);
}

function badBanner(...parts: Parameters<typeof banner>): HTMLElement {
  const box = banner(...parts);
  box.classList.add("bad");
  return box;
}

function renderDetail(prov: ProviderDef | undefined): void {
  const root = byId<HTMLElement>("view-main");
  if (!isEnteringPlanDate()) redraw(root, () => drawDetail(root, prov));
}

function drawDetail(root: HTMLElement, prov: ProviderDef | undefined): void {
  const said = currentSnapshot && hubBanner(currentSnapshot);
  if (said) root.append(said);
  if (!prov) return;
  root.style.setProperty("--brand", prov.color);

  const isPinned = (currentConfig?.pinned ?? []).includes(prov.id);
  const accs = accountsOf(prov.id);
  const usable = accs.filter((a) => a.usable).length;
  const idrow = el("div", "idrow");
  idrow.append(providerIcon(prov.id, usable > 0), el("span", "id-name ell", prov.title ?? prov.name));
  if (accs.length) idrow.append(el("span", "id-count", t("status.usableCount", { usable, total: accs.length })));
  idrow.append(el("span", "sp"));
  const star = el("button", isPinned ? "pin-star pinned" : "pin-star");
  star.type = "button";
  star.dataset.key = "pin";
  star.innerHTML = STAR_SVG;
  star.title = isPinned ? t("action.pinHide") : t("action.pinShow");
  star.setAttribute("aria-label", star.title);
  star.setAttribute("aria-pressed", String(isPinned));
  star.onclick = async () => {
    currentConfig = await togglePin(prov.id);
    renderMain();
  };
  idrow.append(star);
  root.append(idrow);

  if (!accs.length) {
    const missing = isUnread(currentSnapshot) ? "pws.accountsLoading" : hasHubData() ? "pws.noAccounts" : "pws.accountsLoadFailed";
    // The line above says it already.
    if (!said || hasHubData()) root.append(el("div", "empty", t(missing)), ...addLine(prov));
    return;
  }
  const line = currentSnapshot && providerNotice(prov, currentSnapshot, accs);
  if (line) root.append(banner(line));
  const list = el("div", "rows");
  const tall = accs.some((a) => rowFigure(a).windows.length > 1);
  for (const account of accs) {
    const signingIn = signInLine(host, prov.id, account);
    list.append(accountRow(account, prov, accs.length > 1, tall), ...(signingIn ? [signingIn] : []));
  }
  root.append(list, ...addLine(prov));
}

/** The way to one more account, or how far that has come. */
function addLine(prov: ProviderDef): HTMLElement[] {
  if (!currentSnapshot?.signsIn?.includes(prov.id)) return [];
  const signingIn = signInLine(host, prov.id, null);
  const add = isSigningIn(prov.id, null) ? null : button("way plain add", t("act.add"), `add-${prov.id}`, () => void signIn(host, prov.id, null));
  return [signingIn, add].filter((part) => part !== null);
}

const host: Host = {
  snapshot: () => currentSnapshot,
  setSnapshot: (snapshot) => {
    currentSnapshot = snapshot;
  },
  redraw: () => renderMain(),
  reread: () => rereadHere(),
  showPrograms: () => showTab("programs"),
  showModels: () => showTab("models"),
  showAccounts: selectProvider,
  showCoupons: () => showTab("coupons"),
  openAccountsPage,
  openModelsPage: () => void openDashboard(`${hubBaseUrl()}/#models`).catch(() => {}),
  switchAccount: doSwitch,
  changeAccounts,
  signIn: (provider, account) => {
    selectProvider(provider);
    void signIn(host, provider, account);
  },
  say: (text) => {
    notice = text;
  },
};

function showTab(next: Tab): void {
  tab = next;
  settingsOpen = false;
  notice = "";
  leavePrograms();
  leaveModels();
  forgetProblem();
  forgetFailedSignIns();
  renderMain();
  if (next === "models") void rereadModels();
}

async function rereadModels(): Promise<void> {
  await readModels();
  if (tab === "models") renderMain();
}

function renderTabs(): void {
  const list = byId<HTMLElement>("tabs");
  const focused = list.contains(document.activeElement);
  const tickets = ticketCount(currentSnapshot);
  const extra: Record<Tab, HTMLElement | null> = {
    accounts: null,
    programs: programsMark(currentSnapshot),
    models: modelsMark(currentSnapshot),
    coupons: tickets ? el("span", "cnt", String(tickets)) : null,
  };
  const tabs = (["accounts", "programs", "models", "coupons"] as const).filter((name) => (name !== "programs" || programs().length) && (name !== "models" || !isPlain(currentSnapshot)));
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
  if (tab === "models" && isPlain(currentSnapshot)) tab = "accounts";
  const views: Record<Tab, string> = { accounts: "view-main", programs: "view-programs", models: "view-models", coupons: "view-coupons" };
  for (const [name, id] of Object.entries(views)) byId<HTMLElement>(id).classList.toggle("hidden", settingsOpen || name !== tab);
  byId<HTMLElement>("view-settings").classList.toggle("hidden", !settingsOpen);
  // The coupons are one list over all accounts and the models one over all providers: no rail beside them.
  byId<HTMLElement>("shell").classList.toggle("one", (tab === "coupons" || tab === "models") && !settingsOpen);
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
    if (!settingsOpen && tab === "models") renderModels(host);
    if (!settingsOpen && tab === "coupons") renderCoupons(currentSnapshot, openAccountsPage, showAccount);
  }

  const readAt = hasHubData() && currentSnapshot?.fetchedAt ? new Date(currentSnapshot.fetchedAt) : null;
  const time = readAt?.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
  const status = byId<HTMLElement>("footer-status");
  const read = time ? t("quotaSummary.updated", { time }) : "";
  status.textContent = changing || notice || read;
  status.title = notice || readAt?.toLocaleString(getLocale()) || "";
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
  const before = accountsOf(selectedProviderId ?? "");
  btn.disabled = true;
  label.textContent = t("codexAuth.refreshingQuota");
  notice = "";
  renderMain();
  try {
    currentSnapshot = await refreshNow();
    notice = refreshResult(currentSnapshot, before, accountsOf(selectedProviderId ?? ""), since);
  } catch {
    notice = t("codexAuth.quotaRefreshFailed");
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
    // A key that the Keychain took is no longer in the settings.
    currentConfig = (await getState()).config ?? nextCfg;
    byId<HTMLInputElement>("inp-read-key").value = currentConfig.readKey || "";
    msg.textContent = currentSnapshot.error ? translateBackendError(currentSnapshot.error) : t("settings.savedOk");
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

/** What this computer keeps: the programs' settings, the ends of the subscriptions, and what the setup window saved. */
async function rereadHere(): Promise<void> {
  const [{ config }] = await Promise.all([getState(), readPrograms(), readPlanDates()]);
  if (config && config.language !== currentConfig?.language) await setLocale(config.language);
  currentConfig = config ?? currentConfig;
  renderMain();
}

/** The time left runs on between two readings of the Hub. */
function countOn(): void {
  for (const node of document.querySelectorAll<HTMLElement>("[data-reset-at]")) node.textContent = countdown(Number(node.dataset.resetAt));
}

async function init(): Promise<void> {
  document.querySelectorAll("button").forEach(tabStop);
  // Listening comes first: the app's own first reading may end at any moment.
  await onSnapshotUpdated((snap) => {
    // The result of an earlier refresh or switch says nothing about a later reading.
    if (snap.fetchedAt !== currentSnapshot?.fetchedAt) notice = "";
    currentSnapshot = snap;
    renderMain();
    void rereadHere();
    if (tab === "models" && isListLate()) void rereadModels();
  });
  // The window comes to the front each time it is opened.
  window.addEventListener("focus", () => {
    focusCode();
    void rereadHere();
    if (tab === "models") void rereadModels();
  });
  const [st] = await Promise.all([getState(), readPrograms(), readPlanDates()]);
  currentConfig = st.config;
  currentSnapshot = st.snapshot;
  await setLocale(currentConfig?.language || "auto");
  renderMain();
  setInterval(countOn, 10_000);
}

void init();

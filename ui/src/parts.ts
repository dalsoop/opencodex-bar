import { mapChange } from "./connection";
import { bar, el } from "./dom";
import { t, translateBackendError } from "./i18n";
import { accountWindows, quotaTone } from "./providers";
import { changeModelMap } from "./tauri";
import { withTip } from "./tip";
import type { HubAccount, HubSnapshot, ProviderId } from "./types";

/** What a tab needs of the rest of the window. */
export interface Host {
  snapshot(): HubSnapshot | null;
  setSnapshot(snapshot: HubSnapshot): void;
  redraw(): void;
  /** Reads the programs' settings files again. */
  reread(): Promise<void>;
  showPrograms(): void;
  showModels(): void;
  showAccounts(provider: ProviderId): void;
  showCoupons(): void;
  openAccountsPage(provider: ProviderId): void;
  openModelsPage(): void;
  switchAccount(provider: ProviderId, account: HubAccount, name: string): Promise<void>;
  /** Makes one change of the accounts at a time; the footer says `done`, or why not. */
  changeAccounts(change: () => Promise<HubSnapshot>, done: string): Promise<void>;
  /** Signs an account in again, on the accounts tab, where its line says how that stands. */
  signIn(provider: ProviderId, account: HubAccount): void;
  /** What the footer says until the next reading. */
  say(text: string): void;
}

/** One change at a time, in whichever tab it was asked for. */
let busy = false;
let problem = "";

export const isBusy = (): boolean => busy;

export function forgetProblem(): void {
  problem = "";
}

export function sayProblem(e: unknown): void {
  problem = translateBackendError(e);
}

/** No button can hold the keyboard while a change runs. Its place comes back after it, beside a button that has gone grey. */
function returnTo(key: string | undefined): void {
  if (!key || document.activeElement !== document.body) return;
  const at = document.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(key)}"]`);
  (at?.disabled ? at.parentElement?.querySelector<HTMLElement>(".btn:enabled") : at)?.focus({ preventScroll: true });
}

/** Makes a change and says what went wrong. False when it did not go through. */
export async function run(host: Host, change: () => Promise<void>): Promise<boolean> {
  if (busy) return false;
  busy = true;
  const key = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined;
  problem = "";
  host.redraw();
  try {
    await change();
  } catch (e) {
    sayProblem(e);
    await host.reread();
  }
  busy = false;
  host.redraw();
  returnTo(key);
  return !problem;
}

/** Ends the change of the Hub's model map, which reaches every computer. */
export function undoMap(host: Host): Promise<boolean> {
  const change = mapChange(host.snapshot());
  return run(host, async () => {
    if (change) host.setSnapshot(await changeModelMap({ from: change.from, to: null, was: change.to }));
  });
}

/** The change that did not go through. */
export function problemBox(): HTMLElement | null {
  if (!problem) return null;
  const said = box("notice", el("span", "", problem));
  said.setAttribute("role", "alert");
  return said;
}

/** The sign of a lost sign-in, and of nothing else. */
export function cross(): HTMLElement {
  const mark = el("i", "cross");
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<svg viewBox="0 0 8 8"><path d="M1.1 1.1l5.8 5.8M6.9 1.1l-5.8 5.8"/></svg>';
  return mark;
}

/** An account's meters, one for each of its windows. An unknown quota is an empty track, a lost sign-in one with the X on it. */
export function accountBars(account: HubAccount): HTMLElement {
  const windows = accountWindows(account);
  const cell = el("div", "ri-acc");
  if (account.flag === "reauth") cell.append(bar(0, "off"), cross());
  else if (!windows.length) cell.append(bar(0, "off"));
  else cell.append(...windows.map((w) => bar(w.used, quotaTone(account, w.used))));
  return cell;
}

/** A button that keeps the keyboard's place when the pane is drawn again. */
export function button(className: string, label: string, key: string, act: () => void): HTMLButtonElement {
  const node = el("button", className, label);
  node.type = "button";
  node.dataset.key = key;
  node.disabled = busy;
  node.onclick = act;
  return node;
}

export function box(className: string, ...parts: (HTMLElement | null)[]): HTMLElement {
  const node = el("div", className);
  node.append(...parts.filter((part) => part !== null));
  return node;
}

/** One line that says the rest on the pointer or the keyboard, and what can be pressed beside it. */
export function oneLine(className: string, key: string, text: string, more: string[], ...acts: (HTMLElement | null)[]): HTMLElement {
  const line = button("line ell", text, key, () => {});
  const node = box(className, line, ...acts);
  withTip(node, line, key, el("b", "", text), ...more.filter(Boolean).map((part) => el("p", "note", part)));
  return node;
}

export function askActs(label: string, cancel: () => void, confirm: () => void): HTMLElement {
  return box("acts end", button("btn", t("action.cancel"), "cancel", cancel), button("btn main", busy ? t("prog.changing") : label, "yes", confirm));
}

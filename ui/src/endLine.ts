import { CALENDAR_SVG, el } from "./dom";
import { changeEnd, endOf, endText } from "./ends";
import { t, translateBackendError } from "./i18n";
import { getProviderDef } from "./providers";
import { openForAccount } from "./tauri";
import { isKept } from "./tip";
import type { EndWish, HubAccount, ProviderId } from "./types";

/** The account whose day is being entered, and what stands in the field. */
let entry: { ownId: string; value: string } | null = null;
let problem = "";

/** A reading must not draw the field anew under the hand that types in it. */
export const isEnteringEnd = (): boolean =>
  entry !== null && document.hasFocus() && document.activeElement?.classList.contains("end-date") === true;

const iso = (date: Date): string => new Intl.DateTimeFormat("sv-SE").format(date);
const inYears = (n: number): string => iso(new Date(new Date().setFullYear(new Date().getFullYear() + n)));

/** Leads to the provider's own page of the subscription, in the browser profile that belongs to the account. */
export function planPageButton(className: string, provider: ProviderId, account: HubAccount, key: string): HTMLButtonElement[] {
  const { name, planPage } = getProviderDef(provider);
  if (!planPage) return [];
  const button = el("button", className, t("end.check"));
  button.type = "button";
  button.dataset.key = key;
  button.title = planPage;
  button.setAttribute("aria-label", `${name}, ${t("end.check")}`);
  button.onclick = async () => {
    button.disabled = true;
    await openForAccount(provider, account, planPage).catch(() => {});
    button.disabled = false;
  };
  return [button];
}

/** The end of an account's subscription in its detail, with what can be done about it while the detail is kept open. */
export function endLine(account: HubAccount, provider: ProviderId, key: string, redraw: () => void): HTMLElement[] {
  const { ownId } = account;
  if (!ownId) return [];
  const end = endOf(account);
  if (entry?.ownId === ownId && !isKept(key)) entry = null;

  const act = (className: string, label: string, name: string, press: () => void): HTMLButtonElement => {
    const button = el("button", className, label);
    button.type = "button";
    button.dataset.key = `${key}-end-${name}`;
    button.onclick = press;
    return button;
  };
  const change = async (wish: EndWish): Promise<void> => {
    try {
      await changeEnd(ownId, wish);
      entry = null;
      problem = "";
    } catch (e) {
      problem = translateBackendError(e);
    }
    redraw();
  };
  const enter = (): void => {
    entry = { ownId, value: end ?? "" };
    problem = "";
    redraw();
    // The detail is shown again with the next frame, and only then can its field take the keyboard.
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".end-date")?.focus());
  };

  const line = el("div", end ? "coupons have" : "coupons");
  line.innerHTML = CALENDAR_SVG;
  if (entry?.ownId !== ownId) {
    if (end) line.append(el("span", "", endText(end)), act("way", t("end.extend"), "extend", () => void change("extend")), act("way", t("end.change"), "enter", enter));
    else line.append(act("way plain", t("end.enter"), "enter", enter));
    line.append(...planPageButton("way", provider, account, `${key}-end-check`));
    return [line];
  }

  const field = el("input", "input end-date");
  field.type = "date";
  field.dataset.key = `${key}-end-date`;
  field.setAttribute("aria-label", t("end.title"));
  field.min = inYears(-1);
  field.max = inYears(10);
  field.value = entry.value;
  const save = act("btn main", t("end.save"), "save", () => void change({ set: field.value }));
  const check = (): void => {
    if (entry) entry.value = field.value;
    save.disabled = !field.value || !field.validity.valid;
  };
  check();
  field.oninput = check;
  field.onkeydown = (ev) => {
    if (ev.key === "Enter" && !save.disabled) save.click();
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    cancel.click();
  };
  const cancel = act("way", t("action.cancel"), "cancel", () => {
    entry = null;
    problem = "";
    redraw();
  });
  line.classList.add("entry");
  line.append(field, save);
  if (end) line.append(act("way", t("end.clear"), "clear", () => void change("clear")));
  line.append(cancel);
  return problem ? [line, el("p", "note", problem)] : [line];
}

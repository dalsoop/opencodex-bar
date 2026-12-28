import { CALENDAR_SVG, el } from "./dom";
import { t, translateBackendError } from "./i18n";
import { changePlanDate, dayAhead, planDateOf, planDateText } from "./planDates";
import { getProviderDef } from "./providers";
import { openForAccount } from "./tauri";
import { isKept } from "./tip";
import type { HubAccount, PlanDate, PlanDateWish, ProviderId } from "./types";

type Kind = PlanDate["kind"];

/** The account whose date is being entered, the kind chosen, and what stands in the field for either. */
let entry: { ownId: string; kind: Kind; days: Record<Kind, string> } | null = null;
let problem = "";

/** A reading must not draw the field anew under the hand that types in it. */
export const isEnteringPlanDate = (): boolean =>
  entry !== null && document.hasFocus() && document.activeElement?.classList.contains("plan-date") === true;

const iso = (date: Date): string => new Intl.DateTimeFormat("sv-SE").format(date);
const inYears = (n: number): string => iso(new Date(new Date().setFullYear(new Date().getFullYear() + n)));
const today = (): string => inYears(0);

/** Leads to the provider's own page of the subscription, in the browser profile that belongs to the account. */
export function planPageButton(className: string, provider: ProviderId, account: HubAccount, key: string): HTMLButtonElement[] {
  const { name, planPage } = getProviderDef(provider);
  if (!planPage) return [];
  const button = el("button", className, t("planDate.check"));
  button.type = "button";
  button.dataset.key = key;
  button.title = planPage;
  button.setAttribute("aria-label", `${name}, ${t("planDate.check")}`);
  button.onclick = async () => {
    button.disabled = true;
    await openForAccount(provider, account, planPage).catch(() => {});
    button.disabled = false;
  };
  return [button];
}

/** The date of an account's subscription in its detail, with what can be done about it while the detail is kept open. */
export function planDateLine(account: HubAccount, provider: ProviderId, key: string, redraw: () => void): HTMLElement[] {
  const { ownId } = account;
  if (!ownId) return [];
  const date = planDateOf(account);
  if (entry?.ownId === ownId && !isKept(key)) entry = null;

  const act = (className: string, label: string, name: string, press: () => void): HTMLButtonElement => {
    const button = el("button", className, label);
    button.type = "button";
    button.dataset.key = `${key}-plan-date-${name}`;
    button.onclick = press;
    return button;
  };
  const change = async (wish: PlanDateWish): Promise<void> => {
    try {
      await changePlanDate(ownId, wish);
      entry = null;
      problem = "";
    } catch (e) {
      problem = translateBackendError(e);
    }
    redraw();
  };
  const enter = (kind: Kind, days: Record<Kind, string>): void => {
    entry = { ownId, kind, days };
    problem = "";
    redraw();
    // The detail is shown again with the next frame, and only then can its field take the keyboard.
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".plan-date")?.focus());
  };

  const line = el("div", date ? "coupons have" : "coupons");
  line.innerHTML = CALENDAR_SVG;
  if (entry?.ownId !== ownId) {
    const start = (): void =>
      enter(date?.kind ?? "payment", {
        payment: date?.kind === "payment" ? date.paid : today(),
        // Who has cancelled a plan can use it until its next payment would have been.
        end: date ? dayAhead(date) : "",
      });
    if (date) line.append(el("span", "", planDateText(date)), act("way", t("planDate.change"), "enter", start));
    else line.append(act("way plain", t("planDate.enter"), "enter", start));
    line.append(...planPageButton("way", provider, account, `${key}-plan-date-check`));
    return [line];
  }

  const { kind, days } = entry;
  const choice = el("div", "seg");
  choice.setAttribute("role", "group");
  choice.setAttribute("aria-label", t("planDate.title"));
  for (const to of ["payment", "end"] as const) {
    const option = act(to === kind ? "on" : "", t(`planDate.${to}Kind`), to, () => enter(to, days));
    option.setAttribute("aria-pressed", String(to === kind));
    choice.append(option);
  }
  const field = el("input", "input plan-date");
  field.type = "date";
  field.dataset.key = `${key}-plan-date-day`;
  field.setAttribute("aria-label", t(`planDate.${kind}Kind`));
  field.min = inYears(-1);
  field.max = kind === "payment" ? today() : inYears(10);
  field.value = days[kind];
  const save = act("btn main", t("planDate.save"), "save", () => void change(kind === "payment" ? { payment: field.value } : { end: field.value }));
  const check = (): void => {
    days[kind] = field.value;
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
  line.append(choice, field, save);
  if (date) line.append(act("way", t("planDate.clear"), "clear", () => void change("clear")));
  line.append(cancel);
  return problem ? [line, el("p", "note", problem)] : [line];
}

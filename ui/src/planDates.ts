import { getLocale, t } from "./i18n";
import { displayName } from "./providers";
import * as app from "./tauri";
import type { HubAccount, HubSnapshot, PlanDate, PlanDates, PlanDateWish, ProviderId } from "./types";

let dates: PlanDates = {};

export async function readPlanDates(): Promise<void> {
  dates = await app.readPlanDates().catch(() => dates);
}

export async function changePlanDate(ownId: string, wish: PlanDateWish): Promise<void> {
  dates = await app.changePlanDate(ownId, wish);
}

export const planDateOf = (account: HubAccount): PlanDate | undefined => dates[account.ownId ?? ""];

/** The day to which an account's date counts down. */
export const dayAhead = (date: PlanDate): string => (date.kind === "payment" ? date.next : date.end);

const DAY = 86_400_000;
const today = (): Date => new Date(new Date().setHours(0, 0, 0, 0));

const parsed = (day: string): Date => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
};

/** Days as the calendar counts them, whatever the hour: 0 on the day itself, less than 0 afterwards. */
export const daysTo = (day: string): number => Math.round((parsed(day).getTime() - today().getTime()) / DAY);

/** From this many days before, the line of an account names its date. */
const SOON = 7;

/** The short word for a date that is near. In `full` it stands for itself: it always says of which kind the date is. */
export function planDateMark(date: PlanDate, full = false): string {
  const n = daysTo(dayAhead(date));
  if (n > SOON) return full ? t(`planDate.${date.kind}`) : "";
  if (n > 0) return t(`planDate.${date.kind}In${full ? "Full" : ""}`, { n });
  return t(n < 0 && date.kind === "end" ? "planDate.ended" : `planDate.${date.kind}Today`);
}

/** The day, with its year only where the day alone could be taken for one nearer to now. */
export function dayText(day: string): string {
  const far = Math.abs(daysTo(day)) > 330;
  return new Intl.DateTimeFormat(getLocale(), { year: far ? "numeric" : undefined, month: "short", day: "numeric" }).format(parsed(day));
}

export function planDateText(date: PlanDate): string {
  if (date.kind === "payment") return t("planDate.paidAndNext", { paid: dayText(date.paid), next: dayText(date.next) });
  return t(daysTo(date.end) < 0 ? "planDate.endedOn" : "planDate.endsOn", { date: dayText(date.end) });
}

export interface AccountDate {
  provider: ProviderId;
  account: HubAccount;
  date: PlanDate;
}

/** The accounts of the Hub whose date is entered, the soonest first. One that has gone keeps its date without being shown. */
export function accountDates(snapshot: HubSnapshot | null): AccountDate[] {
  const all = Object.entries(snapshot?.providers ?? {}).flatMap(([provider, accounts]) =>
    (accounts ?? []).flatMap((account) => {
      const date = planDateOf(account);
      return date ? [{ provider, account, date }] : [];
    })
  );
  return all.sort((a, b) => dayAhead(a.date).localeCompare(dayAhead(b.date)) || displayName(a.account).localeCompare(displayName(b.account)));
}

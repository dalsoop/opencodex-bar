import { getLocale, t } from "./i18n";
import { displayName } from "./providers";
import { changeSubscriptionEnd, subscriptionEnds } from "./tauri";
import type { EndWish, Ends, HubAccount, HubSnapshot, ProviderId } from "./types";

let ends: Ends = {};

export async function readEnds(): Promise<void> {
  ends = await subscriptionEnds().catch(() => ends);
}

export async function changeEnd(ownId: string, wish: EndWish): Promise<void> {
  ends = await changeSubscriptionEnd(ownId, wish);
}

export const endOf = (account: HubAccount): string | undefined => ends[account.ownId ?? ""];

const DAY = 86_400_000;
const today = (): Date => new Date(new Date().setHours(0, 0, 0, 0));

/** Days as the calendar counts them, whatever the hour: 0 on the day itself, less than 0 afterwards. */
export function daysLeft(end: string): number {
  const [year, month, day] = end.split("-").map(Number);
  return Math.round((new Date(year, month - 1, day).getTime() - today().getTime()) / DAY);
}

/** From this many days before, the line of an account names the end of its subscription. */
const SOON = 7;

export function endMark(end: string): string {
  const left = daysLeft(end);
  if (left > SOON) return "";
  return left > 0 ? t("end.daysLeft", { n: left }) : t(left ? "end.past" : "end.today");
}

/** The day, with its year only where the day alone could be taken for one nearer to now. */
export function endDay(end: string): string {
  const [year, month, day] = end.split("-").map(Number);
  const far = Math.abs(daysLeft(end)) > 330;
  return new Intl.DateTimeFormat(getLocale(), { year: far ? "numeric" : undefined, month: "short", day: "numeric" }).format(new Date(year, month - 1, day));
}

export const endText = (end: string): string => t(daysLeft(end) < 0 ? "end.endedOn" : "end.until", { date: endDay(end) });

export interface Ending {
  provider: ProviderId;
  account: HubAccount;
  end: string;
}

/** The accounts of the Hub whose end is entered, the soonest first. One that has gone keeps its day without being shown. */
export function endings(snapshot: HubSnapshot | null): Ending[] {
  const all = Object.entries(snapshot?.providers ?? {}).flatMap(([provider, accounts]) =>
    (accounts ?? []).flatMap((account) => {
      const end = endOf(account);
      return end ? [{ provider, account, end }] : [];
    })
  );
  return all.sort((a, b) => a.end.localeCompare(b.end) || displayName(a.account).localeCompare(displayName(b.account)));
}

import { getLocale, t } from "./i18n";
import type { HubAccount, ProviderId, Ticket } from "./types";

/** The providers whose accounts can hold reset tickets, with opencodex's words for how many and for not read. */
const WORDS: Readonly<Record<ProviderId, readonly [count: string, unread: string]>> = {
  anthropic: ["anthropicGrant.badgeAria", "anthropicGrant.badgeErrorAria"],
  openai: ["codexAuth.resetCreditsAria", "coupon.unknown"],
  xai: ["grokCoupon.badgeAria", "grokCoupon.badgeErrorAria"],
};

const CLEARS: Readonly<Record<string, string>> = {
  five_hour: "anthropicGrant.clearsFiveHour",
  seven_day: "anthropicGrant.clearsWeekly",
  seven_day_overage_included: "anthropicGrant.clearsOverage",
};

export interface TicketLine {
  text: string;
  /** There is a ticket to use. */
  have: boolean;
}

function ticketText(ticket: Ticket): string {
  const { name, left, endsAt, clears, usableNow, useRequiresLimit } = ticket;
  const date = endsAt
    ? new Date(endsAt).toLocaleString(getLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
  return [
    [name, left > 1 ? `×${left}` : ""].filter(Boolean).join(" "),
    date ? t("anthropicGrant.confirmExpires", { date }) : t("coupon.expiryUnknown"),
    clears?.length ? t("anthropicGrant.confirmClears", { windows: clears.map((c) => (CLEARS[c] ? t(CLEARS[c]) : c)).join(", ") }) : "",
    usableNow === false ? t(useRequiresLimit ? "anthropicGrant.requiresLimit" : "anthropicGrant.notUsable") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The tickets of a Hub whose reader sends only a count and dates. */
function plainTickets(account: HubAccount): Ticket[] | null {
  const count = account.quota?.resetCredits;
  if (count == null) return null;
  const ends = account.quota?.resetCreditExpiries ?? [];
  return Array.from({ length: count }, (_, i) => ({ left: 1, endsAt: ends[i] }));
}

/** One line per reset ticket with its name, end and effect; else that there is none, or that it could not be read. */
export function ticketLines(account: HubAccount, provider: ProviderId): TicketLine[] {
  const words = WORDS[provider];
  if (!words) return [];
  const read = account.tickets;
  const items = read ? (read.state === "read" ? (read.items ?? []) : null) : plainTickets(account);
  if (!items) return [{ text: t(words[1]), have: false }];
  const coming = items.filter((ticket) => !ticket.endsAt || ticket.endsAt > Date.now());
  const count = t(words[0], { count: coming.reduce((sum, ticket) => sum + ticket.left, 0) });
  if (!coming.length) return [{ text: count, have: false }];
  return coming.map((ticket, i) => ({ text: i ? ticketText(ticket) : `${count}: ${ticketText(ticket)}`, have: true }));
}

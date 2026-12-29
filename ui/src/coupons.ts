import { getLocale, t } from "./i18n";
import { displayName, getProviderDef } from "./providers";
import type { HubAccount, HubSnapshot, ProviderId, Ticket } from "./types";

/** The providers whose accounts can hold reset tickets, with opencodex's words for tickets that could not be read. */
const UNREAD: Readonly<Record<ProviderId, string>> = {
  anthropic: "anthropicGrant.badgeErrorAria",
  openai: "coupon.unknown",
  xai: "grokCoupon.badgeErrorAria",
};

/** What a use resets: in a word, and as the name of the limit. */
const CLEARS: Readonly<Record<string, readonly [word: string, limit: string]>> = {
  five_hour: ["acctTable.fiveHour", "anthropicGrant.clearsFiveHour"],
  seven_day: ["acctTable.weekly", "anthropicGrant.clearsWeekly"],
  // Anthropic's name for the weekly allowance of Fable. It has nothing to do with the usage that is paid for.
  seven_day_overage_included: ["coupon.fable", "coupon.fableLimit"],
};

export interface TicketLine {
  text: string;
  /** There is a ticket to use. */
  have: boolean;
}

export function ticketText(ticket: Ticket): string {
  const { name, left, endsAt, clears, usableNow, useRequiresLimit } = ticket;
  const date = endsAt
    ? new Date(endsAt).toLocaleString(getLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
  return [
    [name, left > 1 ? `×${left}` : ""].filter(Boolean).join(" "),
    date ? t("anthropicGrant.confirmExpires", { date }) : t("coupon.expiryUnknown"),
    clears?.length ? t("anthropicGrant.confirmClears", { windows: clears.map((c) => (CLEARS[c] ? t(CLEARS[c][1]) : c)).join(", ") }) : "",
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

/** The tickets of an account that have not expired; null when they could not be read. */
function heldTickets(account: HubAccount): Ticket[] | null {
  const read = account.tickets;
  if (read?.state === "notAsked") return [];
  const items = read ? (read.state === "read" ? (read.items ?? []) : null) : plainTickets(account);
  return items && items.filter((ticket) => !ticket.endsAt || ticket.endsAt > Date.now());
}

export interface HeldTicket {
  provider: ProviderId;
  account: HubAccount;
  name: string;
  ticket: Ticket;
}

/** Every ticket of every account, the one that expires first at the top, and the accounts whose tickets are not known. */
export function allTickets(snapshot: HubSnapshot | null): { held: HeldTicket[]; unread: string[] } {
  const held: HeldTicket[] = [];
  const unread: string[] = [];
  for (const provider of Object.keys(UNREAD)) {
    for (const account of snapshot?.providers?.[provider] ?? []) {
      const name = displayName(account);
      const tickets = heldTickets(account);
      if (tickets) held.push(...tickets.map((ticket) => ({ provider, account, name, ticket })));
      else unread.push(`${getProviderDef(provider).name} ${name}`);
    }
  }
  held.sort((a, b) => (a.ticket.endsAt ?? Infinity) - (b.ticket.endsAt ?? Infinity));
  return { held, unread };
}

/** The reset tickets of an account in short, one line for all that do the same until the same day. */
export function ticketLines(account: HubAccount, provider: ProviderId): TicketLine[] {
  const unread = UNREAD[provider];
  if (!unread) return [];
  if (account.tickets?.state === "notAsked") {
    // opencodex itself tells only how many a Codex account has.
    const count = account.quota?.resetCredits;
    return count ? [{ text: t("coupon.short", { what: "", count }).trim(), have: true }] : [];
  }
  const coming = heldTickets(account);
  if (!coming) return [{ text: t(unread), have: false }];
  if (!coming.length) return [{ text: t("coupon.zero"), have: false }];
  const lines = new Map<string, { what: string; until: string; count: number }>();
  for (const { left, endsAt, clears } of coming) {
    const what = (clears ?? []).map((c) => (CLEARS[c] ? t(CLEARS[c][0]) : c)).join("·");
    const until = endsAt
      ? t("coupon.until", { date: new Date(endsAt).toLocaleDateString(getLocale(), { month: "short", day: "numeric" }) })
      : t("coupon.expiryUnknown");
    const line = lines.get(what + until) ?? { what, until, count: 0 };
    lines.set(what + until, { ...line, count: line.count + left });
  }
  return [...lines.values()].map(({ what, until, count }) => ({ text: `${t("coupon.short", { what, count }).trim()} · ${until}`, have: true }));
}

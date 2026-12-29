import { allTickets, ticketText } from "./coupons";
import { byId, el, providerIcon, redraw } from "./dom";
import { t } from "./i18n";
import { planPageButton } from "./planDateLine";
import { accountDates, dayAhead, dayText, planDateMark, planDateText } from "./planDates";
import { countdown, displayName, getProviderDef } from "./providers";
import { figure, isBlocked, isPlain } from "./state";
import { withTip } from "./tip";
import type { HubAccount, HubSnapshot, ProviderId } from "./types";

export const ticketCount = (snapshot: HubSnapshot | null): number =>
  allTickets(snapshot).held.reduce((sum, { ticket }) => sum + ticket.left, 0);

/** The dates of the subscriptions, the soonest on top; a press leads to the account. */
function dateList(snapshot: HubSnapshot | null, showAccount: (provider: ProviderId, account: HubAccount) => void): HTMLElement[] {
  const all = accountDates(snapshot);
  if (!all.length) return [];
  const head = el("div", "head");
  head.append(el("h2", "", t("planDate.title")));
  const list = el("div", "rows");
  all.forEach(({ provider, account, date }, i) => {
    const title = `${getProviderDef(provider).name} · ${displayName(account)}`;
    const row = el("div", "row");
    const open = el("button", "row-main");
    open.type = "button";
    open.dataset.key = `plan-date-${i}`;
    open.setAttribute("aria-label", `${title}, ${planDateText(date)}`);
    open.append(providerIcon(provider), el("span", "row-name ell", title), el("span", "due", planDateMark(date, true)), el("b", "fig", dayText(dayAhead(date))));
    open.onclick = (ev) => {
      // Else this same click would close the detail that it opens.
      ev.stopPropagation();
      showAccount(provider, account);
    };
    row.append(open, ...planPageButton("btn", provider, account, `plan-date-${i}-check`));
    list.append(row);
  });
  return [head, list];
}

/**
 * What comes next, over all accounts: the reset tickets, the first to expire on top, one line each, and below them the
 * subscriptions. Using a ticket stays on opencodex's page, which asks the person signed in there.
 */
export function renderCoupons(
  snapshot: HubSnapshot | null,
  openAccountsPage: (provider: ProviderId) => void,
  showAccount: (provider: ProviderId, account: HubAccount) => void
): void {
  const root = byId<HTMLElement>("view-coupons");
  redraw(root, () => {
    const { held, unread } = allTickets(snapshot);
    const list = el("div", "rows");
    held.forEach(({ provider, account, name, ticket }, i) => {
      const title = `${getProviderDef(provider).name} · ${name}`;
      const left = countdown(ticket.endsAt);
      const key = `ticket-${i}`;
      const row = el("div", "row");
      const open = el("button", "row-main");
      open.type = "button";
      open.dataset.key = key;
      open.append(providerIcon(provider), el("span", "row-name ell", title), el("b", "fig", left ? t("coupon.left", { left }) : t("coupon.expiryUnknown")));
      const use = el("button", "btn", t("way.useTicketShort"));
      use.type = "button";
      use.title = t("way.useTicket");
      use.onclick = () => openAccountsPage(provider);
      row.append(open, use);
      const now = isBlocked(account) ? el("p", "note", t("coupon.accountNow", { state: figure(account, provider) })) : null;
      withTip(row, open, key, ...[el("b", "", title), el("p", "note", ticketText(ticket)), now].filter((part) => part !== null));
      list.append(row);
    });
    if (held.length) root.append(list);
    const read = Object.keys(snapshot?.providers ?? {}).length > 0;
    const none = isPlain(snapshot) ? "coupon.notAsked" : "coupon.none";
    if (!held.length) root.append(el("div", "empty", t(!snapshot ? "pws.accountsLoading" : read ? none : "pws.accountsLoadFailed")));
    if (unread.length) {
      const line = el("p", "note pad ell", t("coupon.unread", { names: unread.join(", ") }));
      line.title = line.textContent ?? "";
      root.append(line);
    }
    root.append(...dateList(snapshot, showAccount));
  });
}

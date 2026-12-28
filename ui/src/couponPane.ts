import { allTickets, ticketText } from "./coupons";
import { byId, el, providerIcon, redraw } from "./dom";
import { planPageButton } from "./endLine";
import { endDay, endMark, endText, endings } from "./ends";
import { t } from "./i18n";
import { countdown, displayName, getProviderDef } from "./providers";
import { figure, isBlocked } from "./state";
import { withTip } from "./tip";
import type { HubAccount, HubSnapshot, ProviderId } from "./types";

export const ticketCount = (snapshot: HubSnapshot | null): number =>
  allTickets(snapshot).held.reduce((sum, { ticket }) => sum + ticket.left, 0);

/** The ends of the subscriptions that were entered, the soonest on top; a press leads to the account. */
function endList(snapshot: HubSnapshot | null, showAccount: (provider: ProviderId, account: HubAccount) => void): HTMLElement[] {
  const all = endings(snapshot);
  if (!all.length) return [];
  const head = el("div", "head");
  head.append(el("h2", "", t("end.title")));
  const list = el("div", "rows");
  all.forEach(({ provider, account, end }, i) => {
    const title = `${getProviderDef(provider).name} · ${displayName(account)}`;
    const row = el("div", "row");
    const open = el("button", "row-main");
    open.type = "button";
    open.dataset.key = `ending-${i}`;
    open.setAttribute("aria-label", `${title}, ${endText(end)}`);
    const mark = endMark(end);
    open.append(providerIcon(provider), el("span", "row-name ell", title), ...(mark ? [el("span", "ending", mark)] : []), el("b", "fig", endDay(end)));
    open.onclick = (ev) => {
      // Else this same click would close the detail that it opens.
      ev.stopPropagation();
      showAccount(provider, account);
    };
    row.append(open, ...planPageButton("btn", provider, account, `ending-${i}-check`));
    list.append(row);
  });
  return [head, list];
}

/**
 * What runs out, over all accounts: the reset tickets, the first to expire on top, one line each, and below them the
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
    if (!held.length) root.append(el("div", "empty", t(!snapshot ? "pws.accountsLoading" : read ? "coupon.none" : "pws.accountsLoadFailed")));
    if (unread.length) {
      const line = el("p", "note pad ell", t("coupon.unread", { names: unread.join(", ") }));
      line.title = line.textContent ?? "";
      root.append(line);
    }
    root.append(...endList(snapshot, showAccount));
  });
}

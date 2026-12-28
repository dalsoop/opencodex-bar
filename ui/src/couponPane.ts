import { allTickets, ticketText } from "./coupons";
import { byId, el, providerIcon } from "./dom";
import { t } from "./i18n";
import { countdown, getProviderDef } from "./providers";
import { accountState, isBlocked } from "./state";
import type { HubSnapshot, ProviderId } from "./types";

export const ticketCount = (snapshot: HubSnapshot | null): number =>
  allTickets(snapshot).held.reduce((sum, { ticket }) => sum + ticket.left, 0);

/** The reset tickets of all accounts. Using one stays on opencodex's page, which asks the person signed in there. */
export function renderCoupons(snapshot: HubSnapshot | null, openAccountsPage: (provider: ProviderId) => void): void {
  const root = byId<HTMLElement>("view-coupons");
  root.innerHTML = "";
  const { held, unread } = allTickets(snapshot);
  for (const { provider, account, name, ticket } of held) {
    const text = el("div", "cp-text");
    text.append(el("b", "ell", `${getProviderDef(provider).name} · ${name}`), el("span", "", ticketText(ticket)));
    const left = countdown(ticket.endsAt);
    if (left) text.append(el("small", "", t("coupon.left", { left })));
    if (isBlocked(account)) text.append(el("small", accountState(account).tone, t("coupon.accountNow", { state: accountState(account).word })));
    const use = el("button", "btn", t("way.useTicket"));
    use.type = "button";
    use.onclick = () => openAccountsPage(provider);
    const row = el("div", "cp");
    row.append(providerIcon(provider), text, use);
    root.append(row);
  }
  const read = Object.keys(snapshot?.providers ?? {}).length > 0;
  if (!held.length) root.append(el("div", "empty", t(!snapshot ? "pws.accountsLoading" : read ? "coupon.none" : "pws.accountsLoadFailed")));
  if (unread.length) root.append(el("p", "note pad", t("coupon.unread", { names: unread.join(", ") })));
  if (held.length) root.append(el("p", "note pad", t("coupon.onlyThere")));
}

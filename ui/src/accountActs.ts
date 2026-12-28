import { el } from "./dom";
import { t } from "./i18n";
import { type Host, box, button } from "./parts";
import { displayName } from "./providers";
import { isSigningIn, signIn } from "./signIn";
import { can } from "./state";
import { changeAccount } from "./tauri";
import type { HubAccount, ProviderId } from "./types";

/** The account whose pause waits for a yes: nobody would be left to answer. */
let asked = "";

const PLACES = [["first", 1], ["default", 0], ["later", -1]] as const;

export function pause(host: Host, provider: ProviderId, account: HubAccount, paused: boolean): Promise<void> {
  asked = "";
  const said = t(paused ? "act.paused" : "act.resumed", { name: displayName(account) });
  return host.changeAccounts(() => changeAccount(provider, account.idSuffix ?? "", { pause: paused }), said);
}

/** opencodex's "선택 순서": it takes the account with the higher number first. */
function places(host: Host, provider: ProviderId, account: HubAccount, key: string): HTMLElement {
  const now = Math.sign(account.hub?.priority ?? 0);
  const choice = el("div", "seg");
  choice.setAttribute("role", "group");
  choice.setAttribute("aria-label", t("act.order"));
  choice.title = t("act.order");
  for (const [name, order] of PLACES) {
    const label = t(`act.order.${name}`);
    const option = button(order === now ? "on" : "", label, `${key}-order-${name}`, () => {
      if (order !== now) void host.changeAccounts(() => changeAccount(provider, account.idSuffix ?? "", { order }), `${displayName(account)}: ${label}`);
    });
    option.setAttribute("aria-pressed", String(order === now));
    choice.append(option);
  }
  return choice;
}

/** What opencodex offers for one account, in one line of its detail while that is kept open. */
export function accountActs(host: Host, provider: ProviderId, account: HubAccount, key: string, accounts: readonly HubAccount[]): HTMLElement[] {
  const acts: HTMLElement[] = [];
  if (asked === key) {
    acts.push(
      el("span", "", t("act.pauseLast")),
      button("btn main", t("act.pause"), `${key}-pause-yes`, () => void pause(host, provider, account, true)),
      button("way", t("action.cancel"), `${key}-pause-no`, () => {
        asked = "";
        host.redraw();
      })
    );
  } else {
    if (can(account, "order") && accounts.length > 1) acts.push(places(host, provider, account, key));
    if (can(account, "signIn") && account.flag !== "reauth" && !isSigningIn(provider, account)) {
      acts.push(button("way", t("act.signIn"), `${key}-sign-in`, () => void signIn(host, provider, account)));
    }
    if (can(account, "pause")) {
      const last = account.usable && accounts.filter((a) => a.usable).length === 1;
      acts.push(
        button("way", t(account.paused ? "act.resume" : "act.pause"), `${key}-pause`, () => {
          if (!last) return void pause(host, provider, account, !account.paused);
          asked = key;
          host.redraw();
        })
      );
    }
  }
  return acts.length ? [box("doings", ...acts)] : [];
}

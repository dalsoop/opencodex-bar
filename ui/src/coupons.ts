import { getLocale, t } from "./i18n";
import type { AccountQuota } from "./types";

function expiry(ms: number): string {
  const date = new Date(ms).toLocaleString(getLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return t("anthropicGrant.confirmExpires", { date });
}

/** Reset tickets left, with their expiries. A count the Hub does not know reads as `unread`, never as zero. */
export function couponText(quota: AccountQuota | null | undefined, unread: string): string {
  const count = quota?.resetCredits;
  if (count == null) return unread;
  const expiries = (quota?.resetCreditExpiries ?? []).filter((ms) => ms > Date.now()).map(expiry);
  if (expiries.length < count) expiries.push(t("coupon.expiryUnknown"));
  return [t("codexAuth.resetCreditsAria", { count }), ...new Set(expiries)].join(" · ");
}

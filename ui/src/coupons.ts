import { getLocale, t } from "./i18n";
import type { AccountQuota } from "./types";

function expiry(ms: number): string {
  const date = new Date(ms).toLocaleString(getLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return t("coupon.expires", { date });
}

/** Reset coupons left, with the expiry of each. What the Hub did not say reads as unknown, never as zero. */
export function couponText(quota?: AccountQuota | null): string {
  const count = quota?.resetCredits;
  if (count == null) return t("coupon.unknown");
  const expiries = (quota?.resetCreditExpiries ?? []).filter((ms) => ms > Date.now()).map(expiry);
  if (expiries.length < count) expiries.push(t("coupon.expiryUnknown"));
  return [t("coupon.count", { n: count }), ...expiries].join(" · ");
}

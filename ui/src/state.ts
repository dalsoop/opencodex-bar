import { t } from "./i18n";
import { ago, clock, countdown, displayName, headline, quotaPools, toMs } from "./providers";
import type { HubAccount, HubSnapshot, ProviderDef, ProviderId, ProviderOut } from "./types";

const PAUSE_REASONS: Readonly<Record<string, string>> = {
  organization_disabled: "organizationDisabled",
  account_permission_denied: "permissionDenied",
  subscription_inactive: "subscriptionInactive",
  subscription_expired: "subscriptionExpired",
  plan_downgraded: "planDowngraded",
};

const familyName = (family: string): string => family.charAt(0).toUpperCase() + family.slice(1);

/** Whether an account can go on. A failed reading alone says nothing about that. */
export const isBlocked = (account: HubAccount): boolean => !account.usable;

/** opencodex refuses to switch only to an account that is paused or that the provider wants verified. */
export function canSwitchTo(account: HubAccount, several: boolean): boolean {
  return (
    several &&
    !account.active &&
    account.flag !== "paused" &&
    account.flag !== "verify" &&
    (account.idSuffix ?? "").length >= 4
  );
}

/** Whether an account comes back only when a person does something. */
export const needsPerson = ({ flag }: HubAccount): boolean => ["refused", "reauth", "verify", "paused"].includes(flag);

export interface AccountState {
  word: string;
  /** Why, since when and until when, for an account that cannot go on. */
  why: string;
  /** What opencodex's own accounts page helps with. */
  way: string;
}

export function accountState(account: HubAccount): AccountState {
  const { flag, refused, backAt } = account;
  const auto = account.hub?.pauseDetails;
  const state = { word: t(`acctTable.flag.${flag}`), why: "", way: t("way.look") };
  switch (flag) {
    case "refused": {
      const model = familyName(refused?.model ?? "");
      const others = refused?.passes
        ? t("state.refusedOthersPass", { model: familyName(refused.passes) })
        : t("state.refusedOthersUnknown");
      const says = refused?.says?.trim() ?? "";
      return {
        ...state,
        word: t("state.refused"),
        why: `${t(says ? "state.refusedSays" : "state.refusedWhy", { model, since: clock(refused?.since ?? 0), says })} ${others}`,
      };
    }
    case "paused": {
      if (!auto?.reason) return { ...state, why: t("state.pausedWhy"), way: t("way.resume") };
      const key = `accountPause.reason.${PAUSE_REASONS[auto.reason] ?? ""}`;
      const reason = t(key) === key ? auto.reason : t(key);
      const why = t("state.autoPausedWhy", { since: auto.pausedAt ? clock(auto.pausedAt) : "", reason }).trim();
      return { ...state, word: t("state.autoPaused"), why, way: t("way.resume") };
    }
    case "reauth":
      return { ...state, why: t("state.reauthWhy"), way: t("way.signIn") };
    case "verify":
      return { ...state, why: t("state.verifyWhy") };
    case "rateLimited":
    case "quotaLimited":
    case "quotaExhausted":
    case "quotaFull": {
      const full = quotaPools(account.quota).flatMap((pool) =>
        pool.rows
          .filter((row) => row.used >= 100 && (!row.resetAt || countdown(row.resetAt)))
          .map((row) => (pool.named ? `${pool.name} ${row.label}` : row.label))
      );
      const back = backAt ? t("state.backAt", { time: clock(backAt), left: countdown(backAt) }) : t("state.backUnknown");
      return { ...state, why: [full.length ? t("state.usedUp", { windows: full.join(", ") }) : "", back].filter(Boolean).join(" ") };
    }
    default:
      return state;
  }
}

/** The one thing about an account that matters now: what is used, when it returns, or what is wrong with it. */
export function figure(account: HubAccount, provider: ProviderId): string {
  if (isBlocked(account)) return account.backAt ? t("quota.resetsAt", { when: clock(account.backAt) }) : accountState(account).word;
  const lead = headline(account, provider);
  return lead ? t("quota.usedPercent", { pct: Math.round(lead.used) }) : t("acctTable.flag.stale");
}

/** A quota older than this shows when it was read: the Hub does not ask for accounts whose sign-in that could cost. */
const OLD_AFTER_MS = 15 * 60 * 1000;

/** Whether the numbers are those of an earlier time: the last reading failed, or nobody asked since. */
export function isOldReading(account: HubAccount): boolean {
  const readAt = account.quota?.updatedAt;
  return Boolean(account.quotaFailure) || Boolean(readAt && Date.now() - toMs(readAt) > OLD_AFTER_MS);
}

/** Below an account whose numbers are old or missing: why no new ones came, and from when these are. */
export function readingNote(account: HubAccount): string {
  const { quota, quotaFailure } = account;
  const measured = quotaPools(quota).length > 0;
  const last = measured && quota?.updatedAt && isOldReading(account)
    ? t("reading.last", { time: clock(quota.updatedAt), ago: ago(quota.updatedAt) })
    : "";
  if (quotaFailure) {
    const key = `pws.quotaFailure.${quotaFailure}`;
    return [t("reading.failed", { reason: t(key) === key ? t("reading.noReason") : t(key) }), last].filter(Boolean).join(" ");
  }
  if (!measured) return t(account.flag === "ok" ? "pws.quotaUnavailable" : "pws.accountQuotaUnavailable");
  return last;
}

/** What a refresh begun at `since` brought for the accounts it asked for, `before` being what they were. */
export function refreshResult(snapshot: HubSnapshot, before: readonly HubAccount[], accounts: readonly HubAccount[], since: number): string {
  if (snapshot.error) return t("codexAuth.quotaRefreshFailed");
  const usedUp = (a: HubAccount): boolean => isBlocked(a) && !needsPerson(a);
  const was = new Set(before.filter(usedUp).map((a) => a.idSuffix));
  const asked = accounts.filter((a) => was.has(a.idSuffix));
  const lifted = asked.filter((a) => a.usable);
  if (lifted.length) return t("refresh.lifted", { names: lifted.map(displayName).join(", ") });
  const failed = accounts.filter((a) => a.flag !== "paused" && a.quotaFailure).length;
  // The Hub answers a refresh right after another one with the reading of that one.
  const renewed = accounts.filter((a) => !a.quotaFailure && toMs(a.quota?.updatedAt ?? 0) >= since - 15_000).length;
  if (failed) return t("reading.partly", { total: renewed + failed, renewed });
  const still = asked.filter(usedUp);
  if (!still.length) return t("pws.quotaCheckCompleted");
  const first = Math.min(...still.map((a) => a.backAt ?? Infinity));
  const when = Number.isFinite(first) ? ` · ${t(still.length > 1 ? "notice.firstBack" : "quota.resetsAt", { time: clock(first), when: clock(first) })}` : "";
  return t("refresh.still") + when;
}

/** That no account of a provider can go on, and when the first one can again. */
export function outLine(name: string, out: ProviderOut): string {
  const first = out.backAt ? ` · ${t("notice.firstBack", { time: clock(out.backAt) })}` : "";
  return t(out.usedUp ? "notice.allUsedUp" : "notice.noneUsable", { name }) + first;
}

/** From this share on the last usable account is worth a line. */
const NEAR_LIMIT = 80;

/** The one line above a provider's accounts: none can go on, or the last one nears its limit. */
export function providerNotice(prov: ProviderDef, snapshot: HubSnapshot, accounts: readonly HubAccount[]): string {
  const out = snapshot.out?.[prov.id];
  if (out) return outLine(prov.name, out);
  const usable = accounts.filter((a) => a.usable);
  const used = Math.round(usable[0]?.usedPercent ?? 0);
  return accounts.length > 1 && usable.length === 1 && used >= NEAR_LIMIT ? t("notice.lastOne", { name: prov.name, used }) : "";
}

/** Why there is no fresh answer: the way to the Hub, or the Hub itself. Never to be taken for used-up accounts. */
export function hubNotice(error: string, fetchedAt?: string | null): { line: string; more: string } | null {
  const status = Number(error.match(/^err:http:(\d+)/)?.[1]);
  const what = error.startsWith("err:connect:") ? "notice.unreachable" : status >= 500 ? "notice.hubSilent" : "";
  if (!what) return null;
  const time = fetchedAt ? clock(Date.parse(fetchedAt)) : "";
  const last = time ? t("notice.lastAnswer", { time }) : "";
  return { line: [t(what), last].filter(Boolean).join(" · "), more: t("notice.notQuota") };
}

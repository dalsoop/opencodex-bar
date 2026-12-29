import { t } from "./i18n";
import { type QuotaRow, accountWindows, ago, clock, countdown, displayName, fullWindow, quotaPools, toMs } from "./providers";
import type { AccountAct, HubAccount, HubSnapshot, ProviderDef, ProviderOut } from "./types";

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

/** Whether the Hub's reader does this with an account for the window. An older reader does not. */
export const can = (account: HubAccount, act: AccountAct): boolean => Boolean(account.can?.includes(act) && (account.idSuffix ?? "").length >= 4);

/** Blocked at the Hub alone, while no figure of its own is full: a refresh that a person asks for ends that. */
export const mayBePaid = ({ blockEnded, flag }: HubAccount): boolean => Boolean(blockEnded) && ["rateLimited", "quotaLimited"].includes(flag);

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
      return { ...state, word: t("state.reauth"), why: t("state.reauthWhy"), way: t("way.signIn") };
    case "verify":
      return { ...state, why: t("state.verifyWhy") };
    case "rateLimited":
    case "quotaLimited":
    case "quotaExhausted":
    case "quotaFull": {
      // A full bar and its reset say it all. Without one the line names a time and nothing says what for.
      const shown = quotaPools(account.quota).some((pool) => pool.rows.some((row) => row.used >= 100 && (!row.resetAt || countdown(row.resetAt))));
      if (shown) return state;
      return { ...state, why: backAt ? `${state.word} · ${t("quota.resetsAt", { when: clock(backAt) })}` : t("state.backUnknown") };
    }
    default:
      return state;
  }
}

const share = (used: number): string => t("quota.usedPercent", { pct: Math.round(used) });

/** What matters about an account now, in words: what is used of each window, which one is full until when, or what is wrong. */
export function figure(account: HubAccount): string {
  const windows = accountWindows(account);
  if (isBlocked(account)) {
    const full = needsPerson(account) ? undefined : fullWindow(windows);
    const word = full ? `${full.label} ${share(full.used)}` : accountState(account).word;
    return account.backAt ? `${word} · ${t("quota.resetsAt", { when: clock(account.backAt) })}` : word;
  }
  if (!windows.length) return t("acctTable.flag.stale");
  return t("figure.used", { shares: windows.map((w) => `${w.label} ${Math.round(w.used)}%`).join(" · ") });
}

export interface RowWindow extends QuotaRow {
  said: string;
  /** Beside a full window, which holds the account until it resets, the other one steps back. */
  aside: boolean;
}

/**
 * What an account's line shows: its windows, each with the time it has left, the one that holds a used-up account with
 * the time until that is back. A `word` stands alone where no share says enough.
 */
export function rowFigure(account: HubAccount): { windows: RowWindow[]; word: string; resetAt?: number | null } {
  const windows = accountWindows(account);
  const full = fullWindow(windows);
  const blocked = isBlocked(account);
  if (blocked && mayBePaid(account)) return { windows: [], word: t("state.paid") };
  if (blocked && (!full || needsPerson(account))) return { windows: [], word: accountState(account).word, resetAt: account.backAt };
  if (!windows.length) return { windows: [], word: t("acctTable.flag.stale") };
  return {
    windows: windows.map((w) => ({
      ...w,
      said: share(w.used),
      resetAt: w === full && blocked ? account.backAt : w.resetAt,
      aside: Boolean(full) && w !== full,
    })),
    word: "",
  };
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
  if (!measured && account.readOnlyInUse) return t("reading.onlyInUse");
  if (!measured) return t(account.flag === "ok" ? "pws.quotaUnavailable" : "reading.none");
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
  const [fuller] = accounts.length > 1 && usable.length === 1 ? accountWindows(usable[0]).sort((a, b) => b.used - a.used) : [];
  const used = Math.round(fuller?.used ?? 0);
  return used >= NEAR_LIMIT ? t("notice.lastOne", { name: prov.name, window: fuller.label, used }) : "";
}

/** Read without our reader: opencodex itself says nothing about its models here. */
export const isPlain = (snapshot: HubSnapshot | null): boolean => ["opencodex", "keychain"].includes(snapshot?.authSource ?? "");

/** Nothing has been read yet, and that is not worth a word yet. */
export const isUnread = (snapshot: HubSnapshot | null): boolean =>
  !snapshot || Boolean(snapshot.error && !snapshot.trouble && !Object.keys(snapshot.providers ?? {}).length);

/** What a gap in the readings means for the person: old values, or an opencodex that does not run. */
export function gapLine(snapshot: HubSnapshot): string {
  if (snapshot.trouble === "off") return t("gap.off");
  const last = Object.keys(snapshot.providers ?? {}).length ? Date.parse(snapshot.fetchedAt ?? "") : NaN;
  return Number.isNaN(last) ? t("gap.none") : t("gap.late", { time: clock(last) });
}

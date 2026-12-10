import { t } from "./i18n";
import type {
  AccountQuota,
  CustomWindow,
  HubAccount,
  HubSnapshot,
  ProviderDef,
  ProviderId,
} from "./types";

export const DEFAULT_HUB = "http://127.0.0.1:10100";
export const DEFAULT_PINNED: readonly ProviderId[] = ["google-antigravity", "xai"];

export const PROVIDERS: readonly ProviderDef[] = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4", sample: [2, 78] },
  { id: "xai", name: "Grok", color: "#38BDF8", sample: [2, 95] },
  { id: "anthropic", name: "Claude", color: "#D97757", sample: [1, 64] },
  { id: "openai", name: "Codex", color: "#10A37F", sample: [1, 88] },
  { id: "cursor", name: "Cursor", color: "#A855F7", sample: [1, 92] },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B", sample: [1, 100] },
];

const PLAN_LABELS: Readonly<Record<string, string>> = {
  max_20x: "Max 20x",
  max_5x: "Max 5x",
  pro: "Pro",
  plus: "Plus",
  team: "Team",
  enterprise: "Enterprise",
  ultra: "Ultra",
  "g1-ultra-tier": "Ultra",
  "g1-ultra-lite-tier": "Ultra Lite",
  "free-tier": "Free",
  free: "Free",
};

export interface PrimaryWindowInfo {
  rem: number | null;
  resetAt: number | null;
  label: string;
  usedCwIdx: number;
}

export function toRemaining(usedPercent: number): number {
  return Math.max(0, Math.min(100, Math.round(100 - Number(usedPercent))));
}

export function fmtPlan(plan?: string | null): string {
  if (!plan) return "";
  const trimmed = String(plan).trim();
  return PLAN_LABELS[trimmed.toLowerCase()] ?? trimmed;
}

export function fmtReset(ms?: number | null): string {
  if (!ms) return "";
  const ts = ms > 100_000_000_000 ? ms : ms * 1000;
  const diff = Math.floor((ts - Date.now()) / 1000);
  if (diff <= 0) return t("time.soon");
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return t("time.dh", { d, h });
  if (h > 0) return t("time.hm", { h, m });
  return t("time.m", { m });
}

export function pickCustomPrimaryIdx(customWindows?: CustomWindow[] | null): number {
  if (!Array.isArray(customWindows) || !customWindows.length) return -1;
  const weeklyIdx = customWindows.findIndex(
    (w) => w && w.percent != null && String(w.label ?? "").toLowerCase().includes("weekly")
  );
  if (weeklyIdx >= 0) return weeklyIdx;
  return customWindows.findIndex((w) => w && w.percent != null);
}

export function primaryWindow(q?: AccountQuota | null): PrimaryWindowInfo {
  if (!q) return { rem: null, resetAt: null, label: "", usedCwIdx: -1 };
  if (q.fiveHourPercent != null) {
    return {
      rem: toRemaining(q.fiveHourPercent),
      resetAt: q.fiveHourResetAt ?? null,
      label: t("window.5h"),
      usedCwIdx: -1,
    };
  }
  if (q.weeklyPercent != null) {
    return {
      rem: toRemaining(q.weeklyPercent),
      resetAt: q.weeklyResetAt ?? null,
      label: t("window.weekly"),
      usedCwIdx: -1,
    };
  }
  if (q.monthlyPercent != null) {
    return {
      rem: toRemaining(q.monthlyPercent),
      resetAt: q.monthlyResetAt ?? null,
      label: t("window.monthly"),
      usedCwIdx: -1,
    };
  }
  const cwIdx = pickCustomPrimaryIdx(q.customWindows);
  if (cwIdx >= 0 && q.customWindows) {
    const cw = q.customWindows[cwIdx];
    if (cw && cw.percent != null) {
      return {
        rem: toRemaining(cw.percent),
        resetAt: cw.resetAt ?? null,
        label: cw.label || t("window.quota"),
        usedCwIdx: cwIdx,
      };
    }
  }
  return { rem: null, resetAt: null, label: "", usedCwIdx: -1 };
}

export function primaryRemaining(q?: AccountQuota | null): number | null {
  return primaryWindow(q).rem;
}

export function formatSubWindowLabel(
  cw: CustomWindow,
  allCustomWindows?: CustomWindow[] | null
): string {
  const raw = (cw.label ?? "").trim();
  if (!raw) return t("window.quota");
  const lower = raw.toLowerCase();
  if (!lower.includes("weekly") && !lower.includes("5h")) {
    const hasWeeklyPair = (allCustomWindows ?? []).some(
      (other) => String(other?.label ?? "").trim().toLowerCase() === `${lower} (weekly)`
    );
    if (hasWeeklyPair) return `${raw} (5h)`;
  }
  return raw;
}

export function isUsable(account: HubAccount): boolean {
  if (account.paused || account.needsReauth) return false;
  const h = (account.health ?? "").toLowerCase();
  if (h.includes("fail") || h.includes("rate") || h.includes("limit")) return false;
  const rem = primaryRemaining(account.quota);
  return rem === null || rem > 0;
}

export function displayName(account: HubAccount, idx: number, planTxt: string): string {
  const label = (account.label ?? "").trim();
  const email = (account.email ?? "").trim();
  if (label && email && label !== email) {
    if (planTxt && label.toLowerCase() === planTxt.toLowerCase()) return email;
    return `${label} (${email})`;
  }
  if (label || email) return label || email;
  return account.idSuffix ? `Account ${idx} (${account.idSuffix})` : `Account ${idx}`;
}

export function countAccounts(snapshot?: HubSnapshot | null): number {
  return Object.values(snapshot?.providers ?? {}).reduce(
    (sum, arr) => sum + (arr?.length ?? 0),
    0
  );
}

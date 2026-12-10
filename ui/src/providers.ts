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

export const KNOWN_PROVIDERS: readonly ProviderDef[] = [
  { id: "google-antigravity", name: "Antigravity", color: "#4285F4", sample: [2, 78] },
  { id: "xai", name: "Grok", color: "#38BDF8", sample: [2, 95] },
  { id: "anthropic", name: "Claude", color: "#D97757", sample: [1, 64] },
  { id: "openai", name: "Codex", color: "#10A37F", sample: [1, 88] },
  { id: "cursor", name: "Cursor", color: "#A855F7", sample: [1, 92] },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B", sample: [1, 100] },
];

const KNOWN_PROVIDER_MAP: ReadonlyMap<string, ProviderDef> = new Map(
  KNOWN_PROVIDERS.map((p) => [p.id, p])
);

const EXTRA_KNOWN_NAMES: Readonly<Record<string, { name: string; color: string }>> = {
  ollama: { name: "Ollama", color: "#F59E0B" },
  vllm: { name: "vLLM", color: "#F59E0B" },
  lmstudio: { name: "LM Studio", color: "#F59E0B" },
  openrouter: { name: "OpenRouter", color: "#6366F1" },
  deepseek: { name: "DeepSeek", color: "#3B82F6" },
  gemini: { name: "Gemini", color: "#4285F4" },
  "google-gemini": { name: "Gemini", color: "#4285F4" },
};

const DYNAMIC_PALETTE = [
  "#F59E0B",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
  "#84CC16",
  "#F97316",
  "#06B6D4",
  "#8B5CF6",
] as const;

const UPPER_TOKENS = new Set(["llm", "ai", "api", "gpt", "oss", "cpu", "gpu"]);

function fnv1a32(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function humanizeProviderId(id: string): string {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (UPPER_TOKENS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ") || id;
}

export function getProviderDef(id: ProviderId): ProviderDef {
  const known = KNOWN_PROVIDER_MAP.get(id);
  if (known) return known;
  const extra = EXTRA_KNOWN_NAMES[id.toLowerCase()];
  if (extra) return { id, name: extra.name, color: extra.color, sample: [1, 100] };
  const color = DYNAMIC_PALETTE[fnv1a32(id.toLowerCase()) % DYNAMIC_PALETTE.length];
  return { id, name: humanizeProviderId(id), color, sample: [1, 100] };
}

/**
 * Dynamically builds the provider list from the Hub snapshot + pinned IDs.
 * Falls back to KNOWN_PROVIDERS only when no Hub snapshot is available yet.
 */
export function resolveProviders(
  snapshot?: HubSnapshot | null,
  pinned?: readonly ProviderId[] | null
): ProviderDef[] {
  const snapKeys = Object.keys(snapshot?.providers ?? {});
  if (!snapKeys.length) {
    const baseIds = new Set<string>(KNOWN_PROVIDERS.map((p) => p.id));
    const extras = (pinned ?? []).filter((id) => !baseIds.has(id)).map(getProviderDef);
    return [...KNOWN_PROVIDERS, ...extras];
  }

  const allIds = new Set<string>(snapKeys);
  for (const pid of pinned ?? []) {
    if (allIds.has(pid) || snapKeys.includes(pid)) allIds.add(pid);
  }

  const knownOrder = new Map(KNOWN_PROVIDERS.map((p, idx) => [p.id, idx]));
  return Array.from(allIds)
    .sort((a, b) => {
      const ia = knownOrder.get(a);
      const ib = knownOrder.get(b);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a.localeCompare(b);
    })
    .map(getProviderDef);
}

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

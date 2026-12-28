import { getLocale, t } from "./i18n";
import type { AccountQuota, HubAccount, HubSnapshot, ProviderDef, ProviderId } from "./types";

export const DEFAULT_HUB = "http://127.0.0.1:10100";
export const DEFAULT_PINNED: readonly ProviderId[] = ["google-antigravity", "xai"];

export const KNOWN_PROVIDERS: readonly ProviderDef[] = [
  { id: "anthropic", name: "Claude", title: "Anthropic Claude", color: "#D97757", sample: [1, 36] },
  { id: "cursor", name: "Cursor", color: "#A855F7", sample: [1, 8] },
  { id: "google-antigravity", name: "Antigravity", title: "Google Antigravity", color: "#4285F4", sample: [2, 22] },
  { id: "local-llm", name: "Local LLM", color: "#F59E0B", sample: [1, 0] },
  { id: "openai", name: "Codex", title: "OpenAI (Codex login)", color: "#10A37F", sample: [1, 12] },
  { id: "xai", name: "Grok", title: "xAI Grok", color: "#38BDF8", sample: [2, 5] },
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
  if (extra) return { id, name: extra.name, color: extra.color, sample: [1, 0] };
  const color = DYNAMIC_PALETTE[fnv1a32(id.toLowerCase()) % DYNAMIC_PALETTE.length];
  return { id, name: humanizeProviderId(id), color, sample: [1, 0] };
}

/** The providers of the Hub, or the known ones while no Hub has answered yet. */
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

  // By id, the order of opencodex's own list.
  return snapKeys.sort().map(getProviderDef);
}

/** opencodex's names for upstream tiers (`PLAN_NAMES` in its account-quota-table.ts); any other tier shows raw there too. */
const PLAN_NAMES: Readonly<Record<string, string>> = {
  "g1-pro-tier": "Pro",
  "free-tier": "Free",
  "standard-tier": "Standard",
  free: "Free",
  plus: "Plus",
  pro: "Pro",
  team: "Team",
  business: "Business",
  enterprise: "Enterprise",
  edu: "Edu",
};

export function fmtPlan(plan?: string | null): string {
  const trimmed = (plan ?? "").trim();
  return PLAN_NAMES[trimmed.toLowerCase()] ?? trimmed;
}

export const toMs = (time: number): number => (time < 100_000_000_000 ? time * 1000 : time);

/** Time left in at most two units ("4h 40m"), as opencodex counts it; empty once past. */
export function countdown(resetAt?: number | null): string {
  const seconds = resetAt ? Math.ceil((toMs(resetAt) - Date.now()) / 1000) : 0;
  if (seconds <= 0) return "";
  const unit = (n: number, name: string): string =>
    new Intl.NumberFormat(getLocale(), { style: "unit", unit: name, unitDisplay: "narrow" }).format(n);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return hours % 24 ? `${unit(days, "day")} ${unit(hours % 24, "hour")}` : unit(days, "day");
  if (hours) return minutes % 60 ? `${unit(hours, "hour")} ${unit(minutes % 60, "minute")}` : unit(hours, "hour");
  return minutes ? unit(minutes, "minute") : unit(seconds, "second");
}

/**
 * When a window resets, as opencodex says it: always the time left in its account table (a named pool), and for a
 * window outside the table the date too, unless the reset is near (`formatResetFuture` in its QuotaBars.tsx).
 */
export function resetText(resetAt: number | null | undefined, inTable: boolean): string {
  const time = countdown(resetAt);
  if (!resetAt || !time) return "";
  if (inTable) return t("acctTable.resetsIn", { time });
  const at = new Date(toMs(resetAt));
  const now = new Date();
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  if (!days && Math.round((at.getTime() - now.getTime()) / 3_600_000) < 12) return t("quota.resetsIn", { time });
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(getLocale(), options).format(at);
  const clock = format({ hour: "2-digit", minute: "2-digit", hour12: false });
  if (days < 2) return t(days ? "quota.resetsTomorrow" : "quota.resetsToday", { time: clock });
  const year = at.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return t("quota.resetsAt", { when: `${format({ day: "numeric", month: "short", year })}, ${clock}` });
}

/** A moment as the clock shows it, with the day when that is not today. */
export function clock(time: number): string {
  const at = new Date(toMs(time));
  const day: Intl.DateTimeFormatOptions =
    at.toDateString() === new Date().toDateString() ? {} : { month: "short", day: "numeric" };
  return at.toLocaleString(getLocale(), { ...day, hour: "2-digit", minute: "2-digit", hour12: false });
}

/** How long ago the Hub read a quota, in opencodex's words. */
export function ago(time: number): string {
  const minutes = Math.floor((Date.now() - toMs(time)) / 60_000);
  if (minutes < 1) return t("time.justNow");
  if (minutes < 60) return t("time.minutesAgo", { n: minutes });
  if (minutes < 1440) return t("time.hoursAgo", { n: Math.floor(minutes / 60) });
  return t("time.daysAgo", { n: Math.floor(minutes / 1440) });
}

/** From this share on, rounded, opencodex shows a quota in amber (`QUOTA_WARN_THRESHOLD` in its QuotaBars.tsx). */
export const WARN_PERCENT = 80;
export type Tone = "ok" | "warn" | "bad" | "off";
export const quotaTone = (used: number): Tone => (Math.round(used) >= WARN_PERCENT ? "warn" : "ok");

export interface QuotaRow {
  label: string;
  used: number;
  resetAt?: number | null;
}

export interface QuotaPool {
  name: string;
  /** One of several, so its windows need its name. */
  named?: boolean;
  rows: QuotaRow[];
}

/** opencodex's named pools, by the label of their 5-hour window. */
const POOLS: Readonly<Record<string, string>> = {
  Gem: "acctTable.pool.gemini",
  Cla: "acctTable.pool.claudeGpt",
  Argon: "acctTable.pool.argon",
};
const OTHER_WINDOWS: Readonly<Record<string, string>> = {
  "First-party models": "quota.cursorFirstParty",
  "API usage": "quota.cursorApiUsage",
  "5h": "quota.fiveHourLimit",
};

/**
 * The quota windows as opencodex groups them: a named pool or the subscription, then windows of their own without a
 * name. Codex accounts are not in its account table: all their windows are of the second kind.
 */
export function quotaPools(quota?: AccountQuota | null, provider?: ProviderId): QuotaPool[] {
  if (!quota) return [];
  const row = (label: string, used?: number | null, resetAt?: number | null): QuotaRow[] =>
    used == null ? [] : [{ label, used, resetAt }];
  const custom = quota.customWindows ?? [];
  const find = (label: string) => custom.find((w) => w.label === label);
  const named = Object.entries(POOLS).map(([label, name]) => {
    const [short, long] = [find(label), find(`${label} (Weekly)`)];
    return {
      name: t(name),
      named: true,
      rows: [
        ...row(t("acctTable.fiveHour"), short?.percent, short?.resetAt),
        ...row(t("acctTable.weekly"), long?.percent, long?.resetAt),
      ],
    };
  });
  const codex = provider === "openai";
  const plan = [
    ...row(t(codex ? "quota.fiveHourLimit" : "acctTable.fiveHour"), quota.fiveHourPercent, quota.fiveHourResetAt),
    ...row(t(codex ? "quota.weeklyLimit" : "acctTable.weekly"), quota.weeklyPercent, quota.weeklyResetAt),
  ];
  // A measured 5-hour window supersedes the one that opencodex only displays.
  const displayed = (quota.displayWindows ?? []).filter((w) => w.label !== "5h" || quota.fiveHourPercent == null);
  const subscription = { name: t("acctTable.pool.subscription"), rows: codex ? [] : plan };
  const others = {
    name: "",
    rows: [
      ...(codex ? plan : []),
      ...custom
        .filter((w) => !((w.label ?? "").replace(/ \(Weekly\)$/, "") in POOLS))
        .concat(displayed)
        .flatMap((w) => row(w.displayLabel || t(OTHER_WINDOWS[w.label ?? ""] ?? w.label ?? ""), w.percent, w.resetAt)),
      ...row(t("quota.monthlyLimit"), quota.monthlyPercent, quota.monthlyResetAt),
      ...row(t("quotaSummary.credits"), quota.creditsUsd?.percent, quota.creditsUsd?.expiresAt),
    ],
  };
  return [...named, subscription, others].filter((pool) => pool.rows.length > 0);
}

/** The window that stands for the account: the one whose share the core chose as opencodex's header does. */
export function headline(account: HubAccount, provider: ProviderId): QuotaRow | undefined {
  const rows = quotaPools(account.quota, provider).flatMap((pool) =>
    pool.rows.map((row) => (pool.named ? { ...row, label: `${pool.name} ${row.label}` } : row))
  );
  return rows.find((row) => Math.min(100, Math.max(0, row.used)) === account.usedPercent);
}

/** As opencodex names an account, with a number for one that has no name. */
export function displayName(account: HubAccount, index: number): string {
  return (account.label ?? account.email ?? "").trim() || t("pws.accountOrdinal", { count: index + 1 });
}

export function countAccounts(snapshot?: HubSnapshot | null): number {
  return Object.values(snapshot?.providers ?? {}).reduce((sum, arr) => sum + (arr?.length ?? 0), 0);
}

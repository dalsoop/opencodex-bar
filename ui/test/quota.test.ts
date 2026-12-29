import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { accountWindows, ago, countdown, firstPins, quotaPools, quotaTone, resetText, resolveProviders } from "../src/providers";
import type { HubAccount } from "../src/types";
import { useKorean } from "./locale";

const now = new Date(2026, 11, 28, 12, 0).getTime();
const minutes = (n: number) => now + n * 60_000;

beforeAll(async () => {
  setSystemTime(new Date(now));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("windows are grouped and named as in opencodex, each with the share that is used", () => {
  const window = (label: string, percent: number) => ({ label, percent, resetAt: minutes(60) });
  const shown = (quota: Parameters<typeof quotaPools>[0]) =>
    quotaPools(quota).map(({ name, rows }) => [name, ...rows.map((r) => `${r.label} ${r.used}`)]);
  expect(shown({ fiveHourPercent: 42, weeklyPercent: 0, customWindows: [window("Opus", 31)] })).toEqual([
    ["구독", "5시간 42", "주간 0"],
    ["", "Opus 31"],
  ]);
  expect(
    shown({ customWindows: [window("Gem", 6), window("Gem (Weekly)", 14), window("Cla", 0), window("Cla (Weekly)", 5)] })
  ).toEqual([
    ["Gemini", "5시간 6", "주간 14"],
    ["Claude & GPT", "5시간 0", "주간 5"],
  ]);
  expect(shown({ monthlyPercent: 5, customWindows: [window("API usage", 35)] })).toEqual([["", "API 사용량 35", "30일 한도 5"]]);
});

test("an account's line has 5 hours before the week, each by name, and one window alone", () => {
  const shown = (quota: Parameters<typeof quotaPools>[0]) => accountWindows({ flag: "ok", usable: true, quota }).map((w) => `${w.label} ${w.used}`);
  expect(shown({ weeklyPercent: 31, fiveHourPercent: 95 })).toEqual(["5시간 95", "주간 31"]);
  expect(shown({ weeklyPercent: 64 })).toEqual(["주간 64"]);
  expect(shown({ monthlyPercent: 83, customWindows: [{ label: "API usage", percent: 90 }] })).toEqual(["30일 83"]);
  // Of an account with named pools the first one stands for it.
  const pools = ["Gem (Weekly)", "Cla", "Gem"].map((label, i) => ({ label, percent: i }));
  expect(shown({ customWindows: pools })).toEqual(["5시간 2", "주간 0"]);
  expect(shown({ customWindows: [{ label: "API usage", percent: 90 }, { label: "First-party models", percent: 1 }] })).toEqual(["API 사용량 90"]);
  expect([shown(null), shown({ resetCredits: 1 })]).toEqual([[], []]);
});

test("the setup proposes providers that have accounts, and keeps what was chosen before", () => {
  const account = { flag: "ok", usable: true } as const;
  const providers = { "google-antigravity": [], xai: [account], openai: [account, account], anthropic: [account], cursor: [account] };
  const pinned = ["google-antigravity", "xai"];
  expect(firstPins({ pinned, onboardingCompleted: false }, { providers })).toEqual(["anthropic", "cursor", "openai"]);
  expect(firstPins({ pinned, onboardingCompleted: true }, { providers })).toEqual(pinned);
  expect(firstPins({ pinned, onboardingCompleted: false }, null)).toEqual(pinned);
  expect(firstPins({}, { providers: { xai: [] } })).toEqual(["google-antigravity", "xai"]);
});

test("a reset is a time left in the account table, and outside it a date unless it is near", () => {
  const others = [600, 780, 1440, 2880, 7 * 1440].map((m) => resetText(minutes(m), false));
  expect(others).toEqual(["10시간 후 초기화", "내일 01:00 초기화", "내일 12:00 초기화", "12월 30일, 12:00 초기화", "1월 4일, 12:00 초기화"]);
  expect(resetText(new Date(2026, 11, 28, 23, 45).getTime(), false)).toBe("오늘 23:45 초기화");
  expect(resetText(minutes(7 * 1440), true)).toBe("7일 후 초기화");
  expect([resetText(minutes(-1), false), resetText(null, true)]).toEqual(["", ""]);
});

test("a quota that nobody measured has no rows", () => {
  expect(quotaPools(null)).toEqual([]);
  expect(quotaPools({ resetCredits: 1, updatedAt: now })).toEqual([]);
});

test("a meter keeps the provider's colour until all is used, and an account that cannot go on is grey in all its windows", () => {
  const account = (more: Partial<HubAccount>) => ({ usable: true, flag: "ok", ...more }) as HubAccount;
  expect([0, 95, 99.4, 99.5, 100].map((used) => quotaTone(account({}), used))).toEqual(["brand", "brand", "brand", "off", "off"]);
  for (const flag of ["quotaExhausted", "quotaFull", "rateLimited", "quotaLimited", "paused", "refused", "verify", "reauth"] as const) {
    expect([8, 100].map((used) => quotaTone(account({ usable: false, flag }), used))).toEqual(["off", "off"]);
  }
});

test("the time to a reset has two units, also from Codex's seconds, and none once it has passed", () => {
  expect(countdown(minutes(280))).toBe("4시간 40분");
  expect(countdown(minutes(3 * 1440 + 4 * 60) / 1000)).toBe("3일 4시간");
  expect(countdown(minutes(120))).toBe("2시간");
  expect([countdown(minutes(-1)), countdown(null)]).toEqual(["", ""]);
});

test("the age of a reading is said in opencodex's words", () => {
  expect([0, -34, -120, -3000].map((m) => ago(minutes(m)))).toEqual(["방금 전", "34분 전", "2시간 전", "2일 전"]);
});

test("providers keep opencodex's order whatever is pinned", () => {
  const providers = { xai: [], openai: [], anthropic: [] };
  expect(resolveProviders({ providers }, ["xai"]).map((p) => p.id)).toEqual(["anthropic", "openai", "xai"]);
});

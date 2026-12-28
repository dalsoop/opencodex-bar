import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { ago, countdown, fmtPlan, quotaPools, quotaTone, resetText, resolveProviders } from "../src/providers";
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

test("the windows of a Codex account have the names of its own page in opencodex", () => {
  const rows = quotaPools({ fiveHourPercent: 3, weeklyPercent: 21 }, "openai").map((p) => [p.name, ...p.rows.map((r) => r.label)]);
  expect(rows).toEqual([["", "5시간 한도", "주간 한도"]]);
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

test("a meter keeps the provider's colour until all is used", () => {
  expect([0, 80, 99.4, 99.5, 100].map(quotaTone)).toEqual(["brand", "brand", "brand", "off", "off"]);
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

test("a tier opencodex has a name for shows it, any other shows as reported", () => {
  expect(["g1-pro-tier", "Ultra", "g1-ultra-tier", null].map(fmtPlan)).toEqual(["Pro", "Ultra", "g1-ultra-tier", ""]);
});

test("providers keep opencodex's order whatever is pinned", () => {
  const providers = { xai: [], openai: [], anthropic: [] };
  expect(resolveProviders({ providers }, ["xai"]).map((p) => p.id)).toEqual(["anthropic", "openai", "xai"]);
});

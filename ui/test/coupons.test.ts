import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { ticketLines } from "../src/coupons";
import type { HubAccount } from "../src/types";
import { useKorean } from "./locale";

const day = (d: number) => new Date(2027, 0, d, 9, 0).getTime();
const lines = (more: Partial<HubAccount>, provider = "anthropic") => ticketLines({ flag: "ok", usable: true, ...more }, provider).map((line) => line.text);

beforeAll(async () => {
  setSystemTime(new Date(2026, 11, 23, 9, 0));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("a ticket shows its name, its end and what it resets", () => {
  const items = [
    { name: "Holiday reset", left: 1, endsAt: day(3), clears: ["five_hour", "seven_day"], usableNow: true },
    { name: "Welcome", left: 2, endsAt: day(20), usableNow: false, useRequiresLimit: true },
  ];
  expect(lines({ tickets: { state: "read", items } })).toEqual([
    "Claude 사용량 리셋 3개: Holiday reset · 만료 1월 3일 오전 9:00 · 초기화 대상: 5시간 한도, 주간 한도",
    "Welcome ×2 · 만료 1월 20일 오전 9:00 · 한도에 도달하면 사용할 수 있음",
  ]);
});

test("none, not read and not known read differently", () => {
  expect(lines({ tickets: { state: "read", items: [] } })).toEqual(["Claude 사용량 리셋 0개"]);
  expect(lines({ tickets: { state: "failed" } })).toEqual(["Claude 사용량 리셋을 읽지 못했습니다"]);
  expect(lines({}, "xai")).toEqual(["Grok 리셋 쿠폰을 읽지 못했습니다"]);
  expect(lines({}, "cursor")).toEqual([]);
});

test("a Hub that sends only a count and dates still shows them", () => {
  expect(lines({ quota: { resetCredits: 2, resetCreditExpiries: [day(3)] } }, "openai")).toEqual([
    "초기화 2회: 만료 1월 3일 오전 9:00",
    "만료일을 읽지 못했습니다",
  ]);
  expect(lines({ quota: { resetCredits: 0 } }, "openai")).toEqual(["초기화 0회"]);
});

test("a ticket that has run out is not shown as one to use", () => {
  const items = [{ name: "Old", left: 1, endsAt: new Date(2026, 11, 22).getTime() }];
  expect(lines({ tickets: { state: "read", items } })).toEqual(["Claude 사용량 리셋 0개"]);
});

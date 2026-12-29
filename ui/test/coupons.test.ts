import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { ticketLines, ticketText } from "../src/coupons";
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

test("the coupons of an account take one line for all that do the same until the same day", () => {
  const items = [
    { name: "Fable 5.6 launch bonus", left: 1, endsAt: day(9), clears: ["seven_day_overage_included"], usableNow: true },
    { name: "Holiday reset", left: 1, endsAt: day(20), clears: ["five_hour", "seven_day"] },
    { name: "Second holiday reset", left: 2, endsAt: day(20), clears: ["five_hour", "seven_day"] },
  ];
  expect(lines({ tickets: { state: "read", items } })).toEqual(["Fable 리셋 1개 · 1월 9일까지", "5시간·주간 리셋 3개 · 1월 20일까지"]);
});

test("the coupon's own name and what it resets stand in the list of all coupons", () => {
  const fable = { name: "Fable 5.6 launch bonus", left: 1, endsAt: day(9), clears: ["seven_day_overage_included"], usableNow: false, useRequiresLimit: true };
  expect(ticketText(fable)).toBe("Fable 5.6 launch bonus · 만료 1월 9일 오전 9:00 · 초기화 대상: Fable 한도 · 한도에 도달하면 사용할 수 있음");
  expect(ticketText({ name: "Welcome", left: 2, endsAt: day(20), clears: ["five_hour", "a_new_one"] })).toBe("Welcome ×2 · 만료 1월 20일 오전 9:00 · 초기화 대상: 5시간 한도, a_new_one");
});

test("none, not read and not known read differently", () => {
  expect(lines({ tickets: { state: "read", items: [] } })).toEqual(["쿠폰 없음"]);
  expect(lines({ tickets: { state: "failed" } })).toEqual(["Claude 사용량 리셋을 읽지 못했습니다"]);
  expect(lines({}, "xai")).toEqual(["Grok 리셋 쿠폰을 읽지 못했습니다"]);
  expect(lines({}, "cursor")).toEqual([]);
});

test("a Hub that sends only a count and dates still shows them", () => {
  expect(lines({ quota: { resetCredits: 2, resetCreditExpiries: [day(3)] } }, "openai")).toEqual(["리셋 1개 · 1월 3일까지", "리셋 1개 · 만료일을 읽지 못했습니다"]);
  expect(lines({ quota: { resetCredits: 0 } }, "openai")).toEqual(["쿠폰 없음"]);
});

test("a ticket that has run out is not shown as one to use", () => {
  const items = [{ name: "Old", left: 1, endsAt: new Date(2026, 11, 22).getTime() }];
  expect(lines({ tickets: { state: "read", items } })).toEqual(["쿠폰 없음"]);
});

test("an opencodex that is not asked for tickets shows only the number it tells", () => {
  const plain = { tickets: { state: "notAsked" } } as const;
  expect(lines(plain)).toEqual([]);
  expect(lines({ ...plain, quota: { resetCredits: 2 } }, "openai")).toEqual(["리셋 2개"]);
});

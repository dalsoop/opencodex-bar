import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { daysLeft, endDay, endMark, endText, endings, readEnds } from "../src/ends";
import type { Ends, HubAccount } from "../src/types";
import { useKorean } from "./locale";

beforeAll(async () => {
  // Late in the evening: the days count by the calendar and not by 24 hours.
  setSystemTime(new Date(2026, 11, 28, 23, 50));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("the line of an account names the end from seven days before", () => {
  const marks = ["2027-01-05", "2027-01-04", "2026-12-29", "2026-12-28", "2026-12-27", "2025-12-28"].map(endMark);
  expect(marks).toEqual(["", "D-7", "D-1", "오늘 만료", "만료됨", "만료됨"]);
  expect(daysLeft("2027-02-28")).toBe(62);
});

test("the detail says until when, and that it is over from the day after", () => {
  expect(endText("2027-01-27")).toBe("구독 1월 27일까지");
  expect(endText("2026-12-28")).toBe("구독 12월 28일까지");
  expect(endText("2026-12-20")).toBe("구독 12월 20일 만료됨");
  // Without the year this would read as today.
  expect(endDay("2027-12-28")).toBe("2027년 12월 28일");
});

test("the days of all accounts stand by their date, without those of accounts that are gone", async () => {
  const kept: Ends = { a: "2027-01-27", b: "2026-12-30", c: "2026-12-20", gone: "2026-12-29" };
  Object.assign(globalThis, { window: { __TAURI__: { core: { invoke: async () => kept } } } });
  await readEnds();
  const account = (ownId?: string): HubAccount => ({ flag: "ok", usable: true, ownId, label: ownId });
  const all = endings({ providers: { anthropic: [account("a"), account("b"), account("none")], cursor: [account("c"), account()] } });
  expect(all.map(({ provider, end }) => [provider, end])).toEqual([["cursor", "2026-12-20"], ["anthropic", "2026-12-30"], ["anthropic", "2027-01-27"]]);
});

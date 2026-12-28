import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { accountDates, dayAhead, dayText, daysTo, planDateMark, planDateText, readPlanDates } from "../src/planDates";
import type { HubAccount, PlanDate, PlanDates } from "../src/types";
import { useKorean } from "./locale";

beforeAll(async () => {
  // Late in the evening: the days count by the calendar and not by 24 hours.
  setSystemTime(new Date(2026, 11, 28, 23, 50));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

const payment = (next: string): PlanDate => ({ kind: "payment", paid: "2026-12-05", next });
const end = (day: string): PlanDate => ({ kind: "end", end: day });

test("the line of an account names its date from seven days before", () => {
  const marks = (dates: PlanDate[], full?: boolean) => dates.map((date) => planDateMark(date, full));
  const payments = ["2027-01-05", "2027-01-04", "2026-12-29", "2026-12-28"].map(payment);
  const ends = ["2027-01-05", "2027-01-04", "2026-12-28", "2026-12-27", "2025-12-28"].map(end);
  expect(marks(payments)).toEqual(["", "D-7", "D-1", "오늘 결제"]);
  expect(marks(ends)).toEqual(["", "D-7", "오늘 만료", "만료됨", "만료됨"]);
  // In the list of all dates every line says which kind it is.
  expect(marks(payments, true)).toEqual(["다음 결제", "다음 결제 D-7", "다음 결제 D-1", "오늘 결제"]);
  expect(marks(ends, true)).toEqual(["만료", "만료 D-7", "오늘 만료", "만료됨", "만료됨"]);
  expect(daysTo("2027-02-28")).toBe(62);
});

test("the detail says when it was paid and is paid next, or when it ends", () => {
  expect(planDateText({ kind: "payment", paid: "2026-12-28", next: "2027-01-28" })).toBe("결제일 12월 28일 · 다음 1월 28일");
  expect(planDateText(end("2027-01-27"))).toBe("1월 27일 만료");
  expect(planDateText(end("2026-12-28"))).toBe("12월 28일 만료");
  expect(planDateText(end("2026-12-20"))).toBe("12월 20일 만료됨");
  // Without the year this would read as today.
  expect(dayText("2027-12-28")).toBe("2027년 12월 28일");
});

test("the dates of all accounts stand by their day, without those of accounts that are gone", async () => {
  const kept: PlanDates = { a: payment("2027-01-27"), b: end("2026-12-30"), c: end("2026-12-20"), gone: end("2026-12-29") };
  Object.assign(globalThis, { window: { __TAURI__: { core: { invoke: async () => kept } } } });
  await readPlanDates();
  const account = (ownId?: string): HubAccount => ({ flag: "ok", usable: true, ownId, label: ownId });
  const all = accountDates({ providers: { anthropic: [account("a"), account("b"), account("none")], cursor: [account("c"), account()] } });
  expect(all.map(({ provider, date }) => [provider, dayAhead(date)])).toEqual([["cursor", "2026-12-20"], ["anthropic", "2026-12-30"], ["anthropic", "2027-01-27"]]);
});

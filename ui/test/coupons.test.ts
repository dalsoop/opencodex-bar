import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { couponText } from "../src/coupons";
import { useKorean } from "./locale";

const day = (d: number) => new Date(2027, 0, d, 9, 0).getTime();
const text = (quota: Parameters<typeof couponText>[0]) => couponText(quota, "읽지 못함");

beforeAll(async () => {
  setSystemTime(new Date(2026, 11, 23, 9, 0));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("a measured zero and an unknown count read differently", () => {
  expect(text({ resetCredits: 0 })).toBe("초기화 0회");
  expect(text({})).toBe("읽지 못함");
  expect(text(null)).toBe("읽지 못함");
});

test("tickets are shown with their expiries in local time, one that several share only once", () => {
  expect(text({ resetCredits: 2, resetCreditExpiries: [day(3), day(20)] })).toBe(
    "초기화 2회 · 만료 1월 3일 오전 9:00 · 만료 1월 20일 오전 9:00"
  );
  expect(text({ resetCredits: 2, resetCreditExpiries: [day(3), day(3)] })).toBe("초기화 2회 · 만료 1월 3일 오전 9:00");
});

test("a ticket without a known expiry says so", () => {
  expect(text({ resetCredits: 1 })).toBe("초기화 1회 · 만료일을 읽지 못했습니다");
  expect(text({ resetCredits: 2, resetCreditExpiries: [day(3)] })).toBe(
    "초기화 2회 · 만료 1월 3일 오전 9:00 · 만료일을 읽지 못했습니다"
  );
});

test("an expiry that has passed is not shown as a coming one", () => {
  const passed = new Date(2026, 11, 22).getTime();
  expect(text({ resetCredits: 1, resetCreditExpiries: [passed] })).toBe("초기화 1회 · 만료일을 읽지 못했습니다");
});

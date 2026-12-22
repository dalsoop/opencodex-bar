import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { couponText } from "../src/coupons";
import { setLocale } from "../src/i18n";

const realFetch = globalThis.fetch;
const day = (d: number) => new Date(2027, 0, d, 9, 0).getTime();

beforeAll(async () => {
  Object.assign(globalThis, {
    document: { documentElement: {}, querySelectorAll: () => [] },
    fetch: async (path: string) => new Response(Bun.file(`${import.meta.dir}/../public/${path}`)),
  });
  setSystemTime(new Date(2026, 11, 23, 9, 0));
  await setLocale("ko");
});

afterAll(() => {
  globalThis.fetch = realFetch;
  setSystemTime();
});

test("a measured zero and an unknown count read differently", () => {
  expect(couponText({ resetCredits: 0 })).toBe("리셋 쿠폰 0장");
  expect(couponText({})).toBe("리셋 쿠폰 미조회");
  expect(couponText(null)).toBe("리셋 쿠폰 미조회");
});

test("each coupon is shown with its own expiry in local time", () => {
  expect(couponText({ resetCredits: 2, resetCreditExpiries: [day(3), day(20)] })).toBe(
    "리셋 쿠폰 2장 · 1월 3일 오전 9:00 만료 · 1월 20일 오전 9:00 만료"
  );
});

test("a coupon without a known expiry says so", () => {
  expect(couponText({ resetCredits: 1 })).toBe("리셋 쿠폰 1장 · 만료일 미조회");
  expect(couponText({ resetCredits: 2, resetCreditExpiries: [day(3)] })).toBe(
    "리셋 쿠폰 2장 · 1월 3일 오전 9:00 만료 · 만료일 미조회"
  );
});

test("an expiry that has passed is not shown as a coming one", () => {
  const passed = new Date(2026, 11, 22).getTime();
  expect(couponText({ resetCredits: 1, resetCreditExpiries: [passed] })).toBe("리셋 쿠폰 1장 · 만료일 미조회");
});

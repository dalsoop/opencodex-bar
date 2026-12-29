import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { translateBackendError } from "../src/i18n";
import { accountWindows, planOf, quotaPools } from "../src/providers";
import { accountState, can, canSwitchTo, figure, gapLine, isOldReading, isUnread, providerNotice, readingNote, refreshResult, rowFigure } from "../src/state";
import type { AccountFlag, HubAccount, HubSnapshot } from "../src/types";
import recorded from "./hub-accounts.json";
import { useKorean } from "./locale";

const now = new Date(2026, 11, 28, 14, 0).getTime();
const at = (hour: number, minute = 0, day = 28) => new Date(2026, 11, day, hour, minute).getTime();
const claude = { id: "anthropic", name: "Claude", color: "", sample: [0, 0] } as const;

/** An account as the core hands it over. */
function account(flag: AccountFlag, more: Partial<HubAccount> = {}): HubAccount {
  return { flag, usable: ["ok", "warning", "stale"].includes(flag), idSuffix: "a001", ...more };
}

beforeAll(async () => {
  setSystemTime(new Date(now));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("a full account leaves the saying to its bars, and speaks only of what they do not show", () => {
  const quota = { fiveHourPercent: 100, fiveHourResetAt: at(17, 10), weeklyPercent: 100, weeklyResetAt: at(13, 0) };
  expect(accountState(account("quotaExhausted", { backAt: at(17, 10), quota })).why).toBe("");
  expect(accountState(account("rateLimited", { backAt: at(17, 10) }))).toMatchObject({
    word: "요청 제한",
    why: "요청 제한 · 17:10 초기화",
  });
  expect(accountState(account("quotaExhausted")).why).toBe("언제 다시 사용할 수 있는지 알 수 없습니다.");
});

test("a refused account says which model since when, and what is known of others", () => {
  const refused = (passes: string | null) => accountState(account("refused", { refused: { model: "opus", since: at(12, 7), passes } }));
  expect(refused(null)).toMatchObject({
    word: "요청 거부됨",
    why: "12:07부터 제공자가 Opus 요청을 거부합니다. 언제 풀리는지는 알려주지 않습니다. 다른 모델은 확인되지 않았습니다.",
  });
  expect(refused("haiku").why).toEndWith("Haiku 요청은 통과합니다.");
});

test("the provider's own sentence for a refusal stands in place of our not knowing until when", () => {
  const says = "This model is <b>unavailable</b> for $& until 18:00.";
  const { why } = accountState(account("refused", { refused: { model: "opus", since: at(12, 7), passes: "haiku", says } }));
  expect(why).toBe(`12:07부터 제공자가 Opus 요청을 거부합니다: “${says}” Haiku 요청은 통과합니다.`);
});

test("a pause by opencodex itself is told apart from one by hand, both with the way to resume", () => {
  const auto = account("paused", { hub: { pauseDetails: { reason: "organization_disabled", pausedAt: at(13, 50) } } });
  expect(accountState(auto)).toMatchObject({
    word: "자동으로 멈춤",
    why: "13:50 · 조직 비활성화",
    way: "opencodex에서 다시 켜기 ↗",
  });
  const unknown = account("paused", { hub: { pauseDetails: { reason: "a_new_reason" } } });
  expect(accountState(unknown).why).toContain("a_new_reason");
  expect(accountState(account("paused"))).toMatchObject({ word: "일시 중지", why: "opencodex에서 일시 중지한 계정입니다." });
});

test("a switch is offered wherever opencodex accepts it", () => {
  const all: AccountFlag[] = ["ok", "warning", "stale", "refused", "rateLimited", "quotaLimited", "quotaExhausted", "quotaFull", "reauth", "verify", "paused"];
  expect(all.filter((flag) => !canSwitchTo(account(flag), true))).toEqual(["verify", "paused"]);
  expect(canSwitchTo(account("ok", { active: true }), true)).toBe(false);
  expect(canSwitchTo(account("ok"), false)).toBe(false);
  expect(translateBackendError("err:switch_failed:409:account is paused")).toBe("일시 중지된 계정이라 opencodex가 전환하지 않았습니다");
  expect(translateBackendError("err:switch_failed:409:not_taken_over")).toBe("opencodex가 전환을 받아들이지 않았습니다");
  expect(translateBackendError("err:switch_failed:502:")).toBe("전환 실패 (HTTP 502)");
});

test("the window does with an account what the Hub's reader names, and nothing where an older one is silent", () => {
  expect(can(account("reauth", { can: ["signIn", "pause"] }), "signIn")).toBe(true);
  expect(can(account("reauth", { can: ["pause"] }), "signIn")).toBe(false);
  expect(can(account("reauth"), "signIn")).toBe(false);
  // Fewer than four characters of an id could mean another account.
  expect(can(account("reauth", { can: ["signIn"], idSuffix: "a01" }), "signIn")).toBe(false);
  expect(translateBackendError("err:sign_in:409:sign_in_open")).toBe("opencodex에서 시작한 로그인이 아직 열려 있습니다");
  expect(translateBackendError("err:account:502:no_answer")).toBe("계정을 바꾸지 못했습니다 (HTTP 502)");
});

test("only a block that a reading contradicts asks whether it was paid", () => {
  const said = (flag: AccountFlag) => rowFigure(account(flag, { blockEnded: true, backAt: at(17) })).word;
  expect((["rateLimited", "quotaLimited", "refused", "reauth", "paused"] as const).map(said)).toEqual(["결제했으면", "결제했으면", "요청 거부됨", "다시 로그인 필요", "일시 중지"]);
  // Simply used up: the figure and the time left stay, whatever the Hub's reader says.
  const full = { usedPercent: 100, backAt: at(16), quota: { fiveHourPercent: 100, fiveHourResetAt: at(16), weeklyPercent: 40 } };
  for (const blockEnded of [undefined, false, true]) {
    expect(rowFigure(account("quotaExhausted", { ...full, blockEnded })).windows[0]).toMatchObject({ said: "100% 사용", resetAt: at(16), aside: false });
  }
  expect(rowFigure(account("rateLimited", { backAt: at(15) }))).toEqual({ windows: [], word: "요청 제한", resetAt: at(15) });
  expect(rowFigure(account("ok", { blockEnded: true, quota: { weeklyPercent: 20 } })).windows.map((w) => w.said)).toEqual(["20% 사용"]);
});

test("numbers of an earlier time say so, why no new ones came, and from when they are", () => {
  const failed = account("warning", { quotaFailure: "rate_limited", quota: { weeklyPercent: 97, updatedAt: at(12, 7) } });
  expect(isOldReading(failed)).toBe(true);
  expect(readingNote(failed)).toBe("새로 못 읽음: 제공자의 쿼터 조회 요청 한도에 도달했습니다. 마지막 값은 12:07(1시간 전)입니다.");
  expect(readingNote(account("ok", { quota: { weeklyPercent: 5, updatedAt: at(9, 0, 27) } }))).toBe("마지막 값은 12월 27일 09:00(1일 전)입니다.");
  const fresh = account("ok", { quota: { weeklyPercent: 5, updatedAt: at(13, 50) } });
  expect([isOldReading(fresh), readingNote(fresh)]).toEqual([false, ""]);
});

test("a refresh counts what it renewed and is no success while an account stayed old", () => {
  const read = (updatedAt: number, quotaFailure?: string) => account("ok", { quota: { weeklyPercent: 1, updatedAt }, quotaFailure });
  const three = [read(now), read(now - 5_000), read(at(12, 7), "rate_limited")];
  expect(refreshResult({}, three, three, now)).toBe("3개 중 2개 갱신");
  // Accounts that are paused or that nobody asks for do not count.
  const asked = [read(now), read(at(9)), account("paused", { quotaFailure: "rate_limited" })];
  expect(refreshResult({}, asked, asked, now)).toBe("할당량 확인 완료");
  expect(refreshResult({ error: "err:http:502" }, three, three, now)).toBe("할당량 재조회에 실패했습니다");
});

test("a refresh says of an account that was used up whether it can go on again, or until when not", () => {
  const full = (idSuffix: string, hour: number) => account("quotaExhausted", { idSuffix, label: idSuffix, backAt: at(hour), quota: { fiveHourPercent: 100, updatedAt: now } });
  const free = (idSuffix: string) => account("ok", { idSuffix, label: idSuffix, quota: { weeklyPercent: 0, updatedAt: now } });
  const before = [full("a001", 17), full("b002", 19), free("c003")];
  expect(refreshResult({}, before, [free("a001"), full("b002", 19), free("c003")], now)).toBe("다시 사용할 수 있음: a001");
  expect(refreshResult({}, before, before, now)).toBe("아직 소진 상태 · 가장 빠른 초기화 17:00");
  expect(refreshResult({}, before.slice(1), before.slice(1), now)).toBe("아직 소진 상태 · 19:00 초기화");
});

/** The states of an account with 5 hours and a week: neither is full, the one, the other, both. */
const pair = (fiveHourPercent: number, weeklyPercent: number) => ({ fiveHourPercent, fiveHourResetAt: at(16), weeklyPercent, weeklyResetAt: at(17, 0, 31) });

test("in words an account names what is used of each window, which one is full until when, or what is wrong", () => {
  expect(figure(account("ok", { quota: pair(95, 31.4) }))).toBe("5시간 95% · 주간 31% 사용");
  expect(figure(account("ok", { quota: { weeklyPercent: 64 } }))).toBe("주간 64% 사용");
  expect(figure(account("quotaExhausted", { quota: pair(100, 31), backAt: at(16) }))).toBe("5시간 100% 사용 · 16:00 초기화");
  expect(figure(account("quotaExhausted", { quota: pair(8, 100), backAt: at(17, 0, 31) }))).toBe("주간 100% 사용 · 12월 31일 17:00 초기화");
  expect(figure(account("quotaExhausted", { quota: pair(100, 100), backAt: at(17, 0, 31) }))).toBe("주간 100% 사용 · 12월 31일 17:00 초기화");
  expect((["rateLimited", "refused", "reauth", "paused", "stale"] as const).map((flag) => figure(account(flag)))).toEqual(["요청 제한", "요청 거부됨", "다시 로그인 필요", "일시 중지", "할당량 미확인"]);
});

test("an account's line shows both windows by name, and lets the one step back that does not hold it", () => {
  const line = (flag: AccountFlag, more: Partial<HubAccount>) => rowFigure(account(flag, more));
  const shown = (flag: AccountFlag, more: Partial<HubAccount>) => line(flag, more).windows.map((w) => [w.label, w.said, w.resetAt, w.aside ? "aside" : ""]);
  expect(shown("ok", { quota: pair(95, 31.4) })).toEqual([["5시간", "95% 사용", at(16), ""], ["주간", "31% 사용", at(17, 0, 31), ""]]);
  expect(shown("ok", { quota: { weeklyPercent: 64, weeklyResetAt: at(18) } })).toEqual([["주간", "64% 사용", at(18), ""]]);
  // The Hub may hold the account a little longer than its window: the line counts to the later time.
  expect(shown("quotaExhausted", { quota: pair(100, 31), backAt: at(16, 5) })).toEqual([["5시간", "100% 사용", at(16, 5), ""], ["주간", "31% 사용", at(17, 0, 31), "aside"]]);
  expect(shown("quotaExhausted", { quota: pair(8, 100), backAt: at(17, 0, 31) })).toEqual([["5시간", "8% 사용", at(16), "aside"], ["주간", "100% 사용", at(17, 0, 31), ""]]);
  // Both full: the one that ends last holds it.
  expect(shown("quotaExhausted", { quota: pair(100, 100), backAt: at(17, 0, 31) }).map(([label, , , aside]) => [label, aside])).toEqual([["5시간", "aside"], ["주간", ""]]);
  expect(shown("quotaFull", { quota: { fiveHourPercent: 100, weeklyPercent: 31 } })).toEqual([["5시간", "100% 사용", undefined, ""], ["주간", "31% 사용", undefined, "aside"]]);
  expect(line("rateLimited", { quota: pair(12, 71), backAt: at(15) })).toEqual({ windows: [], word: "요청 제한", resetAt: at(15) });
  expect((["paused", "reauth", "refused"] as const).map((flag) => line(flag, { quota: pair(100, 71) }).word)).toEqual(["일시 중지", "다시 로그인 필요", "요청 거부됨"]);
  expect(line("stale", {}).word).toBe("할당량 미확인");
});

test("one line says that a provider is all used up, or that its last account nears the limit", () => {
  const line = (snapshot: HubSnapshot, accounts: HubAccount[] = []) => providerNotice(claude, snapshot, accounts);
  expect(line({ out: { anthropic: { usedUp: true, backAt: at(17, 20) } } })).toBe("Claude 모두 사용함 · 가장 빠른 초기화 17:20");
  expect(line({ out: { anthropic: { usedUp: false } } })).toBe("사용할 수 있는 Claude 계정 없음");
  const left = (five: number, week: number) => [account("paused"), account("ok", { quota: pair(five, week) })];
  expect(line({}, left(12, 79.6))).toBe("마지막 남은 Claude 계정이 주간 80% 사용 중");
  expect(line({}, left(95, 31))).toBe("마지막 남은 Claude 계정이 5시간 95% 사용 중");
  expect([line({}, left(79, 12)), line({}, [account("ok", { quota: pair(99, 99) })])]).toEqual(["", ""]);
});

test("a plan is shown by its name, with a mark while it may have changed, and never as an identifier", () => {
  const plan = (name: string, planCheck?: HubAccount["planCheck"]) => planOf(account("ok", { plan: name, planCheck }));
  expect(plan("Max 5x")).toEqual({ label: "Max 5x", note: "", checked: "" });
  expect(["g1-pro-tier", "g1-ultra-tier", "Ultra"].map((name) => plan(name)?.label)).toEqual(["Pro", "Ultra", "Ultra"]);
  expect(plan("Max 5x", { at: at(9, 5), nextBy: at(17, 5) })).toEqual({ label: "Max 5x", note: "", checked: "09:05에 확인" });
  expect(plan("Max 5x", { at: at(9, 5), nextBy: at(0, 1, 29), mayHaveChanged: true })).toMatchObject({ label: "Max 5x?", note: "요금제 확인 12월 29일 00:01" });
  expect(plan("default_claude_ai", { nextBy: at(17, 5) })).toMatchObject({ label: "요금제 확인 중", note: "요금제 확인 17:05" });
  expect(plan("default_claude_ai", { nextBy: at(13, 5) })).toMatchObject({ label: "요금제 확인 중", note: "" });
  expect(plan("")).toBeNull();
});

test("a gap says since when the accounts are missing, and that opencodex is off only when it is", () => {
  const gap = (trouble: HubSnapshot["trouble"], accounts: HubAccount[] = [account("ok", {})]): HubSnapshot => ({
    fetchedAt: new Date(at(13, 40)).toISOString(),
    error: "err:http:502",
    trouble,
    providers: accounts.length ? { anthropic: accounts } : {},
  });
  expect(gapLine(gap("late"))).toBe("계정 정보를 13:40 이후로 못 받고 있습니다");
  expect(gapLine(gap("late", []))).toBe("계정 정보를 못 받고 있습니다");
  expect(gapLine(gap("off"))).toBe("opencodex가 꺼져 있습니다");
  // Before the first answer a failed reading still counts as loading.
  expect([null, gap(null, []), gap("late", []), gap(null)].map(isUnread)).toEqual([true, true, false, false]);
});

test("a connection that a person can repair says how, without a code or an address of the request", () => {
  const codes = ["no_auth_key", "key_refused", "key_not_kept", "not_opencodex", "no_opencodex", "connect:opencodex_off", "connect:error sending request for url (http://127.0.0.1:9/x)"];
  const said = codes.map((code) => translateBackendError(`err:${code}`));
  expect(new Set(said).size).toBe(codes.length);
  for (const sentence of said) expect(sentence).not.toMatch(/err[:.]|error|127\.0\.0\.1:9/);
  expect(translateBackendError("err:no_opencodex")).toBe("이 컴퓨터에 OpenCodex가 없습니다. opencodex.me에서 받아 켜면 저절로 연결됩니다.");
});

test("every window that opencodex reports has a row", () => {
  // The document of the Hub's reader for recorded answers of opencodex with invented accounts.
  const providers = recorded.providers as unknown as Record<string, HubAccount[]>;
  for (const accounts of Object.values(providers)) {
    for (const { quota } of accounts) {
      const measured = [quota?.fiveHourPercent, quota?.weeklyPercent, quota?.monthlyPercent, ...[...(quota?.customWindows ?? []), ...(quota?.displayWindows ?? [])].map((w) => w.percent)];
      const shown = quotaPools(quota).flatMap((pool) => pool.rows.map((row) => row.used));
      expect(shown.sort()).toEqual(measured.filter((used) => used != null).sort() as number[]);
    }
  }
  const [first] = providers.anthropic;
  expect(accountWindows(first).map((w) => w.label)).toEqual(["5시간", "주간"]);
});

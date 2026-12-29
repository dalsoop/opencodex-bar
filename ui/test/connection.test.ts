import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { answering, blocked, canChangeMap, lastAnswer, listed, replaceable, shorterWindow, whyNotEverywhere, whyNotHere } from "../src/connection";
import { allTickets } from "../src/coupons";
import { t } from "../src/i18n";
import type { AccountFlag, ClientState, HubAccount, HubModel, HubSnapshot, ModelMap } from "../src/types";
import recorded from "./hub-accounts.json";
import { useKorean } from "./locale";

const now = new Date(2026, 11, 28, 14, 0).getTime();
const { models, answered, modelMap } = recorded as unknown as HubSnapshot;
const claude = models?.claude ?? [];
const model = (id: string): HubModel => claude.find((m) => m.id.endsWith(id))!;

const account = (idSuffix: string, flag: AccountFlag = "ok", more: Partial<HubAccount> = {}): HubAccount => ({
  flag, idSuffix, usable: flag === "ok", label: `${idSuffix}@example.com`, usedPercent: 10, ...more,
});
/** What the core hands over: `out` names the providers of which no account can go on. */
function snap(anthropic: HubAccount[], more: Partial<HubSnapshot> = {}): HubSnapshot {
  const providers = { anthropic, openai: [account("d001", "ok", { active: true })], xai: [account("e001", "ok", { active: true })] };
  const out = anthropic.some((a) => a.usable) ? {} : { anthropic: { usedUp: true, backAt: now + 3_600_000 } };
  return { fetchedAt: new Date(now - 60_000).toISOString(), providers, out, models, answered, modelMap, ...more };
}
const program = (more: Partial<ClientState> = {}): ClientState => ({
  client: "claude", trouble: null, route: "opencodex", other: null, model: "opus[1m]", signedIn: true, canOpencodex: true, last: null, changedElsewhere: false, ...more,
});
const used = [account("a001", "quotaExhausted", { active: true }), account("b001", "quotaExhausted")];
const inForce = (from: string, to: string, kept: string[] = []): ModelMap => ({ entries: {}, bar: { from, to, at: now, kept } });
const ASTRA = "ocx-claude-native--gpt-6.3-astra";

beforeAll(async () => {
  setSystemTime(new Date(now));
  await useKorean();
});
afterAll(() => {
  setSystemTime();
});

test("a short name in the settings means the newest listed model of that family", () => {
  expect(listed("opus[1m]", claude)?.id).toBe("claude-opus-5-6");
  expect(listed("claude-opus-5-5", claude)?.id).toBe("claude-opus-5-5");
  expect(listed("gpt-6-luna", claude)?.id).toBe("ocx-claude-native--gpt-6-luna");
  expect(listed("haiku", claude)).toBeUndefined();
  expect(listed(null, claude)).toBeUndefined();
});

test("the model that answers follows the Hub's map only for requests that reach the Hub", () => {
  const mapped = snap(used, { modelMap: inForce("*", ASTRA, ["claude-sonnet-5-6"]) });
  expect(answering(program(), mapped)).toMatchObject({ provider: "openai", model: { id: ASTRA } });
  expect(answering(program({ model: null }), mapped).provider).toBe("openai");
  expect(answering(program({ model: "sonnet" }), mapped).provider).toBe("anthropic");
  expect(answering(program({ route: "own" }), mapped).provider).toBe("anthropic");
  expect(answering(program(), snap(used, { modelMap: inForce("claude-sonnet-5-6", ASTRA) })).provider).toBe("anthropic");
  // An entry of somebody else counts too; the Hub sends its route.
  expect(answering(program({ model: "claude-opus-5-5" }), snap(used)).model?.id).toBe("ocx-claude-native--gpt-6-luna");
});

test("all accounts used up: it says until when and puts no other model forward", () => {
  const block = blocked(program(), snap(used))!;
  expect(block).toMatchObject({ mark: "막힘", title: "Claude 모두 사용함 · 가장 빠른 초기화 15:00", why: "" });
  expect(block.ways.map((way) => way.kind)).toEqual(["route"]);
  const coupon = account("c001", "quotaExhausted", { tickets: { state: "read", items: [{ left: 1 }] } });
  expect(blocked(program(), snap([...used, coupon]))?.ways.map((way) => way.kind)).toEqual(["coupons"]);
});

test("with a change of the map in force the way out of a used-up model is to undo it", () => {
  const change = snap([account("a001")], { out: { openai: { usedUp: true } }, modelMap: inForce("*", ASTRA) });
  expect(blocked(program(), change)?.ways.map((way) => way.kind)).toEqual(["undoMap"]);
  expect(whyNotEverywhere(change, model("luna"))).toBe("지금 적용 중인 변경을 먼저 되돌려야 합니다.");
});

test("a refused account blocks the refused family only, and another account is one press away", () => {
  const refused = [account("a001", "refused", { active: true, refused: { model: "opus", since: now } }), account("b001", "ok", { quota: { fiveHourPercent: 95, weeklyPercent: 5 } }), account("c001", "ok", { quota: { fiveHourPercent: 10, weeklyPercent: 40 } })];
  // The one whose fuller window has the most left.
  expect(blocked(program(), snap(refused))?.ways[0]).toMatchObject({ kind: "account", label: "c001@example.com 계정으로 전환" });
  expect(blocked(program({ model: "sonnet" }), snap(refused))).toBeNull();
});

test("a program whose account lost its sign-in leads to it here, and to opencodex's page where the reader cannot", () => {
  const ways = (more: Partial<HubAccount>) => blocked(program(), snap([account("a001", "reauth", { active: true, ...more })], { out: {} }))?.ways.map((way) => way.kind);
  expect(ways({ can: ["signIn"] })).toEqual(["signIn"]);
  expect(ways({})).toEqual(["page"]);
  // With nobody left, one that only lacks its sign-in is the way on.
  const left = snap([account("a001", "reauth", { active: true, can: ["signIn"] }), account("b001", "quotaExhausted")], { out: { anthropic: { usedUp: false } } });
  expect(blocked(program(), left)?.ways[0]).toMatchObject({ kind: "signIn", label: "다시 로그인", account: { idSuffix: "a001" } });
});

test("an opencodex that is off stops only the programs that use it, and accounts that do not come stop nobody", () => {
  const without = (trouble: HubSnapshot["trouble"]) => snap([account("a001")], { error: "err:http:502", trouble });
  expect(blocked(program(), without("off"))).toMatchObject({ mark: "꺼짐", title: "opencodex가 꺼져 있습니다", ways: [{ kind: "route" }] });
  expect(blocked(program({ route: "own" }), without("off"))).toBeNull();
  expect(whyNotEverywhere(without("off"), model("astra"))).toBe("opencodex가 켜지면 바꿀 수 있습니다.");
  for (const trouble of ["late", "error", null] as const) expect(blocked(program(), without(trouble))).toBeNull();
});

test("a choice for everybody needs the Hub's offer and leaves the entries of others alone", () => {
  expect(canChangeMap(snap(used))).toBe(true);
  expect(canChangeMap(snap(used, { modelMap: { entries: {} } }))).toBe(false);
  expect(whyNotEverywhere(snap(used, { modelMap: undefined }), model("astra"))).toBe("허브가 아직 이 변경을 받지 않습니다.");
  expect(whyNotEverywhere(snap(used), model("astra"))).toBe("");
  // claude-opus-5-5 has an entry of somebody else; the model that is asked for here comes first.
  expect(replaceable(snap(used), model("astra"), "sonnet").map((m) => m.id)).toEqual(["claude-sonnet-5-6", "claude-opus-5-6"]);
  expect(replaceable(snap(used), model("claude-opus-5-6"), null).map((m) => m.id)).toEqual(["claude-sonnet-5-6"]);
});

test("a model that takes less than the one it replaces says so, and one of unknown size does not", () => {
  expect(shorterWindow(snap(used), "*", model("astra"))).toBe(272_000);
  expect(shorterWindow(snap(used), "claude-opus-5-6", model("claude-sonnet-5-6"))).toBeNull();
  expect(shorterWindow(snap(used), "*", model("grok-9"))).toBeNull();
});

test("a program on its own provider takes only that provider's models", () => {
  expect(whyNotHere(program({ route: "own" }), model("astra"))).toBe("opencodex에 연결해야 고를 수 있습니다.");
  expect(whyNotHere(program({ route: "own" }), model("claude-opus-5-6"))).toBe("");
  expect(whyNotHere(program(), model("astra"))).toBe("");
});

test("the last answer names the account the Hub names, and nothing where it says nothing", () => {
  const known = snap([account("b002", "ok", { label: "b***@example.com" })]);
  expect(lastAnswer("claude", known)).toMatchObject({ served: "claude-opus-5-6", name: "b***@example.com" });
  expect(lastAnswer("claude", snap([account("zzzz")]))).toMatchObject({ name: "Claude", account: undefined });
  expect(lastAnswer("codex", known)).toBeNull();
});

test("a model's name takes the particle it is read with", () => {
  expect(t("ask.model", { model: "gpt-6.3-astra" })).toBe("gpt-6.3-astra로 바꿀까요?");
  expect(t("ask.model", { model: "claude-opus-5-6" })).toBe("claude-opus-5-6으로 바꿀까요?");
});

test("the coupons of all accounts stand by their end, without expired ones and with the unread named", () => {
  const ticket = (days: number) => ({ left: 1, endsAt: now + days * 86_400_000 });
  const { held, unread } = allTickets({
    providers: {
      anthropic: [account("a001", "ok", { tickets: { state: "read", items: [ticket(9), ticket(-1)] } }), account("b001", "ok", { tickets: { state: "failed" } })],
      openai: [account("d001", "ok", { quota: { resetCredits: 1, resetCreditExpiries: [now + 4 * 86_400_000] } })],
      cursor: [account("h001")],
    },
  });
  expect(held.map((h) => h.name)).toEqual(["d001@example.com", "a001@example.com"]);
  expect(unread).toEqual(["Claude b001@example.com"]);
});

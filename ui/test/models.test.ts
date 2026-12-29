import { beforeAll, expect, test } from "bun:test";
import { answersNow, choicesFor, firstChoice, found, groupsOf, inUse, offered, rowName, switchesTo, turned, usersOf } from "../src/modelRows";
import type { ClientState, HubModel, HubSnapshot, ListedModel } from "../src/types";
import { useKorean } from "./locale";

const row = (provider: string, id: string, more: Partial<ListedModel> = {}): ListedModel => ({ provider, id, name: id, on: true, used: null, in: [], ...more });
const LUNA = row("combo", "fallback-luna", { name: "gpt-6-luna" });
const PAIR = row("combo", "pair", { name: "combo/pair" });
const list = [row("openai", "gpt-6.3-astra"), row("anthropic", "claude-opus-5-6"), row("anthropic", "claude-opus-5-5", { on: false }), LUNA, PAIR, row("toy", "toy-1"), row("toy", "toy-2", { on: false })];

/** As the Hub's reader names them: Claude Code by an alias, Codex by the route. */
const claude: HubModel[] = [
  { id: "claude-opus-5-6", name: "claude-opus-5-6", provider: "anthropic", window: 1_000_000 },
  { id: "claude-sonnet-5-6", name: "claude-sonnet-5-6", provider: "anthropic", window: 1_000_000 },
  { id: "ocx-claude-native--gpt-6.3-astra", name: "gpt-6.3-astra (native)", provider: "openai" },
  { id: "ocx-claude-native--gpt-6-luna", name: "gpt-6-luna (native)", provider: "openai" },
  { id: "ocx-claude-combo--pair", name: "pair (combo)", provider: "combo" },
  { id: "ocx-claude-toy--toy-1", name: "toy-1 (toy)", provider: "toy" },
];
const codex: HubModel[] = [
  { id: "gpt-6.3-astra", provider: "openai" }, { id: "gpt-6-luna", provider: "openai" }, { id: "anthropic/claude-opus-5-6", provider: "anthropic" }, { id: "combo/pair", provider: "combo" }, { id: "toy/toy-1", provider: "toy" },
];
const snap = { providers: {}, models: { claude, codex }, modelMap: { entries: {}, bar: null } } as HubSnapshot;
const program = (client: "claude" | "codex", more: Partial<ClientState> = {}): ClientState => ({
  client, trouble: null, route: "opencodex", other: null, model: client === "claude" ? "opus[1m]" : "gpt-6.3-astra", signedIn: true, canOpencodex: true, last: null, changedElsewhere: false, ...more,
});
const both = [program("claude"), program("codex")];

beforeAll(useKorean);

test("the providers keep the Hub's order, and the combos come after them", () => {
  expect(groupsOf(list)).toEqual([
    { provider: "openai", on: 1, total: 1 }, { provider: "anthropic", on: 1, total: 2 }, { provider: "toy", on: 1, total: 2 }, { provider: "combo", on: 2, total: 2 },
  ]);
});

test("the search takes words of the model and of its provider", () => {
  expect(list.filter((r) => found(r, "claude 5-5")).map((r) => r.id)).toEqual(["claude-opus-5-5"]);
  expect(list.filter((r) => found(r, "Codex")).map((r) => r.id)).toEqual(["gpt-6.3-astra"]);
  expect(list.filter((r) => found(r, "릴레이")).length).toBe(2);
  expect(list.every((r) => found(r, ""))).toBe(true);
});

test("switching together sends only what has to change", () => {
  expect(switchesTo(false, list.filter((r) => r.provider === "toy"))).toEqual([{ provider: "toy", id: "toy-1", on: false }]);
  expect(switchesTo(true, list)).toEqual([{ provider: "anthropic", id: "claude-opus-5-5", on: true }, { provider: "toy", id: "toy-2", on: true }]);
});

test("after a broken line the way back is what the list shows as changed", () => {
  const after = list.map((r) => (r.provider === "toy" ? { ...r, on: false } : r));
  expect(turned({ models: list }, { models: after })).toEqual([{ provider: "toy", id: "toy-1", on: true }]);
  expect(turned({ models: list }, { models: list })).toEqual([]);
  expect(turned(null, null)).toEqual([]);
});

test("a model is found again in the list of each program, also a combo that stands under OpenAI's name", () => {
  expect(offered(snap, "claude", list[0])?.id).toBe("ocx-claude-native--gpt-6.3-astra");
  expect(offered(snap, "codex", list[1])?.id).toBe("anthropic/claude-opus-5-6");
  expect([offered(snap, "claude", LUNA)?.id, offered(snap, "codex", LUNA)?.id]).toEqual(["ocx-claude-native--gpt-6-luna", "gpt-6-luna"]);
  expect([offered(snap, "claude", PAIR)?.id, offered(snap, "codex", PAIR)?.id]).toEqual(["ocx-claude-combo--pair", "combo/pair"]);
  expect(offered(snap, "claude", row("toy", "toy-2"))).toBeUndefined();
  expect([LUNA, PAIR, list[1]].map(rowName)).toEqual(["gpt-6-luna", "pair", "claude-opus-5-6"]);
});

test("the row says which program it answers now, and who uses it", () => {
  expect(answersNow(snap, both, list[1]).map((s) => s.client)).toEqual(["claude"]);
  expect(answersNow(snap, both, list[0]).map((s) => s.client)).toEqual(["codex"]);
  const mapped = { ...snap, modelMap: { entries: {}, bar: { from: "*", to: "ocx-claude-native--gpt-6.3-astra", at: 1 } } };
  expect(answersNow(mapped, both, list[0]).map((s) => s.client)).toEqual(["claude", "codex"]);
  const used = row("toy", "toy-1", { used: { requests: 5, by: [{ name: "Claude Code", requests: 3 }, { name: null, requests: 2 }] }, in: ["combo:pair", "subagent", "tierModels", "modelMap"] });
  expect(usersOf(used)).toEqual(["Claude Code", "알 수 없는 프로그램", "릴레이·별명 pair", "서브에이전트", "허브 설정"]);
  expect([inUse(used), inUse(row("toy", "a")), inUse(row("toy", "a", { in: ["subagent"] })), inUse({ provider: "toy", id: "a", on: true })]).toEqual([true, false, true, false]);
});

test("a press asks for this computer first, and never puts forward what is so already", () => {
  const choices = choicesFor(snap, both, list[5]);
  expect(choices.map((c) => [c.where, c.why])).toEqual([["claude", ""], ["codex", ""], ["all", ""]]);
  expect(choices[1].model.id).toBe("toy/toy-1");
  expect(firstChoice(choices, list[5])).toBe("claude");
  // Codex has it now, so Claude Code is what is left here.
  expect(choicesFor(snap, both, list[0])[1]).toMatchObject({ where: "codex", why: "지금" });
  expect(firstChoice(choicesFor(snap, both, list[0]), list[0])).toBe("claude");
  expect(firstChoice(choicesFor(snap, both, LUNA), LUNA)).toBe("claude");
  // A program that goes to its own provider cannot take another one's model; a phone has no program at all.
  const own = choicesFor(snap, [program("claude", { route: "own" })], list[5]);
  expect(own.map((c) => [c.where, Boolean(c.why), c.text])).toEqual([["claude", true, ""], ["all", false, "이 Mac 제외"]]);
  expect(choicesFor(snap, [], list[5]).map((c) => c.where)).toEqual(["all"]);
  expect(choicesFor(snap, both, row("toy", "toy-2", { on: false }))).toEqual([]);
});

import { beforeAll, expect, test } from "bun:test";
import { customOf, lineAnswers, onGroups, onLines, plainName } from "../src/onModels";
import type { HubSnapshot, ListedModel } from "../src/types";
import { useKorean } from "./locale";

const row = (provider: string, id: string, more: Partial<ListedModel> = {}): ListedModel => ({ provider, id, name: id, on: true, ...more });
const to = (...routes: string[]) => routes.map((route) => ({ provider: route.split("/")[0], id: route.split("/")[1] }));
const ASTRA = row("openai", "gpt-6.3-astra");
const OPUS = row("anthropic", "claude-opus-5-5");
const relay = (more: Partial<ListedModel> = {}) =>
  row("combo", "first", { name: "gpt-6.3-astra", relay: { targets: to("openai/gpt-6.3-astra", "anthropic/claude-opus-5-5"), strategy: "failover", quotaOnly: true }, ...more });
const snap = (more: Partial<HubSnapshot> = {}) => ({ providers: {}, out: {}, ...more }) as HubSnapshot;

beforeAll(useKorean);

test("a model is called as people call it", () => {
  const names = ["claude-opus-5-6", "gpt-6.3-astra", "gemini-3.8-flash-lite", "grok-4.7-fast", "claude-haiku-4-5-20251001", "o5", "gpt-oss-120b", "glm-5.2", "vendor/kimi-k3", "claude-opus-5-6[1m]"].map(plainName);
  expect(names).toEqual(["Claude Opus 5.6", "GPT 6.3 Astra", "Gemini 3.8 Flash Lite", "Grok 4.7 Fast", "Claude Haiku 4.5", "o5", "GPT OSS 120B", "GLM 5.2", "Kimi K3", "Claude Opus 5.6"]);
});

test("a variant is a mark on the line of its model, and one switch turns both", () => {
  const rows = [row("xai", "grok-4.7", { window: 2_000_000 }), row("xai", "grok-4.7-fast"), row("xai", "grok-code-2", { window: 256_000 })];
  const lines = onLines(snap(), rows);
  expect(lines.map(({ name, marks, rows }) => [name, marks, rows.length])).toEqual([["Grok 4.7", ["1M", "Fast"], 2], ["Grok Code 2", [], 1]]);
  // Without its model it has a line of its own.
  expect(onLines(snap(), rows.slice(1))[0]).toMatchObject({ name: "Grok 4.7 Fast", marks: [] });
});

test("the lists of the programs tell the variants where the list itself does not", () => {
  const claude = [{ id: "claude-opus-5-6", provider: "anthropic", window: 1_000_000 }, { id: "claude-opus-5-6--fast", provider: "anthropic" }];
  const rows = [row("anthropic", "claude-opus-5-6"), row("anthropic", "claude-haiku-5-5")];
  expect(onLines(snap({ models: { claude, codex: [] } }), rows).map(({ marks }) => marks)).toEqual([["1M", "Fast"], []]);
});

test("a relay shows its chain, who answers now and when it hands over", () => {
  const own = relay();
  const custom = customOf(snap(), own);
  expect(custom).toMatchObject({ kind: "relay", inTurn: true, notes: ["한도를 다 쓰면 다음 모델로 넘깁니다.", "이 이름의 원래 모델 대신 답합니다. 원래 모델은 목록에 나오지 않습니다."] });
  expect(custom?.steps.map(({ name, now }) => [name, now])).toEqual([["GPT 6.3 Astra", true], ["Claude Opus 5.5", false]]);
  const out = snap({ out: { openai: { usedUp: true } } });
  expect(customOf(out, own)?.steps.map(({ now }) => now)).toEqual([false, true]);
  expect(lineAnswers(out, own, customOf(out, own))).toBe(true);
  const none = snap({ out: { openai: { usedUp: true }, anthropic: { usedUp: true } } });
  expect(customOf(none, own)?.steps.some(({ now }) => now)).toBe(false);
  expect(lineAnswers(none, own, customOf(none, own))).toBe(false);
});

test("a relay that hands over for a used-up quota alone stays where the sign-ins are lost", () => {
  const lost = snap({ out: { openai: { usedUp: false } } });
  expect(customOf(lost, relay())?.steps.some(({ now }) => now)).toBe(false);
  expect(lineAnswers(lost, relay(), customOf(lost, relay()))).toBe(false);
  const any = relay({ relay: { targets: to("openai/gpt-6.3-astra", "anthropic/claude-opus-5-5"), strategy: "failover" } });
  expect(customOf(lost, any)).toMatchObject({ notes: ["답하지 못하면 다음 모델로 넘깁니다.", expect.any(String)] });
  expect(customOf(lost, any)?.steps.map(({ now }) => now)).toEqual([false, true]);
});

test("a relay that picks one for each request names none as the one that answers now", () => {
  const mixed = relay({ name: "combo/mixed", relay: { targets: to("xai/grok-4.7", "openai/gpt-6.3-astra"), strategy: "round-robin" } });
  const custom = customOf(snap(), mixed);
  expect(custom).toMatchObject({ inTurn: false, notes: ["요청마다 이 중 하나가 답합니다."] });
  expect(custom?.steps.some(({ now }) => now)).toBe(false);
});

test("of a combo that nobody explains nothing is claimed but whose name it took", () => {
  const untold = relay({ relay: undefined });
  expect(customOf(snap(), untold)).toEqual({ kind: undefined, steps: [], inTurn: false, notes: ["이 이름의 원래 모델 대신 답합니다. 원래 모델은 목록에 나오지 않습니다."] });
  expect(customOf(snap(), row("combo", "pair", { name: "combo/pair" }))?.notes).toEqual([]);
  expect(lineAnswers(snap({ out: { openai: { usedUp: true } } }), untold, customOf(snap(), untold))).toBe(true);
});

test("the marks: another name for one model, one that a person added, and none on an ordinary model", () => {
  const quick = row("combo", "quick", { name: "combo/quick", relay: { targets: to("openai/gpt-6.3-astra"), strategy: "failover" } });
  expect(customOf(snap(), quick)).toMatchObject({ kind: "alias", notes: [], steps: [{ name: "GPT 6.3 Astra", now: false }] });
  const named = row("xai", "grok-4.7", { alias: "fastest" });
  expect(customOf(snap(), named)).toMatchObject({ kind: "alias", steps: [{ name: "Grok 4.7" }] });
  expect(onLines(snap(), [named, quick]).map(({ name }) => name)).toEqual(["fastest", "quick"]);
  expect(customOf(snap(), row("local-llm", "qwen", { custom: true }))?.kind).toBe("byHand");
  expect(customOf(snap(), ASTRA)).toBeNull();
});

test("what a person made comes first, then the providers in opencodex's order", () => {
  const rows = [ASTRA, OPUS, relay()];
  expect(onGroups(snap(), onLines(snap(), rows)).map(({ name, lines }) => [name, lines.length])).toEqual([["릴레이·별명", 1], ["Codex", 1], ["Claude", 1]]);
});

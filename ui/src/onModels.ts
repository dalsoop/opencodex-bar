import { t } from "./i18n";
import { groupName, offered, rowKey, rowName } from "./modelRows";
import type { HubAccount, HubSnapshot, ListedModel, ProviderId } from "./types";

type Snap = HubSnapshot | null;

/** The names that are written in capitals. */
const WORDS: Readonly<Record<string, string>> = { gpt: "GPT", glm: "GLM", oss: "OSS", llm: "LLM", ai: "AI" };
const FAST = /-{1,2}fast$/;

/** A model as people call it: "claude-opus-5-6" is Claude Opus 5.6. The date of a release says nothing to them. */
export function plainName(id: string): string {
  const parts = id.replace(/^.*\//, "").replace(/\[\w+\]$/, "").split("-").filter((part) => part && !/^\d{6,8}$/.test(part));
  const words = parts.reduce<string[]>((said, part) => {
    const last = said.at(-1) ?? "";
    if (/^\d{1,2}$/.test(part) && /^\d{1,2}$/.test(last)) said[said.length - 1] = `${last}.${part}`;
    else said.push(WORDS[part] ?? (/^o\d/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)));
    return said;
  }, []);
  return words.join(" ").replace(/(\d)([bm])$/i, (_, digit: string, unit: string) => digit + unit.toUpperCase()) || id;
}

/** One line of what is switched on: a model with its variants, or an entry that a person made. */
export interface OnLine {
  key: string;
  /** What its switch turns, the model itself first. */
  rows: ListedModel[];
  on: boolean;
  name: string;
  /** Its variants. */
  marks: string[];
}

const LONG = 1_000_000;

/** The lines of these rows, a variant with a name of its own on the line of its model. */
export function onLines(snap: Snap, rows: readonly ListedModel[]): OnLine[] {
  const shown = new Map(rows.map((row) => [rowKey(row), row]));
  const baseOf = (row: ListedModel): ListedModel | undefined =>
    row.provider === "combo" || !FAST.test(row.id) ? undefined : shown.get(rowKey({ ...row, id: row.id.replace(FAST, "") }));
  return rows.flatMap((row) => {
    if (baseOf(row)) return [];
    const variants = rows.filter((other) => baseOf(other) === row);
    const listed = offered(snap, "claude", row);
    const names = snap?.models?.claude ?? [];
    const fast = variants.some(({ on }) => on || !row.on) || row.fast || (listed && names.some(({ id }) => id === `${listed.id}--fast`));
    const long = (row.window ?? listed?.window ?? 0) >= LONG;
    const own = row.provider === "combo" && !tookName(row) ? rowName(row) : plainName(rowName(row));
    return [{ key: rowKey(row), rows: [row, ...variants], on: row.on, name: row.alias || own, marks: [long ? "1M" : "", fast ? "Fast" : ""].filter(Boolean) }];
  });
}

/** One model behind an entry that a person made. */
export interface Step {
  provider: ProviderId;
  name: string;
  /** Whether an account of its provider can answer now. */
  answers: boolean;
  /** It answers what is asked now. */
  now: boolean;
}

export interface Custom {
  /** Absent for a combo of which opencodex's reader does not say what it consists of. */
  kind?: "relay" | "alias" | "byHand";
  steps: Step[];
  /** The models are asked one after the other. */
  inTurn: boolean;
  /** Said under the chain. */
  notes: string[];
}

const answers = (snap: Snap, provider: ProviderId): boolean => !snap?.out?.[provider];

/** A combo with such a name took it from one of OpenAI's own models: opencodex lists that model no more, and who asks for it gets the combo. */
const TAKEN = /^(gpt|o1|o3|o4|codex)-/;
const tookName = ({ provider, name }: ListedModel): boolean => provider === "combo" && TAKEN.test(name ?? "");

/** What an entry consists of that no provider lists by itself; null for an ordinary model. */
export function customOf(snap: Snap, row: ListedModel): Custom | null {
  const step = (provider: ProviderId, id: string): Step => ({ provider, name: plainName(id), answers: answers(snap, provider), now: false });
  if (row.provider !== "combo") {
    if (row.alias) return { kind: "alias", steps: [step(row.provider, row.id)], inTurn: false, notes: [] };
    return row.custom ? { kind: "byHand", steps: [], inTurn: false, notes: [] } : null;
  }
  const { targets = [], strategy, quotaOnly } = row.relay ?? {};
  const steps = targets.map(({ provider, id }) => step(provider, id));
  const relay = steps.length > 1;
  const inTurn = relay && strategy === "failover";
  // One that hands over for a used-up quota alone stays with a model whose accounts are missing for another reason.
  const asked = steps.find((one) => one.answers || (quotaOnly && !snap?.out?.[one.provider]?.usedUp));
  if (inTurn && asked?.answers) asked.now = true;
  const over = relay ? t(inTurn ? (quotaOnly ? "on.whenUsedUp" : "on.whenFails") : "on.oneOf") : "";
  const kind = relay ? "relay" : steps.length ? "alias" : undefined;
  return { kind, steps, inTurn, notes: [over, tookName(row) ? t("on.tookName") : ""].filter(Boolean) };
}

/** Whether anybody behind the line can answer now. */
export function lineAnswers(snap: Snap, { provider }: ListedModel, custom: Custom | null): boolean {
  if (provider !== "combo") return answers(snap, provider);
  return !custom?.steps.length || custom.steps.some((one) => (custom.inTurn ? one.now : one.answers));
}

export interface OnGroup {
  provider: ProviderId;
  name: string;
  lines: OnLine[];
  accounts: HubAccount[];
}

/** What is on by provider. The entries that a person made come first, so that none passes for a model. */
export function onGroups(snap: Snap, lines: readonly OnLine[]): OnGroup[] {
  const providers = [...new Set(lines.map(({ rows }) => rows[0].provider))].sort((a, b) => Number(b === "combo") - Number(a === "combo"));
  return providers.map((provider) => ({
    provider,
    name: groupName(provider),
    lines: lines.filter(({ rows }) => rows[0].provider === provider),
    accounts: snap?.providers?.[provider] ?? [],
  }));
}

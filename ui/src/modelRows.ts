import { answering, listed, modelsFor, PROGRAMS, whyNotEverywhere, whyNotHere } from "./connection";
import { t } from "./i18n";
import { getProviderDef } from "./providers";
import type { ClientId, ClientState, HubModel, HubSnapshot, ListedModel, ModelList, ModelSwitch, ProviderId } from "./types";

type Snap = HubSnapshot | null;

/** Which models are shown, by opencodex's own filter. */
export type Filter = "all" | "on" | "off";
/** For whom a chosen model answers: new sessions of one program here, or Claude's requests on every computer. */
export type Where = ClientId | "all";

export const rowKey = (row: { provider: ProviderId; id: string }): string => `${row.provider}/${row.id}`;

/** Combos stand among the providers, as on opencodex's page, under a name that says what they are. */
export const groupName = (provider: ProviderId): string => (provider === "combo" ? t("models.custom") : getProviderDef(provider).name);

export interface Group {
  provider: ProviderId;
  on: number;
  total: number;
}

/** The providers in the order in which opencodex lists them, and the combos made of their models after them. */
export function groupsOf(models: readonly ListedModel[]): Group[] {
  const groups = new Map<ProviderId, Group>();
  for (const { provider, on } of models) {
    const group = groups.get(provider) ?? { provider, on: 0, total: 0 };
    group.total += 1;
    if (on) group.on += 1;
    groups.set(provider, group);
  }
  return [...groups.values()].sort((a, b) => Number(a.provider === "combo") - Number(b.provider === "combo"));
}

/** What the search leaves: every word of it stands in the model's name or in its provider's. */
export function found(row: ListedModel, query: string): boolean {
  const text = `${row.name ?? ""} ${row.id} ${groupName(row.provider)} ${row.provider}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** The switches that have to change so that every one of the rows is on, or off. */
export const switchesTo = (on: boolean, rows: readonly ListedModel[]): ModelSwitch[] =>
  rows.filter((row) => row.on !== on).map(({ provider, id }) => ({ provider, id, on }));

/** The switches that differ between two readings, as they stood in the first. */
export const turned = (before: ModelList | null, now: ModelList | null): ModelSwitch[] => {
  const held = new Map((now?.models ?? []).map((row) => [rowKey(row), row.on]));
  return (before?.models ?? []).filter((row) => held.has(rowKey(row)) && held.get(rowKey(row)) !== row.on).map(({ provider, id, on }) => ({ provider, id, on }));
};

/** Who asked for the model lately, or which setting of the Hub names it. Empty when nobody does. */
export function usersOf(row: ListedModel): string[] {
  const settings = (row.in ?? []).map((name) => {
    if (name.startsWith("combo:")) return `${t("models.custom")} ${name.slice("combo:".length)}`;
    return t(name === "subagent" ? "use.subagent" : "use.setting");
  });
  return [...new Set([...(row.used?.by ?? []).map((by) => by.name ?? t("use.unknown")), ...settings])];
}

export const inUse = (row: ListedModel): boolean => Boolean(row.used) || Boolean(row.in?.length);

/** What stands in the row. The Hub calls a combo by the name that programs ask for, such as "combo/fast". */
export const rowName = (row: ListedModel): string => (row.name ?? row.id).replace(/^combo\//, "");

/** The model as a program's own list has it, under that program's name for it. Absent when the program cannot ask for it. */
export function offered(snap: Snap, client: ClientId, row: ListedModel): HubModel | undefined {
  // A combo can stand under the name of one of OpenAI's own models, and takes its place in every list.
  const asOwn = row.provider === "combo" && row.name && !row.name.includes("/");
  const [provider, id] = asOwn ? ["openai", row.name] : [row.provider, row.id];
  const own = modelsFor(snap, client).filter((m) => m.provider === provider);
  return own.find((m) => m.id === id) ?? own.find((m) => m.id === `${provider}/${id}` || m.id.endsWith(`--${id}`));
}

/** The programs of this computer that this model answers now. */
export const answersNow = (snap: Snap, programs: readonly ClientState[], row: ListedModel): ClientState[] =>
  programs.filter((state) => {
    if (state.trouble || state.route === "other") return false;
    const model = answering(state, snap).model;
    return Boolean(model) && model?.id === offered(snap, state.client, row)?.id;
  });

export interface Choice {
  where: Where;
  title: string;
  /** What narrows it. */
  text: string;
  /** Why it cannot be chosen now; empty when it can. */
  why: string;
  model: HubModel;
}

/** For whom the model can answer, this computer first. None for a model that no program can ask for. */
export function choicesFor(snap: Snap, programs: readonly ClientState[], row: ListedModel): Choice[] {
  const now = answersNow(snap, programs, row);
  const here = programs.flatMap((state) => {
    const model = state.trouble ? undefined : offered(snap, state.client, row);
    if (!model) return [];
    const title = t("pick.here", { program: PROGRAMS[state.client].name });
    return [{ where: state.client, title, text: "", why: now.includes(state) ? t("prog.now") : whyNotHere(state, model), model }];
  });
  const model = offered(snap, "claude", row);
  if (!model) return here;
  const claude = programs.find((state) => state.client === "claude" && !state.trouble);
  const text = claude && claude.route !== "opencodex" ? t("pick.allButHere") : "";
  return [...here, { where: "all", title: t("pick.all"), text, why: whyNotEverywhere(snap, model), model }];
}

/** What is chosen when the question opens: new sessions of the model's own program here, else of the other one. */
export function firstChoice(choices: readonly Choice[], row: ListedModel): Where | undefined {
  const free = choices.filter((choice) => !choice.why);
  const own = free.find((choice) => choice.where !== "all" && PROGRAMS[choice.where].provider === row.provider);
  return (own ?? free[0])?.where;
}

/** The model that this computer's Claude Code asks for, which is the first one to be replaced. */
export const askedHere = (programs: readonly ClientState[]): string | null => programs.find((state) => state.client === "claude")?.model ?? null;

/** The name of a model behind an id of the Hub's model map. */
export const mappedName = (snap: Snap, id: string): HubModel => listed(id, modelsFor(snap, "claude")) ?? { id, provider: "" };

import { t } from "./i18n";
import { displayName, getProviderDef } from "./providers";
import { accountState, can, canSwitchTo, outLine } from "./state";
import type {
  Answered,
  ClientId,
  ClientState,
  HubAccount,
  HubModel,
  HubSnapshot,
  MapChange,
  ProviderId,
} from "./types";

/** Every Claude model, in the Hub's model map. */
export const ALL_CLAUDE = "*";

export const PROGRAMS: Readonly<Record<ClientId, { name: string; provider: ProviderId }>> = {
  claude: { name: "Claude Code", provider: "anthropic" },
  codex: { name: "Codex", provider: "openai" },
};

type Snap = HubSnapshot | null;

const accountsOf = (snap: Snap, provider: ProviderId): HubAccount[] => snap?.providers?.[provider] ?? [];

/** The models a program can ask for, those of its own provider first. */
export function modelsFor(snap: Snap, client: ClientId): HubModel[] {
  const models = snap?.models?.[client] ?? [];
  const own = (m: HubModel): boolean => m.provider === PROGRAMS[client].provider;
  return [...models.filter(own), ...models.filter((m) => !own(m))];
}
/** A model without its provider, which the list says already ("gpt-6.3-astra (native)", "xai/grok-4.7"). */
export const modelName = (model: HubModel): string => (model.name || model.id).replace(/^.*\//, "").replace(/ \([^)]*\)$/, "");

/** The version in a model's name, by which a newer model comes before an older one. A date is none. */
const versionOf = (name: string): number =>
  Number(name.match(/(?:^|\D)(\d{1,2}(?:[.-]\d{1,2})?)(?!\d)/)?.[1].replace("-", ".") ?? 0);

/** The listed model behind the name in a program's settings, which can be a short one such as `opus[1m]`. */
export function listed(name: string | null, models: readonly HubModel[]): HubModel | undefined {
  const asked = (name ?? "").replace(/\[\w+\]$/, "");
  if (!asked) return undefined;
  const same = models.find((m) => m.id === asked || m.name === asked || m.id.endsWith(`--${asked}`));
  if (same || !/^[a-z]+$/.test(asked)) return same;
  const family = models.filter((m) => m.id.startsWith(`claude-${asked}-`));
  return family.sort((a, b) => versionOf(b.id) - versionOf(a.id))[0];
}

/** The change of the model map made from this app, on whichever computer. */
export const mapChange = (snap: Snap): MapChange | null => snap?.modelMap?.bar ?? null;

/** Whether the Hub lets this app change its model map. */
export const canChangeMap = (snap: Snap): boolean => snap?.modelMap != null && "bar" in snap.modelMap;

/** opencodex does not run. That this app gets no accounts says nothing about the programs. */
export const isOff = (snap: Snap): boolean => snap?.trouble === "off";

/** The model that answers a program's new sessions, as far as its settings and the Hub's map tell. */
export function answering(state: ClientState, snap: Snap): { model?: HubModel; provider: ProviderId } {
  const models = modelsFor(snap, state.client);
  const asked = listed(state.model, models);
  const own = { model: asked, provider: asked?.provider ?? PROGRAMS[state.client].provider };
  if (state.client !== "claude" || state.route !== "opencodex" || own.provider !== "anthropic") return own;
  const change = mapChange(snap);
  const covered = change && (change.from === ALL_CLAUDE ? !change.kept?.includes(asked?.id ?? "") : change.from === asked?.id);
  const to = covered ? change.to : asked && snap?.modelMap?.entries?.[asked.id];
  const model = to ? listed(to.split("/").pop() ?? to, models) : undefined;
  return model ? { model, provider: model.provider } : own;
}

export type Way =
  | { kind: "route" | "coupons" | "undoMap"; label: string }
  | { kind: "account"; label: string; provider: ProviderId; account: HubAccount; name: string }
  | { kind: "signIn"; label: string; provider: ProviderId; account: HubAccount }
  | { kind: "page"; label: string; provider: ProviderId };

/** What keeps a program from getting an answer, and what helps. */
export interface Block {
  mark: string;
  title: string;
  why: string;
  ways: Way[];
}

const leastUsed = (accounts: HubAccount[]): HubAccount | undefined =>
  accounts.filter((a) => a.usable && canSwitchTo(a, true)).sort((a, b) => (a.usedPercent ?? 0) - (b.usedPercent ?? 0))[0];

export function blocked(state: ClientState, snap: Snap): Block | null {
  if (state.trouble || state.route !== "opencodex" || !snap) return null;
  const program = PROGRAMS[state.client].name;
  const toOwn: Way = { kind: "route", label: t("prog.toOwn") };
  if (isOff(snap)) return { mark: t("mark.off"), title: t("gap.off"), why: t("block.offWhy", { program }), ways: [toOwn] };
  const { provider, model } = answering(state, snap);
  const accounts = accountsOf(snap, provider);
  const name = getProviderDef(provider).name;
  const out = snap.out?.[provider];
  if (out) {
    const tickets = accounts.some((a) => a.tickets?.items?.length || a.quota?.resetCredits);
    const changed = state.client === "claude" && mapChange(snap);
    // Another model is his to choose in the tab for models; none is put forward here.
    const ways: Way[] = changed ? [{ kind: "undoMap", label: t("action.undo") }] : [];
    const signedOut = accounts.find((a) => a.flag === "reauth" && can(a, "signIn"));
    if (signedOut) ways.push({ kind: "signIn", label: t("act.signIn"), provider, account: signedOut });
    if (tickets) ways.push({ kind: "coupons", label: t("block.coupons") });
    if (!ways.length) ways.push(toOwn);
    return {
      mark: t("mark.out"),
      title: outLine(name, out),
      why: out.backAt ? "" : t("block.backUnknown"),
      ways,
    };
  }
  const active = accounts.find((a) => a.active);
  // A refusal is for one model family; another family of the same account goes through.
  const family = active?.refused?.model;
  const hit = active?.flag === "reauth" || (active?.flag === "refused" && (!model || !family || model.id.includes(family)));
  if (!active || !hit) return null;
  const other = leastUsed(accounts);
  const said = accountState(active);
  return {
    mark: t("mark.refused"),
    title: t(active.flag === "reauth" ? "block.signedOut" : "block.refused", { name: displayName(active) }),
    why: active.flag === "reauth" ? t("block.signedOutWhy") : said.why,
    ways: [
      ...(other ? [{ kind: "account", label: t("block.switchTo", { name: displayName(other) }), provider, account: other, name: displayName(other) } as const] : []),
      active.flag === "reauth" && can(active, "signIn")
        ? { kind: "signIn", label: t("act.signIn"), provider, account: active }
        : { kind: "page", label: said.way, provider },
    ],
  };
}

/** Which model answered last, and with which account, as far as the Hub knows. */
export function lastAnswer(client: ClientId, snap: Snap): { asked: string; served: string; provider: ProviderId; account?: HubAccount; name: string; at: number } | null {
  const last: Answered | null | undefined = snap?.answered?.[client];
  if (!last?.served || !last.at) return null;
  const accounts = accountsOf(snap, last.provider ?? "");
  const account = accounts.find((a) => last.idSuffix && a.idSuffix === last.idSuffix);
  const name = account ? displayName(account) : getProviderDef(last.provider ?? "").name;
  return { asked: last.asked ?? "", served: last.served, provider: last.provider ?? "", account, name, at: last.at };
}

/** Why a model cannot be chosen for new sessions of this computer; empty when it can. */
export function whyNotHere(state: ClientState, model: HubModel): string {
  return state.route === "own" && model.provider !== PROGRAMS[state.client].provider ? t("pick.needsOpencodex") : "";
}

/** The models whose requests the chosen one can answer on every computer, the one that is asked for first. */
export function replaceable(snap: Snap, to: HubModel, mine: string | null): HubModel[] {
  const taken = snap?.modelMap?.entries ?? {};
  const models = modelsFor(snap, "claude");
  const asked = listed(mine, models) ?? listed(snap?.answered?.claude?.asked ?? null, models);
  const free = models.filter((m) => m.provider === "anthropic" && m.id !== to.id && !(m.id in taken));
  return [...free.filter((m) => m === asked), ...free.filter((m) => m !== asked)];
}

/** The tokens a conversation can have at most to go on with a model that takes less than those it replaces; else null. */
export function shorterWindow(snap: Snap, from: string, to: HubModel): number | null {
  const replaced = modelsFor(snap, "claude").filter((m) => (from === ALL_CLAUDE ? m.provider === "anthropic" : m.id === from));
  return to.window && replaced.some((m) => (m.window ?? 0) > to.window!) ? to.window : null;
}

/** Why the chosen model cannot answer on every computer; empty when it can. */
export function whyNotEverywhere(snap: Snap, to: HubModel): string {
  if (isOff(snap)) return t("pick.off");
  if (!canChangeMap(snap)) return t("pick.notOffered");
  if (mapChange(snap)) return t("pick.undoFirst");
  if (!replaceable(snap, to, null).length) return t("pick.nothingToReplace");
  return "";
}

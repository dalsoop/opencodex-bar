import { ALL_CLAUDE, PROGRAMS, isOff, mapChange, modelName, replaceable, shorterWindow } from "./connection";
import { byId, el, providerIcon, redraw } from "./dom";
import { getLocale, t, translateBackendError } from "./i18n";
import {
  answersNow,
  askedHere,
  choicesFor,
  firstChoice,
  found,
  groupName,
  groupsOf,
  inUse,
  mappedName,
  rowKey,
  rowName,
  switchesTo,
  turned,
  usersOf,
  type Choice,
  type Filter,
  type Group,
  type Where,
} from "./modelRows";
import { customOf, type OnLine } from "./onModels";
import { customBadge, drawOn } from "./onPane";
import { askActs, box, button, forgetProblem, isBusy, oneLine, problemBox, run, sayProblem, undoMap, type Host } from "./parts";
import { changeProgram, doneBox, programs } from "./programs";
import { clock } from "./providers";
import { changeModelList, changeModelMap, modelList } from "./tauri";
import type { HubSnapshot, ListedModel, ModelList, ModelListWish, ModelSwitch, ProviderId } from "./types";

let list: ModelList | null = null;
/** Why the list could not be read the last time. */
let unread = "";
/** The providers whose models are unfolded; at first the one that answers now. */
let unfolded: Set<ProviderId> | null = null;
let filter: Filter = "all";
/** Every model that opencodex lists, or what is switched on. The one chosen last comes back with the window. */
type View = "all" | "on";
const VIEW_KEY = "models.view";
let view: View = readView();
let query = "";
/** Switched since the filter was set: such a row stays under the pointer, also when the filter would hide it now. */
const touched = new Set<string>();
/** The switches that were pressed and not answered yet. They show at once what was asked for. */
const wanted = new Map<string, ModelSwitch>();
let sending: Promise<void> | null = null;
/** What takes the last "모두 켜기" or "모두 끄기" of a provider back. */
const undo = new Map<ProviderId, ModelListWish>();
/** The provider whose switches are being changed together. */
let changing: ProviderId | null = null;
/** The model that is asked about, for whom it shall answer, and in place of which other one. */
let ask: { key: string; where: Where; from: string } | null = null;

/** A window without a store of its own begins with the whole list. */
function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "on" ? "on" : "all";
  } catch {
    return "all";
  }
}

function chooseView(chosen: View): void {
  view = chosen;
  try {
    localStorage.setItem(VIEW_KEY, chosen);
  } catch {
    // Then it lasts as long as the window.
  }
}

const rows = (): ListedModel[] => (list?.models ?? []).map((row) => ({ ...row, on: wanted.get(rowKey(row))?.on ?? row.on }));
const shownRows = (): ListedModel[] => {
  const which = view === "on" ? "on" : filter;
  return rows().filter((row) => found(row, query) && (which === "all" || row.on === (which === "on") || touched.has(rowKey(row))));
};

export async function readModels(): Promise<void> {
  // An older answer must not turn a switch back that was pressed since.
  if (sending || isBusy()) return;
  try {
    const read = await modelList();
    if (!sending && !isBusy()) list = read;
    unread = "";
  } catch (e) {
    unread = String(e);
  }
}

const isGap = (error: string): boolean => /^err:(connect:|http:5)/.test(error);

/** The list did not come the last time, and may the next time. */
export const isListLate = (): boolean => isGap(unread);

/** What the tab says beside its name: that another model answers for Claude, on every computer. */
export const modelsMark = (snap: HubSnapshot | null): HTMLElement | null => (mapChange(snap) ? el("span", "mark", t("mark.changed")) : null);

/** Forgets the open question when the tab is left. */
export function leaveModels(): void {
  ask = null;
  touched.clear();
}

function show(host: Host, change: () => void): void {
  change();
  touched.clear();
  ask = null;
  host.redraw();
}

/* ── switches ── */

/** Makes the change and shows what the Hub holds afterwards. `back` is what takes it back, also when only a part went through. */
async function change(wish: ModelListWish): Promise<{ back: ModelListWish | null; failed: string }> {
  const before = list;
  try {
    const answer = await changeModelList(wish);
    list = answer;
    return { back: answer.undo ? { undo: answer.undo } : null, failed: answer.error ? `err:model_list:409:${answer.error}` : "" };
  } catch (e) {
    // The line can break after the Hub took the change: only the list says what stands now.
    list = await modelList().catch(() => before);
    const back = "changes" in wish ? turned(before, list) : [];
    const done = "changes" in wish ? back.length === wish.changes.length : "newModels" in wish && list?.newModels === wish.newModels;
    return { back: back.length ? { changes: back } : null, failed: done ? "" : String(e) };
  }
}

/** Sends what was pressed, and what was pressed meanwhile after it. */
async function sendWanted(host: Host): Promise<void> {
  while (wanted.size) {
    const batch = [...wanted];
    const { failed } = await change({ changes: batch.map(([, wish]) => wish) });
    if (failed) sayProblem(failed);
    for (const [key, wish] of batch) if (wanted.get(key) === wish) wanted.delete(key);
    host.redraw();
  }
}

/** Turns one model, or a model together with its variants. */
function toggle(host: Host, on: boolean, turnedRows: readonly ListedModel[]): void {
  forgetProblem();
  for (const row of turnedRows) {
    touched.add(rowKey(row));
    wanted.set(rowKey(row), { provider: row.provider, id: row.id, on });
  }
  sending ??= sendWanted(host).finally(() => (sending = null));
  host.redraw();
}

/** Switches a provider's models together, or takes that back. */
function switchGroup(host: Host, provider: ProviderId, wish: ModelListWish): void {
  if (isBusy()) return;
  changing = provider;
  void run(host, async () => {
    await sending;
    if ("changes" in wish) for (const each of wish.changes) touched.add(rowKey(each));
    const { back, failed } = await change(wish);
    changing = null;
    const takenBack = undo.get(provider) === wish;
    if (back && !takenBack) undo.set(provider, back);
    else if (!failed) undo.delete(provider);
    if (failed) throw failed;
  });
}

function switchButton(host: Host, on: boolean, label: string, key: string, act: () => void): HTMLButtonElement {
  const node = button(on ? "switch on" : "switch", "", key, act);
  node.setAttribute("role", "switch");
  node.setAttribute("aria-checked", String(on));
  node.setAttribute("aria-label", label);
  node.disabled ||= isOff(host.snapshot());
  return node;
}

/* ── the question for whom a model answers ── */

function open(host: Host, row: ListedModel, choices: Choice[]): void {
  const key = rowKey(row);
  const where = firstChoice(choices, row);
  forgetProblem();
  const model = choices[0]?.model;
  ask = ask?.key === key || !where || !model ? null : { key, where, from: replaceable(host.snapshot(), model, askedHere(programs()))[0]?.id ?? "" };
  host.redraw();
  document.querySelector("#view-models .ask")?.scrollIntoView({ block: "nearest" });
}

async function confirmed(host: Host, chosen: Choice, from: string): Promise<void> {
  const { where, model } = chosen;
  const done =
    where === "all"
      ? await run(host, async () => host.setSnapshot(await changeModelMap({ from, to: model.id, was: null })))
      : await changeProgram(host, where, { model: model.id });
  if (!done) return;
  ask = null;
  host.redraw();
}

function choiceButton(host: Host, { where, title, text, why }: Choice): HTMLElement {
  const on = ask?.where === where;
  const node = button(on ? "pick on" : "pick", "", `for-${where}`, () => {
    if (ask) ask.where = where;
    host.redraw();
  });
  node.setAttribute("role", "radio");
  node.setAttribute("aria-checked", String(on));
  node.disabled ||= Boolean(why);
  const more = why || text;
  node.append(el("span", "rad"), box("pick-text", el("b", "", title), more ? el("small", "", more) : null));
  return node;
}

function fromSelect(host: Host, { model }: Choice): HTMLElement {
  const select = el("select", "input");
  select.dataset.key = "from";
  for (const m of replaceable(host.snapshot(), model, askedHere(programs()))) select.append(new Option(modelName(m), m.id, false, m.id === ask?.from));
  if (model.provider !== "anthropic") select.append(new Option(t("pick.everyClaude"), ALL_CLAUDE, false, ask?.from === ALL_CLAUDE));
  select.onchange = () => {
    if (ask) ask.from = select.value;
    host.redraw();
  };
  const label = el("label", "from");
  label.append(el("span", "", t("pick.from")), select);
  return label;
}

/** What the choice reaches besides new sessions. */
function reach(snap: HubSnapshot | null, { where, model }: Choice): string[] {
  if (where === "codex") return [t("ask.reopen")];
  if (where !== "all") return [];
  const most = shorterWindow(snap, ask?.from ?? "", model);
  const size = most && new Intl.NumberFormat(getLocale(), { notation: "compact" }).format(most);
  return [t("pick.running"), size ? t("pick.window", { size }) : ""].filter(Boolean);
}

function askBox(host: Host, row: ListedModel, choices: Choice[]): HTMLElement {
  const chosen = choices.find((choice) => choice.where === ask?.where && !choice.why);
  const parts = choices.flatMap((choice) => [choiceButton(host, choice), choice === chosen && choice.where === "all" ? fromSelect(host, choice) : null]);
  const notes = chosen ? reach(host.snapshot(), chosen) : [];
  const acts = askActs(
    t("prog.change"),
    () => show(host, () => {}),
    () => chosen && void confirmed(host, chosen, ask?.from ?? "")
  );
  if (!chosen) acts.querySelector<HTMLButtonElement>(".main")!.disabled = true;
  return box("ask", el("h2", "", t("ask.model", { model: rowName(row) })), ...parts, ...notes.map((note) => el("p", "note", note)), acts);
}

/* ── parts ── */

/** The change of the Hub's model map in force: it reaches every computer, so every computer shows it with its way back. */
function mapBox(host: Host): HTMLElement | null {
  const snap = host.snapshot();
  const change = mapChange(snap);
  if (!change) return null;
  const nameOf = (id: string): string => modelName(mappedName(snap, id));
  const what = change.from === ALL_CLAUDE ? t("map.all", { to: nameOf(change.to) }) : t("map.one", { from: nameOf(change.from), to: nameOf(change.to) });
  const more = [t("map.reach", { time: clock(change.at) }), change.kept?.length ? t("map.kept", { models: change.kept.map(nameOf).join(", ") }) : ""];
  return oneLine("done", "map", what, more, button("btn", t("action.undo"), "undo-map", () => void undoMap(host)));
}

/** The changes in force of the model that answers, and what went wrong. */
function top(host: Host): (HTMLElement | null)[] {
  const here = programs().flatMap((state) => {
    const { model, at } = state.last ?? {};
    return model && at ? [doneBox(host, state, at, t("done.model", { program: PROGRAMS[state.client].name, model }))] : [];
  });
  return [problemBox(), list && isOff(host.snapshot()) ? box("notice", el("span", "", t("gap.off"))) : null, mapBox(host), ...here];
}

function modelRow(host: Host, row: ListedModel): HTMLElement[] {
  const snap = host.snapshot();
  const key = rowKey(row);
  const choices = row.on && !snap?.out?.[row.provider] ? choicesFor(snap, programs(), row) : [];
  const name = button("n ell", rowName(row), `name-${key}`, () => open(host, row, choices));
  name.disabled ||= !choices.some((choice) => !choice.why);
  name.setAttribute("aria-expanded", String(ask?.key === key));
  const pick = name.disabled ? null : button("go", t("prog.change"), `go-${key}`, () => open(host, row, choices));
  if (pick) pick.tabIndex = -1;
  const now = answersNow(snap, programs(), row).map((state) => el("span", "badge", PROGRAMS[state.client].name));
  const used = inUse(row) ? el("span", "used", t("models.inUse")) : null;
  if (used) used.title = usersOf(row).join(" · ");
  const line = box(row.on ? "mr" : "mr off", name, pick, ...now, customBadge(customOf(snap, row)), used, switchButton(host, row.on, rowName(row), `on-${key}`, () => toggle(host, !row.on, [row])));
  line.dataset.provider = row.provider;
  return ask?.key === key && choices.length ? [line, askBox(host, row, choices)] : [line];
}

/** The line over a provider's models: it folds them, says how many are on, and switches the shown ones together. */
function groupHead(host: Host, { provider, on, total }: Group, shown: ListedModel[], open: boolean): HTMLElement {
  const snap = host.snapshot();
  const out = snap?.out?.[provider];
  const name = groupName(provider);
  const fold = button("fold", "", `fold-${provider}`, () => {
    const opens = !unfolded?.delete(provider);
    if (opens) unfolded?.add(provider);
    ask = null;
    host.redraw();
    if (opens) bringIn(provider);
  });
  fold.disabled = Boolean(query);
  fold.setAttribute("aria-expanded", String(open));
  const count = changing === provider ? t("prog.changing") : `${on}/${total}`;
  fold.append(el("span", open ? "chev open" : "chev"), providerIcon(provider, !out), el("b", "ell", name), el("span", "s", count));
  if (changing !== provider) fold.setAttribute("aria-label", `${name}, ${t("models.on", { on, total })}`);
  if (out) fold.append(el("span", "s", t(out.usedUp ? "block.usedUpShort" : "block.noneShort")));
  const all = ([true, false] as const).map((to) => {
    const changes = switchesTo(to, shown);
    const node = button("btn", t(to ? "models.allOn" : "models.allOff"), `all-${to ? "on" : "off"}-${provider}`, () => switchGroup(host, provider, { changes }));
    node.disabled ||= !changes.length || isOff(snap);
    return node;
  });
  const back = undo.get(provider);
  const head = box("mg", fold, back ? button("btn", t("action.undo"), `undo-${provider}`, () => switchGroup(host, provider, back)) : null, ...all);
  head.setAttribute("role", "group");
  head.setAttribute("aria-label", name);
  return head;
}

/** Scrolls as far as the models that were unfolded need: their line may stand at the lower end, with all of them below it. */
function bringIn(provider: ProviderId): void {
  const own = [...document.querySelectorAll<HTMLElement>("#view-models .mr")].filter((row) => row.dataset.provider === provider);
  own.at(-1)?.scrollIntoView({ block: "nearest" });
  own[0]?.scrollIntoView({ block: "nearest" });
}

/** The provider whose model Claude Code gets now, else the one that answered it last. */
function firstUnfolded(snap: HubSnapshot | null, all: ListedModel[]): Set<ProviderId> {
  const now = all.find((row) => answersNow(snap, programs().slice(0, 1), row).length)?.provider ?? snap?.answered?.claude?.provider;
  return new Set(now ? [now] : []);
}

function drawList(host: Host, body: HTMLElement): void {
  const shown = shownRows();
  if (list && !unfolded) unfolded = firstUnfolded(host.snapshot(), rows());
  redraw(body, () => {
    const none = t(view === "on" && !query ? "on.none" : "dash.modelsNoResults");
    const why = !list ? (unread ? unreadText(host) : t("models.loading")) : shown.length ? "" : none;
    if (why) return void body.append(el("p", "empty", why));
    if (view === "on") {
      const flip = ({ key, on, name, rows: behind }: OnLine): HTMLElement => switchButton(host, on, name, `on-${key}`, () => toggle(host, !on, behind));
      return drawOn(host, body, shown, flip);
    }
    const groups = groupsOf(shown);
    body.style.setProperty("--groups", String(groups.length));
    groups.forEach((group, i) => {
      const own = shown.filter((row) => row.provider === group.provider);
      const open = Boolean(query) || Boolean(unfolded?.has(group.provider));
      const parts = [groupHead(host, group, own, open), ...(open ? own.flatMap((row) => modelRow(host, row)) : [])];
      for (const part of parts) part.style.setProperty("--i", String(i));
      body.append(...parts);
    });
  });
}

const unreadText = (host: Host): string => {
  if (isOff(host.snapshot())) return t("gap.off");
  // A Hub from before this app's model tab does not know the path.
  if (unread === "err:http:404") return t("prog.noModels");
  return isGap(unread) ? t("models.late") : translateBackendError(unread);
};

function newModels(host: Host): HTMLElement | null {
  const now = list?.newModels;
  if (!now) return null;
  const off = now === "off";
  const label = t("models.newPolicyGlobal");
  const flip = (): void =>
    void run(host, async () => {
      const { failed } = await change({ newModels: off ? "on" : "off" });
      if (failed) throw failed;
    });
  return box("newm", switchButton(host, off, label, "new-models", flip), el("span", "", label));
}

/* ── the tab ── */

/** The search field stays the same node through every drawing: taken out, it would break off a syllable being typed. */
function tools(host: Host): HTMLElement {
  const search = el("input", "input");
  search.type = "search";
  search.placeholder = t("models.search");
  search.setAttribute("aria-label", search.placeholder);
  search.value = query;
  search.oninput = () => show(host, () => (query = search.value.trim()));
  return box("tools", el("div", "seg views"), search, el("div", "seg filter"));
}

/** A choice of a few, one of them pressed. */
function segment<T extends string>(host: Host, group: HTMLElement, key: string, words: Readonly<Record<T, string>>, chosen: T, choose: (which: T) => void): void {
  redraw(group, () => {
    for (const which of Object.keys(words) as T[]) {
      const node = button(chosen === which ? "on" : "", t(words[which]), `${key}-${which}`, () => show(host, () => choose(which)));
      node.setAttribute("aria-pressed", String(chosen === which));
      group.append(node);
    }
  });
}

function drawTools(host: Host, toolbar: HTMLElement): void {
  segment(host, toolbar.querySelector<HTMLElement>(".views")!, "view", { all: "models.viewAll", on: "models.viewOn" }, view, chooseView);
  const which = toolbar.querySelector<HTMLElement>(".filter")!;
  which.hidden = view === "on";
  segment(host, which, "filter", { all: "usage.range.all", on: "anthropicPool.on", off: "anthropicPool.off" }, filter, (chosen) => (filter = chosen));
}

export function renderModels(host: Host): void {
  const root = byId<HTMLElement>("view-models");
  // The words of another language need the field anew.
  if (root.dataset.lang !== getLocale()) {
    root.dataset.lang = getLocale();
    root.replaceChildren(el("div", "mtop"), tools(host), el("div", "mlist"), el("div", "mfoot"));
  }
  const [head, toolbar, models, foot] = [...root.children] as HTMLElement[];
  redraw(head, () => head.append(...top(host).filter((part) => part !== null)));
  drawTools(host, toolbar);
  drawList(host, models);
  redraw(foot, () => foot.append(...[newModels(host), button("way", t("way.look"), "page", () => host.openModelsPage())].filter((part) => part !== null)));
}

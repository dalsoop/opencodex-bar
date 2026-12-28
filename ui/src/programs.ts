import {
  ALL_CLAUDE,
  PROGRAMS,
  answering,
  blocked,
  isOff,
  lastAnswer,
  mapChange,
  modelName,
  modelsFor,
  replaceable,
  shorterWindow,
  whyNotEverywhere,
  whyNotHere,
  type Way,
} from "./connection";
import { byId, el, providerIcon, redraw } from "./dom";
import { getLocale, t, translateBackendError } from "./i18n";
import { clock, displayName, getProviderDef } from "./providers";
import { figure } from "./state";
import { changeClient, changeModelMap, clientStates } from "./tauri";
import { withTip } from "./tip";
import type { ClientId, ClientState, HubAccount, HubModel, HubSnapshot, MapWish, ProviderId, Route } from "./types";

/** What the program tab needs of the rest of the window. */
export interface Host {
  snapshot(): HubSnapshot | null;
  setSnapshot(snapshot: HubSnapshot): void;
  redraw(): void;
  showPrograms(): void;
  showAccounts(provider: ProviderId): void;
  showCoupons(): void;
  openAccountsPage(provider: ProviderId): void;
  switchAccount(provider: ProviderId, account: HubAccount, name: string): Promise<void>;
}

/** The question that is open: a new connection, or a model and for whom it shall answer. */
type Ask =
  | { kind: "route"; to: Route }
  | { kind: "model"; model: HubModel; where: "all" | "here"; from: string };

let states: ClientState[] = [];
let shown: ClientId = "claude";
let ask: Ask | null = null;
let busy = false;
let problem = "";

const program = (state: ClientState): string => PROGRAMS[state.client].name;
const current = (): ClientState | undefined => states.find((s) => s.client === shown);

/** A phone has neither program: then there is no tab for them. */
export const hasPrograms = (): boolean => states.length > 0;

/** Reads the settings files again: the programs and other tools write them too. */
export async function readPrograms(): Promise<void> {
  states = await clientStates().catch(() => states);
}

/** What the tab says beside its name: that a program gets no answer, or that another model answers for Claude. */
export function programsMark(snap: HubSnapshot | null): HTMLElement | null {
  const mark = states.map((s) => blocked(s, snap)?.mark).find(Boolean);
  if (mark) return el("span", "mark", mark);
  return mapChange(snap) ? el("span", "mark", t("mark.changed")) : null;
}

/** Asks whether the program that opencodex leaves without an answer shall go back to its own sign-in. */
export function askOwn(host: Host): HTMLElement | null {
  const state = states.find((s) => blocked(s, host.snapshot())?.ways[0]?.kind === "route");
  return state ? button("way", t("prog.toOwn"), "to-own", () => {
    host.showPrograms();
    shown = state.client;
    open(host, { kind: "route", to: "own" });
  }) : null;
}

/** Forgets the open question when the tab is left. */
export function leavePrograms(): void {
  ask = null;
  problem = "";
}

async function run(host: Host, change: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  problem = "";
  host.redraw();
  try {
    await change();
    ask = null;
  } catch (e) {
    problem = translateBackendError(e);
    await readPrograms();
  }
  busy = false;
  host.redraw();
}

const changeMap = (host: Host, wish: MapWish): Promise<void> => changeModelMap(wish).then(host.setSnapshot);

function undoMap(host: Host): Promise<void> {
  const change = mapChange(host.snapshot());
  return run(host, async () => {
    if (change) await changeMap(host, { from: change.from, to: null, was: change.to });
  });
}

const undoHere = (host: Host, state: ClientState): Promise<void> =>
  run(host, async () => {
    states = await changeClient(state.client, "undo");
  });

function confirmed(host: Host, state: ClientState, asked: Ask): Promise<void> {
  return run(host, async () => {
    if (asked.kind === "model" && asked.where === "all") {
      await changeMap(host, { from: asked.from, to: asked.model.id, was: null });
    } else {
      states = await changeClient(state.client, asked.kind === "route" ? { route: asked.to } : { model: asked.model.id });
    }
  });
}

function open(host: Host, next: Ask | null): void {
  ask = next;
  problem = "";
  host.redraw();
  // A question that opened below the fold comes into view.
  document.querySelector("#view-programs .ask")?.scrollIntoView({ block: "nearest" });
}

function askModel(host: Host, state: ClientState, model: HubModel): void {
  const snap = host.snapshot();
  // A program that does not ask the Hub is not reached by a change there: then this computer is what is meant.
  const hereOnly = state.client !== "claude" || Boolean(whyNotEverywhere(snap, model)) || (state.route !== "opencodex" && !whyNotHere(state, model));
  open(host, { kind: "model", model, where: hereOnly ? "here" : "all", from: replaceable(snap, model, state.model)[0]?.id ?? "" });
}

/* ── parts ── */

/** A button that keeps the keyboard's place when the pane is drawn again. */
function button(className: string, label: string, key: string, act: () => void): HTMLButtonElement {
  const node = el("button", className, label);
  node.type = "button";
  node.dataset.key = key;
  node.disabled = busy;
  node.onclick = act;
  return node;
}

function box(className: string, ...parts: (HTMLElement | null)[]): HTMLElement {
  const node = el("div", className);
  node.append(...parts.filter((part) => part !== null));
  return node;
}

/** One line that says the rest on the pointer or the keyboard, and what can be pressed beside it. */
function oneLine(className: string, key: string, text: string, more: string[], ...acts: (HTMLElement | null)[]): HTMLElement {
  const line = button("line ell", text, key, () => {});
  const node = box(className, line, ...acts);
  withTip(node, line, key, el("b", "", text), ...more.filter(Boolean).map((part) => el("p", "note", part)));
  return node;
}

function follow(host: Host, way: Way): void {
  switch (way.kind) {
    case "route":
      return open(host, { kind: "route", to: "own" });
    case "undoMap":
      return void undoMap(host);
    case "coupons":
      return host.showCoupons();
    case "account":
      return void host.switchAccount(way.provider, way.account, way.name);
    case "page":
      return host.openAccountsPage(way.provider);
  }
}

function blockBox(host: Host, state: ClientState): HTMLElement | null {
  const block = blocked(state, host.snapshot());
  if (!block) return null;
  const ways = block.ways.map((way, i) => button(i ? "way" : "btn main", way.label, `way-${way.kind}`, () => follow(host, way)));
  const node = box("alert", oneLine("line-row", "block", block.title, [block.why]), ask ? null : box("acts", ...ways));
  node.setAttribute("role", "alert");
  return node;
}

/** The change of the Hub's model map in force: it reaches every computer, so every computer shows it with its way back. */
function mapBox(host: Host): HTMLElement | null {
  const snap = host.snapshot();
  const change = mapChange(snap);
  if (!change) return null;
  const models = modelsFor(snap, "claude");
  const nameOf = (id: string): string => modelName(models.find((m) => m.id === id) ?? { id, provider: "" });
  const what = change.from === ALL_CLAUDE ? t("map.all", { to: nameOf(change.to) }) : t("map.one", { from: nameOf(change.from), to: nameOf(change.to) });
  const more = [t("map.reach", { time: clock(change.at) }), change.kept?.length ? t("map.kept", { models: change.kept.map(nameOf).join(", ") }) : ""];
  return oneLine("done", "map", what, more, button("btn", t("action.undo"), "undo-map", () => void undoMap(host)));
}

function doneBox(host: Host, state: ClientState): HTMLElement | null {
  if (state.changedElsewhere) return el("p", "note pad", t("prog.changedElsewhere"));
  if (!state.last) return null;
  const { route, model, at } = state.last;
  const what = route ? t(route === "own" ? "done.own" : "done.opencodex") : t("done.model", { model: model ?? "" });
  return oneLine("done", "done", what, [t("done.here", { time: clock(at) })], button("btn", t("action.undo"), "undo", () => void undoHere(host, state)));
}

function routeSwitch(host: Host, state: ClientState): HTMLElement {
  const group = el("div", "seg");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("prog.connection"));
  for (const to of ["opencodex", "own"] as const) {
    const on = state.route === to;
    const choice = button(on ? "on" : "", t(`route.${to}`), `route-${to}`, () => {
      if (!on) open(host, { kind: "route", to });
    });
    choice.setAttribute("aria-pressed", String(on));
    if (to === "opencodex" && !state.canOpencodex) {
      choice.disabled = true;
      choice.title = t("route.noAddress");
    }
    group.append(choice);
  }
  return box("head", el("h2", "", t("prog.connection")), group);
}

function facts(rows: [string, string, HTMLElement | null][]): HTMLElement {
  const list = el("dl", "facts");
  for (const [label, value, side] of rows) {
    const shownValue = el("span", "v ell", value);
    shownValue.title = value;
    const cell = el("dd");
    cell.append(shownValue, side ?? el("span", "s"));
    list.append(el("dt", "", label), cell);
  }
  return list;
}

/** The facts of a connection; what is out of order about it comes on the pointer or the keyboard. */
function factsWith(note: string, rows: [string, string, HTMLElement | null][]): HTMLElement {
  const card = box("fcard", facts(rows));
  if (!note) return card;
  card.tabIndex = 0;
  card.dataset.key = "facts";
  card.setAttribute("role", "group");
  withTip(card, card, "facts", el("p", "note", note));
  return card;
}

function factsCard(state: ClientState, snap: HubSnapshot | null): HTMLElement {
  const asked: [string, string, HTMLElement] = [t("fact.asked"), state.model ?? t("fact.programDefault", { program: program(state) }), el("span", "s", t("fact.newHere"))];
  if (state.route === "other") {
    return factsWith(t("prog.other"), [asked, [t("fact.where"), state.other ?? "", null]]);
  }
  if (state.route === "own") {
    const own = t(`route.own.${state.client}`);
    const signIn = state.signedIn === null ? null : el("span", "s", t(state.signedIn ? "fact.signedIn" : "fact.notSignedIn"));
    return factsWith(state.canOpencodex ? "" : t("route.noAddress"), [asked, [t("fact.where"), own, signIn]]);
  }
  const last = lastAnswer(state.client, snap);
  if (last) {
    const other = last.asked && last.asked !== last.served;
    return factsWith("", [
      asked,
      [t("fact.served"), last.served, el("span", "s", other ? t("fact.insteadOf", { model: last.asked }) : t("fact.allMacs", { time: clock(last.at) }))],
      [t("fact.account"), last.name, last.account ? el("span", "s", figure(last.account, last.provider)) : null],
    ]);
  }
  const { provider } = answering(state, snap);
  const accounts = snap?.providers?.[provider] ?? [];
  const active = accounts.find((a) => a.active);
  if (!active) return box("fcard", facts([asked]));
  return box("fcard", facts([asked, [t("fact.active", { name: getProviderDef(provider).name }), displayName(active), el("span", "s", figure(active, provider))]]));
}

function actions(host: Host, state: ClientState, asked: Ask, label: string): HTMLElement {
  return box(
    "acts end",
    button("btn", t("action.cancel"), "cancel", () => open(host, null)),
    button("btn main", busy ? t("prog.changing") : label, "yes", () => void confirmed(host, state, asked))
  );
}

/** The question before a new connection, with what stops working or needs a person then. */
function askRoute(host: Host, state: ClientState, asked: Extract<Ask, { kind: "route" }>): HTMLElement {
  const own = asked.to === "own";
  const { client } = state;
  const needs = [
    client === "codex" ? "ask.reopen" : own ? "ask.otherModels" : "",
    !own || state.signedIn ? "" : state.signedIn === false ? `ask.noSignIn.${client}` : "ask.unknownSignIn",
  ].filter(Boolean);
  const title = t(own ? "ask.own" : "ask.opencodex", { program: program(state) });
  return box("ask", el("h2", "", title), ...needs.map((key) => el("p", "note", t(key))), actions(host, state, asked, t(own ? "prog.toOwn" : "prog.toOpencodex")));
}

function choice(host: Host, on: boolean, title: string, text: string, why: string, key: string, pick: () => void): HTMLElement {
  const node = button(on ? "pick on" : "pick", "", key, () => {
    pick();
    host.redraw();
  });
  node.setAttribute("role", "radio");
  node.setAttribute("aria-checked", String(on));
  node.disabled ||= Boolean(why);
  const more = why || text;
  node.append(el("span", "rad"), box("pick-text", el("b", "", title), more ? el("small", "", more) : null));
  return node;
}

function askWhere(host: Host, state: ClientState, asked: Extract<Ask, { kind: "model" }>): HTMLElement {
  const snap = host.snapshot();
  const { model } = asked;
  const notHere = whyNotHere(state, model);
  const parts: (HTMLElement | null)[] = [];
  let possible = !notHere;
  if (state.client === "claude") {
    const notAll = whyNotEverywhere(snap, model);
    possible = asked.where === "all" ? !notAll : !notHere;
    parts.push(
      choice(host, asked.where === "all", t("pick.all"), state.route === "opencodex" ? "" : t("pick.allButHere"), notAll, "all", () => (asked.where = "all")),
      choice(host, asked.where === "here", t("pick.here"), "", notHere, "here", () => (asked.where = "here"))
    );
    if (asked.where === "all" && !notAll) {
      const select = el("select", "input");
      select.dataset.key = "from";
      for (const m of replaceable(snap, model, state.model)) select.append(new Option(modelName(m), m.id, false, m.id === asked.from));
      if (model.provider !== "anthropic") select.append(new Option(t("pick.everyClaude"), ALL_CLAUDE, false, asked.from === ALL_CLAUDE));
      select.onchange = () => {
        asked.from = select.value;
        host.redraw();
      };
      const label = el("label", "from");
      label.append(el("span", "", t("pick.from")), select);
      parts.splice(1, 0, label);
    }
    if (asked.where === "all" && !notAll) parts.push(el("p", "note", t("pick.running")));
    const most = asked.where === "all" && !notAll ? shorterWindow(snap, asked.from, model) : null;
    if (most) {
      const size = new Intl.NumberFormat(getLocale(), { notation: "compact" }).format(most);
      parts.push(el("p", "note", t("pick.window", { size })));
    }
  } else {
    parts.push(el("p", "note", notHere || t("ask.reopen")));
  }
  const act = actions(host, state, asked, t("prog.change"));
  if (!possible) act.querySelector<HTMLButtonElement>(".main")!.disabled = true;
  return box("ask", el("h2", "", t("ask.model", { model: modelName(model) })), ...parts, act);
}

function modelList(host: Host, state: ClientState): HTMLElement[] {
  const snap = host.snapshot();
  const models = modelsFor(snap, state.client);
  const head = box("head", el("h2", "", t("prog.models")));
  if (!models.length) return [head, el("p", "note pad", t(isOff(snap) ? "pick.off" : !snap || snap.error ? "pws.accountsLoading" : "prog.noModels"))];
  const now = state.route === "other" ? undefined : answering(state, snap).model;
  const list = el("div", "models");
  for (const provider of new Set(models.map((m) => m.provider))) {
    const accounts = snap?.providers?.[provider] ?? [];
    const active = accounts.find((a) => a.active);
    const out = snap?.out?.[provider];
    const side = el("span", "s", out ? t(out.usedUp ? "block.usedUpShort" : "block.noneShort") : active ? figure(active, provider) : "");
    list.append(box("mg", providerIcon(provider, !out), el("span", "", getProviderDef(provider).name), side));
    for (const model of models.filter((m) => m.provider === provider)) {
      const on = model.id === now?.id;
      const row = button(on ? "mr on" : "mr", "", `model-${model.id}`, () => askModel(host, state, model));
      row.append(el("span", "n ell", modelName(model)));
      if (on) row.append(el("span", "badge", t("prog.now")));
      row.disabled ||= Boolean(out) || on;
      if (on) row.setAttribute("aria-current", "true");
      list.append(row);
      if (ask?.kind === "model" && ask.model.id === model.id) list.append(askWhere(host, state, ask));
    }
  }
  return [head, list];
}

/** The programs of this computer in the place of the providers. */
export function renderProgramRail(host: Host): void {
  const list = byId<HTMLElement>("rail-list");
  list.innerHTML = "";
  for (const state of states) {
    const on = state.client === shown;
    const block = blocked(state, host.snapshot());
    const row = button(on ? "ri on" : "ri", "", `prog-${state.client}`, () => {
      shown = state.client;
      host.showPrograms();
    });
    if (on) row.setAttribute("aria-current", "true");
    const route = state.trouble ? t(`prog.trouble.${state.trouble}.short`) : t(`route.${state.route}`);
    row.title = [program(state), route, block?.title].filter(Boolean).join(" · ");
    // The word for it stands on the tab and in the pane: here it would push the name out.
    const mark = block && el("span", "mark", "!");
    mark?.setAttribute("aria-label", block?.mark ?? "");
    row.append(box("ri-top", providerIcon(PROGRAMS[state.client].provider), el("span", "ri-name ell", program(state)), mark));
    list.append(row);
  }
}

export function renderPrograms(host: Host): void {
  const root = byId<HTMLElement>("view-programs");
  redraw(root, () => drawPrograms(host, root));
}

function drawPrograms(host: Host, root: HTMLElement): void {
  const state = current();
  if (!state) return;
  const { provider } = PROGRAMS[state.client];
  root.append(box("idrow", providerIcon(provider), el("span", "id-name ell", program(state))));
  if (problem) {
    const said = box("notice", el("span", "", problem));
    said.setAttribute("role", "alert");
    root.append(said);
  }
  if (state.client === "claude") root.append(...[mapBox(host)].filter((part) => part !== null));
  if (state.trouble) {
    root.append(el("p", "note pad", t(`prog.trouble.${state.trouble}`, { program: program(state) })));
    return;
  }
  const accounts = answering(state, host.snapshot()).provider;
  const parts = [
    doneBox(host, state),
    blockBox(host, state),
    routeSwitch(host, state),
    ask?.kind === "route" ? askRoute(host, state, ask) : null,
    factsCard(state, host.snapshot()),
    state.route === "opencodex"
      ? box("under", button("way", t("prog.accounts", { name: getProviderDef(accounts).name }), "accounts", () => host.showAccounts(accounts)))
      : null,
    ...modelList(host, state),
  ];
  root.append(...parts.filter((part) => part !== null));
}

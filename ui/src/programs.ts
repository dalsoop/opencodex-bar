import { PROGRAMS, answering, blocked, lastAnswer, type Way } from "./connection";
import { byId, el, providerIcon, redraw } from "./dom";
import { t } from "./i18n";
import { askActs, box, button, forgetProblem, oneLine, problemBox, run, undoMap, type Host } from "./parts";
import { clock, displayName, getProviderDef } from "./providers";
import { figure, isPlain } from "./state";
import { changeClient, clientStates } from "./tauri";
import { withTip } from "./tip";
import type { ClientId, ClientState, ClientWish, HubSnapshot, Route } from "./types";

let states: ClientState[] = [];
let shown: ClientId = "claude";
/** The connection that is asked about. */
let ask: Route | null = null;

const program = (state: ClientState): string => PROGRAMS[state.client].name;
const current = (): ClientState | undefined => states.find((s) => s.client === shown);

/** The programs of this computer. A phone has none: then there is no tab for them. */
export const programs = (): readonly ClientState[] => states;

/** Reads the settings files again: the programs and other tools write them too. */
export async function readPrograms(): Promise<void> {
  states = await clientStates().catch(() => states);
}

/** What the tab says beside its name: that a program gets no answer. */
export function programsMark(snap: HubSnapshot | null): HTMLElement | null {
  const mark = states.map((s) => blocked(s, snap)?.mark).find(Boolean);
  return mark ? el("span", "mark", mark) : null;
}

/** Asks whether the program that opencodex leaves without an answer shall go back to its own sign-in. */
export function askOwn(host: Host): HTMLElement | null {
  const state = states.find((s) => blocked(s, host.snapshot())?.ways[0]?.kind === "route");
  return state ? button("way", t("prog.toOwn"), "to-own", () => {
    host.showPrograms();
    shown = state.client;
    open(host, "own");
  }) : null;
}

/** Forgets the open question when the tab is left. */
export function leavePrograms(): void {
  ask = null;
}

/** Changes the settings of one program here, or takes the last change back. */
export async function changeProgram(host: Host, client: ClientId, wish: ClientWish): Promise<boolean> {
  return run(host, async () => {
    states = await changeClient(client, wish);
    ask = null;
  });
}

function open(host: Host, next: Route | null): void {
  ask = next;
  forgetProblem();
  host.redraw();
  // A question that opened below the fold comes into view.
  document.querySelector("#view-programs .ask")?.scrollIntoView({ block: "nearest" });
}

function follow(host: Host, way: Way): void {
  switch (way.kind) {
    case "route":
      return open(host, "own");
    case "undoMap":
      return void undoMap(host);
    case "coupons":
      return host.showCoupons();
    case "account":
      return void host.switchAccount(way.provider, way.account, way.name);
    case "signIn":
      return host.signIn(way.provider, way.account);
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

/** The last change of a program here, while it is in force, with its way back. */
export function doneBox(host: Host, state: ClientState, at: number, what: string): HTMLElement {
  const undo = button("btn", t("action.undo"), `undo-${state.client}`, () => void changeProgram(host, state.client, "undo"));
  return oneLine("done", `done-${state.client}`, what, [t("done.here", { time: clock(at) })], undo);
}

function routeSwitch(host: Host, state: ClientState): HTMLElement {
  const group = el("div", "seg");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("prog.connection"));
  for (const to of ["opencodex", "own"] as const) {
    const on = state.route === to;
    const choice = button(on ? "on" : "", t(`route.${to}`), `route-${to}`, () => {
      if (!on) open(host, to);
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

/** The question before a new connection, with what stops working or needs a person then. */
function askRoute(host: Host, state: ClientState, to: Route): HTMLElement {
  const own = to === "own";
  const { client } = state;
  const needs = [
    client === "codex" ? "ask.reopen" : own ? "ask.otherModels" : "",
    !own || state.signedIn ? "" : state.signedIn === false ? `ask.noSignIn.${client}` : "ask.unknownSignIn",
  ].filter(Boolean);
  const acts = askActs(t(own ? "prog.toOwn" : "prog.toOpencodex"), () => open(host, null), () => void changeProgram(host, client, { route: to }));
  const title = t(own ? "ask.own" : "ask.opencodex", { program: program(state) });
  return box("ask", el("h2", "", title), ...needs.map((key) => el("p", "note", t(key))), acts);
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
  const said = problemBox();
  if (said) root.append(said);
  if (state.trouble) {
    root.append(el("p", "note pad", t(`prog.trouble.${state.trouble}`, { program: program(state) })));
    return;
  }
  const accounts = answering(state, host.snapshot()).provider;
  const { last } = state;
  const parts = [
    state.changedElsewhere ? el("p", "note pad", t("prog.changedElsewhere")) : null,
    last?.route ? doneBox(host, state, last.at, t(last.route === "own" ? "done.own" : "done.opencodex")) : null,
    blockBox(host, state),
    routeSwitch(host, state),
    ask ? askRoute(host, state, ask) : null,
    factsCard(state, host.snapshot()),
    box(
      "under",
      state.route === "opencodex" ? button("way", t("prog.accounts", { name: getProviderDef(accounts).name }), "accounts", () => host.showAccounts(accounts)) : null,
      isPlain(host.snapshot()) ? null : button("way", t("prog.models"), "models", () => host.showModels())
    ),
  ];
  root.append(...parts.filter((part) => part !== null));
}

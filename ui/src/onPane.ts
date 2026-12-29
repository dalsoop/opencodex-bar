import { el, providerIcon } from "./dom";
import { t } from "./i18n";
import { answersNow, rowName } from "./modelRows";
import { customOf, lineAnswers, onGroups, onLines, type Custom, type OnGroup, type OnLine } from "./onModels";
import { accountBars, box, cross, type Host } from "./parts";
import { PROGRAMS } from "./connection";
import { programs } from "./programs";
import { clock, displayName, getProviderDef } from "./providers";
import { accountState, needsPerson } from "./state";
import type { HubAccount, ListedModel } from "./types";

/** One account that serves a provider's models: its meters as in the list on the left, and when a used-up one is back. */
function accountChip(account: HubAccount): HTMLElement {
  const name = displayName(account);
  const back = !account.usable && !needsPerson(account) && account.backAt ? clock(account.backAt) : "";
  const chip = box(account.usable ? "srv" : "srv off", accountBars(account), el("span", "ell", name), back ? el("span", "when", back) : null);
  chip.title = [name, account.usable ? "" : accountState(account).word, back].filter(Boolean).join(" · ");
  return chip;
}

/** Whether a provider's accounts can answer now, in words. */
function standing({ provider, accounts }: OnGroup, host: Host): HTMLElement | null {
  if (!accounts.length) return null;
  const out = host.snapshot()?.out?.[provider];
  if (!out) return el("span", "s", t("on.accounts", { usable: accounts.filter((a) => a.usable).length, total: accounts.length }));
  const expired = accounts.every((a) => a.flag === "reauth");
  const word = t(expired ? "state.reauth" : out.usedUp ? "block.usedUpShort" : "block.noneShort");
  const said = el("span", "s", out.backAt ? `${word} · ${t("notice.firstBack", { time: clock(out.backAt) })}` : word);
  if (expired) said.prepend(cross());
  return said;
}

function head(host: Host, group: OnGroup): HTMLElement[] {
  const { provider, name, lines, accounts } = group;
  const live = !host.snapshot()?.out?.[provider];
  const line = box("og", providerIcon(provider, live), el("b", "ell", name), el("span", "n", String(lines.filter(({ on }) => on).length)), standing(group, host));
  if (!accounts.length) return [line];
  const serving = box("serves", ...accounts.map(accountChip));
  serving.style.setProperty("--brand", getProviderDef(provider).color);
  return [line, serving];
}

/** The models behind an entry of a person's own, in the order in which they are asked. The one that answers now stands out. */
function chain({ kind, steps, inTurn, notes }: Custom): HTMLElement | null {
  if (!steps.length && !notes.length) return null;
  const row = el("div", "chain");
  if (kind === "alias") row.append(el("span", "to", "→"));
  steps.forEach(({ provider, name, answers, now }, i) => {
    if (i && inTurn) row.append(el("span", "to", "→"));
    const step = box(now ? "step now" : answers ? "step" : "step off", inTurn ? el("i", "", String(i + 1)) : null, providerIcon(provider, answers), el("span", "", name), now ? el("b", "", t("on.now")) : null);
    row.append(step);
  });
  return box("behind", steps.length ? row : null, ...notes.map((note) => el("p", "", note)));
}

const KINDS = { relay: "on.relay", alias: "on.alias", byHand: "on.byHand" } as const;

/** The mark of an entry that a person made; an ordinary model has none. */
export const customBadge = (custom: Custom | null): HTMLElement | null =>
  custom?.kind ? el("span", `badge ${custom.kind}`, t(KINDS[custom.kind])) : null;

function onRow(host: Host, line: OnLine, flip: HTMLElement): HTMLElement {
  const snap = host.snapshot();
  const [row] = line.rows;
  const custom = customOf(snap, row);
  const name = el("span", "n ell", line.name);
  name.title = rowName(row);
  const now = answersNow(snap, programs(), row).map((state) => el("span", "badge", PROGRAMS[state.client].name));
  const top = box("or-top", name, customBadge(custom), ...line.marks.map((mark) => el("span", "var", mark)), el("span", "gap"), ...now, flip);
  return box(line.on && lineAnswers(snap, row, custom) ? "or" : "or off", top, custom && chain(custom));
}

/** What is switched on, one line for each model, under the accounts that answer for it. */
export function drawOn(host: Host, body: HTMLElement, shown: readonly ListedModel[], flip: (line: OnLine) => HTMLElement): void {
  const snap = host.snapshot();
  for (const group of onGroups(snap, onLines(snap, shown))) body.append(...head(host, group), ...group.lines.map((line) => onRow(host, line, flip(line))));
}

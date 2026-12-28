import { el } from "./dom";

/** The row whose detail a click keeps open. It outlives a new drawing, which comes with every reading. */
let kept = "";
let shown: { row: HTMLElement; hide: () => void } | null = null;

export const isKept = (key: string): boolean => kept === key;

/** Lets the row that is drawn next under this key come up with its detail open. */
export function keepOpen(key: string): void {
  kept = key;
}

const EDGE = 6;

/** Below the whole list, where it covers no row; without room there, beside its own row; else at the pane's end. */
function place(row: HTMLElement, tip: HTMLElement): void {
  const pane = row.closest("main");
  if (!pane || !row.parentElement) return;
  const view = pane.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  const end = row.parentElement.getBoundingClientRect().bottom;
  const last = view.bottom - EDGE - tip.offsetHeight;
  const first = view.top + EDGE;
  const fits = (top: number): boolean => top >= first && top <= last;
  const top = [end + EDGE, at.bottom + EDGE, at.top - EDGE - tip.offsetHeight].find(fits) ?? Math.max(first, last);
  tip.style.top = `${top - at.top}px`;
}

/**
 * Gives a one-line row its detail: shown while the pointer or the keyboard is on the row, kept open by a click on
 * `opener` until the next one, Escape or a click elsewhere. Only then can the pointer reach what is in it, so a detail
 * that is merely shown never stands in the way of the rows under it. VoiceOver reads it as the opener's description.
 */
export function withTip(row: HTMLElement, opener: HTMLElement, key: string, ...parts: HTMLElement[]): void {
  const tip = el("div", "tip");
  tip.id = `tip-${key}`;
  tip.hidden = true;
  tip.append(...parts);
  row.append(tip);
  opener.setAttribute("aria-describedby", tip.id);
  opener.setAttribute("aria-expanded", "false");

  const hide = (): void => {
    tip.hidden = true;
    tip.classList.remove("kept");
    opener.setAttribute("aria-expanded", "false");
    if (shown?.row === row) shown = null;
  };
  const show = (): void => {
    if (shown?.row !== row) shown?.hide();
    shown = { row, hide };
    tip.hidden = false;
    tip.classList.toggle("kept", kept === key);
    opener.setAttribute("aria-expanded", "true");
    place(row, tip);
  };
  const leave = (): void => {
    if (kept !== key && !row.matches(":hover") && !opener.matches(":focus-visible")) hide();
  };
  row.addEventListener("pointerenter", (ev) => {
    if (ev.pointerType === "mouse" && !kept) show();
  });
  row.addEventListener("pointerleave", leave);
  opener.addEventListener("focus", () => {
    if (opener.matches(":focus-visible") && !kept) show();
  });
  opener.addEventListener("blur", leave);
  opener.addEventListener("click", () => {
    const close = kept === key;
    kept = close ? "" : key;
    if (close) hide();
    else show();
  });
  // Drawn again under the pointer or the keyboard: no event comes for that.
  requestAnimationFrame(() => {
    if (row.isConnected && (kept ? kept === key : row.matches(":hover") || opener.matches(":focus-visible"))) show();
  });
}

function close(): void {
  kept = "";
  shown?.hide();
}

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") close();
});
document.addEventListener("click", (ev) => {
  if (kept && ev.target instanceof Node && !shown?.row.contains(ev.target)) close();
});

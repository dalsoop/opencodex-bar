import { getProviderIconSvg } from "./icons";
import type { Tone } from "./providers";
import type { ProviderId } from "./types";

export const TICKET_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5.2c0-.7.5-1.2 1.2-1.2h9.6c.7 0 1.2.5 1.2 1.2v1.3a1.5 1.5 0 000 3v1.3c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V9.5a1.5 1.5 0 000-3z"/><path d="M9.8 4.6v6.8" stroke-dasharray="1.4 1.4"/></svg>';

export const CALENDAR_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 3.6h9.6c.7 0 1.2.5 1.2 1.2v7.4c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V4.8c0-.7.5-1.2 1.2-1.2z"/><path d="M2 6.8h12M5.2 2.2v2.4M10.8 2.2v2.4"/></svg>';

export function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

/** WebKit's Tab key passes over a button without a tab index of its own, unless the system says otherwise. */
export function tabStop(button: HTMLButtonElement): void {
  button.tabIndex = 0;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (node instanceof HTMLButtonElement) tabStop(node);
  // WebKit breaks a line inside "12:49" and "gpt-6.3" and after "(" and "/", also with `word-break: keep-all`: such a
  // word stays whole. A web address in the sentence of a provider can be longer than the line and may break.
  text?.split(/(\S*[:(]\d\S*|\/[a-z]\S*|[a-z]+-\S*\d\S*)/).forEach((part, i) => {
    const whole = Object.assign(document.createElement("span"), { className: "whole", textContent: part });
    node.append(i % 2 && part.length <= 40 ? whole : part);
  });
  return node;
}

/** Inline SVG wrapper. Only static markup from this bundle is ever passed in. */
export function svgSpan(className: string, svg: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = svg;
  return span;
}

/** Monochrome provider mark: inherits the text color, muted when `live` is false. */
export function providerIcon(id: ProviderId, live = true): HTMLSpanElement {
  return svgSpan(live ? "prov-ico" : "prov-ico off", getProviderIconSvg(id));
}

/** Draws a pane again and keeps the keyboard's place in it, by the `data-key` of the part that had it. */
export function redraw(root: HTMLElement, draw: () => void): void {
  const at = document.activeElement;
  const key = at instanceof HTMLElement && root.contains(at) ? at.dataset.key : undefined;
  root.innerHTML = "";
  draw();
  if (!key) return;
  const back = (): void => root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  back();
  // What stands in the detail of a row takes the keyboard only once that is shown again, with the next frame.
  requestAnimationFrame(back);
}

/** A meter of the used share, in the `--brand` of what it stands in. A little use still shows; none stays empty. */
export function bar(used: number, tone: Tone, className = ""): HTMLDivElement {
  const track = el("div", `bar ${tone} ${className}`.trim());
  const fill = el("i");
  fill.style.width = used > 0 ? `${Math.min(100, Math.max(4, Math.round(used)))}%` : "0";
  track.appendChild(fill);
  return track;
}

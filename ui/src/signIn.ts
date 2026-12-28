import { el } from "./dom";
import { t, translateBackendError } from "./i18n";
import { type Host, box, button } from "./parts";
import { displayName } from "./providers";
import { endSignIn, followSignIn, keepProfile, openForAccount, startSignIn } from "./tauri";
import type { HubAccount, ProviderId, SignIn } from "./types";

interface Attempt {
  /** The account that is signed in again; none when one is added. */
  account: HubAccount | null;
  signIn: SignIn | null;
  /** The code to type on the provider's page lies on the clipboard. */
  copied: boolean;
  /** A pasted code is on its way to the provider. */
  checking: boolean;
  /** Why it came to nothing. The attempt is over then. */
  failed: string;
  /** What was pasted cannot be a code. The attempt goes on. */
  hint: string;
}

/** One for each provider, as opencodex has them. They outlive a closed window: the person is in the browser meanwhile. */
const attempts = new Map<ProviderId, Attempt>();

function attemptOf(provider: ProviderId, account: HubAccount | null): Attempt | undefined {
  const attempt = attempts.get(provider);
  return attempt && attempt.account?.idSuffix === account?.idSuffix ? attempt : undefined;
}

export function isSigningIn(provider: ProviderId, account: HubAccount | null): boolean {
  const attempt = attemptOf(provider, account);
  return attempt !== undefined && !attempt.failed;
}

export function forgetFailedSignIns(): void {
  for (const [provider, { failed }] of attempts) if (failed) attempts.delete(provider);
}

/** WebKit lets a page write to the clipboard only within the press itself, but takes a text that comes later. */
function copyCode(begun: Promise<SignIn>): Promise<boolean> {
  const text = begun.then(({ code }) => (code ? new Blob([code], { type: "text/plain" }) : Promise.reject(new Error("no code"))));
  text.catch(() => {});
  try {
    return navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]).then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** Signs an account in again, or adds one: opencodex begins, the person goes on in the browser profile of that account. */
export async function signIn(host: Host, provider: ProviderId, account: HubAccount | null): Promise<void> {
  const attempt: Attempt = { account, signIn: null, copied: false, checking: false, failed: "", hint: "" };
  const isOver = (): boolean => attempts.get(provider) !== attempt;
  const known = new Set(host.snapshot()?.providers?.[provider]?.map((a) => a.ownId));
  attempts.set(provider, attempt);
  try {
    const begun = startSignIn(provider, account?.idSuffix ?? null);
    const copied = copyCode(begun);
    host.redraw();
    const now = (attempt.signIn = await begun);
    if (isOver()) return void (await endSignIn(now.id, null));
    attempt.copied = await copied;
    host.redraw();
    await openForAccount(provider, account ?? { email: new Intl.DateTimeFormat("sv-SE").format(new Date()) }, now.url ?? "");
    const ended = await followSignIn(now.id);
    host.setSnapshot(ended.snapshot);
    if (isOver()) return;
    const accounts = ended.snapshot.providers?.[provider] ?? [];
    const mine = account ? accounts.find((a) => a.idSuffix === account.idSuffix) : accounts.find((a) => !known.has(a.ownId));
    // Where the Hub can no longer say it, the account does: it is here now, or no longer lacks its sign-in.
    const shows = mine !== undefined && (!account || (account.flag === "reauth" && mine.flag !== "reauth"));
    if (ended.signIn.state === "done" || (ended.signIn.reason === "unknown" && shows)) {
      attempts.delete(provider);
      if (mine) host.say(t(account ? "signIn.done" : "signIn.added", { name: displayName(mine) }));
      if (mine?.ownId && !account) await keepProfile(provider, mine.ownId);
    } else {
      attempt.failed = t(`signIn.failed.${ended.signIn.reason}`);
    }
  } catch (e) {
    attempt.failed = translateBackendError(e);
  }
  host.redraw();
}

async function hand(host: Host, attempt: Attempt, code: string): Promise<void> {
  if (!attempt.signIn || attempt.checking || !code.trim()) return;
  attempt.checking = true;
  attempt.hint = "";
  host.redraw();
  try {
    // How it ended comes to the one who follows the sign-in.
    await endSignIn(attempt.signIn.id, code);
  } catch (e) {
    attempt.checking = false;
    attempt.hint = translateBackendError(e);
    host.redraw();
    focusCode();
  }
}

function codeField(host: Host, provider: ProviderId, attempt: Attempt): HTMLInputElement {
  const field = el("input", attempt.hint ? "input code bad" : "input code");
  field.dataset.key = `sign-in-code-${provider}`;
  field.placeholder = attempt.hint || t("signIn.paste");
  field.setAttribute("aria-label", t("signIn.paste"));
  field.autocomplete = "off";
  field.spellcheck = false;
  field.onpaste = (ev) => {
    ev.preventDefault();
    void hand(host, attempt, ev.clipboardData?.getData("text/plain") ?? "");
  };
  field.onkeydown = (ev) => {
    if (ev.key === "Enter") void hand(host, attempt, field.value);
  };
  return field;
}

/** With the code on the clipboard the window comes to the front again, and the next key is the one that pastes. */
export function focusCode(): void {
  document.querySelector<HTMLInputElement>(".input.code")?.focus({ preventScroll: true });
}

/** How the sign-in of an account stands, in one line under it. */
export function signInLine(host: Host, provider: ProviderId, account: HubAccount | null): HTMLElement | null {
  const attempt = attemptOf(provider, account);
  if (!attempt) return null;
  const { signIn: now, failed, checking, copied } = attempt;
  if (failed) {
    const line = box("sign-in", el("span", "ell bad", failed));
    line.setAttribute("role", "alert");
    line.title = failed;
    return line;
  }
  const cancel = button("way", t("action.cancel"), `sign-in-cancel-${provider}`, () => {
    attempts.delete(provider);
    host.redraw();
    if (now) endSignIn(now.id, null).catch(() => {});
  });
  if (now?.pastes && !checking) return box("sign-in", codeField(host, provider, attempt), cancel);
  const said = !now ? t("signIn.starting") : checking ? t("signIn.checking") : t("signIn.waiting");
  const line = box("sign-in", now?.code ? el("b", "", now.code) : null, el("span", "ell", now?.code && copied ? t("signIn.copied") : said), checking ? null : cancel);
  line.setAttribute("role", "status");
  return line;
}

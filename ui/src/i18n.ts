import type { LanguagePref, LocaleCode } from "./types";

export const SUPPORTED_LOCALES: readonly LocaleCode[] = ["en", "ko"];

type LocaleDict = Record<string, string>;

const LOCALE_CACHE: Partial<Record<LocaleCode, LocaleDict>> = {};
let activeLocale: LocaleCode = "en";

function isLocaleCode(value: string): value is LocaleCode {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

function detectSystemLocale(): LocaleCode {
  const langs =
    navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || "en"];
  for (const raw of langs) {
    const base = String(raw || "").toLowerCase().split("-")[0];
    if (isLocaleCode(base)) return base;
  }
  return "en";
}

async function loadLocaleDict(loc: LocaleCode): Promise<LocaleDict> {
  const cached = LOCALE_CACHE[loc];
  if (cached) return cached;
  // The second file holds the words shared with opencodex, taken from its source by `bun run words`.
  const files = [`locales/${loc}.json`, `locales/opencodex.${loc}.json`].map(async (path) => {
    const resp = await fetch(path);
    if (!resp.ok) throw new Error(`Failed to load ${path}`);
    return (await resp.json()) as LocaleDict;
  });
  const data: LocaleDict = Object.assign({}, ...(await Promise.all(files)));
  LOCALE_CACHE[loc] = data;
  return data;
}

export async function setLocale(pref?: LanguagePref | string | null): Promise<LocaleCode> {
  const target: LocaleCode =
    !pref || pref === "auto"
      ? detectSystemLocale()
      : isLocaleCode(pref)
        ? pref
        : "en";
  await loadLocaleDict("en");
  if (target !== "en") {
    await loadLocaleDict(target);
  }
  activeLocale = target;
  document.documentElement.lang = activeLocale;
  applyStaticI18n();
  return activeLocale;
}

export function getLocale(): LocaleCode {
  return activeLocale;
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const dict = LOCALE_CACHE[activeLocale] ?? LOCALE_CACHE.en ?? {};
  let msg = dict[key] ?? LOCALE_CACHE.en?.[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      msg = msg.replaceAll(`{${k}}`, () => String(v));
    }
  }
  // A name decides the Korean particle after it. Read aloud, only 0, 3 and 6 among the ends of model names take "으로".
  return msg.replace(/(\S)\(으\)로/g, (_, last: string) => `${last}${/[036]/.test(last) ? "으로" : "로"}`);
}

/** Nothing listens on this computer, and opencodex was never here. */
export const NO_OPENCODEX = "err:no_opencodex";

const SETUP_ERRORS: Record<string, string> = {
  "err:no_auth_key": "error.noAuthKey",
  "err:key_refused": "error.keyRefused",
  "err:key_not_kept": "error.keyNotKept",
  "err:not_opencodex": "error.notOpencodex",
  [NO_OPENCODEX]: "error.noOpencodex",
  "err:connect:opencodex_off": "error.opencodexOff",
};

/** What the person can do about a connection that does not work, in one sentence; empty where only waiting helps. */
export function setupError(error: string): string {
  const key = SETUP_ERRORS[error];
  return key ? t(key) : "";
}

export function translateBackendError(raw: unknown): string {
  if (!raw) return "";
  const s = String(raw);
  const plain = setupError(s);
  if (plain) return plain;
  if (s.startsWith("err:json_parse:")) {
    return t("error.jsonParse", { detail: s.slice("err:json_parse:".length) });
  }
  if (s.startsWith("err:http:")) {
    return t("error.http", { status: s.slice("err:http:".length) });
  }
  if (s.startsWith("err:connect:")) {
    return t("error.connect");
  }
  if (s.startsWith("err:client:")) {
    const [reason] = s.slice("err:client:".length).split(":");
    const key = `error.client.${reason}`;
    return t(key) === key ? t("error.client.not_written") : t(key);
  }
  if (s.startsWith("err:plan_dates:")) return t(`error.plan_dates.${s.slice("err:plan_dates:".length)}`);
  const [, what, status, reason] = s.match(/^err:(model_map|model_list|sign_in|account):([^:]*):(.*)$/) ?? [];
  if (what) {
    const words = { model_map: "error.map", model_list: "error.models", sign_in: "error.signIn", account: "error.account" }[what] ?? "";
    const key = `${words}.${reason}`;
    return reason && t(key) !== key ? t(key) : t(words, { status });
  }
  if (s.startsWith("err:switch_failed:")) {
    const [status, ...reason] = s.slice("err:switch_failed:".length).split(":");
    const known: Record<string, string> = { "account is paused": "error.switchPaused", not_taken_over: "error.switchNotTaken" };
    const key = known[reason.join(":")];
    return key ? t(key) : t("error.switchFailed", { status: [status, reason.join(":")].filter(Boolean).join(": ") });
  }
  return s;
}

export function applyStaticI18n(): void {
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = t(key);
  });
  document.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]").forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.placeholder = t(key);
  });
}

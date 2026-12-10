(() => {
const SUPPORTED_LOCALES = ["en", "ko"];
const LOCALE_CACHE = {};
let activeLocale = "en";

function detectSystemLocale() {
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
  for (const raw of langs) {
    const base = String(raw || "").toLowerCase().split("-")[0];
    if (SUPPORTED_LOCALES.includes(base)) return base;
  }
  return "en";
}

async function loadLocaleDict(loc) {
  if (LOCALE_CACHE[loc]) return LOCALE_CACHE[loc];
  const resp = await fetch(`locales/${loc}.json`);
  if (!resp.ok) throw new Error(`Failed to load locale ${loc}`);
  const data = await resp.json();
  LOCALE_CACHE[loc] = data;
  return data;
}

async function setLocale(pref) {
  const target = !pref || pref === "auto" ? detectSystemLocale() : SUPPORTED_LOCALES.includes(pref) ? pref : "en";
  await loadLocaleDict("en");
  if (target !== "en") {
    await loadLocaleDict(target);
  }
  activeLocale = target;
  document.documentElement.lang = activeLocale;
  applyStaticI18n();
  return activeLocale;
}

function getLocale() {
  return activeLocale;
}

function t(key, vars) {
  const dict = LOCALE_CACHE[activeLocale] || LOCALE_CACHE.en || {};
  let msg = dict[key] ?? (LOCALE_CACHE.en && LOCALE_CACHE.en[key]) ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      msg = msg.replaceAll(`{${k}}`, String(v));
    }
  }
  return msg;
}

function translateBackendError(raw) {
  if (!raw) return "";
  const s = String(raw);
  if (s === "err:no_auth_key") return t("error.noAuthKey");
  if (s.startsWith("err:json_parse:")) return t("error.jsonParse", { detail: s.slice("err:json_parse:".length) });
  if (s.startsWith("err:http:")) return t("error.http", { status: s.slice("err:http:".length) });
  if (s.startsWith("err:connect:")) return t("error.connect", { detail: s.slice("err:connect:".length) });
  if (s.startsWith("err:switch_failed:")) return t("error.switchFailed", { status: s.slice("err:switch_failed:".length) });
  return s;
}

function applyStaticI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
}

window.I18N = {
  SUPPORTED_LOCALES,
  setLocale,
  getLocale,
  t,
  translateBackendError,
  applyStaticI18n,
};
})();

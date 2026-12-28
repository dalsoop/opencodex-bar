// Takes the words the bar shares with opencodex out of opencodex's own source, so both apps say the same thing.
// Usage: bun run words [tag]   (default: the latest opencodex release)
// Which words: the keys of ui/public/locales/opencodex.en.json. Add a key there with any value and run this.
const REPO = "lidge-jun/opencodex";
const LOCALES = ["en", "ko"] as const; // The first two columns of opencodex's copy tables, in this order.

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response;
}

const tag = process.argv[2] ?? (await (await get(`https://api.github.com/repos/${REPO}/releases/latest`)).json()).tag_name;
const source = async (path: string) => (await get(`https://raw.githubusercontent.com/${REPO}/${tag}/gui/src/${path}`)).text();
const [en, ko, table, bars] = await Promise.all(
  ["i18n/en.ts", "i18n/ko.ts", "i18n/account-probe-copy.ts", "components/QuotaBars.tsx"].map(source)
);
if (!bars.includes("QUOTA_WARN_THRESHOLD = 80;")) {
  throw new Error(`opencodex ${tag} no longer warns at 80 %: change WARN_PERCENT in hub.rs and providers.ts, then this line`);
}

const STRING = '"(?:[^"\\\\]|\\\\.)*"';
const keys = Object.keys(await Bun.file("ui/public/locales/opencodex.en.json").json());
for (const [column, locale] of LOCALES.entries()) {
  const words = keys.map((key) => {
    const name = `"${key.replaceAll(".", "\\.")}":\\s*`;
    const own = [en, ko][column].match(new RegExp(`${name}(${STRING})`))?.[1];
    const row = table.match(new RegExp(`${name}\\[((?:${STRING},?\\s*)+)\\]`))?.[1];
    const text = own ?? row?.match(new RegExp(STRING, "g"))?.[column];
    if (!text) throw new Error(`opencodex ${tag} has no "${key}" (${locale})`);
    return [key, JSON.parse(text)];
  });
  await Bun.write(`ui/public/locales/opencodex.${locale}.json`, `${JSON.stringify(Object.fromEntries(words), null, 2)}\n`);
}
console.log(`${keys.length} words from opencodex ${tag}; "git diff ui/public/locales" shows what changed`);

import { setLocale } from "../src/i18n";

/** Loads the app's own words, as the window does, for tests without a window. */
export async function useKorean(): Promise<void> {
  const realFetch = globalThis.fetch;
  Object.assign(globalThis, {
    document: { documentElement: {}, querySelectorAll: () => [] },
    fetch: async (path: string) => new Response(Bun.file(`${import.meta.dir}/../public/${path}`)),
  });
  await setLocale("ko");
  globalThis.fetch = realFetch;
}

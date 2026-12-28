export type ProviderId = string;

export type LocaleCode = "en" | "ko";
export type LanguagePref = "auto" | LocaleCode;

export interface ProviderDef {
  readonly id: ProviderId;
  /** Short, for the narrow list. */
  readonly name: string;
  /** opencodex's name for it, where that is longer. */
  readonly title?: string;
  readonly color: string;
  readonly sample: readonly [usable: number, usedPercent: number];
}

export interface CustomWindow {
  label?: string | null;
  percent?: number | null;
  resetAt?: number | null;
}

export interface AccountQuota {
  fiveHourPercent?: number | null;
  fiveHourResetAt?: number | null;
  weeklyPercent?: number | null;
  weeklyResetAt?: number | null;
  monthlyPercent?: number | null;
  monthlyResetAt?: number | null;
  /** Reset tickets left; absent when the Hub does not know. */
  resetCredits?: number | null;
  /** When those tickets expire (ms since epoch), as far as the Hub knows. */
  resetCreditExpiries?: number[];
  /** When the Hub last observed this quota (ms since epoch). */
  updatedAt?: number | null;
  customWindows?: CustomWindow[] | null;
}

/** The account's state, under opencodex's names (`acctTable.flag.*`). */
export type AccountFlag =
  | "ok"
  | "paused"
  | "verify"
  | "reauth"
  | "rateLimited"
  | "quotaLimited"
  | "quotaExhausted"
  | "quotaFull"
  | "warning"
  | "stale";

export interface HubAccount {
  idSuffix?: string | null;
  label?: string | null;
  email?: string | null;
  plan?: string | null;
  active?: boolean;
  paused?: boolean;
  /** Why the Hub could not read the quota the last time. */
  quotaFailure?: string | null;
  quota?: AccountQuota | null;
  flag: AccountFlag;
  usable: boolean;
  /** The one share that stands for the account; null when no quota is known. */
  usedPercent?: number | null;
}

export interface HubSnapshot {
  fetchedAt?: string | null;
  authSource?: string | null;
  error?: string | null;
  providers?: Partial<Record<ProviderId, HubAccount[]>> | null;
}

export interface AppConfig {
  hubBase: string;
  pinned: ProviderId[];
  refreshIntervalSec: number;
  language: LanguagePref;
  onboardingCompleted: boolean;
  readKey: string;
  cfAccessClientId: string;
  cfAccessClientSecret: string;
  /** Set only through the CLI; the UI carries them through unchanged. */
  sopsFile?: string;
  sopsKeyFile?: string;
}

export interface GetStateResponse {
  config: AppConfig;
  snapshot: HubSnapshot | null;
  configPath?: string;
  exePath?: string;
}

export interface ReloadResponse {
  config?: AppConfig;
  snapshot?: HubSnapshot | null;
  configPath?: string;
  exePath?: string;
}

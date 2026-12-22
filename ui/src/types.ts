export type ProviderId = string;

export type LocaleCode = "en" | "ko";
export type LanguagePref = "auto" | LocaleCode;

export interface ProviderDef {
  readonly id: ProviderId;
  readonly name: string;
  readonly color: string;
  readonly sample: readonly [usable: number, remainingPct: number];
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
  /** Manual rate-limit reset coupons left; only some providers report it. */
  resetCredits?: number | null;
  /** When those coupons expire (ms since epoch), as far as the Hub knows. */
  resetCreditExpiries?: number[];
  /** When the Hub last observed this quota (ms since epoch). */
  updatedAt?: number | null;
  customWindows?: CustomWindow[] | null;
}

export interface HubAccount {
  idSuffix?: string | null;
  label?: string | null;
  email?: string | null;
  plan?: string | null;
  active?: boolean;
  paused?: boolean;
  needsReauth?: boolean;
  health?: string | null;
  quota?: AccountQuota | null;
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

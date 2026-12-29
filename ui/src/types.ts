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
  /** Where a subscriber sees and changes the plan, as the provider's own help names it. */
  readonly planPage?: string;
}

export interface CustomWindow {
  label?: string | null;
  displayLabel?: string | null;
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
  /** Windows that opencodex shows and does not choose an account by, such as the week of one model. */
  displayWindows?: CustomWindow[] | null;
  creditsUsd?: { percent?: number | null; expiresAt?: number | null } | null;
}

export interface Ticket {
  name?: string | null;
  /** Uses left; the reader sends none without. */
  left: number;
  endsAt?: number | null;
  /** What a use resets: `five_hour`, `seven_day`, `seven_day_overage_included`. */
  clears?: string[];
  usableNow?: boolean;
  useRequiresLimit?: boolean;
}

/** Reset tickets, as the provider answered or did not ("failed"); "notAsked" by an opencodex without our reader. */
export interface Tickets {
  state: "read" | "failed" | "notAsked";
  items?: Ticket[];
}

/** What the window uses of opencodex's own row of an account. */
export interface HubRow {
  pauseDetails?: { reason?: string; pausedAt?: number };
  pauseEvidence?: { message?: string };
  priority?: number;
}

/** The account's state, under opencodex's names (`acctTable.flag.*`). */
export type AccountFlag =
  | "ok"
  | "paused"
  | "verify"
  | "refused"
  | "reauth"
  | "rateLimited"
  | "quotaLimited"
  | "quotaExhausted"
  | "quotaFull"
  | "warning"
  | "stale";

export interface HubAccount {
  idSuffix?: string | null;
  /** This app's own name for the account, the same after a new sign-in. */
  ownId?: string;
  label?: string | null;
  email?: string | null;
  plan?: string | null;
  /** When the Hub read the plan, by when it reads it again, and whether it may have changed since (ms since epoch). */
  planCheck?: { at?: number | null; nextBy?: number | null; mayHaveChanged?: boolean } | null;
  active?: boolean;
  paused?: boolean;
  /** Why the Hub could not read the quota the last time. */
  quotaFailure?: string | null;
  /** The provider is asked for the usage of the account in use only, and this one is not in use. */
  readOnlyInUse?: boolean;
  quota?: AccountQuota | null;
  flag: AccountFlag;
  usable: boolean;
  /** The one share that stands for the account; null when no quota is known. */
  usedPercent?: number | null;
  /** Its place in the Hub's own list, from 1. */
  ordinal?: number;
  /** Its place in the order in which the Hub gives out requests, from 1; null while it gets no request. */
  turn?: number | null;
  /** When a used-up account may go on (ms since epoch), as far as that is known. */
  backAt?: number | null;
  /** The provider refuses this account's requests for a model family since then; `passes` went through later. */
  /** `says` is the provider's own sentence for it, where the Hub knows one. */
  refused?: { model: string; since: number; passes?: string | null; says?: string | null } | null;
  tickets?: Tickets | null;
  hub?: HubRow | null;
  /** What the Hub's reader can do with it for this window; an older reader says nothing. */
  can?: AccountAct[];
  /** The Hub holds it blocked, and a later reading contradicts that, as after a payment. */
  blockEnded?: boolean;
}

export type AccountAct = "signIn" | "pause" | "order";
export type AccountChange = { pause: boolean } | { order: number };

/** A sign-in that the Hub began. `code` is one to type on the provider's page; `pastes` when that page shows one instead. */
export interface SignIn {
  id: string;
  state: "waiting" | "done" | "failed";
  reason?: string | null;
  url?: string | null;
  code?: string | null;
  pastes: boolean;
}

/** A provider of which no account can go on. */
export interface ProviderOut {
  usedUp: boolean;
  backAt?: number | null;
}

export interface HubSnapshot {
  fetchedAt?: string | null;
  authSource?: string | null;
  /** Why the last reading failed. The values are those of the one before. */
  error?: string | null;
  /** What to say about that: nothing at first, `late` after minutes without accounts, `off` when opencodex does not run. */
  trouble?: "error" | "late" | "off" | null;
  providers?: Partial<Record<ProviderId, HubAccount[]>> | null;
  out?: Partial<Record<ProviderId, ProviderOut>> | null;
  /** The models each program can ask the Hub for. */
  models?: Partial<Record<ClientId, HubModel[]>> | null;
  answered?: Partial<Record<ClientId, Answered | null>> | null;
  modelMap?: ModelMap | null;
  /** The providers of which an account can be added from here. */
  signsIn?: ProviderId[] | null;
}

/** The programs of this computer that ask the Hub. */
export type ClientId = "claude" | "codex";

export interface HubModel {
  id: string;
  name?: string | null;
  provider: ProviderId;
  /** The tokens it takes; absent when the Hub does not say. */
  window?: number | null;
}

/** The last answer the Hub gave to a program, over all computers: they share one key. */
export interface Answered {
  asked?: string | null;
  served?: string | null;
  provider?: ProviderId | null;
  idSuffix?: string | null;
  at?: number | null;
}

/** Models that the Hub answers in place of others, for everybody who asks it. */
export interface ModelMap {
  entries?: Record<string, string>;
  /** The one change made from this app; null while there is none, absent when the Hub does not offer changes. */
  bar?: MapChange | null;
}

export interface MapChange {
  /** A model, or "*" for every Claude model. */
  from: string;
  to: string;
  at: number;
  /** The models that somebody else had an entry for, which stays. */
  kept?: string[];
}

export interface MapWish {
  from: string;
  to: string | null;
  was: string | null;
}

/** A model as opencodex's own page lists it. Switched off, it is missing from the lists that programs choose from. */
export interface ListedModel {
  provider: ProviderId;
  id: string;
  name?: string | null;
  on: boolean;
  /** Who asked for it in the last days; null when nobody did, absent when that could not be read. */
  used?: { requests: number; by: { name: string | null; requests: number }[] } | null;
  /** The settings of the Hub that name it, such as "combo:fast". */
  in?: string[] | null;
  /** The models behind a combo, where opencodex says them; `quotaOnly` hands over for a used-up quota alone. */
  relay?: { targets: { provider: ProviderId; id: string }[]; strategy?: string | null; quotaOnly?: boolean } | null;
  /** The name that a person gave it, under which programs ask for it. */
  alias?: string | null;
  /** Added by a person, not by its provider's own list. */
  custom?: boolean;
  /** It can be asked for as a Fast variant, and the tokens it takes. Else the lists of the programs say so. */
  fast?: boolean;
  window?: number | null;
}

export interface ModelList {
  models: ListedModel[];
  /** What the Hub does with a model that a provider adds: "off" lists it switched off. */
  newModels?: "on" | "off" | "admit" | null;
}

export interface ModelSwitch {
  provider: ProviderId;
  id: string;
  on: boolean;
}

/** `undo` goes back as the Hub gave it. */
export type ModelListWish = { changes: ModelSwitch[] } | { undo: unknown } | { newModels: "on" | "off" };

export interface ModelListAnswer extends ModelList {
  undo?: unknown;
  /** Not everything went through; the list says what did. */
  error?: string;
}

export type Route = "opencodex" | "own" | "other";

/** How one program of this computer is connected, by its own settings file. */
export interface ClientState {
  client: ClientId;
  trouble: "absent" | "unreadable" | "own_key" | null;
  route: Route;
  other: string | null;
  /** What a new session begins with; null leaves it to the program. */
  model: string | null;
  /** Whether the program has a sign-in of its own here; null when that cannot be told. */
  signedIn: boolean | null;
  canOpencodex: boolean;
  /** The last change made here, while it is in force. */
  last: { route: Route | null; model: string | null; at: number } | null;
  changedElsewhere: boolean;
}

export type ClientWish = { route: Route } | { model: string } | "undo";

/** What was entered for a subscription, as days ("2027-01-28"): when it was paid, with the next payment, or when it ends. */
export type PlanDate = { kind: "payment"; paid: string; next: string } | { kind: "end"; end: string };
/** By `HubAccount.ownId`. */
export type PlanDates = Record<string, PlanDate>;
export type PlanDateWish = { payment: string } | { end: string } | "clear";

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

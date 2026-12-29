import type {
  AccountChange,
  AppConfig,
  ClientId,
  ClientState,
  ClientWish,
  GetStateResponse,
  HubAccount,
  HubSnapshot,
  MapWish,
  ModelList,
  ModelListAnswer,
  ModelListWish,
  PlanDates,
  PlanDateWish,
  ProviderId,
  ReloadResponse,
  SignIn,
} from "./types";

interface TauriEvent<T> {
  payload: T;
}

interface TauriGlobal {
  core: {
    invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  };
  event: {
    listen<T>(event: string, handler: (event: TauriEvent<T>) => void): Promise<() => void>;
  };
  opener: {
    openUrl(url: string): Promise<void>;
  };
  window: {
    getCurrentWindow(): { label: string; setTitle(title: string): Promise<void> };
  };
}

declare global {
  interface Window {
    __TAURI__: TauriGlobal;
  }
}

export function getState(): Promise<GetStateResponse> {
  return window.__TAURI__.core.invoke<GetStateResponse>("get_state");
}

export function refreshNow(): Promise<HubSnapshot> {
  return window.__TAURI__.core.invoke<HubSnapshot>("refresh_now");
}

export function updateConfig(config: AppConfig): Promise<HubSnapshot> {
  return window.__TAURI__.core.invoke<HubSnapshot>("update_config", { config });
}

export function togglePin(provider: ProviderId): Promise<AppConfig> {
  return window.__TAURI__.core.invoke<AppConfig>("toggle_pin", { provider });
}

export function switchAccount(provider: ProviderId, idSuffix: string): Promise<HubSnapshot> {
  return window.__TAURI__.core.invoke<HubSnapshot>("switch_account", { provider, idSuffix });
}

export function changeAccount(provider: ProviderId, idSuffix: string, change: AccountChange): Promise<HubSnapshot> {
  return window.__TAURI__.core.invoke<HubSnapshot>("change_account", { provider, idSuffix, change });
}

/** Without an account the sign-in adds one. */
export function startSignIn(provider: ProviderId, idSuffix: string | null): Promise<SignIn> {
  return window.__TAURI__.core.invoke<SignIn>("start_sign_in", { provider, idSuffix });
}

/** Answers when the sign-in has ended, with the accounts as they are then. */
export function followSignIn(id: string): Promise<{ signIn: SignIn; snapshot: HubSnapshot }> {
  return window.__TAURI__.core.invoke("follow_sign_in", { id });
}

/** Hands over the code that the provider's page showed; without one it gives the sign-in up. */
export function endSignIn(id: string, code: string | null): Promise<SignIn> {
  return window.__TAURI__.core.invoke<SignIn>("end_sign_in", { id, code });
}

/** The browser profile in which an account was added is that account's own from now on. */
export function keepProfile(provider: ProviderId, ownId: string): Promise<void> {
  return window.__TAURI__.core.invoke<void>("keep_profile", { provider, ownId });
}

export function clientStates(): Promise<ClientState[]> {
  return window.__TAURI__.core.invoke<ClientState[]>("client_states");
}

export function changeClient(client: ClientId, wish: ClientWish): Promise<ClientState[]> {
  return window.__TAURI__.core.invoke<ClientState[]>("change_client", { client, wish });
}

export function changeModelMap(wish: MapWish): Promise<HubSnapshot> {
  return window.__TAURI__.core.invoke<HubSnapshot>("change_model_map", { wish });
}

export function modelList(): Promise<ModelList> {
  return window.__TAURI__.core.invoke<ModelList>("model_list");
}

export function changeModelList(wish: ModelListWish): Promise<ModelListAnswer> {
  return window.__TAURI__.core.invoke<ModelListAnswer>("change_model_list", { wish });
}

export function readPlanDates(): Promise<PlanDates> {
  return window.__TAURI__.core.invoke<PlanDates>("read_plan_dates");
}

export function changePlanDate(ownId: string, change: PlanDateWish): Promise<PlanDates> {
  return window.__TAURI__.core.invoke<PlanDates>("change_plan_date", { ownId, change });
}

/** Gives this window, the popover or the app's own, the height of its content. */
export function fitWindow(height: number): Promise<void> {
  return window.__TAURI__.core.invoke<void>("fit_height", { height });
}

/** The page stands in the app's own window, with a title bar, and not in the popover. */
export function isOwnWindow(): boolean {
  return window.__TAURI__.window.getCurrentWindow().label === "window";
}

export function openOnboarding(): Promise<void> {
  return window.__TAURI__.core.invoke<void>("open_onboarding");
}

export function closeOnboarding(): Promise<void> {
  return window.__TAURI__.core.invoke<void>("close_onboarding");
}

export function openDashboard(url: string): Promise<void> {
  return window.__TAURI__.core.invoke<void>("open_dashboard", { url });
}

export function reloadConfigAndRefresh(): Promise<ReloadResponse> {
  return window.__TAURI__.core.invoke<ReloadResponse>("reload_config_and_refresh");
}

export function onSnapshotUpdated(handler: (snapshot: HubSnapshot) => void): Promise<() => void> {
  return window.__TAURI__.event.listen<HubSnapshot>("snapshot-updated", (e) => {
    handler(e.payload);
  });
}

/** Opens a page in the browser profile of the account; where that is not possible, as any other link. One that is not
 * there yet has no `ownId`, and gets a profile that waits for it. */
export function openForAccount(provider: ProviderId, account: Pick<HubAccount, "ownId" | "email" | "label">, url: string): Promise<void> {
  const args = { ownId: account.ownId ?? "", provider, address: account.email ?? account.label ?? "", url };
  return window.__TAURI__.core.invoke<void>("open_for_account", args).catch(() => openExternalUrl(url));
}

/** Where a person gets OpenCodex. */
export const OPENCODEX_SITE = "https://opencodex.me";

export function openExternalUrl(url: string): Promise<void> {
  return window.__TAURI__.opener.openUrl(url);
}

/** What stands in the bar of this window. Only the setup's window has one. */
export function setWindowTitle(title: string): Promise<void> {
  return window.__TAURI__.window.getCurrentWindow().setTitle(title);
}

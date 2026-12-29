/**
 * What a provider's page offers beside its models. Members see what they can read and the menu's
 * sort; what writes is the owner's.
 */
import {
  MODEL_PROVIDERS,
  PENGUIN_GO_PROVIDER_ID,
  isAddableGroup,
  type ModelProviderInfo,
} from "../../model-catalog/index";
import type { ProviderConnectionDto } from "@prismshadow/penguin-server/api";

export type GroupHeaderAction =
  "balance" | "connect" | "addModel" | "deleteGroup" | "speedTest" | "settings";

/** What the "Connected" menu holds, in order. */
export type ConnectedMenuItem = "syncModels" | "reconnect" | "disconnect";

/** A row as far as the environment is concerned (GET /models' preview). */
export interface EnvKeyedRowLike {
  /** The environment's, masked, where it would be used. */
  envKeyMasked?: string | undefined;
}

/** The group obtains its key through an authorization flow: TokenDance's own, or a bridged one. */
export function hasConnectFlow(provider: ModelProviderInfo): boolean {
  return provider.oauth !== undefined || provider.bridgeAuth !== undefined;
}

/** "Connected": a key of the provider's own. One typed on a model is that model's alone. */
export function groupKeyStored(group: ProviderConnectionDto | undefined): boolean {
  return Boolean(group?.apiKeyMasked);
}

/**
 * Whether a row's key comes from the server's environment — DeepSeek's DEEPSEEK_API_KEY, say,
 * which MMSP's client reads only for the vendor's own endpoint. It does not make a group
 * "connected"; it does let the balance be read.
 */
export function groupKeyFromEnv(rows: readonly EnvKeyedRowLike[]): boolean {
  return rows.some((row) => Boolean(row.envKeyMasked));
}

export interface GroupHeaderFacts {
  isOwner: boolean;
  /** The group holds its own key (groupKeyStored). */
  keyStored: boolean;
  /** A row's key comes from the server's environment instead (groupKeyFromEnv). */
  keyFromEnv?: boolean;
  /**
   * This group's balance is the one pinned beside the user name. It keeps the balance in the
   * header even after the key is gone, so the pin can still be taken off where it was put on.
   */
  balancePinned: boolean;
}

/** The provider's actions. */
export function groupHeaderActions(
  provider: ModelProviderInfo,
  { isOwner, keyStored, keyFromEnv = false, balancePinned }: GroupHeaderFacts,
): GroupHeaderAction[] {
  const actions: GroupHeaderAction[] = [];
  // Without a key, stored or from the environment, there is nothing to ask the vendor with.
  if (provider.balance !== undefined && (keyStored || keyFromEnv || balancePinned)) {
    actions.push("balance");
  }
  if (hasConnectFlow(provider)) actions.push("connect");
  // The sort is a view preference that writes nothing, so a member keeps the gear for it.
  if (!isOwner) return [...actions, "settings"];
  if (isAddableGroup(provider.id)) actions.push("addModel");
  // A built-in group is catalog identity; a user-defined one exists only through its rows.
  if (!MODEL_PROVIDERS.some((p) => p.id === provider.id)) actions.push("deleteGroup");
  actions.push("speedTest", "settings");
  return actions;
}

/**
 * The rows of a connected group's menu: Sync models on Penguin Go, whose platform catalog the
 * group key reads; then Reconnect (the group's flow again, for a fresh key or another account)
 * and Disconnect (clears the group key), on every group with a connect flow.
 */
export function connectedMenuItems(provider: ModelProviderInfo): ConnectedMenuItem[] {
  return provider.id === PENGUIN_GO_PROVIDER_ID
    ? ["syncModels", "reconnect", "disconnect"]
    : ["reconnect", "disconnect"];
}

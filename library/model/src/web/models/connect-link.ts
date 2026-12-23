/**
 * Links that open the Models page where a provider gets its key. For a provider the catalog gives
 * a connect flow that is the flow itself (the first-run guide's 「连接」 buttons lead there too,
 * owner only); for any other it is the provider's group, unfolded and in view. The page acts on
 * the parameter once, then drops it so a reload or a Back does not act on it again.
 */
import { providerInfo } from "../../model-catalog/index";

/** The query parameter naming the provider whose connect flow the Models page opens on. */
export const CONNECT_PARAM = "connect";

/** The query parameter naming the provider whose group the Models page opens on. */
export const GROUP_PARAM = "group";

export function connectPath(providerId: string): string {
  return `/models?${CONNECT_PARAM}=${encodeURIComponent(providerId)}`;
}

/** Where a provider's key is set: its connect flow, else its group. */
export function setKeyPath(providerId: string): string {
  return providerInfo(providerId)?.bridgeAuth !== undefined
    ? connectPath(providerId)
    : `/models?${GROUP_PARAM}=${encodeURIComponent(providerId)}`;
}

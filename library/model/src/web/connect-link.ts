/**
 * Links that open the Models page on something. Where a provider gets its key: for a provider the
 * catalog gives a connect flow that is the flow itself (the first-run guide's 「连接」 buttons lead
 * there too, owner only); for any other it is the provider's group, unfolded and in view. And a
 * model's dialog, for a request that failed over that model's own key or settings
 * (models/model-key-layer.tsx). The page acts on the parameter once, then drops it so a reload or
 * a Back does not act on it again.
 */
import { providerInfo } from "../model-catalog/index";

/** The query parameter naming the provider whose connect flow the Models page opens on. */
export const CONNECT_PARAM = "connect";

/** The query parameter naming the provider whose group the Models page opens on. */
export const GROUP_PARAM = "group";

/** The query parameters naming the model whose dialog the Models page opens on. */
export const EDIT_PROVIDER_PARAM = "provider";
export const EDIT_MODEL_PARAM = "model";
/** Beside those two: the dialog opens on the model's price. */
export const EDIT_PRICE_PARAM = "price";

export function connectPath(providerId: string): string {
  return `/models?${CONNECT_PARAM}=${encodeURIComponent(providerId)}`;
}

/** Where a provider's key is set: its connect flow, else its group. */
export function setKeyPath(providerId: string): string {
  return providerInfo(providerId)?.bridgeAuth !== undefined
    ? connectPath(providerId)
    : `/models?${GROUP_PARAM}=${encodeURIComponent(providerId)}`;
}

/** Where a model's price is typed in: its dialog, with the cursor in the first price. */
export function modelPricePath(provider: string, modelId: string): string {
  return `${modelEditPath(provider, modelId)}&${EDIT_PRICE_PARAM}=1`;
}

export function modelEditPath(provider: string, modelId: string): string {
  return `/models?${new URLSearchParams({ [EDIT_PROVIDER_PARAM]: provider, [EDIT_MODEL_PARAM]: modelId }).toString()}`;
}

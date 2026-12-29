/**
 * Links that open the Models page on something, once: the page drops the parameters as it opens
 * it, so a reload or a Back does not open it again.
 *
 * - On a provider's connect flow: the first-run guide's 「连接」 buttons (owner only, and only for a
 *   group the catalog gives a connect flow).
 * - On a model's dialog: a request that failed over that model's own key or settings
 *   (model-key-layer.tsx).
 */

/** The query parameter naming the provider whose connect flow the Models page opens on. */
export const CONNECT_PARAM = "connect";

export function connectPath(providerId: string): string {
  return `/models?${CONNECT_PARAM}=${encodeURIComponent(providerId)}`;
}

/** The query parameters naming the model whose dialog the Models page opens on. */
export const EDIT_PROVIDER_PARAM = "provider";
export const EDIT_MODEL_PARAM = "model";

export function modelEditPath(provider: string, modelId: string): string {
  return `/models?${new URLSearchParams({ [EDIT_PROVIDER_PARAM]: provider, [EDIT_MODEL_PARAM]: modelId }).toString()}`;
}

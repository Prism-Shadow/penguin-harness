/**
 * Asking for the place a model's key or settings are changed, from anywhere: a request that failed
 * over them asks from the conversation it failed in. The models feature's layer owns the answer
 * (model-key-layer.tsx, mounted once beside every page).
 */
import { layerRequest } from "./layer-request";

export interface ModelSettingsRequest {
  provider: string;
  modelId: string;
  /** `key`: where the key this model uses is set; `model`: the model's own settings. */
  what: "key" | "model";
}

export const { ask: requestModelSettings, onAsk: onModelSettingsRequest } =
  layerRequest<ModelSettingsRequest>();

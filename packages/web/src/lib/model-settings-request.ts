/**
 * Asking for the place a model's key or settings are changed, from anywhere: a request that failed
 * over them asks from the conversation it failed in. The models feature's layer owns the answer
 * (model-key-layer.tsx, mounted once beside every page).
 *
 * A request made before the layer has mounted is kept and delivered the moment it subscribes, as
 * a Settings request is (settings-request.ts).
 */
export interface ModelSettingsRequest {
  provider: string;
  modelId: string;
  /** `key`: where the key this model uses is set; `model`: the model's own settings. */
  what: "key" | "model";
}

type Listener = (request: ModelSettingsRequest) => void;

let listener: Listener | null = null;
let pending: ModelSettingsRequest | null = null;

export function requestModelSettings(request: ModelSettingsRequest): void {
  if (listener) listener(request);
  else pending = request;
}

/** The layer's side: one listener at a time, taking a request made before it mounted at once. */
export function onModelSettingsRequest(next: Listener): () => void {
  listener = next;
  if (pending) {
    const request = pending;
    pending = null;
    next(request);
  }
  return () => {
    if (listener === next) listener = null;
  };
}

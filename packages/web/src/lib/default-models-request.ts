/**
 * Opening the Project's Default model settings dialog: the Models page's header, the composer's
 * reminder, a connect flow that leaves a Project with keys but no default — anything outside the layer that
 * owns the dialog (the models feature's default-models-layer.tsx, mounted once beside every page).
 */
import { layerRequest } from "./layer-request";

const { ask, onAsk } = layerRequest<void>();

/** Asks the mounted layer to open the dialog on the current Project. */
export const requestDefaultModels = (): void => ask();

/** The layer's side. */
export const onDefaultModelsRequest = onAsk;

const MODELS_CHANGED = "penguin-project-models-changed";

/**
 * A Project's model table changed in this window (a key saved, a provider connected, a default
 * set): the onboarding reads it again to see whether a model can be used now. Other windows read
 * it again when they are next shown.
 */
export function notifyModelsChanged(projectId: string): void {
  window.dispatchEvent(new CustomEvent(MODELS_CHANGED, { detail: projectId }));
}

/** Calls `fn` with the Project of every such change until the returned function is called. */
export function onModelsChanged(fn: (projectId: string) => void): () => void {
  const listener = (event: Event) => fn((event as CustomEvent<string>).detail);
  window.addEventListener(MODELS_CHANGED, listener);
  return () => window.removeEventListener(MODELS_CHANGED, listener);
}

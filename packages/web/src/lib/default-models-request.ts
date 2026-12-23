/**
 * Opening the Project's Default model settings dialog: the Models page's header, the composer's
 * reminder, a connect flow that leaves a Project with keys but no default — anything outside the layer that
 * owns the dialog (the models feature's default-models-layer.tsx, mounted once beside every page).
 *
 * A request made before the layer has mounted is kept and delivered the moment it subscribes, as
 * a Settings request is (settings-request.ts).
 */
/** What is asked for: the dialog itself, or whichever step the Project's model setup is at. */
export type DefaultModelsRequest = "dialog" | "setup";

type Listener = (request: DefaultModelsRequest) => void;

let listener: Listener | null = null;
let pending: DefaultModelsRequest | null = null;

/** Asks the mounted layer to open the dialog on the current Project. */
export function requestDefaultModels(): void {
  request("dialog");
}

/**
 * Asks it to take the reader through setting a model up: connecting a provider or adding a key
 * while no chat model has one, else choosing the defaults.
 */
export function requestModelSetup(): void {
  request("setup");
}

function request(what: DefaultModelsRequest): void {
  if (listener) listener(what);
  else pending = what;
}

/** The layer's side: one listener at a time, taking a request made before it mounted at once. */
export function onDefaultModelsRequest(next: Listener): () => void {
  listener = next;
  if (pending !== null) {
    const asked = pending;
    pending = null;
    next(asked);
  }
  return () => {
    if (listener === next) listener = null;
  };
}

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

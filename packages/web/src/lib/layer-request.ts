/**
 * Asking a layer that is mounted once beside every page to open something, from anywhere. A
 * request made before the layer has mounted (the app is still signing in, the layout is not up)
 * is kept and delivered the moment it subscribes.
 */
export function layerRequest<T>(): {
  ask: (request: T) => void;
  /** The layer's side: one listener at a time, until the returned function is called. */
  onAsk: (next: (request: T) => void) => () => void;
} {
  let listener: ((request: T) => void) | null = null;
  let pending: { request: T } | null = null;
  return {
    ask: (request) => {
      if (listener) listener(request);
      else pending = { request };
    },
    onAsk: (next) => {
      listener = next;
      const early = pending;
      pending = null;
      if (early) next(early.request);
      return () => {
        if (listener === next) listener = null;
      };
    },
  };
}

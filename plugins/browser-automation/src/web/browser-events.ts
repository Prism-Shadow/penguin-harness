/**
 * Local in-window dispatch for events arriving on the plugin's own `/api/builtin-browser/events`
 * stream (opened by `BrowserFollower` in browser-layer.tsx) to any listeners inside the plugin.
 */
import type { BuiltinBrowserServerEvent } from "@prismshadow/penguin-server/api";

export function isBuiltinBrowserEvent(ev: { type?: string }): ev is BuiltinBrowserServerEvent {
  return (
    ev.type === "builtin_browser_tabs" ||
    ev.type === "builtin_browser_open" ||
    ev.type === "builtin_browser_session" ||
    ev.type === "builtin_browser_close" ||
    ev.type === "builtin_browser_activity" ||
    ev.type === "builtin_browser_metrics" ||
    ev.type === "builtin_browser_backend" ||
    ev.type === "builtin_browser_extension" ||
    ev.type === "builtin_browser_control"
  );
}

type Listener = (ev: BuiltinBrowserServerEvent) => void;

const listeners = new Set<Listener>();
const resyncListeners = new Set<() => void>();

export function publishBuiltinBrowserEvent(ev: BuiltinBrowserServerEvent): void {
  for (const listener of [...listeners]) listener(ev);
}

export function subscribeBuiltinBrowserEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The browser event stream reconnected after an interruption or server restart: re-read status and
 * settings and drop transient activity marks.
 */
export function publishBuiltinBrowserResync(): void {
  for (const listener of [...resyncListeners]) listener();
}

export function subscribeBuiltinBrowserResync(listener: () => void): () => void {
  resyncListeners.add(listener);
  return () => {
    resyncListeners.delete(listener);
  };
}

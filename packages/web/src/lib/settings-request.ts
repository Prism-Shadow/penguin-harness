/**
 * Opening Settings from anywhere: the account menu's row, ⌘,, a page that links to a setting
 * (the composer's sandbox link, the Plugins page), a plugin asking through the plugin face.
 *
 * Settings is a route (lib/settings-categories.ts), so a request is a navigation to the place it
 * names, made by the settings module's runtime (mounted once inside the router). A request made
 * before it has mounted (the app is still signing in) is kept and delivered the moment it
 * subscribes, so "open Settings on Appearance" is honoured however early it is asked. Every old
 * page key still opens its new place (LEGACY_SETTINGS_KEYS).
 */
import { settingsRequestPath, type SettingsRequestOptions } from "./settings-categories";

export interface SettingsRequest extends SettingsRequestOptions {
  /**
   * The page to open on: a category (`appearance`), an old page key (`proxy`), a plugin page
   * (`plugin:<package>`) or a contributed page's key. Absent: the last category of this visit,
   * else the first.
   */
  section?: string;
}

type Listener = (path: string) => void;

let listener: Listener | null = null;
let pending: string | null = null;

/** Opens Settings at the place `request` names; kept until the runtime mounts if it has not. */
export function requestSettings(request: SettingsRequest = {}): void {
  const { section, ...options } = request;
  const path = settingsRequestPath(section, options);
  if (listener) listener(path);
  else pending = path;
}

/** The same, for the plugin face's `requestSettings`, which names a page by any key. */
export function requestSettingsPage(request: { section?: string } = {}): void {
  requestSettings(request.section === undefined ? {} : { section: request.section });
}

/**
 * The runtime's side: navigates to each requested address for as long as it is mounted, and takes
 * a request made before it mounted at once. One listener at a time.
 */
export function onSettingsRequest(next: Listener): () => void {
  listener = next;
  if (pending !== null) {
    const path = pending;
    pending = null;
    next(path);
  }
  return () => {
    if (listener === next) listener = null;
  };
}

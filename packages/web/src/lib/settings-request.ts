/**
 * Opening the Settings dialog: the account menu's Settings row, and anything outside it — a host
 * that frames the app on a settings page, a future command.
 *
 * The dialog and its open state belong to the settings module's layer (features/settings/
 * settings-layer.tsx), mounted once beside every page, so a caller asks through here rather than
 * reaching for that state, however early (layer-request.ts).
 */
import { layerRequest } from "./layer-request";
import type { ContributedSettingsKey, SettingsSectionKey } from "./settings-sections";

export interface SettingsRequest {
  /** The page to open on; absent opens the viewer's first page, as the menu row does. */
  section?: SettingsSectionKey;
}

const { ask, onAsk } = layerRequest<SettingsRequest>();

/** Asks the mounted layer to open Settings. */
export const requestSettings = (request: SettingsRequest = {}): void => ask(request);

/**
 * The same for a page named by a key the app's code does not know — a contributed page, as the
 * plugin face asks for it. An unknown key opens the viewer's first page, as any other does.
 */
export function requestSettingsPage(request: { section?: string } = {}): void {
  requestSettings(
    request.section === undefined ? {} : { section: request.section as ContributedSettingsKey },
  );
}

/** The layer's side: answers requests for as long as it is mounted. */
export const onSettingsRequest = onAsk;

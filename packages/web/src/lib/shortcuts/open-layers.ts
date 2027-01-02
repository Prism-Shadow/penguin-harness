/**
 * No global command runs behind an open dialog or menu: they all join the UI package's Escape layer
 * stack. The package cannot reach the app's dispatcher, so the entry (main.tsx) joins the two,
 * before the mount.
 */
import { hasEscLayers, watchEscLayers } from "@prismshadow/penguin-ui";
import { setShortcutBlocker } from "./dispatcher";

export function holdCommandsBehindLayers(): void {
  setShortcutBlocker(hasEscLayers, watchEscLayers);
}

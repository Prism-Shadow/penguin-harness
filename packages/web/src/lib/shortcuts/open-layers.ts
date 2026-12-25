/**
 * No global command runs behind an open dialog or menu: they are the component kit's
 * open layers (lib/kit-layers.ts) or join the app's own stack (lib/esc-layers.ts). Neither can
 * reach the dispatcher, so the entry (main.tsx) joins the three, before the mount.
 */
import { hasEscLayers, watchEscLayers } from "../esc-layers";
import { kitLayerOpen, kitMenuOpen, watchKitLayers } from "../kit-layers";
import { setShortcutBlocker } from "./dispatcher";

export function holdCommandsBehindLayers(): void {
  setShortcutBlocker(
    // An open menu has the keyboard to itself: it holds back what opens over a dialog, too.
    () => (kitMenuOpen() ? "menu" : hasEscLayers() || kitLayerOpen()),
    (changed) => {
      const stops = [watchEscLayers(changed), watchKitLayers(changed)];
      return () => stops.forEach((stop) => stop());
    },
  );
}

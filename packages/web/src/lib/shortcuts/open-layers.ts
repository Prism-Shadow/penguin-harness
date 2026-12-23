/**
 * No global command runs behind an open dialog or menu: they all join the UI package's Escape layer
 * stack, or are the component kit's open layers (lib/kit-layers.ts). Neither package can reach the
 * app's dispatcher, so the entry (main.tsx) joins the three, before the mount.
 */
import { hasEscLayers, watchEscLayers } from "@prismshadow/penguin-ui";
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

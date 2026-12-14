/**
 * Whether the restore steps are open. The steps are drawn by the plugin's layer (restore-layer.tsx)
 * so they outlive the Settings dialog, which closes while the server restarts; the page's
 * «Restore from a backup…» and the first-run notice open them here.
 */
import { createStore } from "zustand/vanilla";

export const restoreOpener = createStore<{ open: boolean }>(() => ({ open: false }));

export function openRestore(): void {
  restoreOpener.setState({ open: true });
}

export function closeRestore(): void {
  restoreOpener.setState({ open: false });
}

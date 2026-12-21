/**
 * The sidebar's Search row: it opens the search palette on its All tab, and a second click leaves
 * it open (`openPalette`, never the chord's toggle); its hint shows the `search.open` chord.
 *
 * The palette's store (`lib/palette/palette-store.ts`) arrives with the palette's own branch. Until
 * it is in the tree this reads it through a glob, which is empty while the file does not exist,
 * and falls back to the command palette's toggle and its chord. Once both are merged, import
 * `openPalette` from `@prismshadow/penguin-web/internal` directly and drop the fallback.
 */
import { runCommand } from "./shortcuts/dispatcher";
import { commandById } from "./shortcuts/registry";
import type { CommandId } from "./shortcuts/types";

interface PaletteStore {
  openPalette?: (options?: { scope?: string; query?: string }) => void;
}

const stores = import.meta.glob<PaletteStore>("./palette/palette-store.ts", { eager: true });

/** Opens the search palette on All; a second call keeps it open. */
export function openSidebarSearch(): void {
  const open = Object.values(stores)[0]?.openPalette;
  if (open !== undefined) open();
  else runCommand("palette.toggle");
}

/** Whether the keymap knows a command (the search palette's arrives with its branch). */
function known(id: string): boolean {
  try {
    commandById(id as CommandId);
    return true;
  } catch {
    return false;
  }
}

/** The chord the row's hint shows: the search palette's own (⌘K), while it exists. */
export const SIDEBAR_SEARCH_COMMAND = (
  known("search.open") ? "search.open" : "palette.toggle"
) as CommandId;

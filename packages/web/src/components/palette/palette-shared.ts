/** What the panel's parts share: its boxes, and what they follow at once while the results are a frame behind. */
import { createContext, type ReactNode } from "react";
import type { PaletteItem, PaletteTab } from "../../lib/palette/palette-types";

/** What the results tell the field above them: the keys there act on these. */
export interface PanelLink {
  tabs: readonly PaletteTab[];
  run: (item: PaletteItem, second: boolean) => void;
  /** What Enter does with no row to open: a tab without finds leads to All. */
  instead: (() => void) | undefined;
  /** Whether there is a first row is known: no answer still on its way can bring one. */
  certain: boolean;
}

/** What the panel's own parts follow at once, while the results are a frame behind. */
export interface PanelNow {
  tab: PaletteTab;
  onTab: (tab: PaletteTab) => void;
  picker: ReactNode;
}
export const PanelNowContext = createContext<PanelNow>({
  tab: "all",
  onTab: () => undefined,
  picker: null,
});

/** The list's box, the same before its rows are there: the panel never changes size. */
export const LIST_BOX =
  // ui-allow hand-size: what a low window leaves for it under the field, the row and the tabs
  "h-92 max-h-[calc(100dvh-16rem)] overflow-x-hidden overflow-y-auto no-scrollbar";
/*
 * One left edge for all that is read down the panel: 1.25rem in for headings, the meta row and the
 * marks, 3.125rem for the words beside a mark. A box around a mark or a tab's name starts further
 * out by the room it keeps inside.
 */
export const FIELD_BOX = "flex h-12 shrink-0 items-center gap-3 border-b border-border ps-4.5 pe-5";
// Under a finger what can be pressed is 44 pixels high, at every text size.
export const META_BOX =
  "flex min-h-10 items-center gap-3 px-5 py-1.5 text-xs text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:py-0";
export const FOOT_BOX =
  "flex h-12 items-center gap-3 border-t border-border ps-2.5 pe-5 pointer-coarse:h-13";

/** The text size, a style of the root itself (penguin-kit/boot): to read it asks for no style pass. */
export const pixelsPerRem = (): number => parseFloat(document.documentElement.style.fontSize) || 16;

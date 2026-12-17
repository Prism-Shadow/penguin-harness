/**
 * The Trace panel's one row of chrome (the kit's sub-bar: the pane-header height), stuck to the top of the panel's scroll box: the file (a
 * select or a label) at the start, then the rounds button that opens the navigator, then the
 * export icon. Sticky so the navigator is one click away at any scroll position — a long Trace's
 * reader is always somewhere in the middle of it.
 *
 * It bleeds over the scroll box's side padding (`-mx-(--dock-gutter)` against the box's gutter) so
 * its rule runs edge to edge while the kit's sub-bar pads its own content back onto the gutter, and it paints the panel's surface so the rows scrolling under it do not show
 * through (the dock's own canvas). Its `z-20` keeps it above the rows' own positioned content (the
 * timeline's sticky lane labels, `z-10`, and its bars).
 */
import type { ReactNode } from "react";
import { DockSubBar } from "@prismshadow/penguin-kit";

export function TraceToolbar({
  start,
  nav,
  end,
}: {
  /** The file: a picker over a multi-file Session's files, or the one file's label. */
  start?: ReactNode;
  /** The rounds button; absent for a file too short to need a navigator. */
  nav?: ReactNode;
  /** The export control. */
  end?: ReactNode;
}) {
  return (
    <DockSubBar
      size="sm"
      data-slot="toolbar"
      // kit-native: a sticky bar over the kit lanes' own sticky labels (z-10) needs the layer above.
      className="sticky top-0 z-20 -mx-(--dock-gutter) mb-4 gap-2 bg-background"
    >
      <div className="flex min-w-0 flex-1 items-center">{start}</div>
      {nav}
      {end}
    </DockSubBar>
  );
}

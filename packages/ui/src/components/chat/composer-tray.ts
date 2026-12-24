/**
 * The frame of a tray on the composer's top edge, shared by every tray there: inset from the
 * card's sides on a muted surface, its open bottom meeting the card's top border, so it reads as
 * part of the composer. Two trays stack into one: the lower one, marked by `data-composer-tray`
 * on the one above it, drops its rounded corners. Its width is the composer's, never its text's:
 * a one-line text would otherwise widen a grid or flex parent and push the page sideways.
 */
export const COMPOSER_TRAY_CLASS =
  "anim-fade relative mx-3 -mb-px flex min-w-0 flex-col [contain:inline-size] rounded-t-lg border border-b-0 border-line-muted bg-surface-muted [[data-composer-tray]+&]:rounded-t-none";
